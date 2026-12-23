import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

type Tree = { [key: string]: string | Tree };

const root = join(__dirname, '..');
const readLocale = (language: string) =>
  flatten(JSON.parse(readFileSync(join(root, `public/locales/${language}/translation.json`), 'utf8')));

function flatten(tree: Tree, prefix = ''): Map<string, string> {
  const texts = new Map<string, string>();
  for (const [key, value] of Object.entries(tree)) {
    if (typeof value === 'string') texts.set(prefix + key, value);
    else for (const [inner, text] of flatten(value, `${prefix}${key}.`)) texts.set(inner, text);
  }
  return texts;
}

const languages = readdirSync(join(root, 'public/locales')).filter((language) => language !== 'en');
const english = readLocale('en');

/** "tasks_one" and "tasks_other" are one text that depends on a number. "generic_other" alone is not. */
const pluralStem = (key: string, texts: Map<string, string>) => {
  const stem = key.replace(/_(zero|one|two|few|many|other)$/, '');
  return stem !== key && texts.has(`${stem}_one`) && texts.has(`${stem}_other`) ? stem : null;
};
const placeholders = (text: string) => [...text.matchAll(/\{\{(\w+)\}\}/g)].map((match) => match[1]).sort();

const plain = [...english.keys()].filter((key) => !pluralStem(key, english));
const counted = [...new Set([...english.keys()].map((key) => pluralStem(key, english)).filter(Boolean))] as string[];

describe.each(languages)('the %s texts', (language) => {
  const texts = readLocale(language);
  const forms = new Intl.PluralRules(language).resolvedOptions().pluralCategories;
  const expected = [...plain, ...counted.flatMap((stem) => forms.map((form) => `${stem}_${form}`))];

  it('has every text the app uses, in every plural form the language needs', () => {
    expect(expected.filter((key) => !texts.get(key)?.trim())).toEqual([]);
  });

  it('has no text the app no longer uses', () => {
    const known = new Set(expected);
    expect([...texts.keys()].filter((key) => !known.has(key))).toEqual([]);
  });

  it('keeps the values that are filled in', () => {
    const changed = plain.filter(
      (key) => placeholders(texts.get(key) ?? '').join() !== placeholders(english.get(key)!).join(),
    );
    expect(changed).toEqual([]);
    // "one" may spell the number out ("a day late"), except where it also stands for zero.
    const oneIsAlwaysOne = new Intl.PluralRules(language).select(0) !== 'one';
    const lost = counted
      .flatMap((stem) => forms.map((form) => ({ stem, form })))
      .filter(({ stem, form }) => {
        const wanted = placeholders(english.get(`${stem}_${form === 'one' ? 'one' : 'other'}`)!);
        const found = placeholders(texts.get(`${stem}_${form}`) ?? '');
        const spelledOut = form === 'one' && oneIsAlwaysOne && wanted.filter((name) => name !== 'count').join();
        return found.join() !== wanted.join() && found.join() !== spelledOut;
      })
      .map(({ stem, form }) => `${stem}_${form}`);
    expect(lost).toEqual([]);
  });
});

describe('the English texts', () => {
  const sources = (folder: string): string[] =>
    readdirSync(folder).flatMap((name) => {
      const path = join(folder, name);
      if (statSync(path).isDirectory()) return sources(path);
      return /\.tsx?$/.test(name) && !name.includes('.test.') ? [path] : [];
    });
  const code = sources(join(root, 'src')).map((path) => readFileSync(path, 'utf8')).join('\n');

  it('has every key the code asks for', () => {
    const asked = new Set([...code.matchAll(/\bt\(\s*'([\w.-]+)'/g)].map((match) => match[1]));
    expect(asked.size).toBeGreaterThan(1000);
    expect([...asked].filter((key) => !english.has(key) && !english.has(`${key}_other`))).toEqual([]);
  });
});
