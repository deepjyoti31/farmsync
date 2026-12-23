import React from 'react';
import { format, parseISO } from 'date-fns';
import { CloudUpload, Loader2, Trash2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useOutbox } from '@/hooks/useOutbox';
import { discardChange, flushOutbox, retryRefused } from '@/lib/outbox';

/** The records that are only on this device, with a way to send, retry or drop them. */
const OutboxDialog = ({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) => {
  const { t } = useTranslation();
  const { items, sending } = useOutbox();
  const refused = items.some((item) => item.error);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[520px]">
        <DialogHeader>
          <DialogTitle>{t('sync.title')}</DialogTitle>
          <DialogDescription>{items.length > 0 ? t('sync.description') : t('sync.empty')}</DialogDescription>
        </DialogHeader>
        {items.length > 0 && (
          <ul className="max-h-[50vh] divide-y divide-muted overflow-y-auto">
            {items.map((item) => (
              <li key={item.id} className="flex items-center gap-3 py-2.5">
                <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="truncate text-[15px] font-semibold">{item.label}</span>
                  <span className="text-[13px] text-muted-foreground">
                    {t(`sync.table.${item.table}`)} · {item.op === 'insert' ? t('sync.added') : t('sync.changed')} · {format(parseISO(item.at), 'd MMM, HH:mm')}
                  </span>
                  {item.error && <span className="text-[13px] font-medium text-rust">{item.error}</span>}
                </div>
                <Button variant="ghost" size="icon" onClick={() => discardChange(item.id)} aria-label={t('sync.discard_label', { label: item.label })} title={t('sync.discard')}>
                  <Trash2 className="h-4 w-4" />
                </Button>
              </li>
            ))}
          </ul>
        )}
        {items.length > 0 && (
          <DialogFooter>
            <Button disabled={sending} onClick={() => void (refused ? retryRefused() : flushOutbox())}>
              {sending ? <Loader2 className="animate-spin" /> : <CloudUpload />}
              {sending ? t('sync.sending') : refused ? t('sync.try_again') : t('sync.send_now')}
            </Button>
          </DialogFooter>
        )}
      </DialogContent>
    </Dialog>
  );
};

export default OutboxDialog;
