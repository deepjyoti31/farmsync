import { describe, expect, it } from 'vitest';
import type { Polygon } from 'geojson';
import { BIGHA_SIZES, bighaSquareMetres, bighaUnit, isBigha, isUnspecifiedBigha, unitForFile, usualBighaIn } from './bigha';
import { bighaChange, needsBighaSize } from './bighaChange';
import { named } from './names';
import { fromHectares, toHectares, totalAreaIn } from './yieldAnalytics';
import { calculateArea } from '@/utils/mapUtils';

describe('bigha units', () => {
  it('each have their own size', () => {
    expect(toHectares(10, 'bigha_1338')).toBeCloseTo(1.338, 6);
    expect(fromHectares(1, 'bigha_6773')).toBeCloseTo(1.4765, 3);
    for (const size of BIGHA_SIZES) expect(bighaSquareMetres(bighaUnit(size))).toBe(size);
  });
  it('without a size still count as before', () => {
    expect(toHectares(4, 'bigha')).toBe(1);
    expect(isUnspecifiedBigha('bigha')).toBe(true);
    expect(isUnspecifiedBigha('bigha_1338')).toBe(false);
  });
  it('of different regions add up', () => {
    expect(totalAreaIn([{ area: 10, area_unit: 'bigha_1338' }, { area: 1, area_unit: 'bigha_2529' }], 'hectares')).toBeCloseTo(1.5909, 4);
  });
  it('are all called bigha on screen, and say their size in files', () => {
    expect(named('bigha_1338')).toBe('bigha');
    expect(unitForFile('bigha_1338')).toBe('bigha (1338 sq m)');
    expect(unitForFile('acres')).toBe('acres');
    expect(unitForFile(null)).toBe('');
  });
  it('are not confused with other units', () => {
    for (const unit of ['acres', 'bighapur', 'bigha_', null, undefined, '']) expect(isBigha(unit)).toBe(false);
  });
  it('are suggested only where one size is usual', () => {
    expect(usualBighaIn('West Bengal')).toBe('bigha_1338');
    expect(usualBighaIn(' ASSAM ')).toBe('bigha_1338');
    expect(usualBighaIn('অসম')).toBe('bigha_1338');
    for (const state of ['Rajasthan', 'Uttar Pradesh', 'Kerala', '', null]) expect(usualBighaIn(state)).toBeNull();
  });
});

describe('giving a farm another bigha', () => {
  const square: Polygon = { type: 'Polygon', coordinates: [[[94.2, 26.9], [94.201, 26.9], [94.201, 26.901], [94.2, 26.901], [94.2, 26.9]]] };
  const drawnArea = Math.round(calculateArea(square, 'bigha') * 100) / 100;
  const farm = { id: 'f', name: 'River Farm', total_area: drawnArea, area_unit: 'bigha', boundaries: square };
  const field = (id: string, area: number, area_unit: string, boundaries: unknown = null) => ({ id, name: id, area, area_unit, boundaries });

  it('keeps a number that was typed and changes what it stands for', () => {
    const [, east] = bighaChange(farm, [field('east', 2, 'bigha')], 'bigha_1338');
    expect(east).toMatchObject({ table: 'fields', id: 'east', values: { area_unit: 'bigha_1338' }, before: 0.5 });
    expect(east.values).not.toHaveProperty('area');
    expect(east.after).toBeCloseTo(0.2676, 4);
  });

  it('keeps the size of what was drawn on the map and changes the number', () => {
    const [whole] = bighaChange(farm, [], 'bigha_1338');
    expect(whole.values.total_area).toBeCloseTo(drawnArea * (2500 / 1338), 1);
    expect(whole.after).toBeCloseTo(whole.before, 2);
  });

  it('leaves drawn fields alone when their number was typed, and everything in other units', () => {
    const changes = bighaChange({ ...farm, area_unit: 'acres' }, [field('typed', 9, 'bigha', square), field('acre', 3, 'acres')], 'bigha_1338');
    expect(changes.map((c) => c.id)).toEqual(['typed']);
    expect(changes[0].values).toEqual({ area_unit: 'bigha_1338' });
  });

  it('asks only farms that have not chosen', () => {
    expect(needsBighaSize({ area_unit: 'acres' }, [{ area_unit: 'bigha' }])).toBe(true);
    expect(needsBighaSize({ area_unit: 'bigha_1338' }, [{ area_unit: 'bigha_1338' }])).toBe(false);
  });
});
