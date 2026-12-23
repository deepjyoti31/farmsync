import React from 'react';
import { Bell, CloudLightning, HeartPulse, ListChecks, Package, Tractor } from 'lucide-react';
import type { AlertGroup } from '@/lib/alerts';
import { cn } from '@/lib/utils';

const ICONS: Record<AlertGroup, typeof Bell> = {
  stock: Package,
  health: HeartPulse,
  equipment: Tractor,
  tasks: ListChecks,
  weather: CloudLightning,
};
const TONES: Record<string, string> = {
  alert: 'bg-rust-tint text-rust',
  warning: 'bg-warning-tint text-warning',
  info: 'bg-info-tint text-info',
};

/** What an alert is about, coloured by how serious it is. */
const AlertIcon = ({ group, type }: { group?: AlertGroup; type: string }) => {
  const Icon = group ? ICONS[group] : Bell;
  return (
    <span className={cn('flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px]', TONES[type] ?? TONES.info)}>
      <Icon className="h-[18px] w-[18px]" aria-hidden="true" />
    </span>
  );
};

export default AlertIcon;
