import { setDefaultOptions, type Locale } from 'date-fns';
import { enIN } from 'date-fns/locale/en-IN';

/** Month and day names for the languages of the app; English is built in. */
const LOCALES: Record<string, () => Promise<Locale>> = {
  hi: () => import('date-fns/locale/hi').then((m) => m.hi),
  es: () => import('date-fns/locale/es').then((m) => m.es),
  fr: () => import('date-fns/locale/fr').then((m) => m.fr),
  ar: () => import('date-fns/locale/ar').then((m) => m.ar),
  zh: () => import('date-fns/locale/zh-CN').then((m) => m.zhCN),
};

/** Make date-fns write dates in this language everywhere. Weeks start on Monday, as in the crop calendar. */
export const setDateLanguage = async (language: string): Promise<void> => {
  const load = LOCALES[language.split('-')[0]];
  // Without a signal the first time a language is used, dates stay as they are.
  const locale = load ? await load().catch(() => null) : enIN;
  if (locale) setDefaultOptions({ locale, weekStartsOn: 1 });
};
