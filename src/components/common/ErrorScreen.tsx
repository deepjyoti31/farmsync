import React from 'react';
import { useTranslation } from 'react-i18next';
import { RefreshCw, TriangleAlert } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { isLoadError } from '@/lib/loadError';
import { cn } from '@/lib/utils';

interface ErrorScreenProps {
  error: unknown;
  /** Fill the whole viewport instead of the content area. */
  fullScreen?: boolean;
}

/** Shown in place of a page (or the app) that failed, with a way to carry on. */
const ErrorScreen = ({ error, fullScreen = false }: ErrorScreenProps) => {
  // Must work when the translations are what failed to load, so never wait for them.
  const { t } = useTranslation(undefined, { useSuspense: false });
  const notLoaded = isLoadError(error);

  return (
    <div role="alert" className={cn('flex items-center justify-center', fullScreen ? 'min-h-screen bg-background px-4' : 'py-12')}>
      <div className="surface flex w-full max-w-md flex-col items-center gap-4 p-8 text-center">
        <span className="flex h-16 w-16 items-center justify-center rounded-[18px] bg-warning-tint text-warning">
          <TriangleAlert className="h-8 w-8" aria-hidden="true" />
        </span>
        <h1 className="text-2xl font-bold leading-tight">
          {notLoaded ? t('error.load_title', 'This page did not load') : t('error.title', 'Something went wrong')}
        </h1>
        <p className="text-muted-foreground">
          {notLoaded
            ? t('error.load_body', 'The connection may have dropped, or FarmSync was just updated. Reload to try again.')
            : t('error.body', 'Records you have saved are safe. Reload the page to carry on.')}
        </p>
        <Button size="lg" className="mt-2" onClick={() => window.location.reload()}>
          <RefreshCw aria-hidden="true" />
          {t('error.reload', 'Reload')}
        </Button>
      </div>
    </div>
  );
};

export default ErrorScreen;
