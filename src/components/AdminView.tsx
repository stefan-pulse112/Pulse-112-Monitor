import { useState } from 'react';
import { Play, Plus, Radio, Route as RouteIcon, Send, ShieldAlert, Trash2 } from 'lucide-react';
import {
  AdminBroadcast,
  AdminDirectoryEntry,
  AppConfigGlobal,
  BetaAccessRecord,
  BetaFeedback,
  BetaInvite,
  BroadcastPriority,
  ChangelogCategory,
  ChangelogEntry,
} from '../types/pulse';
import { PRIMARY_ADMIN_EMAIL } from '../lib/storage';
import { isSafeHttpsOrEmpty, sanitizeHttpsUrl } from '../lib/urlSafety';
import { LIVESTREAM_PACE_PRESETS, type LivestreamPace } from './LivestreamHud';

interface AdminViewProps {
  currentEmail: string;
  invites: BetaInvite[];
  onCreateInvite: (code: string, note: string, maxUses: number) => Promise<void>;
  onToggleInvite: (code: string, active: boolean) => Promise<void>;
  onDeleteInvite: (code: string) => Promise<void>;
  testers: BetaAccessRecord[];
  onUpdateTesterStatus: (userId: string, status: BetaAccessRecord['status']) => Promise<void>;
  changelog: ChangelogEntry[];
  onPublishChangelog: (entry: Omit<ChangelogEntry, 'id' | 'createdAt' | 'updatedAt'>) => Promise<void>;
  onDeleteChangelog: (id: string) => Promise<void>;
  broadcasts: AdminBroadcast[];
  onSendBroadcast: (input: { title: string; message: string; priority: BroadcastPriority }) => Promise<void>;
  onDeleteBroadcast: (id: string) => Promise<void>;
  config: AppConfigGlobal;
  onSaveConfig: (next: AppConfigGlobal) => Promise<void>;
  admins: AdminDirectoryEntry[];
  onAddCoAdmin: (email: string) => Promise<void>;
  onRemoveCoAdmin: (id: string) => Promise<void>;
  feedback: BetaFeedback[];
  onDeleteFeedback: (id: string) => Promise<void>;
  livestreamEnabled: boolean;
  livestreamFilterMode: 'all' | 'filtered';
  livestreamPace: LivestreamPace;
  livestreamQueueCount: number;
  hasLiveIncidents: boolean;
  onToggleLivestream: (next: boolean) => void;
  onChangeLivestreamFilterMode: (mode: 'all' | 'filtered') => void;
  onChangeLivestreamPace: (pace: LivestreamPace) => void;
  onTestLivestreamLatest: () => void;
}

type AdminTab = 'codes' | 'testers' | 'updates' | 'push' | 'live' | 'beheer';

