import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { format, parseISO } from 'date-fns';
import { t } from 'i18next';
import { Loader2, Pencil, Plus, Wallet } from 'lucide-react';
import { DeleteButton } from '@/components/common/DeleteButton';
import PageHeader from '@/components/common/PageHeader';
import FarmRecordDialog, { type FormField } from '@/components/finances/FarmRecordDialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { toast } from '@/hooks/use-toast';
import { useWorkspaceFarms } from '@/hooks/useWorkspaceFarms';
import { supabase } from '@/integrations/supabase/client';
import type { Tables } from '@/integrations/supabase/types';
import { formatMoney } from '@/lib/dashboard';
import { toDateValue } from '@/lib/dateRanges';
import { errorMessage } from '@/lib/errorMessage';
import { LOAN_STATUSES, REPAYMENTS, isOwed, loanPosition } from '@/lib/loans';
import { named } from '@/lib/names';
import type { LoanStatus } from '@/types/finance';
import { deleteById, updateById } from '@/utils/deleteUtils';

type Loan = Tables<'loans'>;

const STATUS_VARIANT: Record<LoanStatus, 'default' | 'secondary' | 'destructive' | 'outline'> = {
  pending: 'secondary',
  approved: 'default',
  active: 'default',
  paid: 'outline',
  rejected: 'destructive',
};

const longDate = (date: string) => format(parseISO(date), 'd MMM yyyy');

/** What the form holds, as text, turned into the terms of a loan. */
const termsOf = (values: Record<string, string>) => ({
  amount: Number(values.amount),
  interest_rate: Number(values.interest_rate),
  term_months: Math.round(Number(values.term_months)),
  start_date: values.start_date || null,
  repayment: values.repayment,
  status: values.status,
});

const LoanDialog = ({ loan, farms, onClose }: { loan: Loan | null; farms: { id: string; name: string }[]; onClose: () => void }) => {
  const queryClient = useQueryClient();
  const fields: FormField[] = [
    { name: 'provider', label: t('loans.lender'), placeholder: t('loans.lender_example'), wide: true },
    { name: 'farm_id', label: t('finance.farm'), type: 'select', options: farms.map((farm) => ({ value: farm.id, label: farm.name })) },
    { name: 'status', label: t('loans.status'), type: 'select', options: LOAN_STATUSES.map((value) => ({ value, label: t(`loans.is.${value}`) })) },
    { name: 'amount', label: t('loans.amount'), type: 'number', min: 1 },
    { name: 'interest_rate', label: t('loans.interest'), type: 'number' },
    { name: 'start_date', label: t('loans.start'), type: 'date', optional: true },
    { name: 'term_months', label: t('loans.term'), type: 'number', min: 1, step: '1' },
    { name: 'repayment', label: t('loans.repayment'), type: 'select', wide: true, options: REPAYMENTS.map((value) => ({ value, label: t(`loans.${value}`) })) },
  ];

  const save = async (values: Record<string, string>) => {
    const row = { ...termsOf(values), provider: values.provider.trim(), farm_id: values.farm_id };
    const problem = loan
      ? await updateById('loans', loan.id, row, row.provider)
      : await supabase.from('loans').insert(row).then(({ error }) => (error ? errorMessage(error) : null));
    if (problem) return problem;
    toast({ title: loan ? t('loans.updated') : t('loans.added') });
    await queryClient.invalidateQueries({ queryKey: ['loans'] });
    return null;
  };

  return (
    <FarmRecordDialog
      title={loan ? t('loans.edit') : t('loans.add')}
      description={t('loans.form_description')}
      fields={fields}
      initial={{
        provider: loan?.provider ?? '',
        farm_id: loan?.farm_id ?? (farms.length === 1 ? farms[0].id : ''),
        status: loan?.status ?? 'active',
        amount: loan ? String(loan.amount) : '',
        interest_rate: loan ? String(loan.interest_rate) : '',
        start_date: loan ? (loan.start_date ?? '') : toDateValue(new Date()),
        term_months: loan ? String(loan.term_months) : '12',
        repayment: loan?.repayment ?? 'monthly',
      }}
      summary={(values) => {
        const terms = termsOf(values);
        if (!(terms.amount > 0) || !(terms.interest_rate >= 0) || !values.interest_rate || !(terms.term_months > 0)) return null;
        const payment = formatMoney(loanPosition(terms).payment);
        return terms.repayment === 'at_end' ? t('loans.pay_at_end', { payment }) : t('loans.pay_monthly', { payment, count: terms.term_months });
      }}
      onSave={save}
      onClose={onClose}
    />
  );
};

