import i18next from 'i18next';
import en from '../../public/locales/en/translation.json';

// Tests see the app in English, with the same texts people do.
await i18next.init({ lng: 'en', resources: { en: { translation: en } }, interpolation: { escapeValue: false } });
