import { useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useAuth } from '@/contexts/AuthContext';
import { useAlertRefresh } from '@/hooks/useAlerts';
import { useOutbox } from '@/hooks/useOutbox';
import { toast } from '@/hooks/use-toast';
import { flushOutbox, getOutbox, openOutbox } from '@/lib/outbox';
import { syncPush } from '@/lib/push';
import { prefetchReferenceData } from '@/lib/referenceData';

const RETRY_MS = 30_000;

/**
 * What goes on in the background while someone is signed in: sending the
 * records kept on this device whenever there is a chance of getting through,
 * and keeping alerts up to date, on this device too. Renders nothing.
 */
const BackgroundWork = () => {
  const { user } = useAuth();
  const userId = user?.id ?? null;
  const queryClient = useQueryClient();
  const { t, i18n } = useTranslation();
  const language = i18n.resolvedLanguage ?? 'en';
  const { items } = useOutbox();
  const waiting = items.some((item) => !item.error);
  useAlertRefresh();

  useEffect(() => {
    openOutbox(userId, () => queryClient.invalidateQueries());
    if (userId) void prefetchReferenceData(queryClient);
    return () => openOutbox(null);
  }, [userId, queryClient]);

  useEffect(() => {
    if (userId) void syncPush(userId, language);
  }, [userId, language]);

  useEffect(() => {
    if (!waiting) return;

    const attempt = async () => {
      const before = getOutbox().items;
      await flushOutbox();
      const after = getOutbox().items;
      const sent = before.filter((item) => !after.some((left) => left.id === item.id)).length;
      const refused = after.filter((item) => item.error && !before.some((was) => was.id === item.id && was.error)).length;
      if (refused > 0) toast({ title: t('sync.refused', { count: refused }), description: t('sync.refused_body'), variant: 'destructive' });
      else if (sent > 0) toast({ title: t('sync.sent', { count: sent }) });
    };
    const whenVisible = () => {
      if (document.visibilityState === 'visible') void attempt();
    };

    void attempt();
    // Browsers do not always notice a connection coming back, so keep trying as well.
    const timer = setInterval(attempt, RETRY_MS);
    window.addEventListener('online', attempt);
    document.addEventListener('visibilitychange', whenVisible);
    return () => {
      clearInterval(timer);
      window.removeEventListener('online', attempt);
      document.removeEventListener('visibilitychange', whenVisible);
    };
  }, [waiting, t]);

  return null;
};

export default BackgroundWork;