const LoanList = () => {
  const queryClient = useQueryClient();
  const { farms, isPending } = useWorkspaceFarms();
  const farmIds = farms.map((farm) => farm.id);
  const [editing, setEditing] = useState<Loan | 'new' | null>(null);

  const { data: loans = [], isLoading } = useQuery({
    queryKey: ['loans', farmIds.join(',')],
    enabled: farmIds.length > 0,
    queryFn: async () => {
      const { data, error } = await supabase.from('loans').select('*').in('farm_id', farmIds).order('created_at', { ascending: false });
      if (error) throw error;
      return data ?? [];
    },
  });

  const listed = loans.map((loan) => ({ loan, position: loanPosition(loan) }));
  const owed = listed.reduce((sum, { position }) => sum + position.left, 0);
  const farmName = (id: string) => farms.find((farm) => farm.id === id)?.name ?? t('finance.farm');

  const remove = async (loan: Loan) => {
    const problem = await deleteById('loans', loan.id, loan.provider);
    if (problem) toast({ title: t('errors.failed_to_delete'), description: problem, variant: 'destructive' });
    else toast({ title: t('common.deleted_name', { name: loan.provider }) });
    await queryClient.invalidateQueries({ queryKey: ['loans'] });
  };

  const add = farms.length > 0 && (
    <Button onClick={() => setEditing('new')}>
      <Plus /> {t('loans.add')}
    </Button>
  );

  return (
    <div className="space-y-6">
      <PageHeader title={t('finance.loans')} description={t('loans.description')} actions={add} />

      {isPending || isLoading ? (
        <div className="flex justify-center p-12"><Loader2 className="h-8 w-8 animate-spin" /></div>
      ) : loans.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center gap-2 py-12 text-center">
            <Wallet className="mb-2 h-12 w-12 text-muted-foreground" />
            <p className="text-lg font-medium">{t('finance.no_loans_recorded')}</p>
            <p className="max-w-md text-muted-foreground">{farms.length > 0 ? t('loans.empty') : t('loans.needs_farm')}</p>
          </CardContent>
        </Card>
      ) : (
        <>
          <Card>
            <CardHeader>
              <CardDescription>{t('loans.left_total')}</CardDescription>
              <CardTitle className="text-3xl">{formatMoney(owed)}</CardTitle>
              <CardDescription>{t('loans.by_plan')}</CardDescription>
            </CardHeader>
          </Card>
          <ul className="grid gap-4 md:grid-cols-2">
            {listed.map(({ loan, position }) => (
              <li key={loan.id}>
                <Card className="flex h-full flex-col">
                  <CardHeader className="flex flex-row items-start justify-between gap-3 space-y-0">
                    <div className="min-w-0">
                      <CardTitle className="break-words text-lg">{loan.provider}</CardTitle>
                      <CardDescription>
                        {[farmName(loan.farm_id), loan.start_date && longDate(loan.start_date)].filter(Boolean).join(' · ')}
                      </CardDescription>
                    </div>
                    <Badge variant={STATUS_VARIANT[(loan.status ?? 'pending') as LoanStatus]}>
                      {LOAN_STATUSES.some((status) => status === loan.status) ? t(`loans.is.${loan.status}`) : named(loan.status)}
                    </Badge>
                  </CardHeader>
                  <CardContent className="flex flex-1 flex-col gap-4">
                    <dl className="grid grid-cols-2 gap-3 text-sm">
                      {[
                        [t('finance.amount'), formatMoney(Number(loan.amount))],
                        [t('finance.interest'), t('finance.yearly_rate', { rate: Number(loan.interest_rate) })],
                        [t('finance.term'), t('finance.months', { n: loan.term_months })],
                        [loan.repayment === 'at_end' ? t('loans.due_at_end') : t('finance.monthly_payment'), formatMoney(position.payment)],
                        ...(isOwed(loan.status) ? [[t('loans.left'), formatMoney(position.left)]] : []),
                        ...(position.nextDue ? [[loan.repayment === 'at_end' ? t('loans.repay_by') : t('loans.next_payment'), longDate(position.nextDue)]] : []),
                      ].map(([label, value]) => (
                        <div key={label}>
                          <dt className="text-muted-foreground">{label}</dt>
                          <dd className="font-semibold">{value}</dd>
                        </div>
                      ))}
                    </dl>
                    {position.ended && <p className="rounded-[10px] bg-warning-tint px-3 py-2.5 text-[13px] text-[#5C3A00] dark:text-warning">{t('loans.ended')}</p>}
                    <div className="mt-auto flex gap-2">
                      <Button variant="secondary" size="sm" onClick={() => setEditing(loan)} aria-label={t('equipment.edit_2', { name: loan.provider })}>
                        <Pencil /> {t('farms.edit')}
                      </Button>
                      <DeleteButton onDelete={() => remove(loan)} itemName={loan.provider} buttonSize="sm" />
                    </div>
                  </CardContent>
                </Card>
              </li>
            ))}
          </ul>
        </>
      )}

      {editing && <LoanDialog loan={editing === 'new' ? null : editing} farms={farms} onClose={() => setEditing(null)} />}
    </div>
  );
};

export default LoanList;
