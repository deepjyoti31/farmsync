import { named } from '@/lib/names';
import { t } from 'i18next';
import React, { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Info, Loader2, MapPin, MoreHorizontal, Pencil, Plus, Rows3, Ruler, Trash2, TriangleAlert } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { useFarmScope } from '@/hooks/useFarmScope';
import { deleteById } from '@/utils/deleteUtils';
import { toast } from '@/hooks/use-toast';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, VisuallyHidden } from '@/components/ui/dialog';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import PageHeader from '@/components/common/PageHeader';
import AddFarmForm from '@/components/farms/AddFarmForm';
import EditFarmForm from '@/components/farms/EditFarmForm';
import BighaDialog from '@/components/farms/BighaDialog';
import FarmDetailsDialog from '@/components/farms/FarmDetailsDialog';
import AddFieldForm from '@/components/fields/AddFieldForm';
import { fieldShapes } from '@/lib/fieldShapes';
import { needsBighaSize, usesBigha } from '@/lib/bighaChange';
import { toHectares } from '@/lib/yieldAnalytics';
import type { Farm } from '@/types';

type FarmRow = { id: string; name: string; village: string | null; district: string | null; state: string | null; total_area: number | null; area_unit: string | null; boundaries: unknown; gps_latitude: number | null; gps_longitude: number | null };

/** Small outline of the farm with its fields drawn inside, or nothing when nothing has been mapped. */
const FarmOutline = ({ farm, fields }: { farm: FarmRow; fields: { id: string; boundaries: unknown }[] }) => {
  const shapes = useMemo(() => fieldShapes([{ id: '__farm', boundaries: farm.boundaries }, ...fields], 320, 140, 10), [farm.boundaries, fields]);
  if (shapes.length === 0) {
    return (
      <div className="flex h-[140px] items-center justify-center rounded-xl bg-background text-sm text-muted-foreground">
        <MapPin className="me-2 h-4 w-4" aria-hidden="true" /> {t('farms.not_mapped_yet')}
      </div>
    );
  }
  return (
    <svg viewBox="0 0 320 140" role="img" aria-label={t('farms.outline_of', { name: farm.name })} className="block h-[140px] w-full rounded-xl bg-[#EEF1E8] dark:bg-muted">
      {shapes.map((s) =>
        s.id === '__farm' ? (
          <path key={s.id} d={s.d} fill="#FFFFFF" fillOpacity={0.6} stroke="#1F6B3A" strokeWidth={2} strokeDasharray="6 4" />
        ) : (
          <path key={s.id} d={s.d} fill="#2E7D4F" stroke="#FFFFFF" strokeWidth={2} strokeLinejoin="round" />
        ),
      )}
    </svg>
  );
};