export function AdminView({
  currentEmail,
  invites,
  onCreateInvite,
  onToggleInvite,
  onDeleteInvite,
  testers,
  onUpdateTesterStatus,
  changelog,
  onPublishChangelog,
  onDeleteChangelog,
  broadcasts,
  onSendBroadcast,
  onDeleteBroadcast,
  config,
  onSaveConfig,
  admins,
  onAddCoAdmin,
  onRemoveCoAdmin,
  feedback,
  onDeleteFeedback,
  livestreamEnabled,
  livestreamFilterMode,
  livestreamPace,
  livestreamQueueCount,
  hasLiveIncidents,
  onToggleLivestream,
  onChangeLivestreamFilterMode,
  onChangeLivestreamPace,
  onTestLivestreamLatest,
}: AdminViewProps) {
  const [tab, setTab] = useState<AdminTab>('codes');
  const [statusMsg, setStatusMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Codes form
  const [newCode, setNewCode] = useState('');
  const [newNote, setNewNote] = useState('');
  const [newMaxUses, setNewMaxUses] = useState(10);

  // Updates form
  const [clVersion, setClVersion] = useState('v2.4.1');
  const [clCategory, setClCategory] = useState<ChangelogCategory>('NEW');
  const [clTitle, setClTitle] = useState('');
  const [clDesc, setClDesc] = useState('');

  // Push broadcast form (admin_broadcasts — immutable: create & delete only)
  const [bcTitle, setBcTitle] = useState('');
  const [bcMessage, setBcMessage] = useState('');
  const [bcPriority, setBcPriority] = useState<BroadcastPriority>('INFO');

  // Co-admin form
  const [coAdminEmail, setCoAdminEmail] = useState('');

  // Local draft for announcement/URL inputs before save
  const [draftBanner, setDraftBanner] = useState(config.announcementBanner);
  const [draftMinVer, setDraftMinVer] = useState(config.minVersionCode);
  const [draftUrl, setDraftUrl] = useState(config.downloadUrl);

  const formatActionError = (err: unknown): string => {
    if (err instanceof Error) {
      const raw = err.message || '';
      try {
        const parsed = JSON.parse(raw) as { error?: string; path?: string; operationType?: string };
        if (parsed && parsed.error) {
          const where = parsed.path ? ` (${parsed.path})` : '';
          return `Firestore geweigerd${where}: ${parsed.error}`;
        }
      } catch {
        // Plain validation/network error message
      }
      if (raw.trim()) return raw;
    }
    return 'Actie geweigerd door Firestore of netwerkfout.';
  };

  const generateInviteCode = (): string => {
    const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    const chunk = () =>
      Array.from({ length: 4 }, () => alphabet[Math.floor(Math.random() * alphabet.length)]).join('');
    return `PULSE-${chunk()}-${chunk()}`;
  };

  const runAction = async (fn: () => Promise<void>, okText: string) => {
    setStatusMsg(null);
    try {
      await fn();
      setStatusMsg({ type: 'ok', text: okText });
      window.setTimeout(() => setStatusMsg(null), 2500);
    } catch (err) {
      setStatusMsg({ type: 'err', text: formatActionError(err) });
    }
  };

  const handleAddInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = newCode.trim().toUpperCase().replace(/\s+/g, '-');
    const code = cleaned || generateInviteCode();
    if (!/^[A-Z0-9\-]{4,32}$/.test(code)) {
      setStatusMsg({
        type: 'err',
        text: 'Code mag alleen hoofdletters (A–Z), cijfers (0–9) en streepjes (-) bevatten (4–32 tekens).',
      });
      return;
    }
    await runAction(async () => {
      await onCreateInvite(
        code,
        newNote.trim().slice(0, 120),
        Math.max(1, Math.min(1000, Math.trunc(Number(newMaxUses) || 10)))
      );
      setNewCode('');
      setNewNote('');
    }, `Code ${code} opgeslagen in Firestore.`);
  };

  const handleAddChangelog = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!clTitle.trim()) return;
    const dateLabel = new Date().toLocaleDateString('nl-NL', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
    await runAction(async () => {
      await onPublishChangelog({
        versionLabel: clVersion.trim() || 'v2.4.x',
        dateLabel,
        headline: clTitle.trim(),
        category: clCategory,
        itemTitle: clTitle.trim(),
        description: clDesc.trim(),
        visibility: 'published',
        createdByUid: '',
      });
      setClTitle('');
      setClDesc('');
    }, 'Update gepubliceerd in changelog_updates.');
  };

  const handleAddCoAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    const email = coAdminEmail.trim().toLowerCase();
    if (!email || !email.includes('@')) return;
    await runAction(async () => {
      await onAddCoAdmin(email);
      setCoAdminEmail('');
    }, 'Co-beheerder toegevoegd.');
  };

  const handleSendBroadcast = async (e: React.FormEvent) => {
    e.preventDefault();
    const title = bcTitle.trim();
    const message = bcMessage.trim();
    if (title.length < 2 || title.length > 100) {
      setStatusMsg({ type: 'err', text: 'Titel moet tussen 2 en 100 tekens zijn.' });
      return;
    }
    if (message.length < 2 || message.length > 500) {
      setStatusMsg({ type: 'err', text: 'Bericht moet tussen 2 en 500 tekens zijn.' });
      return;
    }
    await runAction(async () => {
      await onSendBroadcast({ title, message, priority: bcPriority });
      setBcTitle('');
      setBcMessage('');
      setBcPriority('INFO');
    }, 'Pushmelding verstuurd via admin_broadcasts.');
  };

  return (
    <div className="pb-content-safe">
      <header className="sticky top-0 z-30 p112-surface border-b p112-border px-4 py-3 flex items-center justify-between gap-2">
        <div className="min-w-0">
          <h1 className="text-[15px] font-bold tracking-tight p112-text">Beheerderportaal</h1>
          <p className="text-[11px] p112-text-muted truncate">{currentEmail} · Live Firestore</p>
        </div>
      </header>

      <div className="max-w-3xl mx-auto px-4 pt-3 space-y-4">
        {/* 6 Tabs */}
        <div className="grid grid-cols-6 gap-1 p-1 rounded-2xl p112-surface-variant border p112-border">
          {(
            [
              { id: 'codes', label: 'Codes' },
              { id: 'testers', label: 'Testers' },
              { id: 'updates', label: 'Updates' },
              { id: 'push', label: 'Push' },
              { id: 'live', label: 'Live' },
              { id: 'beheer', label: 'Beheer' },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`min-h-[40px] px-0.5 rounded-xl text-[10px] sm:text-xs font-semibold transition-all whitespace-nowrap inline-flex items-center justify-center gap-1 ${
                tab === t.id ? 'p112-primary-bg' : 'p112-text-muted'
              }`}
            >
              {t.id === 'live' && livestreamEnabled && (
                <span
                  className="w-1.5 h-1.5 rounded-full animate-pulse shrink-0"
                  style={{ backgroundColor: tab === 'live' ? 'currentColor' : 'var(--p112-prio1)' }}
                  aria-hidden="true"
                />
              )}
              {t.label}
            </button>
          ))}
        </div>

        {statusMsg && (
          <div
            className="p112-surface border rounded-xl px-3.5 py-2 text-xs font-medium"
            style={{
              borderColor: statusMsg.type === 'err' ? 'var(--p112-prio1)' : 'var(--p112-live)',
              color: statusMsg.type === 'err' ? 'var(--p112-prio1)' : 'var(--p112-live)',
            }}
          >
            {statusMsg.text}
          </div>
        )}

        {/* Tab 1: Codes (beta_invites) */}
        {tab === 'codes' && (
          <div className="space-y-3">
            <form onSubmit={handleAddInvite} className="p112-surface border p112-border rounded-2xl p-4 space-y-2.5">
              <h2 className="text-xs font-semibold p112-text">Nieuwe invitecode</h2>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  maxLength={32}
                  value={newCode}
                  onChange={(e) => setNewCode(e.target.value)}
                  placeholder="Code (optioneel)"
                  className="h-10 px-3 rounded-xl p112-surface-variant border p112-border text-xs font-mono-data p112-text uppercase"
                />
                <input
                  type="number"
                  min={1}
                  max={1000}
                  value={newMaxUses}
                  onChange={(e) => setNewMaxUses(Number(e.target.value))}
                  className="h-10 px-3 rounded-xl p112-surface-variant border p112-border text-xs font-mono-data p112-text"
                />
              </div>
              <input
                type="text"
                maxLength={120}
                value={newNote}
                onChange={(e) => setNewNote(e.target.value)}
                placeholder="Notitie / groep (max. 120 tekens)"
                className="w-full h-10 px-3 rounded-xl p112-surface-variant border p112-border text-xs p112-text"
              />
              <button
                type="submit"
                className="w-full min-h-[42px] rounded-xl p112-primary-bg text-xs font-semibold inline-flex items-center justify-center gap-1.5"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                Code aanmaken
              </button>
            </form>

            {invites.length === 0 ? (
              <p className="text-xs p112-text-muted text-center py-6">Geen uitnodigingscodes in Firestore.</p>
            ) : (
              invites.map((inv) => (
                <div key={inv.code} className="p112-surface border p112-border rounded-2xl p-3.5 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-bold font-mono-data p112-text">{inv.code}</p>
                    <p className="text-xs p112-text-muted truncate">
                      {[inv.note.trim(), `${inv.usedCount}/${inv.maxUses} gebruikt`, inv.active ? 'Actief' : 'Gepauzeerd']
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => runAction(() => onToggleInvite(inv.code, !inv.active), inv.active ? 'Code gepauzeerd.' : 'Code geactiveerd.')}
                      className="h-9 px-2.5 rounded-xl p112-surface-variant text-xs font-semibold p112-text"
                    >
                      {inv.active ? 'Pauzeer' : 'Activeer'}
                    </button>
                    <button
                      type="button"
                      onClick={() => runAction(() => onDeleteInvite(inv.code), 'Code verwijderd.')}
                      aria-label="Verwijder code"
                      className="w-9 h-9 rounded-xl p112-surface-variant flex items-center justify-center"
                      style={{ color: 'var(--p112-prio1)' }}
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {/* Tab 2: Testers (beta_access) */}
        {tab === 'testers' && (
          <div className="space-y-3">
            {testers.length === 0 ? (
              <p className="text-xs p112-text-muted text-center py-6">Nog geen testers in beta_access.</p>
            ) : (
              testers.map((tester) => (
                <div key={tester.userId} className="p112-surface border p112-border rounded-2xl p-4 space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold p112-text truncate">{tester.displayName}</p>
                      <p className="text-xs p112-text-muted truncate">{tester.email}</p>
                      <p className="text-[11px] font-mono-data p112-text-muted mt-1">
                        {tester.deviceModel} · {tester.appVersionName} · {tester.inviteCode}
                      </p>
                    </div>
                    <select
                      value={tester.status}
                      onChange={(e) =>
                        runAction(
                          () => onUpdateTesterStatus(tester.userId, e.target.value as BetaAccessRecord['status']),
                          'Status bijgewerkt.'
                        )
                      }
                      className="h-9 px-2.5 rounded-xl p112-surface-variant border p112-border text-xs font-semibold p112-text"
                    >
                      <option value="active">Actief</option>
                      <option value="revoked">Ingetrokken</option>
                    </select>
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {/* Tab 3: Updates (changelog_updates) */}
        {tab === 'updates' && (
          <div className="space-y-3">
            <form onSubmit={handleAddChangelog} className="p112-surface border p112-border rounded-2xl p-4 space-y-2.5">
              <h2 className="text-xs font-semibold p112-text">Nieuwe update publiceren</h2>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  value={clVersion}
                  onChange={(e) => setClVersion(e.target.value)}
                  placeholder="Versie (bijv. v2.4.1)"
                  className="h-10 px-3 rounded-xl p112-surface-variant border p112-border text-xs font-mono-data p112-text"
                />
                <select
                  value={clCategory}
                  onChange={(e) => setClCategory(e.target.value as ChangelogCategory)}
                  className="h-10 px-3 rounded-xl p112-surface-variant border p112-border text-xs p112-text"
                >
                  <option value="NEW">NEW</option>
                  <option value="IMPROVED">IMPROVED</option>
                  <option value="FIXED">FIXED</option>
                </select>
              </div>
              <input
                type="text"
                required
                value={clTitle}
                onChange={(e) => setClTitle(e.target.value)}
                placeholder="Titel van de wijziging"
                className="w-full h-10 px-3 rounded-xl p112-surface-variant border p112-border text-xs p112-text"
              />
              <textarea
                rows={2}
                value={clDesc}
                onChange={(e) => setClDesc(e.target.value)}
                placeholder="Korte beschrijving…"
                className="w-full px-3 py-2 rounded-xl p112-surface-variant border p112-border text-xs p112-text resize-none"
              />
              <button
                type="submit"
                className="w-full min-h-[42px] rounded-xl p112-primary-bg text-xs font-semibold inline-flex items-center justify-center gap-1.5"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                Publiceren
              </button>
            </form>

            {changelog.map((entry) => (
              <div key={entry.id} className="p112-surface border p112-border rounded-2xl p-3.5 flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-[11px] font-mono-data p112-text-muted">
                    {entry.versionLabel} · {entry.category} · {entry.dateLabel}
                  </p>
                  <p className="text-sm font-semibold p112-text mt-0.5">{entry.itemTitle}</p>
                  <p className="text-xs p112-text-muted mt-0.5">{entry.description}</p>
                </div>
                <button
                  type="button"
                  onClick={() => runAction(() => onDeleteChangelog(entry.id), 'Update verwijderd.')}
                  aria-label="Verwijder update"
                  className="shrink-0 w-9 h-9 rounded-xl p112-surface-variant flex items-center justify-center"
                  style={{ color: 'var(--p112-prio1)' }}
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
        )}

        {/* Tab 4: Push (admin_broadcasts — immutable: create & delete only) */}
        {tab === 'push' && (
          <div className="space-y-3">
            <form onSubmit={handleSendBroadcast} className="p112-surface border p112-border rounded-2xl p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-xs font-semibold p112-text">Pushmelding versturen</h2>
                <span className="text-[10px] font-mono-data p112-text-muted">admin_broadcasts</span>
              </div>
              <p className="text-[11px] p112-text-muted leading-relaxed">
                Gebruikers met de app open krijgen direct een melding; overige gebruikers zien deze bij het eerstvolgende openen.
              </p>
              <div className="grid grid-cols-3 gap-1.5">
                {(
                  [
                    { id: 'INFO', label: 'INFO' },
                    { id: 'IMPORTANT', label: 'BELANGRIJK' },
                    { id: 'URGENT', label: 'URGENT' },
                  ] as const
                ).map((pr) => (
                  <button
                    key={pr.id}
                    type="button"
                    onClick={() => setBcPriority(pr.id)}
                    aria-pressed={bcPriority === pr.id}
                    className={`min-h-[38px] rounded-xl text-[11px] font-bold border transition-all ${
                      bcPriority === pr.id
                        ? 'p112-primary-bg border-transparent'
                        : 'p112-surface-variant p112-text-muted p112-border'
                    }`}
                  >
                    {pr.label}
                  </button>
                ))}
              </div>
              <div>
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={100}
                  value={bcTitle}
                  onChange={(e) => setBcTitle(e.target.value)}
                  placeholder="Titel (2–100 tekens)"
                  className="w-full h-10 px-3 rounded-xl p112-surface-variant border p112-border text-xs p112-text placeholder:text-[var(--p112-text-muted)]"
                />
                <p className="text-[10px] font-mono-data p112-text-muted text-right mt-0.5">
                  {bcTitle.trim().length}/100
                </p>
              </div>
              <div>
                <textarea
                  rows={3}
                  required
                  minLength={2}
                  maxLength={500}
                  value={bcMessage}
                  onChange={(e) => setBcMessage(e.target.value)}
                  placeholder="Bericht aan alle ingelogde testers (2–500 tekens)…"
                  className="w-full px-3 py-2 rounded-xl p112-surface-variant border p112-border text-xs p112-text placeholder:text-[var(--p112-text-muted)] resize-none"
                />
                <p className="text-[10px] font-mono-data p112-text-muted text-right mt-0.5">
                  {bcMessage.trim().length}/500
                </p>
              </div>
              <button
                type="submit"
                className="w-full min-h-[42px] rounded-xl p112-primary-bg text-xs font-semibold inline-flex items-center justify-center gap-1.5"
              >
                <Send className="w-3.5 h-3.5" aria-hidden="true" />
                Verstuur melding
              </button>
            </form>

            {broadcasts.length === 0 ? (
              <p className="text-xs p112-text-muted text-center py-6">Nog geen verstuurde pushmeldingen.</p>
            ) : (
              broadcasts.map((bc) => {
                const prioColor =
                  bc.priority === 'URGENT'
                    ? 'var(--p112-prio1)'
                    : bc.priority === 'IMPORTANT'
                      ? 'var(--p112-brandweer)'
                      : 'var(--p112-politie)';
                const prioLabel =
                  bc.priority === 'URGENT'
                    ? 'URGENT'
                    : bc.priority === 'IMPORTANT'
                      ? 'BELANGRIJK'
                      : 'INFO';
                return (
                  <div
                    key={bc.id}
                    className="p112-surface border p112-border rounded-2xl p-3.5 flex items-start justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <p className="text-[11px] font-mono-data p112-text-muted">
                        <span className="font-bold" style={{ color: prioColor }}>{prioLabel}</span>
                        {' · '}
                        {bc.createdAt
                          ? new Date(bc.createdAt).toLocaleString('nl-NL', {
                              day: '2-digit',
                              month: 'short',
                              hour: '2-digit',
                              minute: '2-digit',
                            })
                          : 'Zojuist'}
                        {' · '}
                        {bc.createdByEmail}
                      </p>
                      <p className="text-sm font-semibold p112-text mt-0.5 break-words">{bc.title}</p>
                      <p className="text-xs p112-text-muted mt-0.5 whitespace-pre-wrap break-words">
                        {bc.message}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => runAction(() => onDeleteBroadcast(bc.id), 'Melding verwijderd.')}
                      aria-label="Verwijder pushmelding"
                      className="shrink-0 w-9 h-9 rounded-xl p112-surface-variant flex items-center justify-center"
                      style={{ color: 'var(--p112-prio1)' }}
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                );
              })
            )}
          </div>
        )}

        {/* Tab 5: Beheer (app_config/global, admin_directory, beta_feedback) */}
        {tab === 'beheer' && (
          <div className="space-y-4">
            <section className="p112-surface border p112-border rounded-2xl p-4 space-y-3">
              <h2 className="text-xs font-semibold p112-text">Globale instellingen (app_config/global)</h2>
              <div className="flex items-center justify-between gap-3">
                <span className="text-xs p112-text">Beta-toegangspoort vereist</span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={config.betaGateRequired}
                  onClick={() =>
                    runAction(
                      () => onSaveConfig({ ...config, betaGateRequired: !config.betaGateRequired, updatedAt: Date.now() }),
                      'Instelling opgeslagen.'
                    )
                  }
                  className={`w-11 h-6 rounded-full p-0.5 transition-colors ${config.betaGateRequired ? 'p112-primary-bg' : 'p112-surface-variant border p112-border'}`}
                >
                  <span className={`block w-5 h-5 rounded-full transition-transform ${config.betaGateRequired ? 'translate-x-5 bg-[var(--p112-primary-text)]' : 'translate-x-0 bg-[var(--p112-text-muted)]'}`} />
                </button>
              </div>
              <div className="flex items-center justify-between gap-3">
                <span className="text-xs p112-text">Onderhoudsmodus</span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={config.maintenanceMode}
                  onClick={() =>
                    runAction(
                      () => onSaveConfig({ ...config, maintenanceMode: !config.maintenanceMode, updatedAt: Date.now() }),
                      'Onderhoudsmodus bijgewerkt.'
                    )
                  }
                  className={`w-11 h-6 rounded-full p-0.5 transition-colors ${config.maintenanceMode ? 'p112-primary-bg' : 'p112-surface-variant border p112-border'}`}
                >
                  <span className={`block w-5 h-5 rounded-full transition-transform ${config.maintenanceMode ? 'translate-x-5 bg-[var(--p112-primary-text)]' : 'translate-x-0 bg-[var(--p112-text-muted)]'}`} />
                </button>
              </div>
              <div>
                <label className="block text-[11px] p112-text-muted mb-1">Aankondigingsbalk in Monitor</label>
                <input
                  type="text"
                  value={draftBanner}
                  onChange={(e) => setDraftBanner(e.target.value)}
                  placeholder="Optioneel bericht bovenaan de live feed…"
                  className="w-full h-10 px-3 rounded-xl p112-surface-variant border p112-border text-xs p112-text"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[11px] p112-text-muted mb-1">Min. versiecode</label>
                  <input
                    type="number"
                    value={draftMinVer}
                    onChange={(e) => setDraftMinVer(Number(e.target.value) || 0)}
                    className="w-full h-10 px-3 rounded-xl p112-surface-variant border p112-border text-xs font-mono-data p112-text"
                  />
                </div>
                <div>
                  <label className="block text-[11px] p112-text-muted mb-1">Download-URL</label>
                  <input
                    type="url"
                    value={draftUrl}
                    onChange={(e) => setDraftUrl(e.target.value)}
                    placeholder="https://…"
                    className="w-full h-10 px-3 rounded-xl p112-surface-variant border p112-border text-xs p112-text"
                  />
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  if (!isSafeHttpsOrEmpty(draftUrl)) {
                    setStatusMsg({
                      type: 'err',
                      text: 'Download-URL moet beginnen met https:// en mag geen spaties bevatten.',
                    });
                    return;
                  }
                  const cleanUrl = draftUrl.trim() ? sanitizeHttpsUrl(draftUrl.trim()) : '';
                  void runAction(
                    () =>
                      onSaveConfig({
                        ...config,
                        announcementBanner: draftBanner,
                        minVersionCode: draftMinVer,
                        downloadUrl: cleanUrl,
                        updatedAt: Date.now(),
                      }),
                    'Globale instellingen opgeslagen in Firestore.'
                  );
                }}
                className="w-full min-h-[42px] rounded-xl p112-primary-bg text-xs font-semibold"
              >
                Configuratie opslaan
              </button>
            </section>

            {/* Co-admins */}
            <section className="p112-surface border p112-border rounded-2xl p-4 space-y-2.5">
              <h2 className="text-xs font-semibold p112-text">Co-beheerders (admin_directory)</h2>
              <form onSubmit={handleAddCoAdmin} className="flex gap-2">
                <input
                  type="email"
                  value={coAdminEmail}
                  onChange={(e) => setCoAdminEmail(e.target.value)}
                  placeholder="E-mailadres co-admin"
                  className="flex-1 h-10 px-3 rounded-xl p112-surface-variant border p112-border text-xs p112-text"
                />
                <button type="submit" className="h-10 px-3.5 rounded-xl p112-primary-bg text-xs font-semibold shrink-0">
                  Toevoegen
                </button>
              </form>
              <p className="text-[11px] p112-text-muted">Hoofdbeheerder: {PRIMARY_ADMIN_EMAIL}</p>
              {admins.map((a) => (
                <div key={a.id} className="flex items-center justify-between gap-2 text-xs pt-1">
                  <span className="p112-text truncate">{a.email}</span>
                  <button
                    type="button"
                    onClick={() => runAction(() => onRemoveCoAdmin(a.id), 'Co-beheerder verwijderd.')}
                    className="text-xs font-semibold"
                    style={{ color: 'var(--p112-prio1)' }}
                  >
                    Verwijder
                  </button>
                </div>
              ))}
            </section>

            {/* Ingekomen Feedback */}
            <section className="p112-surface border p112-border rounded-2xl p-4 space-y-2.5">
              <h2 className="text-xs font-semibold p112-text">Ingekomen feedback ({feedback.length})</h2>
              {feedback.length === 0 ? (
                <p className="text-xs p112-text-muted">Nog geen feedback ontvangen.</p>
              ) : (
                feedback.map((fb) => (
                  <div key={fb.id} className="pt-2.5 border-t p112-border first:border-t-0 first:pt-0 space-y-1">
                    <div className="flex items-center justify-between text-[11px] p112-text-muted">
                      <span className="truncate">{fb.category} · {fb.region} · {fb.userEmail}</span>
                      <button
                        type="button"
                        onClick={() => runAction(() => onDeleteFeedback(fb.id), 'Feedback gewist.')}
                        style={{ color: 'var(--p112-prio1)' }}
                      >
                        Wis
                      </button>
                    </div>
                    <p className="text-xs p112-text">{fb.message}</p>
                  </div>
                ))
              )}
            </section>
          </div>
        )}

        {/* Tab 5: Livestream-modus */}
        {tab === 'live' && (
          <div className="space-y-3">
            <section
              className="p112-surface border p112-border rounded-2xl p-4 sm:p-5 space-y-4"
              style={{
                borderColor: livestreamEnabled ? 'var(--p112-prio1)' : undefined,
              }}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="space-y-1 min-w-0">
                  <div className="inline-flex items-center gap-2">
                    <Radio
                      className="w-4 h-4 shrink-0"
                      style={{ color: livestreamEnabled ? 'var(--p112-prio1)' : 'var(--p112-text-muted)' }}
                      aria-hidden="true"
                    />
                    <h2 className="text-sm font-bold p112-text">Livestream-modus</h2>
                    {livestreamEnabled && (
                      <span
                        className="px-2 py-0.5 rounded-lg text-[10px] font-bold uppercase tracking-wider text-white"
                        style={{ backgroundColor: 'var(--p112-prio1)' }}
                      >
                        Actief
                      </span>
                    )}
                  </div>
                  <p className="text-xs p112-text-muted leading-relaxed">
                    Speelt automatisch elke nieuwe live P2000-melding volledig af zonder te scrollen of te klikken.
                    Zodra een melding klaar is, volgt de volgende in de wachtrij of keert het scherm terug naar de Monitor.
                  </p>
                </div>

                <button
                  type="button"
                  role="switch"
                  aria-checked={livestreamEnabled}
                  aria-label="Livestream-modus aan of uit"
                  onClick={() => onToggleLivestream(!livestreamEnabled)}
                  className={`w-12 h-7 rounded-full p-0.5 transition-colors shrink-0 ${
                    livestreamEnabled ? '' : 'p112-surface-variant border p112-border'
                  }`}
                  style={livestreamEnabled ? { backgroundColor: 'var(--p112-prio1)' } : undefined}
                >
                  <span
                    className={`block w-6 h-6 rounded-full transition-transform ${
                      livestreamEnabled
                        ? 'translate-x-5 bg-white'
                        : 'translate-x-0 bg-[var(--p112-text-muted)]'
                    }`}
                  />
                </button>
              </div>

              {/* Filter scope selector */}
              <div className="pt-3 border-t p112-border space-y-2">
                <p className="text-xs font-semibold p112-text">Welke meldingen tonen?</p>
                <div className="grid grid-cols-2 gap-2">
                  {(
                    [
                      { id: 'all', label: 'Alle live meldingen', sub: 'Volledige landelijke stroom' },
                      { id: 'filtered', label: 'Alleen actieve filters', sub: 'Volgt jouw Monitor-filters' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => onChangeLivestreamFilterMode(opt.id)}
                      className={`text-left px-3 py-2.5 rounded-xl border transition-all ${
                        livestreamFilterMode === opt.id
                          ? 'p112-primary-bg border-transparent'
                          : 'p112-surface-variant p112-border p112-text'
                      }`}
                    >
                      <p className="text-xs font-semibold">{opt.label}</p>
                      <p
                        className={`text-[11px] mt-0.5 ${
                          livestreamFilterMode === opt.id ? 'opacity-85' : 'p112-text-muted'
                        }`}
                      >
                        {opt.sub}
                      </p>
                    </button>
                  ))}
                </div>
              </div>

              {/* Pace selector */}
              <div className="pt-3 border-t p112-border space-y-2">
                <p className="text-xs font-semibold p112-text">Tempo per melding</p>
                <div className="grid grid-cols-3 gap-2">
                  {(['fast', 'normal', 'relaxed'] as const).map((paceKey) => {
                    const preset = LIVESTREAM_PACE_PRESETS[paceKey];
                    const active = livestreamPace === paceKey;
                    return (
                      <button
                        key={paceKey}
                        type="button"
                        onClick={() => onChangeLivestreamPace(paceKey)}
                        className={`px-3 py-2 rounded-xl border text-center transition-all ${
                          active
                            ? 'p112-primary-bg border-transparent'
                            : 'p112-surface-variant p112-border p112-text'
                        }`}
                      >
                        <p className="text-xs font-semibold">{preset.label}</p>
                        <p className={`text-[10px] font-mono-data mt-0.5 ${active ? 'opacity-85' : 'p112-text-muted'}`}>
                          {preset.sub}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Automated stages preview */}
              <div className="pt-3 border-t p112-border space-y-2">
                <p className="text-xs font-semibold p112-text">Automatische volgorde per melding</p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <div className="p112-surface-variant border p112-border rounded-xl p-3 space-y-1">
                    <div className="inline-flex items-center gap-1.5 text-xs font-bold p112-text">
                      <RouteIcon className="w-3.5 h-3.5" aria-hidden="true" />
                      1. Melding & Rit-HUD (echte weergave)
                    </div>
                    <p className="text-[11px] p112-text-muted">
                      Opent precies zoals op de Monitor en scrolt vloeiend langs titel, routekaart, P2000-tekst, aftelklok en tijdlijn ({Math.round(LIVESTREAM_PACE_PRESETS[livestreamPace].ritMs / 1000)} sec).
                    </p>
                  </div>
                  <div className="p112-surface-variant border p112-border rounded-xl p-3 space-y-1">
                    <div className="inline-flex items-center gap-1.5 text-xs font-bold p112-text">
                      <ShieldAlert className="w-3.5 h-3.5" aria-hidden="true" />
                      2. Risicokaart / REV (echte weergave)
                    </div>
                    <p className="text-[11px] p112-text-muted">
                      Opent de volledige risicokaart op de meldinglocatie inclusief risicobedrijven en aandachtsgebieden ({Math.round(LIVESTREAM_PACE_PRESETS[livestreamPace].revMs / 1000)} sec).
                    </p>
                  </div>
                </div>
              </div>

              {/* Manual test trigger with latest real live incident */}
              <div className="pt-3 border-t p112-border flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                <div className="text-xs p112-text-muted leading-relaxed">
                  Stoppen kan altijd door de{' '}
                  <kbd className="px-1.5 py-0.5 rounded border p112-border font-mono-data text-[11px] p112-text">
                    Esc
                  </kbd>
                  -toets <strong className="p112-text">2 seconden</strong> ingedrukt te houden.
                  {livestreamQueueCount > 0 && (
                    <span className="ml-1.5 font-semibold p112-text">
                      ({livestreamQueueCount} in wachtrij)
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  disabled={!hasLiveIncidents}
                  onClick={onTestLivestreamLatest}
                  className="min-h-[42px] px-4 rounded-xl p112-primary-bg text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap disabled:opacity-50 disabled:cursor-not-allowed active:scale-[0.98] transition-transform"
                >
                  <Play className="w-3.5 h-3.5" aria-hidden="true" />
                  Start met laatste echte melding
                </button>
              </div>
            </section>
          </div>
        )}
      </div>
    </div>
  );
}
