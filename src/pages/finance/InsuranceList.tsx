import { t } from 'i18next';
import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { differenceInCalendarDays, format, parseISO } from 'date-fns';
import { Loader2, Plus, Shield } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { supabase } from '@/integrations/supabase/client';
import PageHeader from '@/components/common/PageHeader';

const formatMoney = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`;

const InsuranceList = () => {
    // RLS limits this to policies on farms the user can access.
    const { data: policies = [], isLoading } = useQuery({
        queryKey: ['insurance_policies'],
        queryFn: async () => {
            const { data, error } = await supabase
                .from('insurance_policies')
                .select('*, farm:farms(name)')
                .order('end_date', { ascending: true });
            if (error) throw error;
            return data || [];
        },
    });

    return (
        <div className="space-y-6">
            <PageHeader
              title={t('finance.insurance')}
              description={t('finance.risk_protection_for_your_farm')}
              actions={
                <>
                  <Button variant="outline" disabled title={t('finance.online_quotes_are_coming_soon')}>
                      <Plus className="h-4 w-4 me-2" />
                      {t('finance.get_coverage')}
                  </Button>
                </>
              }
            />

            {isLoading ? (
                <div className="flex justify-center p-12"><Loader2 className="h-8 w-8 animate-spin" /></div>
            ) : policies.length === 0 ? (
                <Card>
                    <CardContent className="flex flex-col items-center justify-center py-12">
                        <Shield className="h-12 w-12 text-muted-foreground mb-4" />
                        <p className="text-lg font-medium">{t('finance.no_policies_recorded')}</p>
                        <p className="text-muted-foreground">{t('finance.protect_your_yield_against_climate_risks')}</p>
                    </CardContent>
                </Card>
            ) : (
                <div className="grid gap-4 md:grid-cols-2">
                    {policies.map((policy) => {
                        const daysLeft = differenceInCalendarDays(parseISO(policy.end_date), new Date());
                        const expired = policy.status === 'expired' || daysLeft < 0;
                        return (
                            <Card key={policy.id}>
                                <CardHeader className="flex flex-row items-start justify-between space-y-0">
                                    <div>
                                        <CardTitle className="text-lg">{policy.coverage_type}</CardTitle>
                                        <CardDescription>
                                            {policy.provider} · #{policy.policy_number} · {policy.farm?.name ?? t('finance.farm')}
                                        </CardDescription>
                                    </div>
                                    <Badge variant={expired ? 'outline' : daysLeft <= 30 ? 'destructive' : 'default'}>
                                        {expired ? t('finance.expired') : daysLeft <= 30 ? t('finance.renew_in_d', { daysLeft }) : t('finance.active')}
                                    </Badge>
                                </CardHeader>
                                <CardContent>
                                    <dl className="grid grid-cols-2 gap-3 text-sm">
                                        <div>
                                            <dt className="text-muted-foreground">{t('finance.coverage')}</dt>
                                            <dd className="font-semibold">{formatMoney(Number(policy.coverage_amount))}</dd>
                                        </div>
                                        <div>
                                            <dt className="text-muted-foreground">{t('finance.premium')}</dt>
                                            <dd className="font-semibold">{formatMoney(Number(policy.premium_amount))}</dd>
                                        </div>
                                        <div className="col-span-2">
                                            <dt className="text-muted-foreground">{t('finance.period')}</dt>
                                            <dd className="font-semibold">
                                                {t('finance.to', { startdate: format(parseISO(policy.start_date), 'dd MMM yyyy'), enddate: format(parseISO(policy.end_date), 'dd MMM yyyy') })}
                                            </dd>
                                        </div>
                                    </dl>
                                </CardContent>
                            </Card>
                        );
                    })}
                </div>
            )}
        </div>
    );
};

export default InsuranceList;
