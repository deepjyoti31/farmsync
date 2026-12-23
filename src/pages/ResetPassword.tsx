import { errorMessage } from '@/lib/errorMessage';
import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { zodResolver } from '@hookform/resolvers/zod';
import { Loader2 } from 'lucide-react';
import { z } from 'zod';
import AuthLayout from '@/components/auth/AuthLayout';
import PageLoader from '@/components/common/PageLoader';
import { Button } from '@/components/ui/button';
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { useAuth } from '@/contexts/AuthContext';
import { toast } from '@/hooks/use-toast';
import { supabase } from '@/integrations/supabase/client';
import { endPasswordRecovery, isPasswordRecovery } from '@/lib/passwordRecovery';

/** Where the link in a password email leads: choose a new password. */
const ResetPassword = () => {
  const { t } = useTranslation();
  const { user, loading } = useAuth();
  const navigate = useNavigate();
  // Read once: saving the new password ends the recovery while this page is still open.
  const [fromEmail] = useState(isPasswordRecovery);
  const allowed = fromEmail && !!user;

  // A link that did not sign anyone in must not count for whoever signs in next.
  useEffect(() => {
    if (!loading && !user) endPasswordRecovery();
  }, [loading, user]);

  const schema = z
    .object({
      password: z.string().min(6, { message: t('auth.validation.password_length') }),
      confirmPassword: z.string(),
    })
    .refine((data) => data.password === data.confirmPassword, {
      message: t('auth.validation.password_mismatch'),
      path: ['confirmPassword'],
    });
  const form = useForm<z.infer<typeof schema>>({
    resolver: zodResolver(schema),
    defaultValues: { password: '', confirmPassword: '' },
  });
  const saving = form.formState.isSubmitting;

  const onSubmit = async ({ password }: z.infer<typeof schema>) => {
    const { error } = await supabase.auth.updateUser({ password });
    if (error) {
      toast({ title: t('auth.reset.save_failed'), description: errorMessage(error), variant: 'destructive' });
      return;
    }
    endPasswordRecovery();
    toast({ title: t('auth.reset.saved_title'), description: t('auth.reset.saved_body') });
    navigate('/dashboard', { replace: true });
  };

  if (loading) return <PageLoader fullScreen />;

  if (!allowed) {
    return (
      <AuthLayout title={t('auth.reset.invalid_title')} subtitle={t('auth.reset.invalid_body')}>
        <Button asChild size="lg" className="w-full">
          <Link to="/forgot-password">{t('auth.reset.request_new')}</Link>
        </Button>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout title={t('auth.reset.new_title')} subtitle={t('auth.reset.new_subtitle', { email: user.email })}>
      <Form {...form}>
        <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-6">
          <FormField
            control={form.control}
            name="password"
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t('auth.reset.new_password')}</FormLabel>
                <FormControl>
                  <Input type="password" autoComplete="new-password" placeholder={t('auth.placeholders.password')} {...field} disabled={saving} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
          <FormField
            control={form.control}
            name="confirmPassword"
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t('auth.confirm_password')}</FormLabel>
                <FormControl>
                  <Input type="password" autoComplete="new-password" placeholder={t('auth.placeholders.password')} {...field} disabled={saving} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
          <Button type="submit" size="lg" className="w-full" disabled={saving}>
            {saving && <Loader2 className="me-2 h-4 w-4 animate-spin" />}
            {saving ? t('auth.reset.saving') : t('auth.reset.save')}
          </Button>
        </form>
      </Form>
    </AuthLayout>
  );
};

export default ResetPassword;
