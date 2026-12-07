import React from 'react';
import { Bell, CheckCircle2, Info, TriangleAlert, X } from 'lucide-react';
import type { SystemAnnouncement } from '../../core/types';

const toneStyles = {
  info: { icon: Info, box: 'border-sky-200 bg-sky-50/90 text-sky-950 dark:border-sky-800/70 dark:bg-sky-950/45 dark:text-sky-100' },
  success: { icon: CheckCircle2, box: 'border-emerald-200 bg-emerald-50/90 text-emerald-950 dark:border-emerald-800/70 dark:bg-emerald-950/45 dark:text-emerald-100' },
  warning: { icon: TriangleAlert, box: 'border-amber-200 bg-amber-50/90 text-amber-950 dark:border-amber-800/70 dark:bg-amber-950/45 dark:text-amber-100' },
  critical: { icon: Bell, box: 'border-rose-200 bg-rose-50/90 text-rose-950 dark:border-rose-800/70 dark:bg-rose-950/45 dark:text-rose-100' },
} as const;

export const SystemAnnouncementBanner: React.FC<{ announcement: SystemAnnouncement | null; onDismiss: () => void }> = ({ announcement, onDismiss }) => {
  if (!announcement?.active) return null;
  const style = toneStyles[announcement.tone] || toneStyles.info;
  const Icon = style.icon;
  return (
    <div className="mx-auto max-w-7xl px-4 sm:px-6 pt-4" role="status" aria-live="polite">
      <div className={`rounded-2xl border backdrop-blur-md px-4 py-3 flex items-start gap-3 shadow-sm ${style.box}`}>
        <Icon className="w-5 h-5 shrink-0 mt-0.5" />
        <div className="text-sm min-w-0 flex-1">
          <p className="font-semibold">{announcement.title}</p>
          <p className="mt-0.5 whitespace-pre-wrap break-words opacity-90">{announcement.message}</p>
        </div>
        <button type="button" onClick={onDismiss} aria-label="Đóng thông báo" className="rounded-lg p-1 opacity-70 hover:opacity-100 hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer">
          <X className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
};
