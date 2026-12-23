import { t } from 'i18next';
import { BIGHA_SIZES, bighaSquareMetres, bighaUnit, usualBighaIn } from './bigha';
import { named } from './names';
import { AREA_UNITS } from './yieldAnalytics';

/** Soil types offered when adding or editing a field. */
export const SOIL_TYPES = ['Clay', 'Sandy', 'Loamy', 'Silty', 'Peaty', 'Chalky', 'Black', 'Red', 'Alluvial'] as const;

export interface Option {
  value: string;
  label: string;
}

/**
 * Options for a select, plus the record's current value when it is not one of
 * them (saved by an older version of the app), so editing never shows a blank
 * select or silently changes the stored value.
 */
export function withCurrent(options: readonly Option[], current: string | null | undefined): Option[] {
  const list = [...options];
  if (current && !list.some((o) => o.value === current)) list.push({ value: current, label: named(current) });
  return list;
}

export const SOIL_TYPE_OPTIONS: readonly Option[] = SOIL_TYPES.map((value) => ({ value, get label() { return named(value); } }));

/** "Bigha of 1,338 m² (Assam, West Bengal, Bangladesh)". */
export const bighaLabel = (unit: string): string => {
  const squareMetres = bighaSquareMetres(unit)!;
  const size = squareMetres.toLocaleString('en-IN');
  return (BIGHA_SIZES as readonly number[]).includes(squareMetres)
    ? t('units.bigha_in', { size, places: t(`units.bigha_places.${squareMetres}`) })
    : t('units.bigha_of', { size });
};

/** The bighas to choose from, with the one that is usual in the farm's state first. */
export const bighaOptions = (state?: string | null): Option[] => {
  const usual = usualBighaIn(state);
  return BIGHA_SIZES.map(bighaUnit)
    .sort((a, b) => Number(b === usual) - Number(a === usual))
    .map((value) => ({ value, label: bighaLabel(value) }));
};

/** Units for the area of a farm or field, with the one it is recorded in. */
export const areaUnitOptions = (state?: string | null, current?: string | null): Option[] => {
  const options = [...AREA_UNITS, ...bighaOptions(state)];
  if (current && bighaSquareMetres(current) !== null && !options.some((option) => option.value === current)) {
    options.push({ value: current, label: bighaLabel(current) });
  }
  return withCurrent(options, current);
};
