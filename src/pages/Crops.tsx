import { named } from '@/lib/names';
import { t } from 'i18next';
import React, { useCallback, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { differenceInCalendarDays, format, parseISO } from 'date-fns';
import { Eye, Loader2, Plus, Sprout } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import PageHeader from '@/components/common/PageHeader';
import Segmented from '@/components/common/Segmented';
import { DeleteButton } from '@/components/common/DeleteButton';
import FarmSelector from '@/components/farms/FarmSelector';
import NoFarmState from '@/components/farms/NoFarmState';
import AddCropForm from '@/components/crops/AddCropForm';
import CropDetailsDialog from '@/components/crops/CropDetailsDialog';
import CropCalendar from '@/components/crops/CropCalendar';
import SeasonTimeline, { type TimelinePlanting } from '@/components/crops/SeasonTimeline';
import { toast } from '@/hooks/use-toast';
import { usePendingRows } from '@/hooks/useOutbox';
import { supabase } from '@/integrations/supabase/client';
import type { Tables } from '@/integrations/supabase/types';
import type { RowValues } from '@/lib/outbox';
import { cropEvents } from '@/lib/cropCalendar';
import { cropProgress, type CropStage } from '@/lib/dashboard';
import { deleteEntity } from '@/utils/deleteUtils';

type View = 'timeline' | 'calendar' | 'list';

const STAGE_BADGE: Record<CropStage, { variant: 'outline' | 'default' | 'warning' | 'info' | 'destructive'; label: string }> = {
  planned: { variant: 'outline', get label() { return t('crops.planned'); } },
  growing: { variant: 'default', get label() { return t('crops.growing'); } },
  ready: { variant: 'warning', get label() { return t('crops.ready'); } },
  harvested: { variant: 'info', get label() { return t('crops.harvested'); } },
};

const EVENT_LABEL = { get planting() { return t('crops.sow'); }, get expected_harvest() { return t('crops.harvest'); }, get harvest() { return t('crops.harvested'); } } as const;

type PlantingRow = Tables<'field_crops'> & { crop: Tables<'crops'> | null };
const NO_PLANTINGS: PlantingRow[] = [];
const bySowing = (a: PlantingRow, b: PlantingRow) => a.planting_date.localeCompare(b.planting_date);

const Crops = () => {
  const [farmId, setFarmId] = useState<string | null>(null);
  const [view, setView] = useState<View>('timeline');
  const [addOpen, setAddOpen] = useState(false);
  const [viewingId, setViewingId] = useState<string | null>(null);
  const queryClient = useQueryClient();

  const { data: fields = [], isLoading: loadingFields } = useQuery({
    queryKey: ['fields', farmId, 'names'],
    enabled: !!farmId,
    queryFn: async () => {
      const { data, error } = await supabase.from('fields').select('id, name, area, area_unit').eq('farm_id', farmId!);
      if (error) throw error;
      return data ?? [];
    },
  });

  const fieldIds = fields.map((f) => f.id);
  const { data: savedPlantings = NO_PLANTINGS, isLoading: loadingCrops } = useQuery({
    queryKey: ['field_crops', farmId, fieldIds.join(',')],
    enabled: !!farmId && fieldIds.length > 0,
    queryFn: async () => {
      const { data, error } = await supabase.from('field_crops').select('*, crop:crops(*)').in('field_id', fieldIds).order('planting_date');
      if (error) throw error;
      return data ?? [];
    },
  });

  const inTheseFields = useCallback((row: RowValues) => (fields.some((f) => f.id === row.field_id) ? (row as unknown as PlantingRow) : null), [fields]);
  const plantings = usePendingRows('field_crops', savedPlantings, inTheseFields, bySowing);

  const fieldById = useMemo(() => new Map(fields.map((f) => [f.id, f])), [fields]);
  const fieldNames = useMemo(() => new Map(fields.map((f) => [f.id, f.name])), [fields]);
  const now = useMemo(() => new Date(), []);

  const timeline: TimelinePlanting[] = plantings.map((p) => {
    const f = fieldById.get(p.field_id);
    return {
      ...p,
      label: [named(p.crop?.name) || p.name || t('crops.crop'), p.crop?.variety].filter(Boolean).join(' · '),
      where: f ? `${f.name} · ${f.area} ${named(f.area_unit)}` : t('crops.field'),
    };
  });

  const stages = plantings.map((p) => cropProgress(p, now).stage);
  const inGround = stages.filter((s) => s === 'growing' || s === 'ready').length;
  const upcoming = cropEvents(plantings, fieldNames)
    .filter((e) => e.kind !== 'harvest')
    .filter((e) => {
      const d = differenceInCalendarDays(parseISO(e.date), now);
      return d >= 0 && d <= 45;
    })
    .slice(0, 6);
  // Compare calendar days: a harvest expected today is at local midnight, which is already before `now`.
  const nextHarvest = cropEvents(plantings, fieldNames).find((e) => e.kind === 'expected_harvest' && differenceInCalendarDays(parseISO(e.date), now) >= 0);

  const remove = async (id: string) => {
    await deleteEntity({
      id,
      entityType: 'crop',
      onSuccess: () => {
        queryClient.invalidateQueries({ queryKey: ['field_crops'] });
        toast({ title: t('crops.planting_deleted') });
      },
    });
  };

  const viewing = plantings.find((p) => p.id === viewingId);
  const loading = loadingFields || loadingCrops;

  return (
    <div>
      <PageHeader
        title={t('crops.crops')}
        description={
          plantings.length > 0
            ? [t('crops.plantings_in_the_ground', { plantings: plantings.length, inGround }), nextHarvest && t('crops.next_harvest_from', { date: format(parseISO(nextHarvest.date), 'd MMM') })].filter(Boolean).join(' · ')
            : t('crops.plan_each_planting_and_follow_it')
        }
        actions={
          <>
            <FarmSelector selectedFarmId={farmId} onFarmChange={setFarmId} />
            <Button disabled={!farmId || fields.length === 0} onClick={() => setAddOpen(true)}>
              <Plus /> {t('crops.plan_a_crop')}
            </Button>
          </>
        }
      />

      {!farmId ? (
        <NoFarmState />
      ) : loading ? (
        <div className="flex justify-center p-12" role="status" aria-label={t('crops.loading_crops')}>
          <Loader2 className="h-8 w-8 animate-spin text-primary" />
        </div>
      ) : plantings.length === 0 ? (
        <div className="surface flex flex-col items-center gap-3 p-12 text-center">
          <span className="flex h-16 w-16 items-center justify-center rounded-[18px] bg-leaf-tint text-primary">
            <Sprout className="h-8 w-8" aria-hidden="true" />
          </span>
          <h2 className="text-xl font-bold">{fields.length === 0 ? t('crops.add_a_field_first') : t('crops.nothing_planned_yet')}</h2>
          <p className="max-w-sm text-muted-foreground">
            {fields.length === 0
              ? t('crops.crops_are_planted_in_fields_add')
              : t('crops.add_a_planting_with_its_sowing')}
          </p>
          {fields.length > 0 && (
            <Button size="lg" className="mt-2" onClick={() => setAddOpen(true)}>
              <Plus /> {t('crops.plan_your_first_crop')}
            </Button>
          )}
        </div>
      ) : (
        <div className="flex flex-col gap-6">
          <Segmented
            label={t('crops.view')}
            value={view}
            onChange={setView}
            className="self-start"
            options={[
              { value: 'timeline', label: t('crops.season_plan') },
              { value: 'calendar', label: t('crops.calendar') },
              { value: 'list', label: t('crops.list') },
            ]}
          />

          {view === 'timeline' && (
            <>
              <SeasonTimeline plantings={timeline} onSelect={setViewingId} />
              <section aria-labelledby="upcoming-h" className="surface p-5 pb-2 md:p-6 md:pb-2">
                <h2 id="upcoming-h" className="mb-1 text-xl font-bold">
                  {t('crops.coming_up')}
                </h2>
                {upcoming.length === 0 ? (
                  <p className="py-4 text-sm text-muted-foreground">{t('crops.no_sowing_or_harvest_in_the')}</p>
                ) : (
                  <ol>
                    {upcoming.map((e) => {
                      const d = parseISO(e.date);
                      return (
                        <li key={`${e.plantingId}-${e.kind}`} className="flex items-center gap-3.5 border-t border-muted py-3 first:border-t-0">
                          <span className="flex w-[52px] shrink-0 flex-col items-center rounded-[10px] bg-background py-1.5">
                            <span className="font-mono text-[11px] uppercase text-muted-foreground">{format(d, 'MMM')}</span>
                            <span className="font-display text-xl font-bold leading-tight">{format(d, 'd')}</span>
                          </span>
                          <span className="flex flex-1 flex-col gap-0.5">
                            <span className="text-[15px] font-semibold">
                              {EVENT_LABEL[e.kind]} {e.cropName.toLowerCase()}
                            </span>
                            <span className="text-[13px] text-muted-foreground">{e.fieldName}</span>
                          </span>
                          <Badge variant={e.kind === 'planting' ? 'default' : 'warning'}>{e.kind === 'planting' ? t('crops.sowing') : t('crops.harvest')}</Badge>
                        </li>
                      );
                    })}
                  </ol>
                )}
              </section>
            </>
          )}

          {view === 'calendar' && <CropCalendar plantings={plantings} fieldNames={fieldNames} onSelectPlanting={setViewingId} />}

          {view === 'list' && (
            <section aria-label={t('crops.all_plantings')} className="surface overflow-hidden">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t('crops.crop')}</TableHead>
                    <TableHead>{t('crops.field')}</TableHead>
                    <TableHead>{t('crops.sown_2')}</TableHead>
                    <TableHead>{t('crops.harvest')}</TableHead>
                    <TableHead>{t('crops.stage')}</TableHead>
                    <TableHead className="text-end">
                      <span className="sr-only">{t('crops.actions')}</span>
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {timeline.map((p) => {
                    const stage = p.status === 'failed' ? { variant: 'destructive' as const, label: t('crops.failed') } : STAGE_BADGE[cropProgress(p, now).stage];
                    return (
                      <TableRow key={p.id}>
                        <TableCell className="font-semibold">{p.label}</TableCell>
                        <TableCell>{fieldNames.get(p.field_id) ?? '·'}</TableCell>
                        <TableCell className="font-mono text-[13px]">{format(parseISO(p.planting_date), 'd MMM yyyy')}</TableCell>
                        <TableCell className="font-mono text-[13px]">
                          {p.actual_harvest_date
                            ? format(parseISO(p.actual_harvest_date), 'd MMM yyyy')
                            : p.expected_harvest_date
                              ? `~${format(parseISO(p.expected_harvest_date), 'd MMM yyyy')}`
                              : '·'}
                        </TableCell>
                        <TableCell>
                          <Badge variant={stage.variant}>{stage.label}</Badge>
                        </TableCell>
                        <TableCell>
                          <div className="flex items-center justify-end gap-1">
                            <Button variant="ghost" size="sm" onClick={() => setViewingId(p.id)} aria-label={t('crops.open_2', { label: p.label })}>
                              <Eye /> {t('crops.open')}
                            </Button>
                            <DeleteButton onDelete={() => remove(p.id)} itemName={p.label} buttonSize="sm" buttonVariant="ghost" />
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </section>
          )}
        </div>
      )}

      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <DialogContent className="sm:max-w-[520px]">
          <DialogHeader>
            <DialogTitle>{t('crops.plan_a_crop')}</DialogTitle>
          </DialogHeader>
          {farmId && (
            <AddCropForm
              farmId={farmId}
              onSuccess={() => {
                setAddOpen(false);
                queryClient.invalidateQueries({ queryKey: ['field_crops'] });
                toast({ title: t('crops.planting_added') });
              }}
              onCancel={() => setAddOpen(false)}
            />
          )}
        </DialogContent>
      </Dialog>

      <CropDetailsDialog cropId={viewingId} planting={viewing && { ...viewing, field: fieldById.get(viewing.field_id) ?? null }} isOpen={!!viewingId} onClose={() => setViewingId(null)} />
    </div>
  );
};

export default Crops;
