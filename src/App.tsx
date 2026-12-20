import { useCallback, useEffect, useMemo, useState } from 'react';
import { User, onAuthStateChanged } from 'firebase/auth';
import {
  AdminDirectoryEntry,
  AppConfigGlobal,
  BetaAccessRecord,
  BetaFeedback,
  BetaInvite,
  ChangelogEntry,
  FavoriteItem,
  FilterState,
  Incident,
  NavTab,
  ThemeMode,
} from './types/pulse';
import { PRIMARY_ADMIN_EMAIL, storage } from './lib/storage';
import { haversineKm, resolveApproxCoords } from './lib/geo';
import {
  auth,
  getFriendlyAuthErrorNl,
  signInWithGoogle,
  signOutFirebase,
  testFirestoreConnection,
} from './lib/firebase';
import {
  addCoAdminFs,
  checkIsCoAdmin,
  deleteBetaFeedbackFs,
  deleteBetaInviteFs,
  deleteChangelogFs,
  deleteFavoriteFs,
  publishChangelogFs,
  redeemInviteCodeFs,
  removeCoAdminFs,
  saveAppConfigFs,
  submitBetaFeedbackFs,
  subscribeAdminDirectory,
  subscribeAppConfig,
  subscribeBetaAccessList,
  subscribeBetaFeedback,
  subscribeBetaInvites,
  subscribeFavorites,
  subscribeMyBetaAccess,
  subscribePublishedChangelog,
  toggleBetaInviteFs,
  updateBetaAccessStatusFs,
  updateFavoriteNoteFs,
  upsertBetaInviteFs,
  upsertFavoriteFs,
} from './lib/firestoreSync';
import { InstallBanner, OfflineBanner } from './components/InstallBanner';
import { FloatingBottomNav } from './components/FloatingBottomNav';
import { MonitorView } from './components/MonitorView';
import { FavoritesView } from './components/FavoritesView';
import { FiltersView } from './components/FiltersView';
import { SystemView } from './components/SystemView';
import { AdminView } from './components/AdminView';
import { RitHudView } from './components/RitHudView';

function resolveIsDark(mode: ThemeMode): boolean {
  if (mode === 'dark') return true;
  if (mode === 'light') return false;
  return typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: dark)').matches;
}

const DEFAULT_CONFIG: AppConfigGlobal = {
  betaGateRequired: false,
  maintenanceMode: false,
  announcementBanner: '',
  minVersionCode: 0,
  downloadUrl: '',
  updatedByUid: '',
  updatedAt: 0,
};

