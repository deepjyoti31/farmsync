import React from 'react';
import { CloudUpload } from 'lucide-react';
import { useTranslation } from 'react-i18next';

/** Marks a record that is only on this device so far. */
const NotSentYet = () => {
  const { t } = useTranslation();
  return (
    <span className="inline-flex items-center gap-1 font-medium text-warning">
      <CloudUpload className="h-3.5 w-3.5" aria-hidden="true" />
      {t('sync.not_sent')}
    </span>
  );
};

export default NotSentYet;
