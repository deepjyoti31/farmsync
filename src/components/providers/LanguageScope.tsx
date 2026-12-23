import React, { Fragment, useEffect, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import PageLoader from '@/components/common/PageLoader';
import { setDateLanguage } from '@/lib/dateLocale';

/**
 * Puts the app in the chosen language, dates included, and starts it afresh
 * when that changes. Texts come from `t` of i18next directly in most places,
 * helpers in src/lib among them, so nothing on screen may outlive a change of
 * language.
 */
const LanguageScope = ({ children }: { children: ReactNode }) => {
  const { i18n } = useTranslation();
  const language = i18n.resolvedLanguage ?? 'en';
  const [ready, setReady] = useState<string | null>(null);

  useEffect(() => {
    let current = true;
    void setDateLanguage(language).then(() => current && setReady(language));
    return () => {
      current = false;
    };
  }, [language]);

  return ready ? <Fragment key={ready}>{children}</Fragment> : <PageLoader fullScreen />;
};

export default LanguageScope;
