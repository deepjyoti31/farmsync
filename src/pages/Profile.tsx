import { errorMessage } from '@/lib/errorMessage';
import { t } from 'i18next';

import React, { useState, useEffect, useRef } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import { toast } from '@/hooks/use-toast';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Separator } from '@/components/ui/separator';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Loader2, Camera, Save } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form';
import { AVATAR_ACCEPT, AVATAR_BUCKET, avatarPath, avatarPathFromUrl, validateAvatarFile } from '@/lib/avatar';
import PageHeader from '@/components/common/PageHeader';

const profileFormSchema = z.object({
  firstName: z.string().min(1, { error: () => t('profile.first_name_is_required') }),
  lastName: z.string().optional(),
  phone: z.string().optional(),
});

type ProfileFormData = z.infer<typeof profileFormSchema>;

const Profile = () => {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [isLoading, setIsLoading] = useState(false);
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const [isUploadingAvatar, setIsUploadingAvatar] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const { data: profile, isLoading: isLoadingProfile } = useQuery({
    queryKey: ['profile', user?.id],
    queryFn: async () => {
      if (!user) return null;
      
      const { data, error } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', user.id)
        .single();
      
      if (error && error.code !== 'PGRST116') { // PGRST116 is "no rows returned" error
        console.error('Error fetching profile:', error);
        throw error;
      }
      
      return data;
    },
    enabled: !!user,
  });

  const form = useForm<ProfileFormData>({
    resolver: zodResolver(profileFormSchema),
    defaultValues: {
      firstName: '',
      lastName: '',
      phone: '',
    },
  });

  // Supabase hands out a new user object on every token refresh and each time
  // the tab regains focus, and the profile is refetched after a picture upload.
  // Keep what the person has typed (keepDirtyValues) so neither wipes the form.
  const userId = user?.id;
  const metaFirstName: string = user?.user_metadata?.first_name || '';
  const metaLastName: string = user?.user_metadata?.last_name || '';
  useEffect(() => {
    if (profile) {
      form.reset(
        {
          firstName: profile.first_name || '',
          lastName: profile.last_name || '',
          phone: profile.phone_number || '',
        },
        { keepDirtyValues: true },
      );
      setAvatarUrl(profile.avatar_url);
    } else if (userId) {
      // Fallback to user metadata if profile doesn't exist
      form.reset({ firstName: metaFirstName, lastName: metaLastName, phone: '' }, { keepDirtyValues: true });
    }
  }, [profile, userId, metaFirstName, metaLastName, form]);

  const onSubmit = async (data: ProfileFormData) => {
    if (!user) return;
    
    setIsLoading(true);
    try {
      // Check if profile exists
      const { data: existingProfile, error: fetchError } = await supabase
        .from('profiles')
        .select('id')
        .eq('id', user.id)
        .maybeSingle();
      
      if (fetchError && fetchError.code !== 'PGRST116') throw fetchError;
      
      let updateError;
      
      if (existingProfile) {
        // Update existing profile
        const { error } = await supabase
          .from('profiles')
          .update({
            first_name: data.firstName,
            last_name: data.lastName || null,
            phone_number: data.phone || null,
            updated_at: new Date().toISOString(),
          })
          .eq('id', user.id);
        
        updateError = error;
      } else {
        // Insert new profile
        const { error } = await supabase
          .from('profiles')
          .insert({
            id: user.id,
            first_name: data.firstName,
            last_name: data.lastName || null,
            phone_number: data.phone || null,
          });
        
        updateError = error;
      }
      
      if (updateError) throw updateError;
      
      // Also update user metadata
      const { error: userUpdateError } = await supabase.auth.updateUser({
        data: {
          first_name: data.firstName,
          last_name: data.lastName,
        },
      });
      
      if (userUpdateError) throw userUpdateError;
      
      // What was saved is the new baseline, so the form is no longer "dirty".
      form.reset(data);
      queryClient.invalidateQueries({ queryKey: ['profile'] });
      toast({
        title: t('profile.profile_updated'),
        description: t('profile.your_profile_has_been_updated_successfully'),
      });
    } catch (error: any) {
      toast({
        title: t('profile.error'),
        description: errorMessage(error, t('profile.failed_to_update_profile')),
        variant: "destructive",
      });
    } finally {
      setIsLoading(false);
    }
  };

  const getInitials = () => {
    const firstName = form.watch('firstName') || '';
    const lastName = form.watch('lastName') || '';
    return `${firstName.charAt(0)}${lastName.charAt(0)}`.toUpperCase();
  };

  // Upload a new profile picture to the user's folder in the avatars bucket,
  // point the profile at it, then remove the previous picture.
  const handleAvatarSelected = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || !user) return;

    const problem = validateAvatarFile(file);
    if (problem) {
      toast({ title: t('profile.cant_use_this_image'), description: problem, variant: "destructive" });
      return;
    }

    setIsUploadingAvatar(true);
    try {
      const path = avatarPath(user.id, file.type);
      const { error: uploadError } = await supabase.storage
        .from(AVATAR_BUCKET)
        .upload(path, file, { contentType: file.type, cacheControl: '31536000', upsert: false });
      if (uploadError) throw uploadError;

      const { data: { publicUrl } } = supabase.storage.from(AVATAR_BUCKET).getPublicUrl(path);
      const previousPath = avatarPathFromUrl(avatarUrl);

      const { error: profileError } = await supabase
        .from('profiles')
        .upsert({ id: user.id, avatar_url: publicUrl });
      if (profileError) throw profileError;

      // The header avatar reads from auth metadata.
      await supabase.auth.updateUser({ data: { avatar_url: publicUrl } });

      if (previousPath && previousPath.startsWith(`${user.id}/`)) {
        await supabase.storage.from(AVATAR_BUCKET).remove([previousPath]);
      }

      setAvatarUrl(publicUrl);
      queryClient.invalidateQueries({ queryKey: ['profile'] });
      toast({ title: t('profile.profile_picture_updated') });
    } catch (error) {
      toast({
        title: t('profile.upload_failed'),
        description: errorMessage(error, t('profile.could_not_upload_the_image')),
        variant: "destructive",
      });
    } finally {
      setIsUploadingAvatar(false);
    }
  };

  return (
    <div className="mx-auto w-full max-w-4xl">
      <div className="flex flex-col space-y-6">
        <PageHeader
          title={t('profile.profile')}
          description={t('profile.manage_your_personal_information')}
        />

        <Card>
          <CardHeader>
            <CardTitle>{t('profile.personal_information')}</CardTitle>
            <CardDescription>
              {t('profile.update_your_personal_details_here')}
            </CardDescription>
          </CardHeader>
          <CardContent>
            {isLoadingProfile ? (
              <div className="flex justify-center py-8">
                <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
              </div>
            ) : (
              <div className="space-y-8">
                <div className="flex flex-col items-center sm:flex-row sm:items-start gap-6">
                  <div className="relative">
                    <Avatar className="h-24 w-24">
                      <AvatarImage src={avatarUrl || ""} />
                      <AvatarFallback className="text-2xl">{getInitials()}</AvatarFallback>
                    </Avatar>
                    <Button
                      size="icon"
                      className="absolute -bottom-2 -end-2 h-8 w-8 rounded-full"
                      onClick={() => fileInputRef.current?.click()}
                      disabled={isUploadingAvatar}
                      aria-label={t('profile.change_profile_picture')}
                    >
                      {isUploadingAvatar ? <Loader2 className="h-4 w-4 animate-spin" /> : <Camera className="h-4 w-4" />}
                    </Button>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept={AVATAR_ACCEPT}
                      className="hidden"
                      onChange={handleAvatarSelected}
                    />
                  </div>
                  <div className="text-center sm:text-start">
                    <h2 className="text-lg font-medium">
                      {form.watch('firstName')} {form.watch('lastName')}
                    </h2>
                    <p className="text-sm text-muted-foreground">{user?.email}</p>
                  </div>
                </div>

                <Separator />

                <Form {...form}>
                  <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-6">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <FormField
                        control={form.control}
                        name="firstName"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>{t('profile.first_name')}</FormLabel>
                            <FormControl>
                              <Input placeholder={t('profile.first_name_2')} {...field} />
                            </FormControl>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                      <FormField
                        control={form.control}
                        name="lastName"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>{t('profile.last_name')}</FormLabel>
                            <FormControl>
                              <Input placeholder={t('profile.last_name_2')} {...field} />
                            </FormControl>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                    </div>

                    <FormField
                      control={form.control}
                      name="phone"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>{t('profile.phone_number')}</FormLabel>
                          <FormControl>
                            <Input placeholder={t('profile.phone_number_2')} {...field} />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />

                    <div className="flex justify-end">
                      <Button type="submit" disabled={isLoading}>
                        {isLoading ? (
                          <>
                            <Loader2 className="me-2 h-4 w-4 animate-spin" />
                            {t('profile.saving')}
                          </>
                        ) : (
                          <>
                            <Save className="me-2 h-4 w-4" />
                            {t('profile.save_changes')}
                          </>
                        )}
                      </Button>
                    </div>
                  </form>
                </Form>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
};

export default Profile;
