import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { addYears, differenceInCalendarDays, format, parseISO, subDays } from 'date-fns';
import { t } from 'i18next';
import { Loader2, Pencil, Plus, Shield } from 'lucide-react';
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
import { withCurrent } from '@/lib/fieldOptions';
import { named } from '@/lib/names';
import { deleteById, updateById } from '@/utils/deleteUtils';

type Policy = Tables<'insurance_policies'>;

/** Stored in English, shown with named(). */
const COVERS = ['Crop', 'Livestock', 'Equipment', 'Weather', 'Other'];
const RENEW_DAYS = 30;

const longDate = (date: string) => format(parseISO(date), 'd MMM yyyy');

const PolicyDialog = ({ policy, farms, onClose }: { policy: Policy | null; farms: { id: string; name: string }[]; onClose: () => void }) => {
  const queryClient = useQueryClient();
  const today = new Date();
  const fields: FormField[] = [
    { name: 'provider', label: t('policies.insurer'), placeholder: t('policies.insurer_example'), wide: true },
    { name: 'farm_id', label: t('finance.farm'), type: 'select', options: farms.map((farm) => ({ value: farm.id, label: farm.name })) },
    { name: 'coverage_type', label: t('policies.covers'), type: 'select', options: withCurrent(COVERS.map((value) => ({ value, label: named(value) })), policy?.coverage_type) },
    { name: 'policy_number', label: t('policies.number'), wide: true },
    { name: 'coverage_amount', label: t('policies.cover_amount'), type: 'number', min: 1 },
    { name: 'premium_amount', label: t('policies.premium'), type: 'number' },
    { name: 'start_date', label: t('policies.start'), type: 'date' },
    { name: 'end_date', label: t('policies.end'), type: 'date' },
  ];

  const save = async (values: Record<string, string>) => {
    if (values.end_date < values.start_date) return t('policies.ends_before_start');
    const row = {
      farm_id: values.farm_id,
      provider: values.provider.trim(),
      policy_number: values.policy_number.trim(),
      coverage_type: values.coverage_type,
      coverage_amount: Number(values.coverage_amount),
      premium_amount: Number(values.premium_amount),
      start_date: values.start_date,
      end_date: values.end_date,
      status: values.end_date < toDateValue(today) ? 'expired' : 'active',
    };
    const problem = policy
      ? await updateById('insurance_policies', policy.id, row, row.provider)
      : await supabase.from('insurance_policies').insert(row).then(({ error }) => (error ? errorMessage(error) : null));
    if (problem) return problem;
    toast({ title: policy ? t('policies.updated') : t('policies.added') });
    await queryClient.invalidateQueries({ queryKey: ['insurance_policies'] });
    return null;
  };

  return (
    <FarmRecordDialog
      title={policy ? t('policies.edit') : t('policies.add')}
      description={t('policies.form_description')}
      fields={fields}
      initial={{
        provider: policy?.provider ?? '',
        farm_id: policy?.farm_id ?? (farms.length === 1 ? farms[0].id : ''),
        coverage_type: policy?.coverage_type ?? 'Crop',
        policy_number: policy?.policy_number ?? '',
        coverage_amount: policy ? String(policy.coverage_amount) : '',
        premium_amount: policy ? String(policy.premium_amount) : '',
        start_date: policy?.start_date ?? toDateValue(today),
        // A year, like most policies: up to the day before the same date.
        end_date: policy?.end_date ?? toDateValue(subDays(addYears(today, 1), 1)),
      }}
      onSave={save}
      onClose={onClose}
    />
  );
};

const InsuranceList = () => {
  const queryClient = useQueryClient();
  const { farms, isPending } = useWorkspaceFarms();
  const farmIds = farms.map((farm) => farm.id);
  const [editing, setEditing] = useState<Policy | 'new' | null>(null);

  const { data: policies = [], isLoading } = useQuery({
    queryKey: ['insurance_policies', farmIds.join(',')],
    enabled: farmIds.length > 0,
    queryFn: async () => {
      const { data, error } = await supabase.from('insurance_policies').select('*').in('farm_id', farmIds).order('end_date', { ascending: false });
      if (error) throw error;
      return data ?? [];
    },
  });

  const remove = async (policy: Policy) => {
    const problem = await deleteById('insurance_policies', policy.id, policy.provider);
    if (problem) toast({ title: t('errors.failed_to_delete'), description: problem, variant: 'destructive' });
    else toast({ title: t('common.deleted_name', { name: policy.provider }) });
    await queryClient.invalidateQueries({ queryKey: ['insurance_policies'] });
  };

  // The date decides, not the stored status: nobody comes back to change that when a policy ends.
  const listed = policies.map((policy) => ({ policy, daysLeft: differenceInCalendarDays(parseISO(policy.end_date), new Date()) }));

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('finance.insurance')}
        description={t('policies.description')}
        actions={farms.length > 0 && (
          <Button onClick={() => setEditing('new')}>
            <Plus /> {t('policies.add')}
          </Button>
        )}
      />

      {isPending || isLoading ? (
        <div className="flex justify-center p-12"><Loader2 className="h-8 w-8 animate-spin" /></div>
      ) : policies.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center gap-2 py-12 text-center">
            <Shield className="mb-2 h-12 w-12 text-muted-foreground" />
            <p className="text-lg font-medium">{t('finance.no_policies_recorded')}</p>
            <p className="max-w-md text-muted-foreground">{farms.length > 0 ? t('policies.empty') : t('loans.needs_farm')}</p>
          </CardContent>
        </Card>
      ) : (
        <ul className="grid gap-4 md:grid-cols-2">
          {listed.map(({ policy, daysLeft }) => (
            <li key={policy.id}>
              <Card className="flex h-full flex-col">
                <CardHeader className="flex flex-row items-start justify-between gap-3 space-y-0">
                  <div className="min-w-0">
                    <CardTitle className="text-lg">{named(policy.coverage_type)}</CardTitle>
                    <CardDescription className="break-words">
                      {policy.provider} · #{policy.policy_number} · {farms.find((farm) => farm.id === policy.farm_id)?.name ?? t('finance.farm')}
                    </CardDescription>
                  </div>
                  <Badge variant={daysLeft < 0 ? 'outline' : daysLeft <= RENEW_DAYS ? 'destructive' : 'default'} className="shrink-0">
                    {daysLeft < 0 ? t('finance.expired') : daysLeft <= RENEW_DAYS ? t('finance.renew_in_d', { daysLeft }) : t('finance.active')}
                  </Badge>
                </CardHeader>
                <CardContent className="flex flex-1 flex-col gap-4">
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
                      <dd className="font-semibold">{t('finance.to', { startdate: longDate(policy.start_date), enddate: longDate(policy.end_date) })}</dd>
                    </div>
                  </dl>
                  <div className="mt-auto flex gap-2">
                    <Button variant="secondary" size="sm" onClick={() => setEditing(policy)} aria-label={t('equipment.edit_2', { name: policy.provider })}>
                      <Pencil /> {t('farms.edit')}
                    </Button>
                    <DeleteButton onDelete={() => remove(policy)} itemName={policy.provider} buttonSize="sm" />
                  </div>
                </CardContent>
              </Card>
            </li>
          ))}
        </ul>
      )}

      {editing && <PolicyDialog policy={editing === 'new' ? null : editing} farms={farms} onClose={() => setEditing(null)} />}
    </div>
  );
};

export default InsuranceList;
