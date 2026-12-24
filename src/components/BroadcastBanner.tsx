import { AlertTriangle, Bell, Info, X } from 'lucide-react';
import { AdminBroadcast } from '../types/pulse';

interface BroadcastBannerProps {
  broadcast: AdminBroadcast;
  onDismiss: () => void;
  onOpen?: () => void;
  sourceLabel?: string;
  detailLine?: string;
}

const PRIORITY_META = {
  INFO: {
    label: 'Bericht',
    color: 'var(--p112-politie)',
    Icon: Info,
  },
  IMPORTANT: {
    label: 'Belangrijk',
    color: 'var(--p112-brandweer)',
    Icon: Bell,
  },
  URGENT: {
    label: 'Urgent',
    color: 'var(--p112-prio1)',
    Icon: AlertTriangle,
  },
} as const;

export function BroadcastBanner({
  broadcast,
  onDismiss,
  onOpen,
  sourceLabel = 'Pulse 112 Beheer',
  detailLine,
}: BroadcastBannerProps) {
  const meta = PRIORITY_META[broadcast.priority] || PRIORITY_META.INFO;
  const Icon = meta.Icon;
  const timeStr = broadcast.createdAt
    ? new Date(broadcast.createdAt).toLocaleTimeString('nl-NL', {
        hour: '2-digit',
        minute: '2-digit',
      })
    : '';

  return (
    <div
      role="alert"
      aria-live="assertive"
      className="fixed left-1/2 -translate-x-1/2 top-safe z-50 w-[calc(100%-24px)] max-w-[480px] pt-2 pointer-events-none"
    >
      <div
        role={onOpen ? 'button' : undefined}
        tabIndex={onOpen ? 0 : undefined}
        onClick={onOpen}
        onKeyDown={
          onOpen
            ? (e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onOpen();
                }
              }
            : undefined
        }
        className={`animate-p112-banner pointer-events-auto p112-surface border-2 rounded-2xl p-3.5 shadow-xl flex items-start gap-3 ${
          onOpen ? 'cursor-pointer active:scale-[0.99] transition-transform' : ''
        }`}
        style={{ borderColor: meta.color }}
      >
        <div
          className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0 p112-surface-variant"
          style={{ color: meta.color }}
        >
          <Icon className="w-4 h-4" aria-hidden="true" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 text-[11px] font-bold">
            <span style={{ color: meta.color }}>{meta.label}</span>
            <span className="p112-text-muted" aria-hidden="true">·</span>
            <span className="p112-text-muted font-medium truncate">{sourceLabel}</span>
            {timeStr && (
              <>
                <span className="p112-text-muted" aria-hidden="true">·</span>
                <span className="p112-text-muted font-mono-data font-normal shrink-0">{timeStr}</span>
              </>
            )}
          </div>
          <p className="text-sm font-bold p112-text leading-snug mt-0.5 break-words">
            {broadcast.title}
          </p>
          <p className="text-xs p112-text-muted leading-relaxed mt-0.5 whitespace-pre-wrap break-words">
            {broadcast.message}
          </p>
          {detailLine && (
            <p className="text-[11px] p112-text-muted leading-snug mt-1 pt-1 border-t p112-border break-words">
              {detailLine}
            </p>
          )}
        </div>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onDismiss();
          }}
          aria-label="Melding sluiten"
          className="shrink-0 w-8 h-8 rounded-lg p112-surface-variant flex items-center justify-center p112-text-muted hover:opacity-90"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
}
