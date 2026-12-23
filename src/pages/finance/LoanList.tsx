import { named } from '@/lib/names';
import { t } from 'i18next';
import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { format } from 'date-fns';
import { Loader2, Plus, Wallet } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { supabase } from '@/integrations/supabase/client';
import { calculateMonthlyPayment } from '@/lib/financialCalc';
import type { LoanStatus } from '@/types/finance';
import PageHeader from '@/components/common/PageHeader';

const STATUS_VARIANT: Record<LoanStatus, 'default' | 'secondary' | 'destructive' | 'outline'> = {
    pending: 'secondary',
    approved: 'default',
    active: 'default',
    paid: 'outline',
    rejected: 'destructive',
};

const formatMoney = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`;

const LoanList = () => {
    // RLS limits this to loans on farms the user can access.
    const { data: loans = [], isLoading } = useQuery({
        queryKey: ['loans'],
        queryFn: async () => {
            const { data, error } = await supabase
                .from('loans')
                .select('*, farm:farms(name)')
                .order('created_at', { ascending: false });
            if (error) throw error;
            return data || [];
        },
    });

    const outstanding = loans
        .filter((l) => l.status === 'active' || l.status === 'approved')
        .reduce((sum, l) => sum + Number(l.amount), 0);

    return (
        <div className="space-y-6">
            <PageHeader
              title={t('finance.loans')}
              description={t('finance.manage_your_working_capital')}
              actions={
                <>
                  <Button disabled title={t('finance.loan_applications_are_coming_soon')}>
                      <Plus className="h-4 w-4 me-2" />
                      {t('finance.apply_for_loan')}
                  </Button>
                </>
              }
            />

            {isLoading ? (
                <div className="flex justify-center p-12"><Loader2 className="h-8 w-8 animate-spin" /></div>
            ) : loans.length === 0 ? (
                <Card>
                    <CardContent className="flex flex-col items-center justify-center py-12">
                        <Wallet className="h-12 w-12 text-muted-foreground mb-4" />
                        <p className="text-lg font-medium">{t('finance.no_loans_recorded')}</p>
                        <p className="text-muted-foreground">{t('finance.loans_linked_to_your_farms_will')}</p>
                    </CardContent>
                </Card>
            ) : (
                <>
                    <Card>
                        <CardHeader className="pb-2">
                            <CardDescription>{t('finance.outstanding_principal_active_and_approved')}</CardDescription>
                            <CardTitle className="text-3xl">{formatMoney(outstanding)}</CardTitle>
                        </CardHeader>
                    </Card>
                    <div className="grid gap-4 md:grid-cols-2">
                        {loans.map((loan) => (
                            <Card key={loan.id}>
                                <CardHeader className="flex flex-row items-start justify-between space-y-0">
                                    <div>
                                        <CardTitle className="text-lg">{loan.provider}</CardTitle>
                                        <CardDescription>
                                            {loan.farm?.name ?? t('finance.farm')} · {loan.created_at ? format(new Date(loan.created_at), 'dd MMM yyyy') : ''}
                                        </CardDescription>
                                    </div>
                                    <Badge variant={STATUS_VARIANT[(loan.status ?? 'pending') as LoanStatus]} className="capitalize">
                                        {named(loan.status)}
                                    </Badge>
                                </CardHeader>
                                <CardContent>
                                    <dl className="grid grid-cols-2 gap-3 text-sm">
                                        <div>
                                            <dt className="text-muted-foreground">{t('finance.amount')}</dt>
                                            <dd className="font-semibold">{formatMoney(Number(loan.amount))}</dd>
                                        </div>
                                        <div>
                                            <dt className="text-muted-foreground">{t('finance.interest')}</dt>
                                            <dd className="font-semibold">{t('finance.yearly_rate', { rate: Number(loan.interest_rate) })}</dd>
                                        </div>
                                        <div>
                                            <dt className="text-muted-foreground">{t('finance.term')}</dt>
                                            <dd className="font-semibold">{t('finance.months', { n: loan.term_months })}</dd>
                                        </div>
                                        <div>
                                            <dt className="text-muted-foreground">{t('finance.monthly_payment')}</dt>
                                            <dd className="font-semibold">
                                                {formatMoney(calculateMonthlyPayment(Number(loan.amount), Number(loan.interest_rate), loan.term_months))}
                                            </dd>
                                        </div>
                                    </dl>
                                </CardContent>
                            </Card>
                        ))}
                    </div>
                </>
            )}
        </div>
    );
};

export default LoanList;
