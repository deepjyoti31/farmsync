import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Bell, Check, CheckCheck, Loader2, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import AlertIcon from '@/components/common/AlertIcon';
import PageHeader from '@/components/common/PageHeader';
import Segmented from '@/components/common/Segmented';
import { useNotifications } from '@/hooks/useNotifications';
import { describeAlert } from '@/lib/alerts';
import { cn } from '@/lib/utils';

const Notifications = () => {
  const { t, i18n } = useTranslation();
  const [show, setShow] = useState<'all' | 'unread'>('all');
  const { notifications, unread, isLoading, markRead, markAllRead, dismiss } = useNotifications(200);
  const visible = show === 'unread' ? notifications.filter((n) => !n.read) : notifications;

  return (
    <div className="mx-auto w-full max-w-3xl">
      <PageHeader
        title={t('alerts.title')}
        description={t('alerts.description')}
        actions={
          unread > 0 && (
            <Button variant="outline" onClick={markAllRead}>
              <CheckCheck /> {t('alerts.mark_all_read')}
            </Button>
          )
        }
      />
      <Segmented
        label={t('alerts.filter')}
        value={show}
        onChange={setShow}
        className="mb-5"
        options={[
          { value: 'all', label: t('alerts.all') },
          { value: 'unread', label: unread > 0 ? `${t('alerts.unread')} (${unread})` : t('alerts.unread') },
        ]}
      />
      {isLoading ? (
        <div className="flex justify-center p-12" role="status" aria-label={t('common.loading')}>
          <Loader2 className="h-8 w-8 animate-spin text-primary" />
        </div>
      ) : visible.length === 0 ? (
        <div className="surface flex flex-col items-center gap-3 p-12 text-center">
          <span className="flex h-16 w-16 items-center justify-center rounded-[18px] bg-leaf-tint text-primary">
            <Bell className="h-8 w-8" aria-hidden="true" />
          </span>
          <h2 className="text-xl font-bold">{notifications.length === 0 ? t('alerts.none') : t('alerts.all_read')}</h2>
          {notifications.length === 0 && <p className="max-w-sm text-muted-foreground">{t('alerts.none_body')}</p>}
        </div>
      ) : (
        <ul className="surface divide-y divide-muted overflow-hidden">
          {visible.map((row) => {
            const { title, body, href, group } = describeAlert(row, t, i18n.language);
            const text = (
              <>
                <span className={cn('text-[15px]', row.read ? 'font-medium text-muted-foreground' : 'font-semibold')}>{title}</span>
                {body && <span className="text-[13px] text-muted-foreground">{body}</span>}
                <span className="text-xs text-muted-foreground">{new Date(row.created_at).toLocaleString(i18n.language, { dateStyle: 'medium', timeStyle: 'short' })}</span>
              </>
            );
            return (
              <li key={row.id} className={cn('flex items-start gap-3.5 px-4 py-3.5 md:px-5', !row.read && 'shadow-[inset_3px_0_0_hsl(var(--primary))]')}>
                <AlertIcon group={group} type={row.type} />
                {href ? (
                  <Link to={href} onClick={() => !row.read && markRead(row.id)} className="flex min-w-0 flex-1 flex-col gap-0.5 hover:underline">
                    {text}
                  </Link>
                ) : (
                  <div className="flex min-w-0 flex-1 flex-col gap-0.5">{text}</div>
                )}
                {!row.read && (
                  <Button variant="ghost" size="icon" onClick={() => markRead(row.id)} aria-label={`${t('alerts.mark_read')}: ${title}`} title={t('alerts.mark_read')}>
                    <Check className="h-4 w-4" />
                  </Button>
                )}
                <Button variant="ghost" size="icon" onClick={() => dismiss(row.id)} aria-label={`${t('alerts.dismiss')}: ${title}`} title={t('alerts.dismiss')}>
                  <X className="h-4 w-4" />
                </Button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
};

export default Notifications;
