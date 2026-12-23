import { t } from 'i18next';
import { isBigha } from './bigha';

export const nameKey = (value: string) =>
  value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '');

/**
 * A value from the database in the reader's language: a category, crop, animal,
 * unit, status, role and so on. What people have typed themselves is not in the
 * list and is shown as it is.
 */
export const named = (value: string | null | undefined): string =>
  isBigha(value) ? t('names.bigha') : value ? t(`names.${nameKey(value)}`, { defaultValue: /^[a-z_]+$/.test(value) ? value.replace(/_/g, ' ') : value }) : '';

/** A workspace by name. The personal one is named by the database, so it is translated. */
export const workspaceName = (workspace: { name: string; is_personal?: boolean | null } | null | undefined): string =>
  workspace?.is_personal ? named(workspace.name) : (workspace?.name ?? '');
