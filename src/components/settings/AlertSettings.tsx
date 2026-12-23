import React, { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Bell, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { useAuth } from '@/contexts/AuthContext';
import { toast } from '@/hooks/use-toast';
import { supabase } from '@/integrations/supabase/client';
import { ALERT_GROUPS, mutedAlerts, type AlertGroup } from '@/lib/alerts';
import { errorMessage } from '@/utils/deleteUtils';

/** Which alerts the user wants. Kept in the account, so it applies on every device. */
const AlertSettings = () => {
  const { user } = useAuth();
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [muted, setMuted] = useState<AlertGroup[]>(() => mutedAlerts(user?.user_metadata));
  const [saving, setSaving] = useState(false);

  const save = async () => {
    setSaving(true);
    const { error } = await supabase.auth.updateUser({ data: { muted_alerts: muted } });
    setSaving(false);
    if (error) {
      toast({ title: t('alerts.settings.failed'), description: errorMessage(error), variant: 'destructive' });
      return;
    }
    toast({ title: t('alerts.settings.saved') });
    // Applies at once: alerts switched off disappear, others come back.
    await queryClient.invalidateQueries({ queryKey: ['alerts'] });
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center">
          <Bell className="me-2 h-5 w-5" />
          {t('alerts.settings.title')}
        </CardTitle>
        <CardDescription>{t('alerts.settings.description')}</CardDescription>
      </CardHeader>
      <CardContent className="divide-y divide-muted">
        {ALERT_GROUPS.map((group) => (
          <div key={group} className="flex items-center justify-between gap-4 py-4 first:pt-0 last:pb-0">
            <div className="space-y-0.5">
              <Label htmlFor={`alerts-${group}`} className="text-base">{t(`alerts.settings.${group}`)}</Label>
              <p className="text-sm text-muted-foreground">{t(`alerts.settings.${group}_body`)}</p>
            </div>
            <Switch
              id={`alerts-${group}`}
              checked={!muted.includes(group)}
              onCheckedChange={(on) => setMuted((now) => (on ? now.filter((g) => g !== group) : [...now, group]))}
            />
          </div>
        ))}
      </CardContent>
      <CardFooter className="flex justify-end border-t px-6 py-4">
        <Button onClick={save} disabled={saving}>
          {saving && <Loader2 className="animate-spin" />}
          {saving ? t('alerts.settings.saving') : t('alerts.settings.save')}
        </Button>
      </CardFooter>
    </Card>
  );
};

export default AlertSettings;
