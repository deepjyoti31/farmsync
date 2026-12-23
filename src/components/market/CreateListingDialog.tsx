import { errorMessage } from '@/lib/errorMessage';
import { named } from '@/lib/names';
import { t } from 'i18next';
import { toDateValue } from '@/lib/dateRanges';
import React, { useEffect, useState } from 'react';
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
    DialogTrigger,
} from '@/components/ui/dialog';
import {
    Form,
    FormControl,
    FormDescription,
    FormField,
    FormItem,
    FormLabel,
    FormMessage,
} from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { MARKET_CATEGORIES, UNIT_TYPES } from '@/types/marketplace';
import { useToast } from '@/hooks/use-toast';
import { supabase } from '@/integrations/supabase/client';
import { Loader2 } from 'lucide-react';

const listingSchema = z.object({
    title: z.string().min(5, { error: () => t('market.title_must_be_at_least_5') }),
    category: z.string().min(1, { error: () => t('market.please_select_a_category') }),
    price_per_unit: z.string().refine((val) => !isNaN(Number(val)) && Number(val) > 0, {
        error: () => t('market.price_must_be_a_positive_number'),
    }),
    unit: z.string().min(1, { error: () => t('market.please_select_a_unit') }),
    quantity_available: z.string().refine((val) => !isNaN(Number(val)) && Number(val) > 0, {
        error: () => t('market.quantity_must_be_a_positive_number'),
    }),
    min_order_quantity: z.string().refine((val) => !isNaN(Number(val)) && Number(val) > 0, {
        error: () => t('market.min_order_must_be_a_positive'),
    }),
    description: z.string().optional(),
    available_date: z.string().min(1, { error: () => t('market.please_select_a_date') }),
    farm_id: z.string().min(1, { error: () => t('market.please_select_a_farm') }),
}).refine((v) => Number(v.min_order_quantity) <= Number(v.quantity_available), {
    error: () => t('market.min_order_cant_be_more_than'),
    path: ["min_order_quantity"],
});

interface CreateListingDialogProps {
    farms: any[]; // Ideally Farm[] type
    onSuccess: () => void;
    trigger?: React.ReactNode;
}

