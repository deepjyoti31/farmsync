import { named } from '@/lib/names';
import { t } from 'i18next';
import React, { Suspense, lazy, useState, useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { updateById } from '@/utils/deleteUtils';
import { toast } from '@/hooks/use-toast';
import { calculateArea, calculateCenter } from '@/utils/mapUtils';
import { fromHectares } from '@/lib/yieldAnalytics';
import { outerRings } from '@/lib/fieldShapes';

// Mapbox is large; load it only when someone opens this dialog.
const BoundaryMap = lazy(() => import('@/components/maps/BoundaryMap'));

interface FieldBoundaryDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  field: { id: string; name: string; area: number; area_unit: string; boundaries: unknown } | null;
  /** Where to centre the map when the field has no boundary yet: [longitude, latitude] */
  fallbackCenter?: [number, number] | null;
}

/** Draw or redraw a field's boundary on the satellite map and save it, optionally updating the area. */
const FieldBoundaryDialog = ({ open, onOpenChange, field, fallbackCenter }: FieldBoundaryDialogProps) => {
  const queryClient = useQueryClient();
  const [polygon, setPolygon] = useState<GeoJSON.Polygon | null>(null);
  const [updateArea, setUpdateArea] = useState(true);
  const [saving, setSaving] = useState(false);

  // Saving and Cancel close the dialog without passing through the Dialog's own
  // close handler, so the drawn shape used to survive. Opened next for another
  // field, Save was enabled straight away and wrote the previous field's
  // boundary and area onto it.
  const fieldId = field?.id;
  useEffect(() => {
    setPolygon(null);
    setUpdateArea(true);
  }, [open, fieldId]);

  const existing = field ? outerRings(field.boundaries)[0] : undefined;
  const existingPolygon: GeoJSON.Polygon | null = existing ? { type: 'Polygon', coordinates: [existing] } : null;
  // calculateCenter gives [lat, lng]; the map wants [lng, lat].
  const existingCenter = existingPolygon ? calculateCenter(existingPolygon) : null;
  const center: [number, number] | undefined = existingCenter ? [existingCenter[1], existingCenter[0]] : fallbackCenter ?? undefined;

  const hectares = polygon ? calculateArea(polygon, 'hectares') : 0;
  const inUnit = field && polygon ? fromHectares(hectares, field.area_unit) : null;

  const save = async () => {
    if (!field || !polygon) return;
    setSaving(true);
    const patch: { boundaries: GeoJSON.Polygon; area?: number } = { boundaries: polygon };
    if (updateArea && inUnit !== null) patch.area = Math.round(inUnit * 100) / 100;
    // The generated types describe boundaries as Json; a GeoJSON polygon is valid JSON.
    const problem = await updateById('fields', field.id, patch as never, t('fields.this_field'));
    setSaving(false);
    if (problem) {
      toast({ title: t('fields.could_not_save_the_boundary'), description: problem, variant: 'destructive' });
      return;
    }
    queryClient.invalidateQueries({ queryKey: ['fields'] });
    toast({ title: t('fields.boundary_saved'), description: t('fields.is_on_the_map', { name: field.name }) });
    onOpenChange(false);
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (!o) setPolygon(null);
        onOpenChange(o);
      }}
    >
      <DialogContent className="max-w-3xl">
        <DialogHeader>
          <DialogTitle>{existingPolygon ? t('fields.redraw_boundary') : t('fields.draw_boundary')}: {field?.name}</DialogTitle>
          <DialogDescription>{t('fields.tap_each_corner_of_the_field')}</DialogDescription>
        </DialogHeader>
        {open && field && (
          <Suspense
            fallback={
              <div className="flex h-[360px] items-center justify-center rounded-xl bg-muted" role="status" aria-label={t('fields.loading_map')}>
                <Loader2 className="h-6 w-6 animate-spin text-primary" />
              </div>
            }
          >
            <BoundaryMap
              key={field.id}
              initialCenter={center}
              initialZoom={center ? 16 : undefined}
              existingBoundaries={existingPolygon}
              onBoundariesChange={setPolygon}
            />
          </Suspense>
        )}
        {polygon && field && (
          <label className="flex items-center gap-3 rounded-xl bg-background px-4 py-3 text-sm">
            <Checkbox checked={updateArea} onCheckedChange={(c) => setUpdateArea(c === true)} disabled={inUnit === null} />
            <span>
              {t('fields.set_the_area_to')} <strong className="font-mono">{inUnit !== null ? `${inUnit.toFixed(2)} ${named(field.area_unit)}` : t('units.with.hectares', { n: hectares.toFixed(2) })}</strong>{' '}
              <span className="text-muted-foreground">{t('fields.area_now', { area: field.area, unit: named(field.area_unit) })}</span>
            </span>
          </label>
        )}
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {t('fields.cancel')}
          </Button>
          <Button onClick={save} disabled={!polygon || saving}>
            {saving && <Loader2 className="animate-spin" />}
            {t('fields.save_boundary')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export default FieldBoundaryDialog;
