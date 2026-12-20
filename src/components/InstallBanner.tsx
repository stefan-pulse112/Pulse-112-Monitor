import { useState } from 'react';
import { Download, Share, WifiOff, X } from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall';
import { storage } from '../lib/storage';

export function InstallBanner() {
  const { isInstallable, isInstalled, install } = usePWAInstall();
  const [dismissed, setDismissed] = useState(() => storage.isInstallBannerDismissed());

  if (isInstalled || dismissed) return null;

  const handleDismiss = () => {
    storage.dismissInstallBanner();
    setDismissed(true);
  };

  return (
    <div
      className="p112-surface p112-border border-b px-4 py-2.5 flex items-center gap-3 text-xs leading-snug"
      role="region"
      aria-label="App installatie instructies"
    >
      <div className="shrink-0 w-7 h-7 rounded-lg p112-surface-variant flex items-center justify-center p112-text">
        <Share className="w-3.5 h-3.5" aria-hidden="true" />
      </div>
      <p className="flex-1 min-w-0 p112-text">
        Tik op <strong className="font-semibold">Deel</strong> →{' '}
        <strong className="font-semibold">Zet op beginscherm</strong> om Pulse 112 Monitor als app te installeren.
      </p>
      {isInstallable && (
        <button
          type="button"
          onClick={install}
          className="shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold p112-primary-bg whitespace-nowrap min-h-[32px] active:scale-[0.98] transition-transform"
        >
          <Download className="w-3.5 h-3.5" aria-hidden="true" />
          Installeer
        </button>
      )}
      <button
        type="button"
        onClick={handleDismiss}
        aria-label="Sluit installatiebalk"
        className="shrink-0 w-8 h-8 -mr-1.5 rounded-lg flex items-center justify-center p112-text-muted hover:opacity-80"
      >
        <X className="w-4 h-4" />
      </button>
    </div>
  );
}

export function OfflineBanner() {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div
      className="px-4 py-2 text-xs font-medium flex items-center gap-2 border-b p112-border"
      style={{ backgroundColor: 'var(--p112-ambulance)', color: '#111317' }}
      role="status"
    >
      <WifiOff className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
      <span>Offline modus — laatst geladen meldingen blijven zichtbaar.</span>
    </div>
  );
}
