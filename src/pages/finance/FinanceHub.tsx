
import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { format } from 'date-fns';
import { useAuth } from '@/contexts/AuthContext';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { useWorkspaceFarms } from '@/hooks/useWorkspaceFarms';
import { formatMoney } from '@/lib/dashboard';
import { fetchAllRows } from '@/lib/fetchAllRows';
import { loanPeriods, loanRecords } from '@/lib/loanRecords';
import { Circle, CircleCheck, CreditCard, Loader2, Shield, Wallet } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { Link } from 'react-router-dom';
import PageHeader from '@/components/common/PageHeader';

const FinanceHub = () => {
    const { user } = useAuth();
    const { t } = useTranslation();
    const { farms, isPending } = useWorkspaceFarms();
    const farmIds = farms.map((f) => f.id);

    const { data: records, isLoading } = useQuery({
        queryKey: ['finance_hub_summary', farmIds.join(',')],
        enabled: farmIds.length > 0,
        queryFn: async () => {
            const since = loanPeriods();
            const [transactions, harvests, land] = await Promise.all([
                fetchAllRows((from, to) =>
                    supabase
                        .from('financial_transactions')
                        .select('amount, type, transaction_date, category:financial_categories(type)', { count: 'exact' })
                        .in('farm_id', farmIds)
                        .gte('transaction_date', since.money)
                        .order('id')
                        .range(from, to),
                ),
                fetchAllRows((from, to) =>
                    supabase
                        .from('harvests')
                        .select('harvest_date, field_crops!inner(fields!inner(farm_id))', { count: 'exact' })
                        .in('field_crops.fields.farm_id', farmIds)
                        .gte('harvest_date', since.harvests)
                        .order('id')
                        .range(from, to),
                ),
                supabase.from('farms').select('total_area, village, district').in('id', farmIds),
            ]);
            if (land.error) throw land.error;
            return loanRecords(transactions, harvests, land.data ?? []);
        },
    });

    const { data: payments = [] } = useQuery({
        queryKey: ['payments', user?.id],
        enabled: !!user,
        queryFn: async () => {
            const { data, error } = await supabase.from('payments').select('*').order('created_at', { ascending: false }).limit(5);
            if (error) throw error;
            return data ?? [];
        },
    });

    if (isPending || isLoading) return <div className="flex justify-center p-8"><Loader2 className="h-8 w-8 animate-spin" /></div>;

    return (
        <div className="space-y-6">
            <PageHeader
              title="Financial Services"
              description="Access credit, insurance, and manage payments."
            />

            {records && (
                <section aria-labelledby="records-h" className="surface flex flex-wrap gap-6 p-5 md:p-6">
                    <div className="flex min-w-0 flex-[1_1_300px] flex-col gap-3">
                        <h2 id="records-h" className="text-xl font-bold">{t('lender.title')}</h2>
                        <p className="text-sm text-muted-foreground">{t('lender.description')}</p>
                        <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-2 text-[15px]">
                            <dt className="text-muted-foreground">{t('lender.income')}</dt>
                            <dd className="text-end font-mono">{formatMoney(records.income)}</dd>
                            <dt className="text-muted-foreground">{t('lender.expense')}</dt>
                            <dd className="text-end font-mono">{formatMoney(records.expense)}</dd>
                            <dt className="font-semibold">{t('lender.left')}</dt>
                            <dd className="text-end font-mono font-semibold">{formatMoney(records.income - records.expense)}</dd>
                        </dl>
                        <Button variant="outline" size="sm" className="self-start" asChild>
                            <Link to="/dashboard/reports">{t('lender.report')}</Link>
                        </Button>
                    </div>
                    <div className="flex min-w-0 flex-[1_1_320px] flex-col gap-3">
                        <h3 className="font-bold">{t('lender.checks', { done: records.checks.filter((c) => c.done).length, total: records.checks.length })}</h3>
                        <ul className="flex flex-col gap-3">
                            {records.checks.map(({ key, done }) => (
                                <li key={key} className="flex items-start gap-3">
                                    {done ? <CircleCheck className="mt-0.5 h-5 w-5 shrink-0 text-leaf" aria-hidden="true" /> : <Circle className="mt-0.5 h-5 w-5 shrink-0 text-muted-foreground" aria-hidden="true" />}
                                    <span className="flex flex-col">
                                        <span className="text-[15px] font-semibold">
                                            {t(`lender.${key}`)}
                                            <span className="sr-only"> ({done ? t('lender.complete') : t('lender.missing')})</span>
                                        </span>
                                        <span className="text-[13px] text-muted-foreground">{t(`lender.${key}_body`, { months: records.monthsWithEntries, harvests: records.harvests })}</span>
                                    </span>
                                </li>
                            ))}
                        </ul>
                    </div>
                    <p className="basis-full border-t border-muted pt-3 text-[13px] text-muted-foreground">{t('lender.note')}</p>
                </section>
            )}

            <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
                <Card className="hover:bg-accent/50 transition-colors cursor-pointer">
                    <Link to="/dashboard/finance/loans" className="block h-full">
                        <CardHeader>
                            <CardTitle className="flex items-center gap-2">
                                <Wallet className="h-5 w-5 text-info" />
                                Loans & Credit
                            </CardTitle>
                            <CardDescription>Manage active loans and apply for new credit</CardDescription>
                        </CardHeader>
                        <CardContent>
                            <Button variant="secondary" className="w-full mt-4">View Loans</Button>
                        </CardContent>
                    </Link>
                </Card>

                <Card className="hover:bg-accent/50 transition-colors cursor-pointer">
                    <Link to="/dashboard/finance/insurance" className="block h-full">
                        <CardHeader>
                            <CardTitle className="flex items-center gap-2">
                                <Shield className="h-5 w-5 text-leaf" />
                                Insurance
                            </CardTitle>
                            <CardDescription>Protect your crops against weather risks</CardDescription>
                        </CardHeader>
                        <CardContent>
                            <Button variant="secondary" className="w-full mt-4">View Policies</Button>
                        </CardContent>
                    </Link>
                </Card>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <Card>
                    <CardHeader>
                        <CardTitle>Recent Payments</CardTitle>
                    </CardHeader>
                    <CardContent>
                        {payments.length ? (
                            <ul className="divide-y">
                                {payments.map((p) => (
                                    <li key={p.id} className="flex items-center justify-between py-3 text-sm">
                                        <div>
                                            <p className="font-medium capitalize">{(p.transaction_type ?? 'payment').replace(/_/g, ' ')}</p>
                                            <p className="text-muted-foreground">
                                                {p.created_at ? format(new Date(p.created_at), 'dd MMM yyyy') : ''} · {p.provider}
                                            </p>
                                        </div>
                                        <span className={p.status === 'failed' ? 'text-destructive' : 'font-semibold'}>
                                            ₹{Number(p.amount).toLocaleString('en-IN')}
                                        </span>
                                    </li>
                                ))}
                            </ul>
                        ) : (
                            <div className="text-center py-8 text-muted-foreground">
                                No recent payments recorded.
                            </div>
                        )}
                    </CardContent>
                </Card>
            </div>
        </div>
    );
};

export default FinanceHub;
