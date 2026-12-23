import { describe, expect, it } from 'vitest';
import { canvasDrawer, latinOnly, needsPicture, wrapText } from './anyScript';

describe('needsPicture', () => {
  it('leaves Latin text to the fonts of the PDF, accents included', () => {
    for (const text of ['Urea 46%', 'Engrais Nº 3 été', 'Fertilización (ñ)', '']) expect(needsPicture(text)).toBe(false);
  });
  it('spots every other script, and signs the fonts lack', () => {
    for (const text of ['नीम तेल', 'নিম তেল', 'زيت النيم', '印楝油', 'Neem नीम', '₹ 40', 'Farmer’s mix']) expect(needsPicture(text)).toBe(true);
  });
});

describe('wrapText', () => {
  // Every letter one wide.
  const wrap = (text: string, width: number) => wrapText(text, width, (part) => [...part].length);

  it('breaks between words and keeps the line breaks of the text', () => {
    expect(wrap('neem oil and water', 9)).toEqual(['neem oil', 'and water']);
    expect(wrap('first\nsecond line', 20)).toEqual(['first', 'second line']);
    expect(wrap('', 9)).toEqual(['']);
  });
  it('cuts a word that is longer than a line', () => {
    expect(wrap('abcdefgh', 3)).toEqual(['abc', 'def', 'gh']);
  });
  it('breaks Chinese, which has no spaces', () => {
    const lines = wrap('每次浇水前检查滴灌管道', 5);
    expect(lines.length).toBeGreaterThan(2);
    expect(lines.join('')).toBe('每次浇水前检查滴灌管道');
  });
  it('never separates a vowel sign from its letter', () => {
    const lines = wrapText('किकिकि', 1, (part) => [...new Intl.Segmenter('hi', { granularity: 'grapheme' }).segment(part)].length);
    expect(lines).toEqual(['कि', 'कि', 'कि']);
  });
});

it('draws nothing outside a browser, where the text gets question marks instead', () => {
  expect(canvasDrawer()('नीम', 100, { size: 8 })).toBeNull();
  expect(latinOnly('Neem नीम')).toBe('Neem ???');
});
