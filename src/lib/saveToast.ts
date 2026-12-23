import i18n from '@/i18n';
import { toast } from '@/hooks/use-toast';
import type { SaveResult } from './outbox';

/** Tell the user a record was saved, or that it is kept on the device until the signal returns. */
export const toastSaved = (result: SaveResult, title: string, description?: string) =>
  toast(result.status === 'queued' ? { title: i18n.t('sync.kept_title'), description: i18n.t('sync.kept_body') } : { title, description });
