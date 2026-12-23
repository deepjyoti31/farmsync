import { t } from 'i18next';
import React from 'react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

/** Rows drawn at a time in lists that can grow to thousands, which would make a phone stall. */
export const ROWS_PER_PAGE = 50;

interface ShowMoreProps {
  shown: number;
  total: number;
  onShowMore: () => void;
  className?: string;
}

/** Footer of a long list: how much of it is on screen, and a button for more. Nothing when it all fits. */
const ShowMore = ({ shown, total, onShowMore, className }: ShowMoreProps) =>
  total <= shown ? null : (
    <div className={cn('flex items-center gap-3 text-[13px] text-muted-foreground', className)}>
      <span>
        {t('common.of', { shown, total })}
      </span>
      <Button variant="ghost" size="sm" onClick={onShowMore}>
        {t('common.show_more')}
      </Button>
    </div>
  );

export default ShowMore;
