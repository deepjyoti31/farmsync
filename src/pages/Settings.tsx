import { errorMessage } from '@/lib/errorMessage';
import { t } from 'i18next';
import React, { useState } from 'react';
import AlertSettings from '@/components/settings/AlertSettings';
import PushSettings from '@/components/settings/PushSettings';
import { useAuth } from '@/contexts/AuthContext';
import { toast } from '@/hooks/use-toast';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Separator } from '@/components/ui/separator';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Label } from '@/components/ui/label';
import { AlertCircle, Key, Loader2, Lock, Globe, Save } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import PageHeader from '@/components/common/PageHeader';
import { useTranslation } from 'react-i18next';

const LANGUAGES = [
  { code: 'en', name: 'English' },
  { code: 'hi', name: 'हिंदी (Hindi)' },
  { code: 'es', name: 'Español' },
  { code: 'fr', name: 'Français' },
  { code: 'ar', name: 'العربية' },
  { code: 'zh', name: '中文' },
];

const Settings = () => {
  const { user } = useAuth();
  const { i18n } = useTranslation();
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [isUpdatingPassword, setIsUpdatingPassword] = useState(false);
  const [language, setLanguage] = useState(() => {
    const active = i18n.resolvedLanguage ?? i18n.language ?? 'en';
    return LANGUAGES.some((l) => l.code === active) ? active : 'en';
  });
  const [isUpdatingLanguage, setIsUpdatingLanguage] = useState(false);

  const handlePasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    
    if (newPassword !== confirmPassword) {
      toast({
        title: t('settings.passwords_dont_match'),
        description: t('settings.the_new_password_and_confirmation_password'),
        variant: "destructive",
      });
      return;
    }
    
    if (!newPassword || newPassword.length < 6) {
      toast({
        title: t('settings.password_too_short'),
        description: t('settings.password_must_be_at_least_6'),
        variant: "destructive",
      });
      return;
    }
    
    setIsUpdatingPassword(true);
    try {
      // Confirm the current password first, so an unattended signed-in device
      // cannot be used to take over the account.
      if (!user?.email) throw new Error(t('settings.your_account_has_no_email_address'));
      const { error: verifyError } = await supabase.auth.signInWithPassword({ email: user.email, password: currentPassword });
      if (verifyError) throw new Error(t('settings.your_current_password_is_not_correct'));

      const { error } = await supabase.auth.updateUser({
        password: newPassword
      });
      
      if (error) throw error;
      
      toast({
        title: t('settings.password_updated'),
        description: t('settings.your_password_has_been_updated_successfully'),
      });
      
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
    } catch (error: any) {
      toast({
        title: t('settings.error'),
        description: errorMessage(error, t('settings.failed_to_update_password')),
        variant: "destructive",
      });
    } finally {
      setIsUpdatingPassword(false);
    }
  };

  const handleLanguageChange = async () => {
    if (!user) return;
    
    setIsUpdatingLanguage(true);
    try {
      // profiles has no language column; the interface language lives in i18next
      // (saved in this browser) and in the account metadata.
      await i18n.changeLanguage(language);
      const { error } = await supabase.auth.updateUser({ data: { language } });
      if (error) throw error;
      
      toast({
        title: t('settings.language_preference_updated'),
        description: t('settings.your_language_preference_has_been_saved'),
      });
    } catch (error: any) {
      toast({
        title: t('settings.error'),
        description: errorMessage(error, t('settings.failed_to_update_language_preference')),
        variant: "destructive",
      });
    } finally {
      setIsUpdatingLanguage(false);
    }
  };

  return (
    <div className="mx-auto w-full max-w-4xl">
      <div className="flex flex-col space-y-6">
        <PageHeader
          title={t('settings.settings')}
          description={t('settings.manage_your_account_settings_and_preferences')}
        />

        <Tabs defaultValue="account" className="w-full">
          <TabsList className="mb-6 grid h-auto w-full grid-cols-3 [&>button]:h-full [&>button]:min-h-10 [&>button]:whitespace-normal [&>button]:px-2 [&>button]:leading-tight">
            <TabsTrigger value="account">{t('settings.account_security')}</TabsTrigger>
            <TabsTrigger value="notifications">{t('settings.notifications')}</TabsTrigger>
            <TabsTrigger value="preferences">{t('settings.preferences')}</TabsTrigger>
          </TabsList>
          
          <TabsContent value="account">
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center">
                  <Lock className="me-2 h-5 w-5" />
                  {t('settings.security_settings')}
                </CardTitle>
                <CardDescription>
                  {t('settings.update_your_password_and_other_security')}
                </CardDescription>
              </CardHeader>
              <CardContent>
                <form onSubmit={handlePasswordChange} className="space-y-6">
                  <div className="space-y-4">
                    <div className="grid gap-2">
                      <Label htmlFor="current-password">{t('settings.current_password')}</Label>
                      <Input 
                        id="current-password" 
                        type="password" 
                        value={currentPassword}
                        onChange={e => setCurrentPassword(e.target.value)}
                        placeholder="••••••••" 
                      />
                    </div>
                    
                    <Separator />
                    
                    <div className="grid gap-2">
                      <Label htmlFor="new-password">{t('settings.new_password')}</Label>
                      <Input 
                        id="new-password" 
                        type="password" 
                        value={newPassword}
                        onChange={e => setNewPassword(e.target.value)}
                        placeholder="••••••••" 
                      />
                    </div>
                    
                    <div className="grid gap-2">
                      <Label htmlFor="confirm-password">{t('settings.confirm_new_password')}</Label>
                      <Input 
                        id="confirm-password" 
                        type="password" 
                        value={confirmPassword}
                        onChange={e => setConfirmPassword(e.target.value)}
                        placeholder="••••••••" 
                      />
                    </div>
                  </div>
                  
                  <Alert variant="default">
                    <AlertCircle className="h-4 w-4" />
                    <AlertTitle>{t('settings.password_requirements')}</AlertTitle>
                    <AlertDescription>
                      {t('settings.your_password_must_be_at_least')}
                    </AlertDescription>
                  </Alert>
                  
                  <div className="flex justify-end">
                    <Button 
                      type="submit" 
                      disabled={isUpdatingPassword || !currentPassword || !newPassword || !confirmPassword}
                    >
                      {isUpdatingPassword ? (
                        <>
                          <Loader2 className="me-2 h-4 w-4 animate-spin" />
                          {t('settings.updating')}
                        </>
                      ) : (
                        <>
                          <Key className="me-2 h-4 w-4" />
                          {t('settings.update_password')}
                        </>
                      )}
                    </Button>
                  </div>
                </form>
              </CardContent>
            </Card>
          </TabsContent>
          
          <TabsContent value="notifications" className="space-y-6">
            <PushSettings />
            <AlertSettings />
          </TabsContent>
          
          <TabsContent value="preferences">
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center">
                  <Globe className="me-2 h-5 w-5" />
                  {t('settings.system_preferences')}
                </CardTitle>
                <CardDescription>
                  {t('settings.customize_your_app_experience')}
                </CardDescription>
              </CardHeader>
              <CardContent>
                <div className="space-y-6">
                  <div className="grid gap-2">
                    <Label htmlFor="language">{t('settings.language')}</Label>
                    <select 
                      id="language"
                      className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background file:border-0 file:bg-transparent file:text-sm file:font-medium placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
                      value={language}
                      onChange={e => setLanguage(e.target.value)}
                    >
                      {LANGUAGES.map((l) => (
                        <option key={l.code} value={l.code}>{l.name}</option>
                      ))}
                    </select>
                  </div>
                  
                  <Alert variant="default">
                    <AlertCircle className="h-4 w-4" />
                    <AlertTitle>{t('settings.language_support')}</AlertTitle>
                    <AlertDescription>
                      {t('settings.language_preferences_will_affect_the_interface')}
                    </AlertDescription>
                  </Alert>
                </div>
              </CardContent>
              <CardFooter className="flex justify-end border-t px-6 py-4">
                <Button 
                  onClick={handleLanguageChange}
                  disabled={isUpdatingLanguage}
                >
                  {isUpdatingLanguage ? (
                    <>
                      <Loader2 className="me-2 h-4 w-4 animate-spin" />
                      {t('settings.saving')}
                    </>
                  ) : (
                    <>
                      <Save className="me-2 h-4 w-4" />
                      {t('settings.save_preferences')}
                    </>
                  )}
                </Button>
              </CardFooter>
            </Card>
          </TabsContent>
        </Tabs>
      </div>
    </div>
  );
};

export default Settings;
