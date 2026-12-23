import { named } from '@/lib/names';
import { t } from 'i18next';
import React, { useCallback, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { format, parseISO, subDays } from 'date-fns';
import { BarChart3, Loader2, Plus } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { AXIS_PROPS, CHART, GRID_PROPS, TOOLTIP_PROPS } from '@/lib/chartPalette';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { toast } from '@/hooks/use-toast';
import NotSentYet from '@/components/common/NotSentYet';
import { usePendingRows, useWaitingIds } from '@/hooks/useOutbox';
import { supabase } from '@/integrations/supabase/client';
import type { Tables } from '@/integrations/supabase/types';
import { newRowId, saveRow, type RowValues } from '@/lib/outbox';
import { newestFirst } from '@/lib/pendingRows';
import { toastSaved } from '@/lib/saveToast';
import { fetchAllRows } from '@/lib/fetchAllRows';
import { PRODUCTION_TYPES, animalLabel, dailyProduction, productionTotal } from '@/lib/livestockRecords';
import type { Animal } from './HealthRecordsCard';

const WHOLE_FARM = 'whole_farm';
type ProductionEntry = Tables<'livestock_production'>;
const NO_ENTRIES: ProductionEntry[] = [];
const byDate = newestFirst('production_date');

interface ProductionCardProps {
  farmId: string;
  animals: Animal[];
}

const emptyForm = () => ({
  livestock_id: WHOLE_FARM,
  production_type: 'milk',
  production_date: format(new Date(), 'yyyy-MM-dd'),
  quantity: '',
  unit: PRODUCTION_TYPES.milk,
  notes: '',
});

const ProductionCard: React.FC<ProductionCardProps> = ({ farmId, animals }) => {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState(emptyForm);
  const [chartType, setChartType] = useState<string | null>(null);

  const { data: savedEntries = NO_ENTRIES, isLoading } = useQuery({
    queryKey: ['livestock_production', farmId],
    queryFn: async () => {
      const since = format(subDays(new Date(), 90), 'yyyy-MM-dd');
      // All of them: a dairy that logs every cow passes 1,000 entries in weeks.
      return fetchAllRows((from, to) =>
        supabase
          .from('livestock_production')
          .select('*', { count: 'exact' })
          .eq('farm_id', farmId)
          .gte('production_date', since)
          .order('production_date', { ascending: false })
          .order('id')
          .range(from, to),
      );
    },
  });

  const ofThisFarm = useCallback((row: RowValues) => (row.farm_id === farmId ? (row as unknown as ProductionEntry) : null), [farmId]);
  const entries = usePendingRows('livestock_production', savedEntries, ofThisFarm, byDate);
  const waiting = useWaitingIds('livestock_production');

  const types = useMemo(() => Array.from(new Set(entries.map((e) => e.production_type))).sort(), [entries]);
  const activeType = chartType && types.includes(chartType) ? chartType : types[0];
  const unit = named(entries.find((e) => e.production_type === activeType)?.unit);
  const series = useMemo(() => (activeType ? dailyProduction(entries, activeType, 30) : []), [entries, activeType]);
  const animalsById = useMemo(() => new Map(animals.map((a) => [a.id, a])), [animals]);

  const set = (key: keyof ReturnType<typeof emptyForm>) => (value: string) => setForm((f) => ({ ...f, [key]: value }));
  const setType = (type: string) => setForm((f) => ({ ...f, production_type: type, unit: PRODUCTION_TYPES[type] ?? f.unit }));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const quantity = Number(form.quantity);
    if (!Number.isFinite(quantity) || quantity <= 0) {
      toast({ title: t('livestock.enter_a_quantity_greater_than_zero'), variant: 'destructive' });
      return;
    }
    setSaving(true);
    const unitName = form.unit.trim() || 'units';
    const result = await saveRow({
      table: 'livestock_production',
      op: 'insert',
      rowId: newRowId(),
      label: `${named(form.production_type)}: ${quantity} ${named(unitName)}`,
      values: {
        farm_id: farmId,
        livestock_id: form.livestock_id === WHOLE_FARM ? null : form.livestock_id,
        production_type: form.production_type,
        production_date: form.production_date,
        quantity,
        unit: unitName,
        notes: form.notes.trim() || null,
      },
    });
    setSaving(false);
    if (result.status === 'failed') {
      toast({ title: t('livestock.could_not_save_entry'), description: result.message, variant: 'destructive' });
      return;
    }
    queryClient.invalidateQueries({ queryKey: ['livestock_production', farmId] });
    setChartType(form.production_type);
    toastSaved(result, t('livestock.production_logged'));
    setOpen(false);
  };

  return (
    <Card>
      <CardHeader className="flex flex-row items-start justify-between gap-4 space-y-0">
        <div>
          <CardTitle>{t('livestock.production')}</CardTitle>
          <CardDescription>{t('livestock.milk_eggs_wool_and_weight_over')}</CardDescription>
        </div>
        <Button size="sm" className="gap-2" onClick={() => { setForm(emptyForm()); setOpen(true); }}>
          <Plus className="h-4 w-4" /> {t('livestock.log_production')}
        </Button>
      </CardHeader>
      <CardContent className="space-y-4">
        {isLoading ? (
          <div className="flex justify-center p-6"><Loader2 className="h-6 w-6 animate-spin" /></div>
        ) : !activeType ? (
          <div className="flex flex-col items-center gap-2 py-6 text-center text-sm text-muted-foreground">
            <BarChart3 className="h-8 w-8 opacity-50" />
            <p>{t('livestock.no_production_logged_in_the_last')}</p>
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Select value={activeType} onValueChange={setChartType}>
                <SelectTrigger className="w-[140px] capitalize" aria-label={t('livestock.production_type')}><SelectValue /></SelectTrigger>
                <SelectContent>
                  {types.map((type) => <SelectItem key={type} value={type}>{named(type)}</SelectItem>)}
                </SelectContent>
              </Select>
              <div className="flex gap-4 text-sm">
                <span>{t('livestock.7_days')} <strong>{productionTotal(entries, activeType, 7).toLocaleString()} {unit}</strong></span>
                <span>{t('livestock.30_days')} <strong>{productionTotal(entries, activeType, 30).toLocaleString()} {unit}</strong></span>
              </div>
            </div>
            <div className="h-48">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={series}>
                  <CartesianGrid {...GRID_PROPS} />
                  <XAxis {...AXIS_PROPS} dataKey="label" interval={6} />
                  <YAxis {...AXIS_PROPS} width={40} />
                  <Tooltip {...TOOLTIP_PROPS} formatter={(v) => [`${v} ${unit}`, named(activeType)]} />
                  <Bar dataKey="quantity" fill={CHART.single} radius={[3, 3, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
            <ul className="max-h-40 divide-y overflow-y-auto text-sm">
              {entries.slice(0, 20).map((e) => (
                <li key={e.id} className="flex justify-between gap-2 py-1.5">
                  <span>
                    <span>{named(e.production_type)}</span>
                    <span className="text-muted-foreground"> · {animalLabel(e.livestock_id ? animalsById.get(e.livestock_id) : null)}</span>
                    {waiting.has(e.id) && <span className="ms-2 text-xs"><NotSentYet /></span>}
                  </span>
                  <span className="whitespace-nowrap">
                    {Number(e.quantity).toLocaleString()} {named(e.unit)}
                    <span className="text-muted-foreground"> · {format(parseISO(e.production_date), 'dd MMM')}</span>
                  </span>
                </li>
              ))}
            </ul>
          </>
        )}
      </CardContent>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-[450px]">
          <DialogHeader>
            <DialogTitle>{t('livestock.log_production')}</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="grid grid-cols-2 gap-4">
              <div className="col-span-2 space-y-2">
                <Label>{t('livestock.from')}</Label>
                <Select value={form.livestock_id} onValueChange={set('livestock_id')}>
                  <SelectTrigger aria-label={t('livestock.animal')}><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value={WHOLE_FARM}>{t('livestock.whole_herd_flock')}</SelectItem>
                    {animals.map((a) => <SelectItem key={a.id} value={a.id}>{animalLabel(a)}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>{t('livestock.product')}</Label>
                <Select value={form.production_type} onValueChange={setType}>
                  <SelectTrigger aria-label={t('livestock.product')}><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {Object.keys(PRODUCTION_TYPES).map((type) => <SelectItem key={type} value={type}>{named(type)}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label htmlFor="prod-date">{t('livestock.date')}</Label>
                <Input id="prod-date" type="date" required value={form.production_date} onChange={(e) => set('production_date')(e.target.value)} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="prod-qty">{t('livestock.quantity')}</Label>
                <Input id="prod-qty" type="number" min="0" step="any" inputMode="decimal" required value={form.quantity} onChange={(e) => set('quantity')(e.target.value)} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="prod-unit">{t('livestock.unit')}</Label>
                <Input id="prod-unit" value={form.unit} onChange={(e) => set('unit')(e.target.value)} />
              </div>
              <div className="col-span-2 space-y-2">
                <Label htmlFor="prod-notes">{t('livestock.notes')}</Label>
                <Input id="prod-notes" value={form.notes} onChange={(e) => set('notes')(e.target.value)} />
              </div>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setOpen(false)}>{t('livestock.cancel')}</Button>
              <Button type="submit" disabled={saving}>
                {saving && <Loader2 className="me-2 h-4 w-4 animate-spin" />}
                {t('livestock.save')}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </Card>
  );
};

export default ProductionCard;
