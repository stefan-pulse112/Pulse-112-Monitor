import { useState } from 'react';
import {
  BatteryCharging,
  Bell,
  BellOff,
  CheckCircle2,
  Download,
  ExternalLink,
  Layers,
  LogIn,
  LogOut,
  MessageCircle,
  Monitor as MonitorIcon,
  Moon,
  Send,
  Share,
  Shield,
  Smartphone,
  Sun,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { User } from 'firebase/auth';
import { BetaFeedback, ChangelogEntry, PushPrefs, ThemeMode } from '../types/pulse';
import { APP_VERSION_CODE, APP_VERSION_NAME, PRIMARY_ADMIN_EMAIL } from '../lib/storage';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { useWebPush } from '../hooks/useWebPush';

interface SystemViewProps {
  themeMode: ThemeMode;
  onChangeTheme: (mode: ThemeMode) => void;
  pushPrefs: PushPrefs;
  onTogglePushEnabled: () => void;
  onTogglePushSound: () => void;
  onToggleInAppBanners: () => void;
  changelog: ChangelogEntry[];
  onSubmitFeedback: (category: BetaFeedback['category'], message: string, region: string) => Promise<void>;
  defaultRegion: string;
  user: User | null;
  isAdmin: boolean;
  authLoading: boolean;
  authError: string | null;
  onSignIn: () => void;
  onSignOut: () => void;
  syncError: string | null;
}

const CATEGORY_LABEL: Record<ChangelogEntry['category'], string> = {
  NEW: 'Nieuw',
  IMPROVED: 'Verbeterd',
  FIXED: 'Opgelost',
};

export function SystemView({
  themeMode,
  onChangeTheme,
  pushPrefs,
  onTogglePushEnabled,
  onTogglePushSound,
  onToggleInAppBanners,
  changelog,
  onSubmitFeedback,
  defaultRegion,
  user,
  isAdmin,
  authLoading,
  authError,
  onSignIn,
  onSignOut,
  syncError,
}: SystemViewProps) {
  const { isInstallable, isInstalled, install } = usePWAInstall();
  const webPush = useWebPush();
  const inAppBannersOn = Boolean(pushPrefs.inAppBanners);
  const [fbCategory, setFbCategory] = useState<BetaFeedback['category']>('idee');
  const [fbMessage, setFbMessage] = useState('');
  const [fbRegion, setFbRegion] = useState(defaultRegion || 'Nederland');
  const [fbSending, setFbSending] = useState(false);
  const [fbStatus, setFbStatus] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const publishedChangelog = changelog.filter((c) => c.visibility === 'published');
  const isOwner = user?.email?.toLowerCase() === PRIMARY_ADMIN_EMAIL.toLowerCase();

  const handleFeedbackSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = fbMessage.trim();
    if (!clean) return;
    setFbSending(true);
    setFbStatus(null);
    try {
      await onSubmitFeedback(fbCategory, clean, fbRegion.trim() || 'Nederland');
      setFbMessage('');
      setFbStatus({ type: 'ok', text: 'Feedback verzonden naar Firestore.' });
    } catch {
      setFbStatus({ type: 'err', text: 'Verzenden mislukt. Log in met Google en controleer je verbinding.' });
    } finally {
      setFbSending(false);
    }
  };

  return (
    <div className="pb-content-safe">
      <header className="sticky top-0 z-30 p112-surface border-b p112-border px-4 py-3 flex items-center justify-between gap-2">
        <h1 className="text-[15px] font-bold tracking-tight p112-text">Systeem</h1>
        <span className="text-xs font-mono-data p112-text-muted">{APP_VERSION_NAME}</span>
      </header>

      <div className="max-w-3xl mx-auto px-4 pt-4 space-y-4">
        {/* Google Account & Live Android Sync */}
        <section className="p112-surface border p112-border rounded-2xl p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-xs font-semibold p112-text">Account & live synchronisatie</h2>
            {user && (
              <span className="text-[11px] font-semibold" style={{ color: 'var(--p112-live)' }}>
                Verbonden
              </span>
            )}
          </div>

          {user ? (
            <div className="space-y-3">
              <div className="flex items-center gap-3">
                {user.photoURL ? (
                  <img
                    src={user.photoURL}
                    alt=""
                    referrerPolicy="no-referrer"
                    className="w-10 h-10 rounded-full shrink-0 border p112-border"
                  />
                ) : (
                  <div className="w-10 h-10 rounded-full p112-surface-variant flex items-center justify-center text-sm font-bold p112-text shrink-0">
                    {(user.displayName || user.email || '?').charAt(0).toUpperCase()}
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold p112-text truncate">
                    {user.displayName || 'Google-account'}
                  </p>
                  <p className="text-xs p112-text-muted truncate">{user.email}</p>
                  <p className="text-[11px] p112-text-muted mt-0.5 flex items-center gap-1">
                    {isAdmin && <Shield className="w-3 h-3" aria-hidden="true" />}
                    <span>
                      {isOwner
                        ? 'Hoofdbeheerder'
                        : isAdmin
                          ? 'Beheerder (co-admin)'
                          : 'Gebruiker'}
                    </span>
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={onSignOut}
                className="w-full min-h-[42px] rounded-xl p112-surface-variant border p112-border p112-text text-xs font-semibold inline-flex items-center justify-center gap-2 active:scale-[0.98] transition-transform"
              >
                <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
                Uitloggen
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              <p className="text-xs p112-text-muted leading-relaxed">
                Log in met je Google-account om favorieten, notities, updates en beheer live te synchroniseren met de Android-app.
              </p>
              <button
                type="button"
                onClick={onSignIn}
                disabled={authLoading}
                className="w-full min-h-[44px] rounded-xl p112-primary-bg text-xs font-semibold inline-flex items-center justify-center gap-2 active:scale-[0.98] transition-transform disabled:opacity-60"
              >
                <LogIn className="w-4 h-4" aria-hidden="true" />
                {authLoading ? 'Bezig met inloggen…' : 'Inloggen met Google'}
              </button>
            </div>
          )}

          {authError && (
            <p className="text-xs font-medium" style={{ color: 'var(--p112-prio1)' }}>
              {authError}
            </p>
          )}
          {syncError && (
            <p className="text-xs font-medium" style={{ color: 'var(--p112-prio1)' }}>
              {syncError}
            </p>
          )}
        </section>

        {/* Theme Selector */}
        <section className="p112-surface border p112-border rounded-2xl p-4 space-y-3">
          <div>
            <h2 className="text-xs font-semibold p112-text">Weergave & thema</h2>
            <p className="text-[11px] p112-text-muted mt-0.5">
              Paper & Slate (licht) of Matte Graphite (donker) — identiek aan Android.
            </p>
          </div>
          <div className="grid grid-cols-3 gap-2">
            {[
              { id: 'light' as ThemeMode, label: 'Licht', icon: Sun },
              { id: 'dark' as ThemeMode, label: 'Donker', icon: Moon },
              { id: 'system' as ThemeMode, label: 'Systeem', icon: MonitorIcon },
            ].map((opt) => {
              const Icon = opt.icon;
              const active = themeMode === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onChangeTheme(opt.id)}
                  aria-pressed={active}
                  className={`min-h-[46px] rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-1.5 border transition-all ${
                    active ? 'p112-primary-bg border-transparent' : 'p112-surface-variant p112-text p112-border'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" aria-hidden="true" />
                  {opt.label}
                </button>
              );
            })}
          </div>
        </section>

        {/* Compact Push Notification Controls */}
        <section className="p112-surface border p112-border rounded-2xl p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-xs font-semibold p112-text">Pushmeldingen</h2>
            <span
              className="text-[11px] font-semibold"
              style={{ color: pushPrefs.enabled ? 'var(--p112-live)' : 'var(--p112-text-muted)' }}
            >
              {pushPrefs.enabled ? 'Aan' : 'Uit'}
            </span>
          </div>

          <div className="flex items-center justify-between gap-3">
            <div className="flex items-start gap-2.5 min-w-0">
              {pushPrefs.enabled ? (
                <Bell className="w-4 h-4 p112-text-muted shrink-0 mt-0.5" aria-hidden="true" />
              ) : (
                <BellOff className="w-4 h-4 p112-text-muted shrink-0 mt-0.5" aria-hidden="true" />
              )}
              <div className="min-w-0">
                <p className="text-xs font-semibold p112-text">Meldingen ontvangen</p>
                <p className="text-[11px] p112-text-muted leading-snug mt-0.5">
                  Hoofdschakelaar voor P2000-, luchtsteun- en beheermeldingen.
                </p>
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={pushPrefs.enabled}
              aria-label="Pushmeldingen aan of uit"
              onClick={onTogglePushEnabled}
              className={`shrink-0 w-11 h-6 rounded-full p-0.5 transition-colors ${
                pushPrefs.enabled
                  ? 'p112-primary-bg'
                  : 'p112-surface-variant border p112-border'
              }`}
            >
              <span
                className={`block w-5 h-5 rounded-full transition-transform ${
                  pushPrefs.enabled
                    ? 'translate-x-5 bg-[var(--p112-primary-text)]'
                    : 'translate-x-0 bg-[var(--p112-text-muted)]'
                }`}
              />
            </button>
          </div>

          <div className="flex items-center justify-between gap-3 pt-3 border-t p112-border">
            <div className="flex items-start gap-2.5 min-w-0">
              {pushPrefs.sound ? (
                <Volume2 className="w-4 h-4 p112-text-muted shrink-0 mt-0.5" aria-hidden="true" />
              ) : (
                <VolumeX className="w-4 h-4 p112-text-muted shrink-0 mt-0.5" aria-hidden="true" />
              )}
              <div className="min-w-0">
                <p className="text-xs font-semibold p112-text">Geluid bij melding</p>
                <p className="text-[11px] p112-text-muted leading-snug mt-0.5">
                  Subtiel meldingsgeluid bij nieuwe live meldingen in de app.
                </p>
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={pushPrefs.sound}
              aria-label="Meldingsgeluid aan of uit"
              disabled={!pushPrefs.enabled}
              onClick={onTogglePushSound}
              className={`shrink-0 w-11 h-6 rounded-full p-0.5 transition-colors disabled:opacity-45 ${
                pushPrefs.sound && pushPrefs.enabled
                  ? 'p112-primary-bg'
                  : 'p112-surface-variant border p112-border'
              }`}
            >
              <span
                className={`block w-5 h-5 rounded-full transition-transform ${
                  pushPrefs.sound && pushPrefs.enabled
                    ? 'translate-x-5 bg-[var(--p112-primary-text)]'
                    : 'translate-x-0 bg-[var(--p112-text-muted)]'
                }`}
              />
            </button>
          </div>

          <div className="flex items-center justify-between gap-3 pt-3 border-t p112-border">
            <div className="flex items-start gap-2.5 min-w-0">
              <Layers className="w-4 h-4 p112-text-muted shrink-0 mt-0.5" aria-hidden="true" />
              <div className="min-w-0">
                <p className="text-xs font-semibold p112-text">Live melding-banner tonen in de app</p>
                <p className="text-[11px] p112-text-muted leading-snug mt-0.5">
                  Standaard uit zodat de feed rustig blijft. Belangrijke beheermeldingen blijven wel zichtbaar.
                </p>
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={inAppBannersOn}
              aria-label="Live melding-banner tonen in de app"
              disabled={!pushPrefs.enabled}
              onClick={onToggleInAppBanners}
              className={`shrink-0 w-11 h-6 rounded-full p-0.5 transition-colors disabled:opacity-45 ${
                inAppBannersOn && pushPrefs.enabled
                  ? 'p112-primary-bg'
                  : 'p112-surface-variant border p112-border'
              }`}
            >
              <span
                className={`block w-5 h-5 rounded-full transition-transform ${
                  inAppBannersOn && pushPrefs.enabled
                    ? 'translate-x-5 bg-[var(--p112-primary-text)]'
                    : 'translate-x-0 bg-[var(--p112-text-muted)]'
                }`}
              />
            </button>
          </div>

          {/* Server Web Push (achtergrond) */}
          <div className="pt-3 border-t p112-border space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-semibold p112-text">Achtergrond-push (Web Push)</p>
              <span
                className="text-[11px] font-semibold"
                style={{ color: webPush.subscribed ? 'var(--p112-live)' : 'var(--p112-text-muted)' }}
              >
                {webPush.subscribed ? 'Actief' : webPush.configured ? 'Uit' : 'Niet geconfigureerd'}
              </span>
            </div>
            <p className="text-[11px] p112-text-muted leading-relaxed">
              {webPush.configured
                ? 'Ontvang meldingen ook wanneer de app gesloten is op dit apparaat.'
                : 'Live meldingen werken automatisch zolang de app geopend of actief is. Voor push bij volledig gesloten app moet de server voorzien zijn van VAPID-sleutels.'}
            </p>
            {webPush.supported && webPush.configured && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={webPush.busy || !pushPrefs.enabled}
                  onClick={() => void (webPush.subscribed ? webPush.unsubscribe() : webPush.subscribe())}
                  className="flex-1 min-h-[40px] px-3 rounded-xl p112-primary-bg text-xs font-semibold disabled:opacity-50"
                >
                  {webPush.busy
                    ? 'Bezig…'
                    : webPush.subscribed
                      ? 'Uitschakelen'
                      : 'Activeer op dit apparaat'}
                </button>
                {webPush.subscribed && (
                  <button
                    type="button"
                    disabled={webPush.busy}
                    onClick={() => void webPush.sendTest()}
                    className="min-h-[40px] px-3 rounded-xl p112-surface-variant border p112-border p112-text text-xs font-semibold disabled:opacity-50"
                  >
                    Test
                  </button>
                )}
              </div>
            )}
            {webPush.statusText && (
              <p className="text-[11px] p112-text-muted">{webPush.statusText}</p>
            )}
          </div>

          {/* Tip / uitleg achtergrondmeldingen iOS & Android */}
          <div className="pt-3 border-t p112-border space-y-2 rounded-xl">
            <div className="flex items-center gap-2">
              <BatteryCharging className="w-4 h-4 p112-text-muted shrink-0" aria-hidden="true" />
              <p className="text-xs font-semibold p112-text">Tip: betrouwbare meldingen op de achtergrond</p>
            </div>
            <ul className="space-y-1.5 text-[11px] p112-text-muted leading-relaxed pl-1">
              <li>
                <strong className="p112-text">iPhone / iOS (16.4+):</strong> open in Safari, tik op{' '}
                <strong className="p112-text">Deel → Zet op beginscherm</strong> en open de app vanaf je beginscherm om pushmeldingen te kunnen ontvangen.
              </li>
              <li>
                <strong className="p112-text">Android:</strong> zet batterijbeperking voor je browser of de Pulse 112-app op{' '}
                <strong className="p112-text">Geen beperkingen</strong> (Instellingen → Apps → Batterij) zodat live updates niet worden gepauzeerd.
              </li>
            </ul>
          </div>

          {typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'denied' && (
            <p className="text-[11px] pt-1" style={{ color: 'var(--p112-prio1)' }}>
              Meldingen zijn geblokkeerd in je browserinstellingen. Sta ze handmatig toe voor browsernotificaties.
            </p>
          )}
        </section>

        {/* iPhone Web Install Status */}
        <section className="p112-surface border p112-border rounded-2xl p-4 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Smartphone className="w-4 h-4 p112-text" aria-hidden="true" />
              <h2 className="text-xs font-semibold p112-text">iPhone Web Install (PWA)</h2>
            </div>
            {isInstalled && (
              <span className="text-[11px] font-semibold inline-flex items-center gap-1" style={{ color: 'var(--p112-live)' }}>
                <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                Geïnstalleerd
              </span>
            )}
          </div>
          {isInstalled ? (
            <p className="text-xs p112-text-muted leading-relaxed">
              Pulse 112 Monitor draait als losse web-app vanaf je beginscherm met volledige safe-area ondersteuning.
            </p>
          ) : (
            <>
              <p className="text-xs p112-text-muted leading-relaxed flex items-start gap-2">
                <Share className="w-4 h-4 shrink-0 mt-0.5 p112-text" aria-hidden="true" />
                <span>
                  Tik in Safari op <strong className="p112-text">Deel</strong> →{' '}
                  <strong className="p112-text">Zet op beginscherm</strong> om Pulse 112 Monitor als app te installeren.
                </span>
              </p>
              {isInstallable && (
                <button
                  type="button"
                  onClick={install}
                  className="w-full min-h-[44px] rounded-xl p112-primary-bg text-xs font-semibold inline-flex items-center justify-center gap-2"
                >
                  <Download className="w-4 h-4" aria-hidden="true" />
                  Direct installeren
                </button>
              )}
            </>
          )}
        </section>

        {/* Wat is er nieuw? (changelog_updates) */}
        <section className="p112-surface border p112-border rounded-2xl p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-xs font-semibold p112-text">Wat is er nieuw?</h2>
            <span className="text-[11px] font-mono-data p112-text-muted">
              {publishedChangelog.length} updates
            </span>
          </div>
          {publishedChangelog.length === 0 ? (
            <p className="text-xs p112-text-muted">Nog geen gepubliceerde updates gevonden.</p>
          ) : (
            <div className="divide-y p112-border">
              {publishedChangelog.map((entry) => (
                <div key={entry.id} className="py-3 first:pt-0 last:pb-0">
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="font-semibold p112-text">
                      {entry.versionLabel} · {CATEGORY_LABEL[entry.category]}
                    </span>
                    <span className="p112-text-muted font-mono-data">{entry.dateLabel}</span>
                  </div>
                  <p className="text-sm font-semibold p112-text mt-1">{entry.itemTitle || entry.headline}</p>
                  <p className="text-xs p112-text-muted mt-0.5 leading-relaxed">{entry.description}</p>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Feedback Sturen */}
        <section className="p112-surface border p112-border rounded-2xl p-4 space-y-3">
          <h2 className="text-xs font-semibold p112-text">Feedback sturen</h2>
          <form onSubmit={handleFeedbackSubmit} className="space-y-3">
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] p112-text-muted mb-1">Categorie</label>
                <select
                  value={fbCategory}
                  onChange={(e) => setFbCategory(e.target.value as BetaFeedback['category'])}
                  className="w-full h-10 px-3 rounded-xl p112-surface-variant border p112-border text-xs p112-text"
                >
                  <option value="idee">Idee / functie</option>
                  <option value="bug">Bug / fout</option>
                  <option value="kaart">Kaart / Rit-HUD</option>
                  <option value="overig">Overig</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] p112-text-muted mb-1">Regio</label>
                <input
                  type="text"
                  value={fbRegion}
                  onChange={(e) => setFbRegion(e.target.value)}
                  className="w-full h-10 px-3 rounded-xl p112-surface-variant border p112-border text-xs p112-text"
                />
              </div>
            </div>
            <textarea
              rows={3}
              required
              value={fbMessage}
              onChange={(e) => setFbMessage(e.target.value)}
              placeholder={user ? 'Beschrijf je melding of suggestie…' : 'Log eerst in met Google om feedback te versturen…'}
              className="w-full px-3 py-2.5 rounded-xl p112-surface-variant border p112-border text-xs p112-text placeholder:text-[var(--p112-text-muted)] resize-none"
            />
            <div className="flex items-center justify-between gap-2">
              <span
                className="text-xs font-medium"
                style={{ color: fbStatus?.type === 'err' ? 'var(--p112-prio1)' : 'var(--p112-live)' }}
              >
                {fbStatus?.text || ''}
              </span>
              <button
                type="submit"
                disabled={fbSending || !user}
                className="min-h-[42px] px-4 rounded-xl p112-primary-bg text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
              >
                <Send className="w-3.5 h-3.5" aria-hidden="true" />
                {fbSending ? 'Bezig…' : 'Versturen'}
              </button>
            </div>
          </form>
        </section>

        {/* Community */}
        <section className="p112-surface border p112-border rounded-2xl p-4 space-y-3">
          <div>
            <h2 className="text-xs font-semibold p112-text">Community</h2>
            <p className="text-xs p112-text-muted mt-1 leading-relaxed">
              Join onze Discord-server of volg @pulse112monitor voor updates en nieuws.
            </p>
          </div>
          <a
            href="https://discord.gg/rfr667ZUgr"
            target="_blank"
            rel="noopener noreferrer"
            className="w-full min-h-[46px] px-4 rounded-xl p112-primary-bg text-sm font-semibold inline-flex items-center justify-center gap-2 active:scale-[0.98] transition-transform"
          >
            <MessageCircle className="w-4 h-4" aria-hidden="true" />
            <span>Discord-server</span>
            <ExternalLink className="w-3.5 h-3.5 opacity-80" aria-hidden="true" />
          </a>
          <div className="grid grid-cols-2 gap-2.5">
            <a
              href="https://www.instagram.com/pulse112monitor/"
              target="_blank"
              rel="noopener noreferrer"
              className="min-h-[44px] px-3 rounded-xl p112-surface-variant border p112-border p112-text text-xs font-semibold flex flex-col items-center justify-center leading-tight active:scale-[0.98] transition-transform"
            >
              <span>Instagram</span>
              <span className="text-[10px] font-normal p112-text-muted mt-0.5">@pulse112monitor</span>
            </a>
            <a
              href="https://www.tiktok.com/@pulse112monitor"
              target="_blank"
              rel="noopener noreferrer"
              className="min-h-[44px] px-3 rounded-xl p112-surface-variant border p112-border p112-text text-xs font-semibold flex flex-col items-center justify-center leading-tight active:scale-[0.98] transition-transform"
            >
              <span>TikTok</span>
              <span className="text-[10px] font-normal p112-text-muted mt-0.5">@pulse112monitor</span>
            </a>
          </div>
        </section>

        {/* Version footer directly below Community */}
        <footer className="pt-1 pb-2 text-center">
          <p className="text-[11px] font-medium p112-text-muted font-mono-data">
            Pulse 112 Monitor • v{APP_VERSION_NAME} (build {APP_VERSION_CODE})
          </p>
        </footer>
      </div>
    </div>
  );
}