export default function App() {
  const [themeMode, setThemeMode] = useState<ThemeMode>(() => storage.getTheme());
  const [isDark, setIsDark] = useState<boolean>(() => resolveIsDark(storage.getTheme()));
  const [activeTab, setActiveTab] = useState<NavTab>('monitor');
  const [ritHudIncident, setRitHudIncident] = useState<Incident | null>(null);

  // Firebase Auth state
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [myAccess, setMyAccess] = useState<BetaAccessRecord | null>(null);
  const [inviteInput, setInviteInput] = useState('');
  const [inviteError, setInviteError] = useState<string | null>(null);

  // Live RSS Feed state
  const [incidents, setIncidents] = useState<Incident[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [lastUpdatedAt, setLastUpdatedAt] = useState<number | null>(null);
  const [activeSources, setActiveSources] = useState<string[]>([]);

  // Filters stored locally on device
  const [filters, setFilters] = useState<FilterState>(() => storage.getFilters());

  // Firestore-synced state (empty until loaded)
  const [favorites, setFavorites] = useState<FavoriteItem[]>(() => storage.getFavorites());
  const [changelog, setChangelog] = useState<ChangelogEntry[]>(() => storage.getChangelog());
  const [invites, setInvites] = useState<BetaInvite[]>([]);
  const [testers, setTesters] = useState<BetaAccessRecord[]>([]);
  const [feedback, setFeedback] = useState<BetaFeedback[]>([]);
  const [config, setConfig] = useState<AppConfigGlobal>(DEFAULT_CONFIG);
  const [admins, setAdmins] = useState<AdminDirectoryEntry[]>([]);

  // Boot Firestore connection check once
  useEffect(() => {
    void testFirestoreConnection();
  }, []);

  // Auth listener & admin_directory check
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      setSyncError(null);
      if (!nextUser) {
        setIsAdmin(false);
        setMyAccess(null);
        setInvites([]);
        setTesters([]);
        setFeedback([]);
        setAdmins([]);
        setAuthReady(true);
        return;
      }
      const adminOk = await checkIsCoAdmin(nextUser.email);
      setIsAdmin(adminOk);
      setAuthReady(true);
    });
    return unsub;
  }, []);

  // Subscribe to public/authenticated Firestore collections: app_config/global & published changelog_updates
  useEffect(() => {
    if (!authReady) return;
    const unsubCfg = subscribeAppConfig(
      (cfg) => setConfig(cfg),
      () => {
        // Ignore read denial when signed out if rules require auth
      }
    );
    const unsubChangelog = subscribePublishedChangelog(
      (entries) => setChangelog(entries),
      () => {
        // Keep cached entries if rules require auth
      }
    );
    return () => {
      unsubCfg();
      unsubChangelog();
    };
  }, [authReady, user?.uid]);

  // Subscribe to user-scoped favorites & beta_access when signed in
  useEffect(() => {
    if (!authReady || !user) return;
    const unsubFavs = subscribeFavorites(
      user.uid,
      (items) => {
        setFavorites(items);
        storage.saveFavorites(items);
        setSyncError(null);
      },
      () => setSyncError('Geen toestemming om favorieten te synchroniseren met Firestore.')
    );
    const unsubAccess = subscribeMyBetaAccess(
      user.uid,
      (rec) => setMyAccess(rec),
      () => {}
    );
    return () => {
      unsubFavs();
      unsubAccess();
    };
  }, [authReady, user]);

  // Subscribe to admin collections only when verified as hoofdbeheerder or co-admin
  useEffect(() => {
    if (!authReady || !user || !isAdmin) return;
    const unsubInv = subscribeBetaInvites(
      (items) => setInvites(items),
      () => setSyncError('Geen leesrechten voor beta_invites.')
    );
    const unsubTesters = subscribeBetaAccessList(
      (items) => setTesters(items),
      () => {}
    );
    const unsubFb = subscribeBetaFeedback(
      (items) => setFeedback(items),
      () => {}
    );
    const unsubAdmins = subscribeAdminDirectory(
      (items) => setAdmins(items),
      () => {}
    );
    return () => {
      unsubInv();
      unsubTesters();
      unsubFb();
      unsubAdmins();
    };
  }, [authReady, user, isAdmin]);

  // Sync light/dark theme to <html> class and theme-color meta tag
  useEffect(() => {
    const apply = () => {
      const dark = resolveIsDark(themeMode);
      setIsDark(dark);
      document.documentElement.classList.toggle('dark', dark);
      const metas = document.querySelectorAll('meta[name="theme-color"]');
      metas.forEach((m) => {
        if (!m.getAttribute('media')) {
          m.setAttribute('content', dark ? '#111317' : '#F5F5F2');
        }
      });
    };
    apply();
    storage.setTheme(themeMode);

    if (themeMode === 'system') {
      const mq = window.matchMedia('(prefers-color-scheme: dark)');
      mq.addEventListener('change', apply);
      return () => mq.removeEventListener('change', apply);
    }
  }, [themeMode]);

  // Fetch live P2000 RSS feed via Express proxy
  const fetchFeed = useCallback(async () => {
    setLoading(true);
    try {
      const url =
        filters.feedSource === 'combined'
          ? '/api/rss/combined'
          : `/api/rss?source=${encodeURIComponent(filters.feedSource)}`;
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as {
        items?: Incident[];
        activeSources?: string[];
        sourceName?: string;
        fetchedAt?: number;
        error?: string;
      };
      if (Array.isArray(data.items) && data.items.length > 0) {
        setIncidents(data.items);
        setLastUpdatedAt(data.fetchedAt || Date.now());
        setActiveSources(data.activeSources || (data.sourceName ? [data.sourceName] : []));
        setError(null);
      } else if (data.error) {
        setError(data.error);
      } else {
        setIncidents([]);
        setLastUpdatedAt(Date.now());
        setError(null);
      }
    } catch {
      setError('Kan live P2000-feeds niet ophalen. Controleer je verbinding en probeer opnieuw.');
    } finally {
      setLoading(false);
    }
  }, [filters.feedSource]);

  useEffect(() => {
    fetchFeed();
    const id = window.setInterval(fetchFeed, 30_000);
    return () => window.clearInterval(id);
  }, [fetchFeed]);

  // Sign-in / Sign-out
  const handleSignIn = async () => {
    setAuthLoading(true);
    setAuthError(null);
    try {
      await signInWithGoogle();
    } catch (err) {
      setAuthError(getFriendlyAuthErrorNl(err));
    } finally {
      setAuthLoading(false);
    }
  };

  const handleSignOut = async () => {
    await signOutFirebase();
    setActiveTab('monitor');
  };

  const handleRedeemInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setInviteError(null);
    try {
      await redeemInviteCodeFs(user, inviteInput, filters.region || 'Nederland');
      setInviteInput('');
    } catch (err) {
      setInviteError(err instanceof Error ? err.message : 'Code ongeldig.');
    }
  };

  // Filtered incidents
  const filteredIncidents = useMemo(() => {
    const capTokens = filters.capcodeQuery
      .split(/[,;\s]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    const searchLower = filters.searchQuery.trim().toLowerCase();
    const cityLower = filters.city.trim().toLowerCase();

    return incidents.filter((inc) => {
      if (!filters.disciplines.includes(inc.discipline) && inc.discipline !== 'OVERIG') {
        return false;
      }
      if (!filters.priorities.includes(inc.priority)) {
        return false;
      }
      if (filters.province && inc.province !== filters.province) {
        return false;
      }
      if (filters.region && inc.region !== filters.region) {
        return false;
      }
      if (cityLower && !`${inc.city} ${inc.readableSummary} ${inc.street}`.toLowerCase().includes(cityLower)) {
        return false;
      }
      if (capTokens.length > 0 && !capTokens.some((tok) => inc.capcodes.some((c) => c.includes(tok)))) {
        return false;
      }
      if (searchLower) {
        const hay = `${inc.title} ${inc.readableSummary} ${inc.rawMessage} ${inc.street} ${inc.city} ${inc.region} ${inc.capcodes.join(' ')} ${inc.callSigns.join(' ')}`.toLowerCase();
        if (!hay.includes(searchLower)) return false;
      }
      if (filters.radiusKm > 0) {
        const coords = resolveApproxCoords(inc);
        if (!coords) return false;
        const dist = haversineKm(filters.centerLat, filters.centerLon, coords[0], coords[1]);
        if (dist > filters.radiusKm) return false;
      }
      return true;
    });
  }, [incidents, filters]);

  const activeFilterCount = useMemo(() => {
    let count = 0;
    if (filters.disciplines.length < 5) count += 1;
    if (filters.priorities.length < 4) count += 1;
    if (filters.province) count += 1;
    if (filters.region) count += 1;
    if (filters.city.trim()) count += 1;
    if (filters.capcodeQuery.trim()) count += 1;
    if (filters.radiusKm > 0) count += 1;
    if (filters.feedSource !== 'combined') count += 1;
    return count;
  }, [filters]);

  const favoriteIds = useMemo(() => new Set(favorites.map((f) => f.incidentId)), [favorites]);

  const updateFilters = (next: FilterState) => {
    setFilters(next);
    storage.saveFilters(next);
  };

  const toggleFavorite = async (incident: Incident) => {
    const exists = favorites.some((f) => f.incidentId === incident.incidentId);
    const now = Date.now();
    if (exists) {
      const next = favorites.filter((f) => f.incidentId !== incident.incidentId);
      setFavorites(next);
      storage.saveFavorites(next);
      if (user) {
        try {
          await deleteFavoriteFs(user.uid, incident.incidentId);
        } catch {
          setSyncError('Favoriet verwijderen in Firestore mislukt.');
        }
      }
    } else {
      const newFav: FavoriteItem = {
        userId: user?.uid || 'local-guest',
        incidentId: incident.incidentId,
        title: incident.title,
        readableSummary: incident.readableSummary,
        rawMessage: incident.rawMessage,
        discipline: incident.discipline,
        priority: incident.priority,
        priorityCode: incident.priorityCode,
        street: incident.street,
        city: incident.city,
        region: incident.region,
        province: incident.province,
        road: incident.road,
        timeDisplay: incident.timeDisplay,
        incidentTimestampMillis: incident.incidentTimestampMillis,
        ...(incident.latitude !== undefined ? { latitude: incident.latitude } : {}),
        ...(incident.longitude !== undefined ? { longitude: incident.longitude } : {}),
        exactLocation: incident.exactLocation,
        capcodes: incident.capcodes,
        sourceName: incident.sourceName,
        sourceUrl: incident.sourceUrl,
        note: '',
        createdAt: now,
        updatedAt: now,
      };
      const next = [newFav, ...favorites];
      setFavorites(next);
      storage.saveFavorites(next);
      if (user) {
        try {
          await upsertFavoriteFs(user.uid, newFav);
        } catch {
          setSyncError('Favoriet opslaan in Firestore mislukt.');
        }
      }
    }
  };

  const updateFavoriteNote = async (incidentId: string, note: string) => {
    const next = favorites.map((f) =>
      f.incidentId === incidentId ? { ...f, note, updatedAt: Date.now() } : f
    );
    setFavorites(next);
    storage.saveFavorites(next);
    if (user) {
      try {
        await updateFavoriteNoteFs(user.uid, incidentId, note);
      } catch {
        setSyncError('Notitie opslaan in Firestore mislukt.');
      }
    }
  };

  const deleteFavorite = async (incidentId: string) => {
    const next = favorites.filter((f) => f.incidentId !== incidentId);
    setFavorites(next);
    storage.saveFavorites(next);
    if (user) {
      try {
        await deleteFavoriteFs(user.uid, incidentId);
      } catch {
        setSyncError('Favoriet verwijderen in Firestore mislukt.');
      }
    }
  };

  const extraAdminEmails = useMemo(() => admins.map((a) => a.email), [admins]);

  const handleSubmitFeedback = async (
    category: BetaFeedback['category'],
    message: string,
    region: string
  ) => {
    if (!user) throw new Error('Niet ingelogd');
    await submitBetaFeedbackFs(user, category, message, region, extraAdminEmails);
  };

  const handleSelectTab = (tab: NavTab) => {
    setRitHudIncident(null);
    setActiveTab(tab);
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  };

  const isBetaBlocked =
    config.betaGateRequired && !isAdmin && myAccess?.status !== 'approved';

  return (
    <div className="min-h-dvh p112-bg p112-text pt-safe px-safe flex flex-col">
      <OfflineBanner />
      <InstallBanner />

      <main className="flex-1 min-h-0">
        {isBetaBlocked && activeTab !== 'systeem' ? (
          <div className="max-w-md mx-auto px-5 py-16 space-y-4">
            <div className="p112-surface border p112-border rounded-2xl p-5 space-y-3 text-center">
              <h1 className="text-base font-bold p112-text">Beta-toegang vereist</h1>
              <p className="text-xs p112-text-muted leading-relaxed">
                {user
                  ? 'Vul je uitnodigingscode in om toegang te krijgen tot Pulse 112 Monitor.'
                  : 'Log in met je Google-account en gebruik een geldige uitnodigingscode.'}
              </p>
              {!user ? (
                <button
                  type="button"
                  onClick={handleSignIn}
                  disabled={authLoading}
                  className="w-full min-h-[44px] rounded-xl p112-primary-bg text-xs font-semibold"
                >
                  {authLoading ? 'Bezig met inloggen…' : 'Inloggen met Google'}
                </button>
              ) : (
                <form onSubmit={handleRedeemInvite} className="space-y-2.5 text-left">
                  <input
                    type="text"
                    value={inviteInput}
                    onChange={(e) => setInviteInput(e.target.value)}
                    placeholder="Bijv. PULSE-IOS-2026"
                    className="w-full h-11 px-3 rounded-xl p112-surface-variant border p112-border text-sm font-mono-data uppercase p112-text"
                  />
                  {inviteError && (
                    <p className="text-xs" style={{ color: 'var(--p112-prio1)' }}>
                      {inviteError}
                    </p>
                  )}
                  <button
                    type="submit"
                    className="w-full min-h-[44px] rounded-xl p112-primary-bg text-xs font-semibold"
                  >
                    Toegang activeren
                  </button>
                </form>
              )}
              {authError && (
                <p className="text-xs" style={{ color: 'var(--p112-prio1)' }}>
                  {authError}
                </p>
              )}
            </div>
          </div>
        ) : ritHudIncident ? (
          <RitHudView
            incident={ritHudIncident}
            isDark={isDark}
            isFavorite={favoriteIds.has(ritHudIncident.incidentId)}
            onToggleFavorite={toggleFavorite}
            onBack={() => setRitHudIncident(null)}
          />
        ) : activeTab === 'monitor' ? (
          config.maintenanceMode && !isAdmin ? (
            <div className="max-w-md mx-auto px-6 py-20 text-center">
              <h1 className="text-lg font-bold p112-text">Onderhoudsmodus actief</h1>
              <p className="text-xs p112-text-muted mt-2 leading-relaxed">
                Pulse 112 Monitor wordt tijdelijk bijgewerkt. Probeer het later opnieuw.
              </p>
            </div>
          ) : (
            <MonitorView
              incidents={filteredIncidents}
              totalUnfilteredCount={incidents.length}
              loading={loading}
              error={error}
              lastUpdatedAt={lastUpdatedAt}
              activeSources={activeSources}
              filters={filters}
              onUpdateFilters={updateFilters}
              favoriteIds={favoriteIds}
              onToggleFavorite={toggleFavorite}
              onOpenRitHud={(inc) => setRitHudIncident(inc)}
              onRefresh={fetchFeed}
              isDark={isDark}
              announcementBanner={config.announcementBanner}
            />
          )
        ) : activeTab === 'favorieten' ? (
          <FavoritesView
            favorites={favorites}
            onUpdateNote={updateFavoriteNote}
            onDelete={deleteFavorite}
            onOpenRitHud={(inc) => setRitHudIncident(inc)}
            isDark={isDark}
          />
        ) : activeTab === 'filters' ? (
          <FiltersView
            filters={filters}
            onUpdate={updateFilters}
            isDark={isDark}
            matchingCount={filteredIncidents.length}
          />
        ) : activeTab === 'systeem' ? (
          <SystemView
            themeMode={themeMode}
            onChangeTheme={setThemeMode}
            changelog={changelog}
            onSubmitFeedback={handleSubmitFeedback}
            defaultRegion={filters.region}
            user={user}
            isAdmin={isAdmin}
            authLoading={authLoading}
            authError={authError}
            onSignIn={handleSignIn}
            onSignOut={handleSignOut}
            syncError={syncError}
          />
        ) : (
          isAdmin &&
          user && (
            <AdminView
              currentEmail={user.email || PRIMARY_ADMIN_EMAIL}
              invites={invites}
              onCreateInvite={async (code, note, maxUses) => {
                await upsertBetaInviteFs(
                  {
                    code,
                    note,
                    maxUses,
                    usedCount: 0,
                    active: true,
                    expiresAtMillis: null,
                    createdByUid: user.uid,
                    adminEmails: [PRIMARY_ADMIN_EMAIL, ...extraAdminEmails],
                    createdAt: Date.now(),
                    updatedAt: Date.now(),
                  },
                  user.uid,
                  extraAdminEmails
                );
              }}
              onToggleInvite={toggleBetaInviteFs}
              onDeleteInvite={deleteBetaInviteFs}
              testers={testers}
              onUpdateTesterStatus={updateBetaAccessStatusFs}
              changelog={changelog}
              onPublishChangelog={(entry) => publishChangelogFs(entry, user.uid)}
              onDeleteChangelog={deleteChangelogFs}
              config={config}
              onSaveConfig={(next) => saveAppConfigFs(next, user.uid)}
              admins={admins}
              onAddCoAdmin={async (email) => {
                await addCoAdminFs(email, user.uid);
              }}
              onRemoveCoAdmin={removeCoAdminFs}
              feedback={feedback}
              onDeleteFeedback={deleteBetaFeedbackFs}
            />
          )
        )}
      </main>

      <FloatingBottomNav
        activeTab={ritHudIncident ? 'monitor' : activeTab}
        onSelect={handleSelectTab}
        favoritesCount={favorites.length}
        showAdmin={isAdmin}
        activeFilterCount={activeFilterCount}
      />
    </div>
  );
}
