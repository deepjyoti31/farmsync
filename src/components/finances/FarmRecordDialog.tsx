import React, { useId, useState } from 'react';
import { t } from 'i18next';
import { Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { cn } from '@/lib/utils';

export interface FormField {
  name: string;
  label: string;
  type?: 'text' | 'number' | 'date' | 'select';
  options?: { value: string; label: string }[];
  placeholder?: string;
  /** Takes a row of its own. */
  wide?: boolean;
  optional?: boolean;
  /** For numbers. */
  min?: number;
  step?: string;
}

interface Props {
  title: string;
  description: string;
  fields: FormField[];
  initial: Record<string, string>;
  /** Shown under the fields while they are filled in. */
  summary?: (values: Record<string, string>) => React.ReactNode;
  /** Returns what is wrong, or null once it is saved. */
  onSave: (values: Record<string, string>) => Promise<string | null>;
  onClose: () => void;
}

/** A form in a dialog for a record of a farm: a loan or an insurance policy. Mistakes are named next to the button. */
const FarmRecordDialog = ({ title, description, fields, initial, summary, onSave, onClose }: Props) => {
  const id = useId();
  const [values, setValues] = useState(initial);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const set = (name: string) => (value: string) => setValues((now) => ({ ...now, [name]: value }));

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    const missing = fields.find((field) => !field.optional && !values[field.name]?.trim());
    if (missing) {
      setProblem(t('finance.form.missing', { field: missing.label }));
      return;
    }
    const wrong = fields.find((field) => field.type === 'number' && !(Number(values[field.name]) >= (field.min ?? 0)));
    if (wrong) {
      setProblem(t('finance.form.too_small', { field: wrong.label, min: wrong.min ?? 0 }));
      return;
    }
    setProblem(null);
    setSaving(true);
    const failure = await onSave(values);
    setSaving(false);
    if (failure) setProblem(failure);
    else onClose();
  };

  const below = summary?.(values);
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} noValidate className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {fields.map((field) => (
              <div key={field.name} className={cn('space-y-2', field.wide && 'sm:col-span-2')}>
                <Label htmlFor={`${id}-${field.name}`}>{field.label}</Label>
                {field.type === 'select' ? (
                  <Select value={values[field.name]} onValueChange={set(field.name)}>
                    <SelectTrigger id={`${id}-${field.name}`}><SelectValue placeholder={field.placeholder} /></SelectTrigger>
                    <SelectContent>
                      {field.options?.map((option) => <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>)}
                    </SelectContent>
                  </Select>
                ) : (
                  <Input
                    id={`${id}-${field.name}`}
                    type={field.type ?? 'text'}
                    inputMode={field.type === 'number' ? 'decimal' : undefined}
                    min={field.min}
                    step={field.step ?? 'any'}
                    maxLength={field.type ? undefined : 120}
                    placeholder={field.placeholder}
                    value={values[field.name]}
                    onChange={(event) => set(field.name)(event.target.value)}
                  />
                )}
              </div>
            ))}
          </div>
          {below && <p className="rounded-xl bg-background p-3 text-sm">{below}</p>}
          {problem && <p role="alert" className="text-sm font-medium text-destructive">{problem}</p>}
          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" onClick={onClose} disabled={saving}>{t('common.cancel')}</Button>
            <Button type="submit" disabled={saving}>
              {saving && <Loader2 className="animate-spin" />}
              {t('finance.form.save')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};

export default FarmRecordDialog;
