import React, { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { t } from 'i18next';
import { Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { toast } from '@/hooks/use-toast';
import { bighaUnit, usualBighaIn } from '@/lib/bigha';
import { bighaChange } from '@/lib/bighaChange';
import { errorMessage } from '@/lib/errorMessage';
import { bighaOptions } from '@/lib/fieldOptions';
import { updateByIdOrThrow } from '@/utils/deleteUtils';

type FarmLike = Parameters<typeof bighaChange>[0] & { state: string | null };
type FieldLike = Parameters<typeof bighaChange>[1][number];

const OTHER = 'other';
/** Sizes outside this are a slip of the finger. In square metres. */
const SMALLEST = 100;
const LARGEST = 20_000;

/** Choose how large a bigha is on this farm, and see what that means for its records before saving. */
const BighaDialog = ({ farm, fields, onClose }: { farm: FarmLike; fields: FieldLike[]; onClose: () => void }) => {
  const queryClient = useQueryClient();
  const options = bighaOptions(farm.state);
  const inUse = [farm.area_unit, ...fields.map((f) => f.area_unit)].find((unit) => unit && /_\d/.test(unit));
  const [choice, setChoice] = useState<string>(() => {
    const start = inUse ?? usualBighaIn(farm.state) ?? '';
    return start && !options.some((o) => o.value === start) ? OTHER : start;
  });
  const [size, setSize] = useState(() => (choice === OTHER ? inUse!.split('_')[1] : ''));
  const [saving, setSaving] = useState(false);

  const typed = Number(size);
  const unit = choice === OTHER ? (typed >= SMALLEST && typed <= LARGEST ? bighaUnit(typed) : null) : choice || null;
  const changes = unit ? bighaChange(farm, fields, unit) : [];
  const hectares = (n: number) => t('units.with.hectares', { n: n.toLocaleString('en-IN', { maximumFractionDigits: 2 }) });

  const save = async () => {
    setSaving(true);
    try {
      // One by one: whatever is saved before a failure is right, and the rest still asks for a size.
      for (const change of changes) await updateByIdOrThrow(change.table, change.id, change.values, change.name);
      toast({ title: t('bigha.saved') });
      onClose();
    } catch (error) {
      toast({ title: t('bigha.failed'), description: errorMessage(error), variant: 'destructive' });
    } finally {
      setSaving(false);
      void queryClient.invalidateQueries();
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('bigha.title', { farm: farm.name })}</DialogTitle>
          <DialogDescription>{t('bigha.description')}</DialogDescription>
        </DialogHeader>

        <RadioGroup value={choice} onValueChange={setChoice} aria-label={t('bigha.choose')} className="gap-1">
          {[...options, { value: OTHER, label: t('bigha.other') }].map((option) => (
            <Label key={option.value} className="flex min-h-11 cursor-pointer items-center gap-3 rounded-[10px] px-3 py-2 text-[15px] font-normal leading-snug hover:bg-accent has-[[data-state=checked]]:bg-accent">
              <RadioGroupItem value={option.value} className="shrink-0" />
              {option.label}
            </Label>
          ))}
        </RadioGroup>
        {choice === OTHER && (
          <div className="space-y-2 ps-3">
            <Label htmlFor="bigha-size">{t('bigha.size')}</Label>
            <Input id="bigha-size" type="number" inputMode="numeric" min={SMALLEST} max={LARGEST} value={size} onChange={(e) => setSize(e.target.value)} />
          </div>
        )}

        {changes.length > 0 && (
          <div className="rounded-xl bg-background p-3 text-sm">
            <p className="mb-2 font-semibold">{t('bigha.effect')}</p>
            <ul className="max-h-40 space-y-1 overflow-y-auto">
              {changes.map((change) => (
                <li key={`${change.table}-${change.id}`} className="flex justify-between gap-3">
                  <span className="min-w-0 truncate">{change.name}</span>
                  <span className="shrink-0 font-mono text-[13px]">
                    {t('bigha.from_to', { before: hectares(change.before), after: hectares(change.after) })}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}

        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={onClose} disabled={saving}>{t('common.cancel')}</Button>
          <Button onClick={save} disabled={saving || changes.length === 0}>
            {saving && <Loader2 className="animate-spin" />}
            {t('bigha.save')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export default BighaDialog;
