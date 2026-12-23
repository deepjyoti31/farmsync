import { errorMessage } from '@/lib/errorMessage';
import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { zodResolver } from '@hookform/resolvers/zod';
import { Loader2, MailCheck } from 'lucide-react';
import { z } from 'zod';
import AuthLayout from '@/components/auth/AuthLayout';
import { Button } from '@/components/ui/button';
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { toast } from '@/hooks/use-toast';
import { supabase } from '@/integrations/supabase/client';

/** Asks for an email address and sends a link for choosing a new password. */
const ForgotPassword = () => {
  const { t } = useTranslation();
  const [sentTo, setSentTo] = useState<string | null>(null);

  const schema = z.object({ email: z.string().trim().email({ message: t('auth.validation.email_invalid') }) });
  const form = useForm<z.infer<typeof schema>>({ resolver: zodResolver(schema), defaultValues: { email: '' } });
  const sending = form.formState.isSubmitting;

  const onSubmit = async ({ email }: z.infer<typeof schema>) => {
    const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: `${window.location.origin}/reset-password` });
    if (error) {
      toast({ title: t('auth.reset.send_failed'), description: errorMessage(error), variant: 'destructive' });
      return;
    }
    setSentTo(email);
  };

  return (
    <AuthLayout
      title={sentTo ? t('auth.reset.sent_title') : t('auth.reset.title')}
      subtitle={sentTo ? t('auth.reset.sent_subtitle') : t('auth.reset.subtitle')}
      footer={
        <Link to="/login" className="font-semibold text-primary hover:underline">
          {t('auth.reset.back_to_login')}
        </Link>
      }
    >
      {sentTo ? (
        <div role="status" className="flex items-start gap-3 rounded-lg bg-leaf-tint p-4">
          <MailCheck className="mt-0.5 h-5 w-5 shrink-0 text-primary" aria-hidden="true" />
          {/* The same answer whether or not there is an account, so the form cannot be used to look people up. */}
          <p className="min-w-0 break-words">{t('auth.reset.sent_body', { email: sentTo })}</p>
        </div>
      ) : (
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-6" noValidate>
            <FormField
              control={form.control}
              name="email"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t('auth.email')}</FormLabel>
                  <FormControl>
                    <Input type="email" autoComplete="email" placeholder={t('auth.placeholders.email')} {...field} disabled={sending} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <Button type="submit" size="lg" className="w-full" disabled={sending}>
              {sending && <Loader2 className="me-2 h-4 w-4 animate-spin" />}
              {sending ? t('auth.reset.sending') : t('auth.reset.send')}
            </Button>
          </form>
        </Form>
      )}
    </AuthLayout>
  );
};

export default ForgotPassword;
