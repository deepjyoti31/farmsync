import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { format, parseISO } from 'date-fns';
import { useTranslation } from 'react-i18next';
import { Loader2, Sprout } from 'lucide-react';
import Segmented from '@/components/common/Segmented';
import { Button } from '@/components/ui/button';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { cropNameOf, usePlantings } from '@/hooks/usePlantings';
import { supabase } from '@/integrations/supabase/client';
import { cropProfit, unlinkedMoney, type ProfitGroup } from '@/lib/cropProfit';
import { formatMoney } from '@/lib/dashboard';
import { fetchAllRows } from '@/lib/fetchAllRows';
import type { TransactionLike } from '@/lib/financeSummary';
import { cn } from '@/lib/utils';

type MoneyRow = Pick<TransactionLike, 'amount' | 'type' | 'category'> & { field_crop_id: string | null };

/** What each planting, crop or field cost and earned. */
const CropProfitCard = ({ farmId, transactions }: { farmId: string; transactions: MoneyRow[] }) => {
  const { t } = useTranslation();
  const [group, setGroup] = useState<ProfitGroup>('planting');
  const { plantings, isLoading } = usePlantings(farmId);

  const { data: harvests, isLoading: loadingHarvests } = useQuery({
    queryKey: ['analytics_yield', farmId, 'quantities'],
    queryFn: () =>
      fetchAllRows((from, to) =>
        supabase
          .from('harvests')
          .select('field_crop_id, quantity, unit, revenue, field_crops!inner(fields!inner(farm_id))', { count: 'exact' })
          .eq('field_crops.fields.farm_id', farmId)
          .order('id')
          .range(from, to),
      ),
  });

  const lines = useMemo(
    () =>
      cropProfit(
        plantings.map((p) => ({
          id: p.id,
          crop: cropNameOf(p, t('profit.crop')),
          field: p.fields?.name ?? '',
          plantingDate: p.planting_date,
          area: Number(p.fields?.area ?? 0),
          areaUnit: p.fields?.area_unit ?? '',
        })),
        transactions,
        harvests ?? [],
        group,
      ),
    [plantings, transactions, harvests, group, t],
  );
  const shared = useMemo(() => unlinkedMoney(transactions), [transactions]);

  if (isLoading || loadingHarvests) {
    return (
      <div className="flex justify-center p-12" role="status" aria-label={t('common.loading')}>
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }

  if (lines.length === 0) {
    return (
      <div className="surface flex flex-col items-center gap-3 p-12 text-center">
        <span className="flex h-16 w-16 items-center justify-center rounded-[18px] bg-leaf-tint text-primary">
          <Sprout className="h-8 w-8" aria-hidden="true" />
        </span>
        <h2 className="text-xl font-bold">{t('profit.empty_title')}</h2>
        <p className="max-w-md text-muted-foreground">{t('profit.empty_body')}</p>
        <Button className="mt-2" asChild>
          <Link to="/dashboard/finances">{t('profit.empty_action')}</Link>
        </Button>
      </div>
    );
  }

  const best = Math.max(...lines.map((l) => Math.abs(l.profit)), 1);
  const money = (n: number | null) => (n === null ? '·' : formatMoney(n));

  return (
    <section aria-labelledby="profit-h" className="surface overflow-hidden">
      <div className="flex flex-wrap items-center gap-3 px-5 pb-3 pt-5 md:px-6">
        <div className="me-auto flex flex-col gap-1">
          <h2 id="profit-h" className="text-xl font-bold">{t('profit.title')}</h2>
          <p className="text-sm text-muted-foreground">{t('profit.description')}</p>
        </div>
        <Segmented
          label={t('profit.group_by')}
          value={group}
          onChange={setGroup}
          options={(['planting', 'crop', 'field'] as const).map((value) => ({ value, label: t(`profit.by_${value}`) }))}
        />
      </div>
      <Table className="min-w-[760px]">
        <TableHeader>
          <TableRow>
            <TableHead className="ps-5 md:ps-6">{t(`profit.by_${group}`)}</TableHead>
            <TableHead className="text-end">{t('profit.income')}</TableHead>
            <TableHead className="text-end">{t('profit.cost')}</TableHead>
            <TableHead className="text-end">{t('profit.profit')}</TableHead>
            <TableHead className="text-end">{t('profit.cost_per_hectare')}</TableHead>
            <TableHead className="text-end">{t('profit.harvested')}</TableHead>
            <TableHead className="pe-5 text-end md:pe-6">{t('profit.break_even')}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {lines.map((l) => (
            <TableRow key={l.key}>
              <TableCell className="ps-5 md:ps-6">
                <span className="flex flex-col gap-0.5">
                  <span className="font-semibold">{group === 'field' ? l.field : l.crop}</span>
                  <span className="text-[13px] text-muted-foreground">
                    {group === 'planting' ? `${l.field} · ${format(parseISO(l.plantingDate), 'MMM yyyy')}` : group === 'field' ? l.crop : l.field}
                  </span>
                </span>
              </TableCell>
              <TableCell className="text-end font-mono">{money(l.income)}</TableCell>
              <TableCell className="text-end font-mono">{money(l.cost)}</TableCell>
              <TableCell className="text-end">
                <span className={cn('font-mono font-semibold', l.profit < 0 ? 'text-rust' : 'text-[#1A5C33] dark:text-leaf')}>{money(l.profit)}</span>
                <span aria-hidden="true" className="mt-1 flex h-1.5 justify-end rounded-full bg-muted">
                  <span className={cn('h-full rounded-full', l.profit < 0 ? 'bg-rust' : 'bg-leaf')} style={{ width: `${(Math.abs(l.profit) / best) * 100}%` }} />
                </span>
              </TableCell>
              <TableCell className="text-end font-mono">{money(l.costPerHectare)}</TableCell>
              <TableCell className="text-end font-mono">{l.harvested === null ? '·' : t('profit.quintals', { count: Math.round(l.harvested * 10) / 10 })}</TableCell>
              <TableCell className="pe-5 text-end font-mono md:pe-6">{l.breakEvenPrice === null ? '·' : t('profit.per_quintal', { price: formatMoney(l.breakEvenPrice) })}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <div className="flex flex-col gap-1 border-t border-muted px-5 py-3 text-[13px] text-muted-foreground md:px-6">
        <p>{t('profit.break_even_note')}</p>
        {(shared.cost > 0 || shared.income > 0) && (
          <p>
            {t('profit.shared', { cost: formatMoney(shared.cost), income: formatMoney(shared.income) })}{' '}
            <Link to="/dashboard/finances" className="font-semibold text-primary hover:underline">{t('profit.link_more')}</Link>
          </p>
        )}
      </div>
    </section>
  );
};

export default CropProfitCard;
