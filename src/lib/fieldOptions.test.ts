import { describe, expect, it } from 'vitest';
import { SOIL_TYPES, SOIL_TYPE_OPTIONS, areaUnitOptions, withCurrent } from './fieldOptions';
import { AREA_UNITS, toHectares } from './yieldAnalytics';

describe('field options', () => {
  it('offers the same area units everywhere, and every one converts', () => {
    const units = areaUnitOptions();
    expect(units.slice(0, 2).map((u) => u.value)).toEqual(['acres', 'hectares']);
    expect(units).toHaveLength(11);
    for (const u of units) expect(toHectares(1, u.value), u.value).not.toBeNull();
  });

  it('puts the bigha of the state first and says how large each one is', () => {
    expect(areaUnitOptions('Assam')[2]).toEqual({ value: 'bigha_1338', label: 'Bigha of 1,338 m² (Assam, West Bengal, Bangladesh)' });
    expect(areaUnitOptions('बिहार')[2].value).toBe('bigha_2529');
    // Several are in use there, so none is suggested.
    expect(areaUnitOptions('Uttar Pradesh')).toEqual(areaUnitOptions());
  });

  it('keeps a bigha that is not on the list, with its size', () => {
    expect(areaUnitOptions('Assam', 'bigha').at(-1)).toEqual({ value: 'bigha', label: 'Bigha of 2,500 m²' });
    expect(areaUnitOptions('Assam', 'bigha_1500').at(-1)).toEqual({ value: 'bigha_1500', label: 'Bigha of 1,500 m²' });
    expect(areaUnitOptions('Assam', 'bigha_1338')).toHaveLength(11);
  });

  it('lists every soil type once, including black and red soils', () => {
    expect(new Set(SOIL_TYPES).size).toBe(SOIL_TYPES.length);
    expect(SOIL_TYPES).toContain('Black');
    expect(SOIL_TYPES).toContain('Red');
    expect(SOIL_TYPE_OPTIONS).toHaveLength(SOIL_TYPES.length);
  });
});

describe('withCurrent', () => {
  it('returns the options unchanged when the current value is one of them', () => {
    expect(withCurrent(AREA_UNITS, 'acres')).toEqual([...AREA_UNITS]);
  });

  it('keeps a value saved by an older version selectable', () => {
    const list = withCurrent(AREA_UNITS, 'sq_meters');
    expect(list).toHaveLength(AREA_UNITS.length + 1);
    expect(list[list.length - 1]).toEqual({ value: 'sq_meters', label: 'sq meters' });
  });

  it('adds nothing for an empty value and does not modify the input', () => {
    expect(withCurrent(SOIL_TYPE_OPTIONS, null)).toHaveLength(SOIL_TYPES.length);
    expect(withCurrent(SOIL_TYPE_OPTIONS, '')).toHaveLength(SOIL_TYPES.length);
    withCurrent(SOIL_TYPE_OPTIONS, 'Laterite');
    expect(SOIL_TYPE_OPTIONS).toHaveLength(SOIL_TYPES.length);
  });
});
