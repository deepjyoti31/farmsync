import React from 'react';
import { format, parseISO } from 'date-fns';
import { useTranslation } from 'react-i18next';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { cropNameOf, type PlantingOption } from '@/hooks/usePlantings';

const NONE = 'none';

interface PlantingPickerProps {
  plantings: PlantingOption[];
  value: string | null;
  onChange: (plantingId: string | null) => void;
  /** Accessible name; leave out when a <label> points at `id`. */
  label?: string;
  id?: string;
  className?: string;
}

/** Choose the planting something belongs to, or none for the farm as a whole. */
const PlantingPicker = ({ plantings, value, onChange, label, id, className }: PlantingPickerProps) => {
  const { t } = useTranslation();
  return (
    <Select value={value && plantings.some((p) => p.id === value) ? value : NONE} onValueChange={(v) => onChange(v === NONE ? null : v)}>
      <SelectTrigger id={id} aria-label={label} className={className}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={NONE}>{t('profit.whole_farm')}</SelectItem>
        {plantings.map((p) => (
          <SelectItem key={p.id} value={p.id}>
            {cropNameOf(p, t('profit.crop'))} · {p.fields?.name} · {format(parseISO(p.planting_date), 'MMM yyyy')}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
};

export default PlantingPicker;
