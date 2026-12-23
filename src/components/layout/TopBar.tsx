import { workspaceName } from '@/lib/names';
import { t } from 'i18next';
import React, { useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { CloudUpload, ListChecks, Menu, PawPrint, Plus, Sprout, TriangleAlert, Wallet, Package } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useAuth } from '@/contexts/AuthContext';
import { useOnlineStatus } from '@/hooks/useOnlineStatus';
import { useOutbox } from '@/hooks/useOutbox';
import { cn } from '@/lib/utils';
import NotificationsDropdown from './NotificationsDropdown';
import LanguageSwitcher from './LanguageSwitcher';
import OutboxDialog from './OutboxDialog';
import { findNavItem } from './navigation';

const recordActions = [
  { icon: ListChecks, labelKey: 'shell.record.task', fallback: 'A task', path: '/dashboard/tasks' },
  { icon: Sprout, labelKey: 'shell.record.harvest', fallback: 'A planting or harvest', path: '/dashboard/crops' },
  { icon: Wallet, labelKey: 'shell.record.money', fallback: 'Income or expense', path: '/dashboard/finances' },
  { icon: PawPrint, labelKey: 'shell.record.animal', fallback: 'Animal health or production', path: '/dashboard/livestock' },
  { icon: Package, labelKey: 'shell.record.stock', fallback: 'Stock in or out', path: '/dashboard/inventory' },
];

/** Green "online" or amber "offline" pill; a button with the number of records when some still have to be sent. */
export const SyncPill = ({ className }: { className?: string }) => {
  const online = useOnlineStatus();
  const { items } = useOutbox();
  const [open, setOpen] = useState(false);
  const { t } = useTranslation();
  const refused = items.some((item) => item.error);

  if (items.length > 0 || open) {
    return (
      <>
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label={t('sync.waiting', { count: items.length })}
          className={cn(
            'inline-flex h-10 items-center gap-2 whitespace-nowrap rounded-full px-3 text-[13px] font-semibold sm:h-8',
            refused ? 'bg-rust-tint text-rust' : 'bg-warning-tint text-[#5C3A00] dark:text-warning',
          )}
        >
          {refused ? <TriangleAlert className="h-4 w-4" aria-hidden="true" /> : <CloudUpload className="h-4 w-4" aria-hidden="true" />}
          <span className="font-mono sm:hidden">{items.length}</span>
          <span className="hidden sm:inline">{t('sync.waiting', { count: items.length })}</span>
        </button>
        <OutboxDialog open={open} onOpenChange={setOpen} />
      </>
    );
  }

  return (
    <span
      role="status"
      className={cn(
        'inline-flex h-8 items-center gap-2 whitespace-nowrap rounded-full px-3 text-[13px] font-medium',
        online ? 'bg-leaf-tint text-[#1A4D2C] dark:text-foreground' : 'bg-warning-tint text-[#5C3A00] dark:text-warning',
        className,
      )}
    >
      <span aria-hidden="true" className={cn('h-2 w-2 rounded-full', online ? 'bg-leaf' : 'bg-[#B26B00]')} />
      {online ? t('shell.online', 'Online') : t('shell.offline', 'Offline · viewing saved data')}
    </span>
  );
};

const TopBar = ({ onMenuClick }: { onMenuClick?: () => void }) => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
  const { currentOrganization } = useAuth();
  const page = findNavItem(location.pathname);

  return (
    <header className="sticky top-0 z-30 flex min-h-16 flex-wrap items-center gap-2 border-b bg-card/95 px-4 py-2.5 backdrop-blur md:gap-3 md:px-8">
      {onMenuClick && (
        <Button variant="ghost" size="icon" className="md:hidden" onClick={onMenuClick} aria-label={t('shell.open_menu', 'Open menu')}>
          <Menu className="h-6 w-6" />
        </Button>
      )}

      <nav aria-label={t('shell.breadcrumb')} className="flex min-w-0 flex-1 items-center gap-2 text-sm text-muted-foreground">
        {currentOrganization?.name && (
          <>
            <span className="hidden truncate sm:inline">{workspaceName(currentOrganization)}</span>
            <span aria-hidden="true" className="hidden sm:inline">/</span>
          </>
        )}
        <span className="truncate font-semibold text-foreground" aria-current="page">
          {page ? t(page.labelKey) : t('shell.farmsync')}
        </span>
      </nav>

      <SyncPill className="hidden sm:inline-flex" />
      <LanguageSwitcher />
      <NotificationsDropdown />

      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button className="ps-3" aria-label={t('shell.record.label', 'Record')}>
            <Plus className="h-[18px] w-[18px]" strokeWidth={2.4} />
            <span className="hidden sm:inline">{t('shell.record.label', 'Record')}</span>
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-64">
          <DropdownMenuLabel>{t('shell.record.title', 'What do you want to record?')}</DropdownMenuLabel>
          {recordActions.map((action) => (
            <DropdownMenuItem key={action.path} onClick={() => navigate(action.path)} className="cursor-pointer">
              <action.icon className="h-[18px] w-[18px] text-primary" aria-hidden="true" />
              {t(action.labelKey, action.fallback)}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    </header>
  );
};

export default TopBar;
