import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Loader2, Smartphone } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { useAuth } from '@/contexts/AuthContext';
import { toast } from '@/hooks/use-toast';
import { errorMessage } from '@/lib/errorMessage';
import { pushState, testPush, turnPushOff, turnPushOn, type PushState } from '@/lib/push';

/** Alerts on this phone or computer while the app is closed. Not shown where that is not possible at all. */
const PushSettings = () => {
  const { user } = useAuth();
  const { t, i18n } = useTranslation();
  const [state, setState] = useState<PushState | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let current = true;
    void pushState().then((now) => current && setState(now));
    return () => {
      current = false;
    };
  }, []);

  if (!user || state === null || state === 'unavailable') return null;

  const attempt = async (action: () => Promise<void>) => {
    setBusy(true);
    try {
      await action();
    } catch (error) {
      toast({ title: t('push.failed'), description: errorMessage(error), variant: 'destructive' });
    } finally {
      setBusy(false);
    }
  };

  const toggle = (on: boolean) =>
    attempt(async () => {
      if (on) setState(await turnPushOn(user.id, i18n.resolvedLanguage ?? 'en'));
      else {
        await turnPushOff();
        setState('off');
      }
    });

  const test = () =>
    attempt(async () => {
      const devices = await testPush();
      toast(devices > 0 ? { title: t('push.test_sent') } : { title: t('push.test_none'), variant: 'destructive' });
    });

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center">
          <Smartphone className="me-2 h-5 w-5" />
          {t('push.title')}
        </CardTitle>
        <CardDescription>{t('push.description')}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {state === 'install_first' && <p className="rounded-xl bg-info-tint p-3 text-sm">{t('push.install_first')}</p>}
        {state === 'blocked' && <p className="rounded-xl bg-warning-tint p-3 text-sm text-[#5C3A00] dark:text-warning">{t('push.blocked')}</p>}
        {(state === 'on' || state === 'off') && (
          <div className="flex items-center justify-between gap-4">
            <Label htmlFor="push" className="text-base">{t('push.switch')}</Label>
            <Switch id="push" checked={state === 'on'} onCheckedChange={toggle} disabled={busy} />
          </div>
        )}
        {state === 'on' && (
          <Button variant="outline" onClick={test} disabled={busy}>
            {busy && <Loader2 className="animate-spin" />}
            {t('push.test')}
          </Button>
        )}
      </CardContent>
    </Card>
  );
};

export default PushSettings;
