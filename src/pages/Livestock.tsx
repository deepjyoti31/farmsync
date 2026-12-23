import { named } from '@/lib/names';
import { t } from 'i18next';
import React, { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2, PawPrint, Plus, Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import PageHeader from '@/components/common/PageHeader';
import Segmented from '@/components/common/Segmented';
import ShowMore, { ROWS_PER_PAGE } from '@/components/common/ShowMore';
import FarmSelector from '@/components/farms/FarmSelector';
import NoFarmState from '@/components/farms/NoFarmState';
import { KpiTile } from '@/components/dashboard/SideCards';
import AddLivestockForm from '@/components/livestock/AddLivestockForm';
import LivestockTable from '@/components/livestock/LivestockTable';
import HealthRecordsCard from '@/components/livestock/HealthRecordsCard';
import ProductionCard from '@/components/livestock/ProductionCard';
import { supabase } from '@/integrations/supabase/client';
import { toast } from '@/hooks/use-toast';
import { useHealthRecords } from '@/hooks/useHealthRecords';
import { fetchAllRows } from '@/lib/fetchAllRows';
import { herdSummary, upcomingHealthDue } from '@/lib/livestockRecords';
import { deleteEntity } from '@/utils/deleteUtils';
import { cn } from '@/lib/utils';

type StatusFilter = 'active' | 'gone' | 'all';
const ALL = '__all__';

const Livestock = () => {
  const [farmId, setFarmId] = useState<string | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [type, setType] = useState<string>(ALL);
  const [status, setStatus] = useState<StatusFilter>('active');
  const [query, setQuery] = useState('');
  // Rows drawn in the register.
  const [shown, setShown] = useState(ROWS_PER_PAGE);
  const queryClient = useQueryClient();

  const { data: animals = [], isLoading } = useQuery({
    queryKey: ['livestock', farmId],
    enabled: !!farmId,
    queryFn: async () => {
      return fetchAllRows((from, to) =>
        supabase
          .from('livestock')
          .select('*, livestock_type:livestock_types(*)', { count: 'exact' })
          .eq('farm_id', farmId!)
          .order('id')
          .range(from, to),
      );
    },
  });

  // Shares its cache entry with the health card, so this adds no extra request.
  const { data: healthRecords } = useHealthRecords(farmId);

  const herd = useMemo(() => herdSummary(animals), [animals]);
  // Reminders only matter for animals still on the farm.
  const due = useMemo(() => {
    const live = new Set(animals.filter((a) => !a.status || a.status === 'active').map((a) => a.id));
    return upcomingHealthDue(healthRecords.filter((r) => live.has(r.livestock_id)));
  }, [healthRecords, animals]);
  const late = due.filter((d) => d.daysUntilDue < 0).length;
  const gone = animals.length - herd.active;

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return animals
      .filter((a) => {
        const isActive = !a.status || a.status === 'active';
        if (status === 'active' && !isActive) return false;
        if (status === 'gone' && isActive) return false;
        if (type !== ALL && (a.livestock_type?.name ?? t('livestock.animal')) !== type) return false;
        if (q && !`${a.tag_id ?? ''} ${a.breed ?? ''} ${a.livestock_type?.name ?? ''} ${named(a.livestock_type?.name)} ${a.notes ?? ''}`.toLowerCase().includes(q)) return false;
        return true;
      })
      .sort((a, b) => (a.livestock_type?.name ?? '').localeCompare(b.livestock_type?.name ?? '') || (a.tag_id ?? '').localeCompare(b.tag_id ?? '', undefined, { numeric: true }));
  }, [animals, status, type, query]);

  const remove = async (id: string) => {
    await deleteEntity({ id, entityType: 'livestock', onSuccess: () => queryClient.invalidateQueries({ queryKey: ['livestock'] }) });
  };

  const typeChip = (name: string, count: number | null, value: string) => {
    const on = type === value;
    return (
      <button
        key={value}
        type="button"
        aria-pressed={on}
        onClick={() => setType(value)}
        className={cn(
          'flex h-10 items-center gap-2 rounded-full border px-4 text-sm font-semibold transition-colors',
          on ? 'border-primary bg-primary text-primary-foreground' : 'border-[#C9D1C5] bg-card text-foreground hover:bg-accent dark:border-input',
        )}
      >
        {name}
        {count !== null && <span className={cn('font-mono text-xs font-medium', on ? 'opacity-90' : 'text-muted-foreground')}>{count}</span>}
      </button>
    );
  };

  return (
    <div>
      <PageHeader
        title={t('livestock.livestock')}
        description={t('livestock.your_animals_their_health_and_what')}
        actions={
          <>
            <FarmSelector selectedFarmId={farmId} onFarmChange={setFarmId} />
            <Button disabled={!farmId} onClick={() => setAddOpen(true)}>
              <Plus /> {t('livestock.add_an_animal')}
            </Button>
          </>
        }
      />

      {!farmId ? (
        <NoFarmState />
      ) : isLoading ? (
        <div className="flex justify-center p-12" role="status" aria-label={t('livestock.loading_livestock')}>
          <Loader2 className="h-8 w-8 animate-spin text-primary" />
        </div>
      ) : animals.length === 0 ? (
        <div className="surface flex flex-col items-center gap-3 p-12 text-center">
          <span className="flex h-16 w-16 items-center justify-center rounded-[18px] bg-leaf-tint text-primary">
            <PawPrint className="h-8 w-8" aria-hidden="true" />
          </span>
          <h2 className="text-xl font-bold">{t('livestock.no_animals_yet')}</h2>
          <p className="max-w-sm text-muted-foreground">{t('livestock.add_your_herd_or_flock_to')}</p>
          <Button size="lg" className="mt-2" onClick={() => setAddOpen(true)}>
            <Plus /> {t('livestock.add_the_first_animal')}
          </Button>
        </div>
      ) : (
        <div className="flex flex-col gap-6">
          <div className="grid grid-cols-[repeat(auto-fit,minmax(200px,1fr))] gap-3">
            <KpiTile label={t('livestock.on_the_farm')} value={String(herd.active)} note={gone > 0 ? t('livestock.sold_or_died', { gone }) : t('livestock.animals_note')} />
            <KpiTile
              label={t('livestock.herd')}
              value={String(herd.byType.length)}
              note={herd.byType.slice(0, 3).map((group) => `${group.count} ${named(group.name).toLowerCase()}`).join(' · ') || t('livestock.types_note')}
            />
            <KpiTile
              label={t('livestock.health_checks_due')}
              value={String(due.length)}
              note={late > 0 ? t('common.overdue_count', { n: late }) : due.length > 0 ? t('livestock.in_the_next_two_weeks') : t('livestock.nothing_in_the_next_two_weeks')}
            />
          </div>

          <section aria-labelledby="register-h" className="surface overflow-hidden">
            <div className="flex flex-col gap-3 px-5 pb-3 pt-5 md:px-6">
              <div className="flex flex-wrap items-center gap-2.5">
                <h2 id="register-h" className="me-auto text-xl font-bold">
                  {t('livestock.animal_register')}
                </h2>
                <label className="flex h-10 min-w-[200px] items-center gap-2 rounded-[10px] border border-input bg-card px-2.5 text-muted-foreground focus-within:border-primary">
                  <Search className="h-4 w-4" aria-hidden="true" />
                  <input
                    type="search"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder={t('livestock.tag_breed_or_note')}
                    aria-label={t('livestock.search_animals')}
                    className="min-w-0 flex-1 bg-transparent text-sm text-foreground focus:outline-none"
                  />
                </label>
                <Segmented
                  label={t('livestock.status')}
                  value={status}
                  onChange={setStatus}
                  options={[
                    { value: 'active', label: t('livestock.on_farm') },
                    { value: 'gone', label: t('livestock.sold_or_died_2') },
                    { value: 'all', label: t('livestock.all') },
                  ]}
                />
              </div>
              {herd.byType.length > 1 && (
                <div role="group" aria-label={t('livestock.animal_type')} className="flex flex-wrap gap-2">
                  {typeChip(t('livestock.all_types'), null, ALL)}
                  {herd.byType.map((group) => typeChip(named(group.name), group.count, group.name))}
                </div>
              )}
            </div>
            {visible.length === 0 ? (
              <p className="px-5 pb-8 pt-2 text-center text-muted-foreground md:px-6">{t('livestock.no_animals_match')}</p>
            ) : (
              <LivestockTable livestock={visible.slice(0, shown)} onDelete={remove} />
            )}
            <ShowMore shown={shown} total={visible.length} onShowMore={() => setShown((n) => n + ROWS_PER_PAGE)} className="border-t border-muted px-5 py-2 md:px-6" />
            <p className="border-t border-muted px-5 py-3 text-[13px] text-muted-foreground md:px-6">
              {t('livestock.of_animals', { visible: visible.length, animals: animals.length })}
            </p>
          </section>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <HealthRecordsCard farmId={farmId} animals={animals} />
            <ProductionCard farmId={farmId} animals={animals} />
          </div>
        </div>
      )}

      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <DialogContent className="sm:max-w-[520px]">
          <DialogHeader>
            <DialogTitle>{t('livestock.add_an_animal')}</DialogTitle>
          </DialogHeader>
          {farmId && (
            <AddLivestockForm
              farmId={farmId}
              onSuccess={() => {
                setAddOpen(false);
                queryClient.invalidateQueries({ queryKey: ['livestock'] });
                toast({ title: t('livestock.animal_added') });
              }}
              onCancel={() => setAddOpen(false)}
            />
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default Livestock;
