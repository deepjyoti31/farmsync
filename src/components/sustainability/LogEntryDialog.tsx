import { named } from '@/lib/names';
import { t } from 'i18next';
import React, { useEffect, useState } from 'react';
import { format } from 'date-fns';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { toast } from '@/hooks/use-toast';
import { supabase } from '@/integrations/supabase/client';
import { newRowId, saveRow } from '@/lib/outbox';
import { toastSaved } from '@/lib/saveToast';

export type LogKind = 'input' | 'water';

const INPUT_TYPES = ['fertilizer', 'pesticide', 'herbicide', 'fungicide', 'other'] as const;
const WATER_SOURCES = ['well', 'canal', 'rainwater', 'municipal', 'other'] as const;

interface LogEntryDialogProps {
  kind: LogKind;
  farmId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const today = () => format(new Date(), 'yyyy-MM-dd');

const emptyForm = () => ({
  field_id: '',
  date: today(),
  type: 'fertilizer' as string,
  product_name: '',
  quantity: '',
  unit: 'kg',
  method: '',
  notes: '',
  source: 'well' as string,
});

/** Record an input applied to a field, or water used on one. These rows feed the audit report and compliance checks. */
const LogEntryDialog: React.FC<LogEntryDialogProps> = ({ kind, farmId, open, onOpenChange }) => {
  const queryClient = useQueryClient();
  const [form, setForm] = useState(emptyForm);
  const [saving, setSaving] = useState(false);

  const { data: fields = [] } = useQuery({
    // Loaded with the page rather than the dialog, so it is there without a signal too.
    queryKey: ['fields', farmId, 'names-only'],
    queryFn: async () => {
      const { data, error } = await supabase.from('fields').select('id, name').eq('farm_id', farmId).order('name');
      if (error) throw error;
      return data ?? [];
    },
  });

  useEffect(() => {
    if (!open) return;
    setForm({ ...emptyForm(), unit: kind === 'water' ? 'litres' : 'kg' });
  }, [open, kind]);

  useEffect(() => {
    if (open && !form.field_id && fields.length > 0) setForm((f) => ({ ...f, field_id: fields[0].id }));
  }, [open, fields, form.field_id]);

  const set = (key: keyof ReturnType<typeof emptyForm>) => (value: string) => setForm((f) => ({ ...f, [key]: value }));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const quantity = Number(form.quantity);
    if (!form.field_id) {
      toast({ title: t('sustainability.choose_a_field'), variant: 'destructive' });
      return;
    }
    if (!Number.isFinite(quantity) || quantity <= 0) {
      toast({ title: t('sustainability.enter_an_amount_greater_than_zero'), variant: 'destructive' });
      return;
    }
    if (kind === 'input' && !form.product_name.trim()) {
      toast({ title: t('sustainability.enter_the_product_name'), variant: 'destructive' });
      return;
    }
    const unit = form.unit.trim() || (kind === 'water' ? 'litres' : 'kg');

    setSaving(true);
    const view = { fields: { name: fields.find((f) => f.id === form.field_id)?.name, farm_id: farmId } };
    const result = await saveRow(
      kind === 'input'
        ? {
            table: 'sustainability_logs',
            op: 'insert',
            rowId: newRowId(),
            label: `${form.product_name.trim()}: ${quantity} ${named(unit)}`,
            values: {
              field_id: form.field_id,
              log_date: form.date,
              type: form.type,
              product_name: form.product_name.trim(),
              quantity,
              unit,
              method: form.method.trim() || null,
              notes: form.notes.trim() || null,
            },
            view,
          }
        : {
            table: 'water_usage',
            op: 'insert',
            rowId: newRowId(),
            label: `${quantity} ${named(unit)}`,
            values: { field_id: form.field_id, usage_date: form.date, volume: quantity, unit, source: form.source },
            view,
          },
    );
    setSaving(false);

    if (result.status === 'failed') {
      toast({ title: t('sustainability.could_not_save'), description: result.message, variant: 'destructive' });
      return;
    }
    queryClient.invalidateQueries({ queryKey: [kind === 'input' ? 'sustainability_logs' : 'water_usage', farmId] });
    toastSaved(result, kind === 'input' ? t('sustainability.input_logged') : t('sustainability.water_use_logged'));
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[500px]">
        <DialogHeader>
          <DialogTitle>{kind === 'input' ? t('sustainability.log_an_input') : t('sustainability.log_water_use')}</DialogTitle>
          <DialogDescription>
            {kind === 'input'
              ? t('sustainability.fertiliser_pesticide_or_other_product_applied')
              : t('sustainability.irrigation_water_used_on_a_field')}
          </DialogDescription>
        </DialogHeader>
        {fields.length === 0 ? (
          <p className="py-4 text-sm text-muted-foreground">{t('sustainability.add_a_field_to_this_farm')}</p>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label>{t('sustainability.field')}</Label>
                <Select value={form.field_id} onValueChange={set('field_id')}>
                  <SelectTrigger aria-label={t('sustainability.field')}><SelectValue placeholder={t('sustainability.choose_a_field')} /></SelectTrigger>
                  <SelectContent>
                    {fields.map((f) => (
                      <SelectItem key={f.id} value={f.id}>{f.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label htmlFor="log-date">{t('sustainability.date')}</Label>
                <Input id="log-date" type="date" value={form.date} max={today()} onChange={(e) => set('date')(e.target.value)} required />
              </div>
              {kind === 'input' ? (
                <>
                  <div className="space-y-2">
                    <Label>{t('sustainability.type')}</Label>
                    <Select value={form.type} onValueChange={set('type')}>
                      <SelectTrigger aria-label={t('sustainability.type')}><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {INPUT_TYPES.map((type) => (
                          <SelectItem key={type} value={type}>{named(type)}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="log-product">{t('sustainability.product')}</Label>
                    <Input id="log-product" value={form.product_name} onChange={(e) => set('product_name')(e.target.value)} placeholder={t('sustainability.e_g_urea')} maxLength={200} />
                  </div>
                </>
              ) : (
                <div className="space-y-2 sm:col-span-2">
                  <Label>{t('sustainability.source')}</Label>
                  <Select value={form.source} onValueChange={set('source')}>
                    <SelectTrigger aria-label={t('sustainability.source')}><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {WATER_SOURCES.map((s) => (
                        <SelectItem key={s} value={s}>{named(s)}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}
              <div className="space-y-2">
                <Label htmlFor="log-qty">{kind === 'input' ? t('sustainability.quantity') : t('sustainability.volume')}</Label>
                <Input id="log-qty" type="number" min="0" step="any" inputMode="decimal" value={form.quantity} onChange={(e) => set('quantity')(e.target.value)} required />
              </div>
              <div className="space-y-2">
                <Label htmlFor="log-unit">{t('sustainability.unit')}</Label>
                <Input id="log-unit" value={form.unit} onChange={(e) => set('unit')(e.target.value)} maxLength={30} />
              </div>
            </div>
            {kind === 'input' && (
              <>
                <div className="space-y-2">
                  <Label htmlFor="log-method">{t('sustainability.method')}</Label>
                  <Input id="log-method" value={form.method} onChange={(e) => set('method')(e.target.value)} placeholder={t('sustainability.e_g_broadcast_foliar_spray')} />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="log-notes">{t('sustainability.notes')}</Label>
                  <Textarea id="log-notes" rows={2} value={form.notes} onChange={(e) => set('notes')(e.target.value)} />
                </div>
              </>
            )}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>{t('sustainability.cancel')}</Button>
              <Button type="submit" disabled={saving}>
                {saving && <Loader2 className="me-2 h-4 w-4 animate-spin" />}
                {t('sustainability.save')}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
};

export default LogEntryDialog;
