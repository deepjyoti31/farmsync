import React from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Bell, Check, Loader2 } from 'lucide-react';
import AlertIcon from '@/components/common/AlertIcon';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useNotifications } from '@/hooks/useNotifications';
import { describeAlert } from '@/lib/alerts';
import { cn } from '@/lib/utils';

/** The bell in the top bar with the latest few notifications. */
const NotificationsDropdown = () => {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const { notifications, unread, isLoading, markRead, markAllRead } = useNotifications(5);

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="icon" className="relative" aria-label={unread > 0 ? t('alerts.unread_label', { count: unread }) : t('alerts.title')}>
          <Bell className="h-5 w-5" strokeWidth={1.8} />
          {unread > 0 && (
            <span aria-hidden="true" className="absolute -right-1.5 -top-1.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-harvest px-1 font-mono text-[11px] font-medium text-harvest-foreground ring-2 ring-card">
              {unread > 9 ? '9+' : unread}
            </span>
          )}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-[min(22rem,calc(100vw-2rem))]">
        <DropdownMenuLabel className="flex items-center justify-between">
          <span>{t('alerts.title')}</span>
          {unread > 0 && (
            <Button variant="ghost" size="sm" className="h-8 px-2 text-xs" onClick={markAllRead}>
              <Check className="me-1 h-3 w-3" />
              {t('alerts.mark_all_read')}
            </Button>
          )}
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuGroup className="max-h-[60vh] overflow-y-auto">
          {isLoading ? (
            <div className="flex justify-center py-4">
              <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
            </div>
          ) : notifications.length === 0 ? (
            <p className="py-8 text-center text-muted-foreground">{t('alerts.none')}</p>
          ) : (
            notifications.map((row) => {
              const { title, body, href, group } = describeAlert(row, t, i18n.language);
              return (
                <DropdownMenuItem
                  key={row.id}
                  className="flex cursor-pointer items-start gap-3 p-3"
                  onSelect={() => {
                    if (!row.read) void markRead(row.id);
                    if (href) navigate(href);
                  }}
                >
                  <AlertIcon group={group} type={row.type} />
                  <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span className={cn('text-sm', row.read ? 'text-muted-foreground' : 'font-semibold')}>{title}</span>
                    {body && <span className="text-xs text-muted-foreground">{body}</span>}
                  </span>
                </DropdownMenuItem>
              );
            })
          )}
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem className="flex cursor-pointer justify-center p-2 text-sm" onSelect={() => navigate('/dashboard/notifications')}>
          {t('alerts.view_all')}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
};

export default NotificationsDropdown;
