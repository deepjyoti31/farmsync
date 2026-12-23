import { named } from '@/lib/names';
import { t } from 'i18next';
import React, { useCallback, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { format, parseISO } from 'date-fns';
import { AlertTriangle, CalendarClock, Download, Loader2, Package, Plus, Search } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import PageHeader from '@/components/common/PageHeader';
import Segmented from '@/components/common/Segmented';
import { DeleteButton } from '@/components/common/DeleteButton';
import FarmSelector from '@/components/farms/FarmSelector';
import NoFarmState from '@/components/farms/NoFarmState';
import { KpiTile } from '@/components/dashboard/SideCards';
import AddInventoryForm from '@/components/inventory/AddInventoryForm';
import { usePendingRows } from '@/hooks/useOutbox';
import { supabase } from '@/integrations/supabase/client';
import type { Tables } from '@/integrations/supabase/types';
import type { RowValues } from '@/lib/outbox';
import { inventoryCategories } from '@/lib/referenceData';
import { toast } from '@/hooks/use-toast';
import { formatMoney } from '@/lib/dashboard';
import { downloadCsv, toCsv } from '@/lib/csv';
import { EXPIRY_WARNING_DAYS, stockState, stockValue, type StockState } from '@/lib/inventoryStatus';
import { deleteEntity } from '@/utils/deleteUtils';
import { cn } from '@/lib/utils';

type Show = 'all' | 'attention';
const ALL = 'all';

const qtyText = (q: number, unit: string | null) => `${Number(q).toLocaleString('en-IN')} ${named(unit || 'units')}`;

const StateBadge = ({ state }: { state: StockState }) => (
  <span className="flex flex-wrap gap-1.5">
    {state.out && <Badge variant="destructive">{t('inventory.out_of_stock')}</Badge>}
    {state.low && <Badge variant="warning">{t('inventory.low_stock')}</Badge>}
    {state.expiry === 'expired' && <Badge variant="destructive">{t('inventory.expired')}</Badge>}
    {state.expiry === 'soon' && <Badge variant="warning">{t('inventory.expires_in_d', { daysToExpiry: state.daysToExpiry })}</Badge>}
  </span>
);

type StockItem = Tables<'inventory'> & { category: Pick<Tables<'inventory_categories'>, 'id' | 'name' | 'type'> | null };
const NO_ITEMS: StockItem[] = [];
const byName = (a: StockItem, b: StockItem) => a.name.localeCompare(b.name);

const Inventory = () => {
  const [farmId, setFarmId] = useState<string | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<string>(ALL);
  const [show, setShow] = useState<Show>('all');
  const queryClient = useQueryClient();

  const { data: categories = [] } = useQuery(inventoryCategories);

  const { data: savedItems = NO_ITEMS, isLoading } = useQuery({
    queryKey: ['inventory', farmId],
    enabled: !!farmId,
    queryFn: async () => {
      const { data, error } = await supabase.from('inventory').select('*, category:category_id(id, name, type)').eq('farm_id', farmId!).order('name');
      if (error) throw error;
      return data ?? [];
    },
  });

  const ofThisFarm = useCallback((row: RowValues) => (row.farm_id === farmId ? (row as unknown as StockItem) : null), [farmId]);
  const items = usePendingRows('inventory', savedItems, ofThisFarm, byName);

  const rows = useMemo(() => items.map((i) => ({ ...i, state: stockState(i) })), [items]);
  const attention = rows.filter((r) => r.state.needsAttention).sort((a, b) => Number(b.state.out) - Number(a.state.out) || (a.state.daysToExpiry ?? 9999) - (b.state.daysToExpiry ?? 9999));
  const lowCount = rows.filter((r) => r.state.low || r.state.out).length;
  const expiringCount = rows.filter((r) => r.state.expiry).length;
  const value = stockValue(items);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rows.filter((r) => {
      if (show === 'attention' && !r.state.needsAttention) return false;
      if (category !== ALL && r.category_id !== category) return false;
      if (q && !`${r.name} ${r.storage_location ?? ''} ${r.description ?? ''}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [rows, show, category, query]);

  const remove = async (id: string) => {
    await deleteEntity({ id, entityType: 'inventory', onSuccess: () => queryClient.invalidateQueries({ queryKey: ['inventory'] }) });
  };

  const exportCsv = () => {
    downloadCsv(
      `farmsync-inventory-${format(new Date(), 'yyyy-MM-dd')}.csv`,
      toCsv(
        ['Item', 'Category', 'Quantity', 'Unit', 'Reorder level', 'Location', 'Expiry', 'Purchase price'],
        visible.map((r) => [r.name, r.category?.name ?? '', r.quantity, r.unit ?? '', r.minimum_stock ?? '', r.storage_location ?? '', r.expiry_date ?? '', r.purchase_price ?? '']),
      ),
    );
  };

  return (
    <div>
      <PageHeader
        title={t('inventory.inventory')}
        description={t('inventory.seed_fertiliser_feed_and_other_supplies')}
        actions={
          <>
            <FarmSelector selectedFarmId={farmId} onFarmChange={setFarmId} />
            <Button disabled={!farmId} onClick={() => setAddOpen(true)}>
              <Plus /> {t('inventory.add_an_item')}
            </Button>
          </>
        }
      />

      {!farmId ? (
        <NoFarmState />
      ) : isLoading ? (
        <div className="flex justify-center p-12" role="status" aria-label={t('inventory.loading_inventory')}>
          <Loader2 className="h-8 w-8 animate-spin text-primary" />
        </div>
      ) : items.length === 0 ? (
        <div className="surface flex flex-col items-center gap-3 p-12 text-center">
          <span className="flex h-16 w-16 items-center justify-center rounded-[18px] bg-leaf-tint text-primary">
            <Package className="h-8 w-8" aria-hidden="true" />
          </span>
          <h2 className="text-xl font-bold">{t('inventory.nothing_in_store_yet')}</h2>
          <p className="max-w-sm text-muted-foreground">{t('inventory.add_what_you_keep_in_stock')}</p>
          <Button size="lg" className="mt-2" onClick={() => setAddOpen(true)}>
            <Plus /> {t('inventory.add_the_first_item')}
          </Button>
        </div>
      ) : (
        <div className="flex flex-col gap-6">
          <div className="grid grid-cols-[repeat(auto-fit,minmax(200px,1fr))] gap-3">
            <KpiTile label={t('inventory.items')} value={String(items.length)} note={t('inventory.category_count', { count: new Set(items.map((i) => i.category_id).filter(Boolean)).size })} />
            <KpiTile label={t('inventory.low_or_out')} value={String(lowCount)} note={lowCount > 0 ? t('inventory.at_or_below_reorder_level') : t('inventory.all_above_reorder_level')} />
            <KpiTile label={t('inventory.expiring')} value={String(expiringCount)} note={t('inventory.expired_or_within_days', { expirywarningdays: EXPIRY_WARNING_DAYS })} />
            <KpiTile label={t('inventory.stock_value')} value={value > 0 ? formatMoney(value) : '·'} note={value > 0 ? t('inventory.at_purchase_price') : t('inventory.add_purchase_prices_to_see_this')} />
          </div>

          {attention.length > 0 && (
            <section aria-labelledby="attention-h" className="surface p-5 md:p-6">
              <h2 id="attention-h" className="mb-3 text-xl font-bold">
                {t('inventory.needs_attention')}
              </h2>
              <ul className="grid grid-cols-[repeat(auto-fill,minmax(240px,1fr))] gap-3">
                {attention.slice(0, 6).map((r) => (
                  <li key={r.id} className="flex items-start gap-3 rounded-xl border p-3.5">
                    <span
                      className={cn(
                        'flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px]',
                        r.state.out || r.state.expiry === 'expired' ? 'bg-rust-tint text-rust' : 'bg-warning-tint text-warning',
                      )}
                    >
                      {r.state.expiry ? <CalendarClock className="h-[18px] w-[18px]" aria-hidden="true" /> : <AlertTriangle className="h-[18px] w-[18px]" aria-hidden="true" />}
                    </span>
                    <span className="flex min-w-0 flex-1 flex-col gap-1">
                      <span className="truncate text-[15px] font-semibold">{r.name}</span>
                      <span className="text-[13px] text-muted-foreground">
                        {qtyText(r.quantity, r.unit)}
                        {r.minimum_stock !== null && t('inventory.reorder_at', { minimumstock: r.minimum_stock })}
                        {r.expiry_date && t('inventory.expires', { expirydate: format(parseISO(r.expiry_date), 'd MMM') })}
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section aria-labelledby="stock-h" className="surface overflow-hidden">
            <div className="flex flex-wrap items-center gap-2.5 px-5 pb-3 pt-5 md:px-6">
              <h2 id="stock-h" className="me-auto text-xl font-bold">
                {t('inventory.stock')}
              </h2>
              <label className="flex h-10 min-w-[200px] items-center gap-2 rounded-[10px] border border-input bg-card px-2.5 text-muted-foreground focus-within:border-primary">
                <Search className="h-4 w-4" aria-hidden="true" />
                <input
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={t('inventory.search_items')}
                  aria-label={t('inventory.search_items')}
                  className="min-w-0 flex-1 bg-transparent text-sm text-foreground focus:outline-none"
                />
              </label>
              <Select value={category} onValueChange={setCategory}>
                <SelectTrigger className="h-10 w-[170px] text-sm" aria-label={t('inventory.category')}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL}>{t('inventory.all_categories')}</SelectItem>
                  {categories.map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      {c.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Segmented
                label={t('inventory.show')}
                value={show}
                onChange={setShow}
                options={[
                  { value: 'all', label: t('inventory.all') },
                  { value: 'attention', label: t('inventory.needs_attention_2', { attention: attention.length }) },
                ]}
              />
            </div>
            <Table className="min-w-[720px]">
              <TableHeader>
                <TableRow>
                  <TableHead className="ps-5 md:ps-6">{t('inventory.item')}</TableHead>
                  <TableHead>{t('inventory.category')}</TableHead>
                  <TableHead className="w-[220px]">{t('inventory.stock_level')}</TableHead>
                  <TableHead>{t('inventory.expiry')}</TableHead>
                  <TableHead className="w-12 pe-5 md:pe-6">
                    <span className="sr-only">{t('inventory.actions')}</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {visible.map((r) => (
                  <TableRow key={r.id}>
                    <TableCell className="ps-5 md:ps-6">
                      <span className="flex flex-col gap-1">
                        <span className="font-semibold">{r.name}</span>
                        {r.storage_location && <span className="text-[13px] text-muted-foreground">{r.storage_location}</span>}
                        <StateBadge state={r.state} />
                      </span>
                    </TableCell>
                    <TableCell>{r.category?.name ? <Badge variant="secondary">{named(r.category.name)}</Badge> : <span className="text-muted-foreground">·</span>}</TableCell>
                    <TableCell>
                      <span className="flex flex-col gap-1.5">
                        <span className="flex justify-between gap-2 font-mono text-[13px]">
                          <span>{qtyText(r.quantity, r.unit)}</span>
                          {r.minimum_stock !== null && <span className="text-muted-foreground">{t('inventory.minimum', { n: r.minimum_stock })}</span>}
                        </span>
                        <span
                          role="meter"
                          aria-label={t('inventory.stock_of', { name: r.name })}
                          aria-valuemin={0}
                          aria-valuemax={100}
                          aria-valuenow={Math.round(r.state.fill)}
                          aria-valuetext={r.state.out ? t('inventory.out_of_stock') : r.state.low ? t('inventory.below_reorder_level') : t('inventory.in_stock')}
                          className="relative h-2 rounded bg-muted"
                        >
                          <span
                            className={cn('absolute inset-y-0 start-0 rounded', r.state.out || r.state.low ? 'bg-chart-expense' : 'bg-chart-income')}
                            style={{ width: `${r.state.fill}%` }}
                          />
                          {r.minimum_stock !== null && <span aria-hidden="true" className="absolute inset-y-[-3px] start-1/2 w-0.5 bg-foreground/40" title={t('inventory.reorder_level')} />}
                        </span>
                      </span>
                    </TableCell>
                    <TableCell className={cn('font-mono text-[13px]', r.state.expiry === 'expired' ? 'font-medium text-rust' : r.state.expiry === 'soon' ? 'text-warning' : 'text-muted-foreground')}>
                      {r.expiry_date ? format(parseISO(r.expiry_date), 'd MMM yyyy') : '·'}
                    </TableCell>
                    <TableCell className="pe-5 md:pe-6">
                      <DeleteButton onDelete={() => remove(r.id)} itemName={r.name} buttonSize="icon" buttonVariant="ghost" />
                    </TableCell>
                  </TableRow>
                ))}
                {visible.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={5} className="py-8 text-center text-muted-foreground">
                      {t('inventory.nothing_matches')}
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
            <div className="flex flex-wrap items-center gap-3 border-t border-muted px-5 py-3 text-[13px] text-muted-foreground md:px-6">
              <span>
                {t('inventory.of_items_the_mark_on_each', { visible: visible.length, items: items.length })}
              </span>
              <Button variant="outline" size="sm" className="ms-auto" onClick={exportCsv} disabled={visible.length === 0}>
                <Download /> {t('inventory.export_csv')}
              </Button>
            </div>
          </section>
        </div>
      )}

      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <DialogContent className="sm:max-w-[560px]">
          <DialogHeader>
            <DialogTitle>{t('inventory.add_an_item')}</DialogTitle>
          </DialogHeader>
          {farmId && (
            <AddInventoryForm
              farmId={farmId}
              categories={categories}
              onSuccess={() => {
                setAddOpen(false);
                queryClient.invalidateQueries({ queryKey: ['inventory'] });
                toast({ title: t('inventory.item_added') });
              }}
              onCancel={() => setAddOpen(false)}
            />
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default Inventory;
