import { errorMessage } from '@/lib/errorMessage';
import { named } from '@/lib/names';
import { t } from 'i18next';
import { format } from 'date-fns';
import React, { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import * as z from 'zod';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import {
    Form,
    FormControl,
    FormField,
    FormItem,
    FormLabel,
    FormMessage,
} from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { MarketplaceListing } from '@/types/marketplace';
import { useToast } from '@/hooks/use-toast';
import { supabase } from '@/integrations/supabase/client';
import { updateById } from '@/utils/deleteUtils';
import { Loader2 } from 'lucide-react';
import { useQuery, useQueryClient } from '@tanstack/react-query';

const inquirySchema = z.object({
    message: z.string().min(10, { error: () => t('market.message_must_be_at_least_10') }),
    offer_price: z.string().optional().refine((val) => !val || (!isNaN(Number(val)) && Number(val) > 0), {
        error: () => t('market.offer_price_must_be_a_positive'),
    }),
});

interface InquiryDialogProps {
    listing: MarketplaceListing | null;
    open: boolean;
    onOpenChange: (open: boolean) => void;
    /** The seller sees the inquiries on their listing instead of the contact form. */
    isOwner?: boolean;
}

/** Inquiries buyers sent about one of the user's own listings, with accept and decline. */
const ListingInquiries: React.FC<{ listingId: string }> = ({ listingId }) => {
    const queryClient = useQueryClient();
    const { toast } = useToast();
    const { data: inquiries = [], isLoading } = useQuery({
        queryKey: ['marketplace_inquiries', listingId],
        queryFn: async () => {
            const { data, error } = await supabase
                .from('marketplace_inquiries')
                .select('*')
                .eq('listing_id', listingId)
                .order('created_at', { ascending: false });
            if (error) throw error;
            return data ?? [];
        },
    });

    const respond = async (id: string, status: 'accepted' | 'rejected') => {
        const problem = await updateById('marketplace_inquiries', id, { status }, t('market.this_inquiry'));
        if (problem) {
            toast({ title: t('market.could_not_update'), description: problem, variant: 'destructive' });
            return;
        }
        queryClient.invalidateQueries({ queryKey: ['marketplace_inquiries', listingId] });
    };

    if (isLoading) return <div className="flex justify-center py-6"><Loader2 className="h-5 w-5 animate-spin" /></div>;
    if (inquiries.length === 0) return <p className="py-6 text-center text-sm text-muted-foreground">{t('market.no_inquiries_yet')}</p>;
    return (
        <ul className="max-h-[50vh] space-y-3 overflow-y-auto">
            {inquiries.map((q) => (
                <li key={q.id} className="space-y-2 rounded-md border p-3 text-sm">
                    <div className="flex items-center justify-between gap-2">
                        <span className="text-xs text-muted-foreground">{q.created_at ? format(new Date(q.created_at), 'd MMM yyyy, HH:mm') : ''}</span>
                        <span className="text-xs font-medium capitalize">{named(q.status)}</span>
                    </div>
                    <p className="whitespace-pre-line">{q.message}</p>
                    {q.offer_price != null && <p className="font-medium">{t('market.offer', { offerprice: q.offer_price })}</p>}
                    {q.status === 'pending' && (
                        <div className="flex justify-end gap-2">
                            <Button size="sm" variant="outline" onClick={() => respond(q.id, 'rejected')}>{t('market.decline')}</Button>
                            <Button size="sm" onClick={() => respond(q.id, 'accepted')}>{t('market.accept')}</Button>
                        </div>
                    )}
                </li>
            ))}
        </ul>
    );
};

const InquiryDialog: React.FC<InquiryDialogProps> = ({ listing, open, onOpenChange, isOwner = false }) => {
    const [isSubmitting, setIsSubmitting] = useState(false);
    const { toast } = useToast();

    const form = useForm<z.infer<typeof inquirySchema>>({
        resolver: zodResolver(inquirySchema),
        defaultValues: {
            message: "",
            offer_price: "",
        },
    });

    const onSubmit = async (values: z.infer<typeof inquirySchema>) => {
        if (!listing) return;
        setIsSubmitting(true);

        try {
            const { data: { user } } = await supabase.auth.getUser();
            if (!user) {
                toast({
                    title: t('market.authentication_required'),
                    description: t('market.please_log_in_to_contact_the'),
                    variant: "destructive",
                });
                return;
            }

            if (user.id === listing.seller_id) {
                toast({
                    title: t('market.action_not_allowed'),
                    description: t('market.you_cannot_inquire_about_your_own'),
                    variant: "destructive",
                });
                return;
            }

            const { error } = await supabase
                .from('marketplace_inquiries')
                .insert({
                    listing_id: listing.id,
                    buyer_id: user.id,
                    message: values.message,
                    offer_price: values.offer_price ? Number(values.offer_price) : null,
                    status: 'pending'
                });

            if (error) throw error;

            toast({
                title: t('market.inquiry_sent'),
                description: t('market.the_seller_will_see_it_with'),
            });
            onOpenChange(false);
            form.reset();
        } catch (error: any) {
            toast({
                title: t('market.error'),
                description: errorMessage(error, t('market.failed_to_send_inquiry')),
                variant: "destructive",
            });
        } finally {
            setIsSubmitting(false);
        }
    };

    if (!listing) return null;

    if (isOwner) {
        return (
            <Dialog open={open} onOpenChange={onOpenChange}>
                <DialogContent className="sm:max-w-[500px]">
                    <DialogHeader>
                        <DialogTitle>{t('market.inquiries')}</DialogTitle>
                        <DialogDescription>
                            {t('market.messages_from_buyers_about', { title: listing.title })}
                        </DialogDescription>
                    </DialogHeader>
                    <ListingInquiries listingId={listing.id} />
                </DialogContent>
            </Dialog>
        );
    }

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="sm:max-w-[500px]">
                <DialogHeader>
                    <DialogTitle>{t('market.contact_seller')}</DialogTitle>
                    <DialogDescription>
                        {t('market.send_a_message_regarding', { title: listing.title })}
                    </DialogDescription>
                </DialogHeader>

                <Form {...form}>
                    <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
                        <div className="p-3 bg-muted rounded-md text-sm space-y-1">
                            <div className="flex justify-between">
                                <span className="text-muted-foreground">{t('market.listed_price')}</span>
                                <span className="font-semibold">₹{listing.price_per_unit}/{named(listing.unit)}</span>
                            </div>
                            <div className="flex justify-between">
                                <span className="text-muted-foreground">{t('market.available')}</span>
                                <span>{listing.quantity_available} {named(listing.unit)}</span>
                            </div>
                        </div>

                        <FormField
                            control={form.control}
                            name="offer_price"
                            render={({ field }) => (
                                <FormItem>
                                    <FormLabel>{t('market.your_offer_price_optional')}</FormLabel>
                                    <div className="relative">
                                        <span className="absolute start-3 top-1/2 -translate-y-1/2 text-muted-foreground">₹</span>
                                        <FormControl>
                                            <Input type="number" step="0.01" className="ps-7" placeholder={t('market.if_different_from_listed_price')} {...field} />
                                        </FormControl>
                                    </div>
                                    <FormMessage />
                                </FormItem>
                            )}
                        />

                        <FormField
                            control={form.control}
                            name="message"
                            render={({ field }) => (
                                <FormItem>
                                    <FormLabel>{t('market.message')}</FormLabel>
                                    <FormControl>
                                        <Textarea
                                            placeholder={t('market.hi_im_interested_in_buying')}
                                            className="resize-none h-32"
                                            {...field}
                                        />
                                    </FormControl>
                                    <FormMessage />
                                </FormItem>
                            )}
                        />

                        <DialogFooter>
                            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
                                {t('market.cancel')}
                            </Button>
                            <Button type="submit" disabled={isSubmitting}>
                                {isSubmitting && <Loader2 className="me-2 h-4 w-4 animate-spin" />}
                                {t('market.send_inquiry')}
                            </Button>
                        </DialogFooter>
                    </form>
                </Form>
            </DialogContent>
        </Dialog>
    );
};

export default InquiryDialog;
