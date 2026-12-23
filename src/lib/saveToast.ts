import { t } from 'i18next';
import { toast } from '@/hooks/use-toast';
import type { SaveResult } from './outbox';

/** Tell the user a record was saved, or that it is kept on the device until the signal returns. */
export const toastSaved = (result: SaveResult, title: string, description?: string) =>
  toast(result.status === 'queued' ? { title: t('sync.kept_title'), description: t('sync.kept_body') } : { title, description });