const CreateListingDialog: React.FC<CreateListingDialogProps> = ({ farms, onSuccess, trigger }) => {
    const [open, setOpen] = useState(false);
    const [isSubmitting, setIsSubmitting] = useState(false);
    const { toast } = useToast();

    const form = useForm<z.infer<typeof listingSchema>>({
        resolver: zodResolver(listingSchema),
        defaultValues: {
            title: "",
            category: "",
            price_per_unit: "",
            unit: "kg",
            quantity_available: "",
            min_order_quantity: "1",
            description: "",
            available_date: toDateValue(new Date()),
            farm_id: farms.length > 0 ? farms[0].id : "",
        },
    });

    // Farms usually arrive after the form is created; pick the first once they do.
    useEffect(() => {
        if (!form.getValues('farm_id') && farms.length > 0) form.setValue('farm_id', farms[0].id);
    }, [farms, form]);

    const onSubmit = async (values: z.infer<typeof listingSchema>) => {
        setIsSubmitting(true);
        try {
            const { data: { user } } = await supabase.auth.getUser();
            if (!user) throw new Error(t('market.not_authenticated'));

            const selectedFarm = farms.find(f => f.id === values.farm_id);

            const { error } = await supabase
                .from('marketplace_listings')
                .insert({
                    title: values.title,
                    category: values.category,
                    price_per_unit: Number(values.price_per_unit),
                    unit: values.unit,
                    quantity_available: Number(values.quantity_available),
                    min_order_quantity: Number(values.min_order_quantity),
                    description: values.description,
                    available_date: values.available_date,
                    farm_id: values.farm_id,
                    seller_id: user.id,
                    // ListingCard reads location.address, so store the farm's place as an object.
                    location: {
                        address: [selectedFarm?.village, selectedFarm?.district, selectedFarm?.state].filter(Boolean).join(', '),
                        lat: selectedFarm?.gps_latitude ?? null,
                        lng: selectedFarm?.gps_longitude ?? null,
                    },
                    status: 'active'
                });

            if (error) throw error;

            toast({
                title: t('market.listing_created'),
                description: t('market.your_product_is_now_listed_on'),
            });
            setOpen(false);
            form.reset({ ...form.formState.defaultValues, farm_id: values.farm_id });
            onSuccess();
        } catch (error: any) {
            toast({
                title: t('market.error'),
                description: errorMessage(error, t('market.failed_to_create_listing')),
                variant: "destructive",
            });
        } finally {
            setIsSubmitting(false);
        }
    };

    return (
        <Dialog open={open} onOpenChange={setOpen}>
            <DialogTrigger asChild>
                {trigger || <Button>{t('market.create_listing')}</Button>}
            </DialogTrigger>
            <DialogContent className="sm:max-w-[600px] max-h-[90vh] overflow-y-auto">
                <DialogHeader>
                    <DialogTitle>{t('market.create_new_listing')}</DialogTitle>
                    <DialogDescription>
                        {t('market.list_your_produce_for_sale_on')}
                    </DialogDescription>
                </DialogHeader>

                <Form {...form}>
                    <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
                        <FormField
                            control={form.control}
                            name="farm_id"
                            render={({ field }) => (
                                <FormItem>
                                    <FormLabel>{t('market.farm_source')}</FormLabel>
                                    <Select onValueChange={field.onChange} defaultValue={field.value}>
                                        <FormControl>
                                            <SelectTrigger>
                                                <SelectValue placeholder={t('market.select_farm')} />
                                            </SelectTrigger>
                                        </FormControl>
                                        <SelectContent>
                                            {farms.map((farm) => (
                                                <SelectItem key={farm.id} value={farm.id}>
                                                    {farm.name}
                                                </SelectItem>
                                            ))}
                                        </SelectContent>
                                    </Select>
                                    <FormMessage />
                                </FormItem>
                            )}
                        />

                        <FormField
                            control={form.control}
                            name="title"
                            render={({ field }) => (
                                <FormItem>
                                    <FormLabel>{t('market.product_title')}</FormLabel>
                                    <FormControl>
                                        <Input placeholder={t('market.e_g_fresh_organic_tomatoes')} {...field} />
                                    </FormControl>
                                    <FormMessage />
                                </FormItem>
                            )}
                        />

                        <div className="grid grid-cols-2 gap-4">
                            <FormField
                                control={form.control}
                                name="category"
                                render={({ field }) => (
                                    <FormItem>
                                        <FormLabel>{t('market.category')}</FormLabel>
                                        <Select onValueChange={field.onChange} defaultValue={field.value}>
                                            <FormControl>
                                                <SelectTrigger>
                                                    <SelectValue placeholder={t('market.select_category')} />
                                                </SelectTrigger>
                                            </FormControl>
                                            <SelectContent>
                                                {MARKET_CATEGORIES.map((cat) => (
                                                    <SelectItem key={cat} value={cat}>
                                                        {named(cat)}
                                                    </SelectItem>
                                                ))}
                                            </SelectContent>
                                        </Select>
                                        <FormMessage />
                                    </FormItem>
                                )}
                            />

                            <FormField
                                control={form.control}
                                name="available_date"
                                render={({ field }) => (
                                    <FormItem>
                                        <FormLabel>{t('market.available_from')}</FormLabel>
                                        <FormControl>
                                            <Input type="date" {...field} />
                                        </FormControl>
                                        <FormMessage />
                                    </FormItem>
                                )}
                            />
                        </div>

                        <div className="grid grid-cols-2 gap-4">
                            <FormField
                                control={form.control}
                                name="price_per_unit"
                                render={({ field }) => (
                                    <FormItem>
                                        <FormLabel>{t('market.price_per_unit')}</FormLabel>
                                        <FormControl>
                                            <Input type="number" step="0.01" {...field} />
                                        </FormControl>
                                        <FormMessage />
                                    </FormItem>
                                )}
                            />

                            <FormField
                                control={form.control}
                                name="unit"
                                render={({ field }) => (
                                    <FormItem>
                                        <FormLabel>{t('market.unit')}</FormLabel>
                                        <Select onValueChange={field.onChange} defaultValue={field.value}>
                                            <FormControl>
                                                <SelectTrigger>
                                                    <SelectValue placeholder={t('market.select_unit')} />
                                                </SelectTrigger>
                                            </FormControl>
                                            <SelectContent>
                                                {UNIT_TYPES.map((unit) => (
                                                    <SelectItem key={unit} value={unit}>
                                                        {named(unit)}
                                                    </SelectItem>
                                                ))}
                                            </SelectContent>
                                        </Select>
                                        <FormMessage />
                                    </FormItem>
                                )}
                            />
                        </div>

                        <div className="grid grid-cols-2 gap-4">
                            <FormField
                                control={form.control}
                                name="quantity_available"
                                render={({ field }) => (
                                    <FormItem>
                                        <FormLabel>{t('market.quantity_available')}</FormLabel>
                                        <FormControl>
                                            <Input type="number" step="0.1" {...field} />
                                        </FormControl>
                                        <FormMessage />
                                    </FormItem>
                                )}
                            />

                            <FormField
                                control={form.control}
                                name="min_order_quantity"
                                render={({ field }) => (
                                    <FormItem>
                                        <FormLabel>{t('market.min_order_qty')}</FormLabel>
                                        <FormControl>
                                            <Input type="number" step="0.1" {...field} />
                                        </FormControl>
                                        <FormMessage />
                                    </FormItem>
                                )}
                            />
                        </div>

                        <FormField
                            control={form.control}
                            name="description"
                            render={({ field }) => (
                                <FormItem>
                                    <FormLabel>{t('market.description_optional')}</FormLabel>
                                    <FormControl>
                                        <Textarea
                                            placeholder={t('market.describe_your_produce')}
                                            className="resize-none"
                                            {...field}
                                        />
                                    </FormControl>
                                    <FormMessage />
                                </FormItem>
                            )}
                        />

                        <DialogFooter>
                            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
                                {t('market.cancel')}
                            </Button>
                            <Button type="submit" disabled={isSubmitting}>
                                {isSubmitting && <Loader2 className="me-2 h-4 w-4 animate-spin" />}
                                {t('market.create_listing')}
                            </Button>
                        </DialogFooter>
                    </form>
                </Form>
            </DialogContent>
        </Dialog>
    );
};

export default CreateListingDialog;
