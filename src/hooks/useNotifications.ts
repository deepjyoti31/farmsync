import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useAuth } from '@/contexts/AuthContext';
import { toast } from '@/hooks/use-toast';
import { supabase } from '@/integrations/supabase/client';
import type { TablesUpdate } from '@/integrations/supabase/types';
import type { NotificationRow } from '@/lib/alerts';
import { errorMessage } from '@/utils/deleteUtils';

/** The user's notifications, newest first, and what can be done with them. */
export function useNotifications(limit: number) {
  const { user } = useAuth();
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const userId = user?.id;

  const { data: notifications = [], isLoading } = useQuery({
    queryKey: ['notifications', userId, limit],
    enabled: !!userId,
    queryFn: async (): Promise<NotificationRow[]> => {
      const { data, error } = await supabase
        .from('notifications')
        .select('*')
        .eq('user_id', userId!)
        .eq('dismissed', false)
        .order('created_at', { ascending: false })
        .limit(limit);
      if (error) throw error;
      return data ?? [];
    },
  });

  // Counted on the server: the list holds only the latest ones.
  const { data: unread = 0 } = useQuery({
    queryKey: ['notifications', userId, 'unread'],
    enabled: !!userId,
    queryFn: async () => {
      const { count, error } = await supabase
        .from('notifications')
        .select('id', { count: 'exact', head: true })
        .eq('user_id', userId!)
        .eq('dismissed', false)
        .eq('read', false);
      if (error) throw error;
      return count ?? 0;
    },
  });

  const update = async (values: TablesUpdate<'notifications'>, id?: string) => {
    if (!userId) return;
    const query = supabase.from('notifications').update(values).eq('user_id', userId);
    const { error } = await (id ? query.eq('id', id) : query.eq('read', false));
    if (error) {
      toast({ title: t('alerts.failed'), description: errorMessage(error), variant: 'destructive' });
      return;
    }
    await queryClient.invalidateQueries({ queryKey: ['notifications'] });
  };

  return {
    notifications,
    unread,
    isLoading,
    markRead: (id: string) => update({ read: true }, id),
    markAllRead: () => update({ read: true }),
    dismiss: (id: string) => update({ dismissed: true, read: true }, id),
  };
}