const FarmsList = () => {
  const queryClient = useQueryClient();
  const [addOpen, setAddOpen] = useState(false);
  const [editing, setEditing] = useState<Farm | null>(null);
  const [deleting, setDeleting] = useState<FarmRow | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [viewingId, setViewingId] = useState<string | null>(null);
  const [bighaFor, setBighaFor] = useState<FarmRow | null>(null);
  const [addFieldFor, setAddFieldFor] = useState<string | null>(null);

  const scope = useFarmScope();
  // Pending also covers the wait for the workspaces, before the query starts.
  const { data: farms = [], isPending: isLoading } = useQuery({
    queryKey: ['farms', 'list', scope.key],
    enabled: scope.ready,
    queryFn: async () => {
      const { data, error } = await scope.apply(supabase.from('farms').select('*')).order('created_at', { ascending: false });
      if (error) throw error;
      return (data ?? []) as FarmRow[];
    },
  });

  const farmIds = farms.map((f) => f.id);
  const { data: fields = [] } = useQuery({
    queryKey: ['fields', 'all-farms', farmIds.join(',')],
    enabled: farmIds.length > 0,
    queryFn: async () => {
      const { data, error } = await supabase.from('fields').select('id, farm_id, name, area, area_unit, boundaries').in('farm_id', farmIds);
      if (error) throw error;
      return data ?? [];
    },
  });

  const byFarm = useMemo(() => {
    const m = new Map<string, typeof fields>();
    for (const f of fields) m.set(f.farm_id, [...(m.get(f.farm_id) ?? []), f]);
    return m;
  }, [fields]);

  const removeFarm = async () => {
    if (!deleting) return;
    setIsDeleting(true);
    const problem = await deleteById('farms', deleting.id, deleting.name);
    setIsDeleting(false);
    if (problem) {
      toast({ title: t('farms.could_not_delete_the_farm'), description: problem, variant: 'destructive' });
    } else {
      queryClient.invalidateQueries({ queryKey: ['farms'] });
      toast({ title: t('common.deleted_name', { name: deleting.name }) });
    }
    setDeleting(null);
  };

  return (
    <div>
      <PageHeader
        title={t('farms.farms')}
        description={farms.length > 0 ? t('farms.in_this_workspace', { count: farms.length }) : t('farms.add_each_farm_you_manage_with')}
        actions={
          <Button onClick={() => setAddOpen(true)}>
            <Plus /> {t('farms.add_a_farm')}
          </Button>
        }
      />

      {isLoading ? (
        <div className="flex justify-center p-12" role="status" aria-label={t('farms.loading_farms_2')}>
          <Loader2 className="h-8 w-8 animate-spin text-primary" />
        </div>
      ) : farms.length === 0 ? (
        <div className="surface flex flex-col items-center gap-3 p-12 text-center">
          <span className="flex h-16 w-16 items-center justify-center rounded-[18px] bg-leaf-tint text-primary">
            <MapPin className="h-8 w-8" aria-hidden="true" />
          </span>
          <h2 className="text-xl font-bold">{t('farms.no_farms_yet')}</h2>
          <p className="max-w-sm text-muted-foreground">{t('farms.add_your_farm_with_its_village')}</p>
          <Button size="lg" className="mt-2" onClick={() => setAddOpen(true)}>
            <Plus /> {t('farms.add_your_first_farm_2')}
          </Button>
        </div>
      ) : (
        <ul className="grid grid-cols-[repeat(auto-fill,minmax(300px,1fr))] gap-4">
          {farms.map((farm) => {
            const farmFields = byFarm.get(farm.id) ?? [];
            const fieldHa = farmFields.reduce((s, f) => s + (toHectares(Number(f.area) || 0, f.area_unit) ?? 0), 0);
            const located = farm.gps_latitude != null && farm.gps_longitude != null;
            const place = [farm.village, farm.district, farm.state].filter(Boolean).join(', ');
            return (
              <li key={farm.id} className="surface flex flex-col gap-3.5 p-4">
                <FarmOutline farm={farm} fields={farmFields} />
                <div className="flex items-start gap-2">
                  <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <button type="button" onClick={() => setViewingId(farm.id)} className="truncate text-start text-lg font-bold hover:underline">
                      {farm.name}
                    </button>
                    <span className="truncate text-[13px] text-muted-foreground">{place || t('farms.no_village_or_district_set')}</span>
                  </div>
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button variant="ghost" size="icon" aria-label={t('farms.more_for', { name: farm.name })}>
                        <MoreHorizontal />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem onClick={() => setViewingId(farm.id)}>
                        <Info className="h-4 w-4" /> {t('farms.details')}
                      </DropdownMenuItem>
                      <DropdownMenuItem onClick={() => setEditing(farm as unknown as Farm)}>
                        <Pencil className="h-4 w-4" /> {t('farms.edit_farm_2')}
                      </DropdownMenuItem>
                      {usesBigha(farm, farmFields) && (
                        <DropdownMenuItem onClick={() => setBighaFor(farm)}>
                          <Ruler className="h-4 w-4" /> {t('bigha.menu')}
                        </DropdownMenuItem>
                      )}
                      <DropdownMenuSeparator />
                      <DropdownMenuItem onClick={() => setDeleting(farm)} className="text-destructive focus:text-destructive">
                        <Trash2 className="h-4 w-4" /> {t('farms.delete_farm')}
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
                <dl className="grid grid-cols-2 gap-2">
                  <div className="rounded-xl bg-background p-3">
                    <dt className="text-xs text-muted-foreground">{t('farms.total_area_2')}</dt>
                    <dd className="mt-0.5 font-mono text-[15px] font-medium">{farm.total_area ? `${farm.total_area} ${named(farm.area_unit || 'acres')}` : '·'}</dd>
                  </div>
                  <div className="rounded-xl bg-background p-3">
                    <dt className="text-xs text-muted-foreground">{t('farms.fields')}</dt>
                    <dd className="mt-0.5 font-mono text-[15px] font-medium">
                      {farmFields.length}
                      {fieldHa > 0 && <span className="text-muted-foreground"> · {t('units.with.hectares', { n: Math.round(fieldHa * 10) / 10 })}</span>}
                    </dd>
                  </div>
                </dl>
                {!located && (
                  <p className="flex items-start gap-2 rounded-[10px] bg-warning-tint px-3 py-2.5 text-[13px] text-[#5C3A00] dark:text-warning">
                    <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                    {t('farms.no_location_yet_edit_the_farm')}
                  </p>
                )}
                {needsBighaSize(farm, farmFields) && (
                  <div className="flex flex-col items-start gap-1 rounded-[10px] bg-warning-tint px-3 py-2.5 text-[13px] text-[#5C3A00] dark:text-warning">
                    <p>{t('bigha.notice')}</p>
                    <Button variant="link" className="h-auto whitespace-normal p-0 text-start text-[13px] font-bold text-inherit underline" onClick={() => setBighaFor(farm)}>
                      {t('bigha.choose')}
                    </Button>
                  </div>
                )}
                <div className="mt-auto flex gap-2">
                  <Button variant="outline" className="flex-1" onClick={() => setAddFieldFor(farm.id)}>
                    <Rows3 /> {t('farms.add_a_field')}
                  </Button>
                  <Button variant="secondary" className="flex-1" onClick={() => setEditing(farm as unknown as Farm)}>
                    <Pencil /> {t('farms.edit')}
                  </Button>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <DialogContent className="max-w-4xl p-0">
          <DialogHeader>
            <VisuallyHidden>
              <DialogTitle>{t('farms.add_a_farm')}</DialogTitle>
            </VisuallyHidden>
            <VisuallyHidden>
              <DialogDescription>{t('farms.add_a_new_farm_to_this')}</DialogDescription>
            </VisuallyHidden>
          </DialogHeader>
          <AddFarmForm
            onClose={() => setAddOpen(false)}
            onSuccess={() => {
              setAddOpen(false);
              queryClient.invalidateQueries({ queryKey: ['farms'] });
              toast({ title: t('farms.farm_added') });
            }}
          />
        </DialogContent>
      </Dialog>

      <Dialog open={!!editing} onOpenChange={(o) => !o && setEditing(null)}>
        <DialogContent className="max-w-4xl p-0">
          <DialogHeader>
            <VisuallyHidden>
              <DialogTitle>{t('farms.edit_farm_2')}</DialogTitle>
            </VisuallyHidden>
            <VisuallyHidden>
              <DialogDescription>{t('farms.change_this_farms_details_and_boundary')}</DialogDescription>
            </VisuallyHidden>
          </DialogHeader>
          {editing && (
            <EditFarmForm
              farm={editing}
              onClose={() => setEditing(null)}
              onSuccess={() => {
                setEditing(null);
                queryClient.invalidateQueries({ queryKey: ['farms'] });
                toast({ title: t('farms.farm_updated') });
              }}
            />
          )}
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!deleting} onOpenChange={(o) => !o && setDeleting(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('farms.delete', { name: deleting?.name })}</AlertDialogTitle>
            <AlertDialogDescription>{t('farms.its_fields_crops_animals_tasks_and')}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isDeleting}>{t('farms.keep_it')}</AlertDialogCancel>
            <AlertDialogAction onClick={removeFarm} disabled={isDeleting} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
              {isDeleting && <Loader2 className="animate-spin" />}
              {t('farms.delete_farm')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {bighaFor && <BighaDialog farm={bighaFor} fields={byFarm.get(bighaFor.id) ?? []} onClose={() => setBighaFor(null)} />}

      <FarmDetailsDialog farmId={viewingId} isOpen={!!viewingId} onClose={() => setViewingId(null)} />

      <Dialog open={!!addFieldFor} onOpenChange={(o) => !o && setAddFieldFor(null)}>
        <DialogContent className="max-w-md p-0">
          <DialogHeader className="p-6 pb-2">
            <DialogTitle>{t('farms.add_a_field')}</DialogTitle>
            <DialogDescription>{t('farms.you_can_draw_its_boundary_afterwards')}</DialogDescription>
          </DialogHeader>
          {addFieldFor && (
            <AddFieldForm
              farmId={addFieldFor}
              onSuccess={() => {
                const id = addFieldFor;
                setAddFieldFor(null);
                queryClient.invalidateQueries({ queryKey: ['fields'] });
                queryClient.invalidateQueries({ queryKey: ['farm-fields', id] });
                toast({ title: t('farms.field_added') });
              }}
              onClose={() => setAddFieldFor(null)}
            />
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default FarmsList;
