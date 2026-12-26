import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { User, onAuthStateChanged } from 'firebase/auth';
import {
  AdminBroadcast,
  AdminDirectoryEntry,
  AirSupportAircraft,
  AirSupportPrefs,
  AppConfigGlobal,
  BetaAccessRecord,
  BetaFeedback,
  BetaInvite,
  ChangelogEntry,
  FavoriteItem,
  FilterState,
  Incident,
  NavTab,
  PushPrefs,
  SavedFilterProfile,
  SourceStatus,
  ThemeMode,
} from './types/pulse';
import { PRIMARY_ADMIN_EMAIL, storage } from './lib/storage';
import {
  displayAddress,
  formatAlertTitle,
  haversineKm,
  isAirSupport,
  resolveApproxCoords,
} from './lib/geo';
import { pruneAndMergeHistory } from './lib/dedup';
import { splitCityList } from './lib/municipalities';
import {
  auth,
  getFriendlyAuthErrorNl,
  signInWithGoogle,
  signOutFirebase,
} from './lib/firebase';
import { authFetch } from './lib/apiFetch';
import {
  addCoAdminFs,
  checkIsCoAdmin,
  createAdminBroadcastFs,
  deleteAdminBroadcastFs,
  deleteBetaFeedbackFs,
  deleteBetaInviteFs,
  deleteChangelogFs,
  deleteFavoriteFs,
  publishChangelogFs,
  redeemInviteCodeFs,
  removeCoAdminFs,
  saveAppConfigFs,
  submitBetaFeedbackFs,
  subscribeAdminBroadcasts,
  subscribeAdminDirectory,
  subscribeAppConfig,
  subscribeBetaAccessList,
  subscribeBetaFeedback,
  subscribeBetaInvites,
  subscribeFavorites,
  subscribeMyBetaAccess,
  subscribePublishedChangelog,
  syncActiveBetaAccessProfileFs,
  syncCoAdminEmailsToCollections,
  toggleBetaInviteFs,
  updateBetaAccessStatusFs,
  updateFavoriteNoteFs,
  upsertBetaInviteFs,
  upsertFavoriteFs,
} from './lib/firestoreSync';
import { InstallBanner, OfflineBanner } from './components/InstallBanner';
import { BroadcastBanner } from './components/BroadcastBanner';
import { FloatingBottomNav } from './components/FloatingBottomNav';
import { MonitorView } from './components/MonitorView';
import { AirSupportView } from './components/AirSupportView';
import { FavoritesView } from './components/FavoritesView';
import { FiltersView } from './components/FiltersView';
import { SystemView } from './components/SystemView';
import { AdminView } from './components/AdminView';
import { RitHudView, type RitLocationResolved } from './components/RitHudView';
import { RiskMapView, type RiskMapFocus } from './components/RiskMapView';
import {
  LIVESTREAM_PACE_PRESETS,
  LivestreamHud,
  type LivestreamPace,
  type LivestreamStage,
} from './components/LivestreamHud';
import { BetaGateView } from './components/BetaGateView';
import { ErrorBoundary } from './components/ErrorBoundary';

const MAX_PUSH_AGE_MS = 15 * 60_000;
const MAX_SEEN_IDS = 2000;
const ESC_HOLD_EXIT_MS = 2_000;

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

function resolveIsDark(mode: ThemeMode): boolean {
  if (mode === 'dark') return true;
  if (mode === 'light') return false;
  return typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: dark)').matches;
}

const DEFAULT_CONFIG: AppConfigGlobal = {
  betaGateRequired: true,
  maintenanceMode: false,
  announcementBanner: '',
  minVersionCode: 0,
  downloadUrl: '',
  updatedByUid: '',
  updatedAt: 0,
};

interface AlertToast {
  title: string;
  body: string;
  sourceLabel: string;
  priority: AdminBroadcast['priority'];
  incident?: Incident;
}

function getIncidentDestination(inc: Incident): string {
  const addr = displayAddress(inc);
  if (addr && addr !== 'Adres onbekend') return addr;
  if (inc.city && !['nederland', 'onbekend'].includes(inc.city.trim().toLowerCase())) {
    return inc.city;
  }
  if (inc.region && inc.region !== 'Nederland') return inc.region;
  return '';
}

function formatP2000Notification(inc: Incident): { title: string; body: string } {
  const title = formatAlertTitle(
    inc.title || inc.rawMessage || inc.readableSummary || 'P2000 melding',
    inc.street,
    inc.city
  );
  const body = `📍 ${displayAddress(inc)}`;
  return { title, body };
}

type MatchableFilters = Pick<
  FilterState,
  | 'disciplines'
  | 'priorities'
  | 'province'
  | 'region'
  | 'city'
  | 'capcodeQuery'
  | 'searchQuery'
  | 'radiusKm'
  | 'centerLat'
  | 'centerLon'
  | 'useLiveLocation'
>;

function matchesRadiusOnly(
  inc: Incident,
  filters: Pick<FilterState, 'radiusKm' | 'centerLat' | 'centerLon' | 'useLiveLocation'>,
  liveCoords?: [number, number] | null
): boolean {
  if (filters.radiusKm <= 0) return false;
  const coords = resolveApproxCoords(inc);
  if (!coords) return false;
  const centerLat = filters.useLiveLocation && liveCoords ? liveCoords[0] : filters.centerLat;
  const centerLon = filters.useLiveLocation && liveCoords ? liveCoords[1] : filters.centerLon;
  return haversineKm(centerLat, centerLon, coords[0], coords[1]) <= filters.radiusKm;
}

function incidentMatchesFilters(
  inc: Incident,
  filters: MatchableFilters,
  liveCoords?: [number, number] | null
): boolean {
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
  const cityTokens = splitCityList(filters.city).map((c) => c.toLowerCase());
  if (cityTokens.length > 0) {
    const cityHay = `${inc.city} ${inc.municipality || ''} ${inc.readableSummary} ${inc.street}`.toLowerCase();
    if (!cityTokens.some((tok) => cityHay.includes(tok))) {
      return false;
    }
  }
  const capTokens = filters.capcodeQuery
    .split(/[,;\s]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (capTokens.length > 0 && !capTokens.some((tok) => inc.capcodes.some((c) => c.includes(tok)))) {
    return false;
  }
  const searchLower = filters.searchQuery.trim().toLowerCase();
  if (searchLower) {
    const hay = `${inc.title} ${inc.readableSummary} ${inc.rawMessage} ${inc.street} ${inc.city} ${inc.municipality || ''} ${inc.region} ${inc.capcodes.join(' ')} ${inc.callSigns.join(' ')}`.toLowerCase();
    if (!hay.includes(searchLower)) return false;
  }
  if (filters.radiusKm > 0 && !matchesRadiusOnly(inc, filters, liveCoords)) {
    return false;
  }
  return true;
}

function incidentMatchesActiveFiltersOrProfiles(
  inc: Incident,
  filters: FilterState,
  profiles: SavedFilterProfile[],
  liveCoords?: [number, number] | null
): boolean {
  const active = profiles.filter((p) => p.enabled);
  if (active.length > 0) {
    if (active.some((p) => incidentMatchesFilters(inc, p.filters, liveCoords))) {
      return true;
    }
    // Combine active saved profiles with active main radius filter (OR-union)
    if (filters.radiusKm > 0 && matchesRadiusOnly(inc, filters, liveCoords)) {
      return true;
    }
    return false;
  }
  return incidentMatchesFilters(inc, filters, liveCoords);
}

export default function App() {
  const [themeMode, setThemeMode] = useState<ThemeMode>(() => storage.getTheme());
  const [isDark, setIsDark] = useState<boolean>(() => resolveIsDark(storage.getTheme()));
  const [activeTab, setActiveTab] = useState<NavTab>('monitor');
  const [ritHudIncident, setRitHudIncident] = useState<Incident | null>(null);
  const [riskMapOpen, setRiskMapOpen] = useState(false);
  const [riskMapFocus, setRiskMapFocus] = useState<RiskMapFocus | null>(null);

  // Automated Livestream Mode state (admin-controlled, exits via 2s Esc hold)
  const [livestreamEnabled, setLivestreamEnabled] = useState(false);
  const [livestreamFilterMode, setLivestreamFilterMode] = useState<'all' | 'filtered'>('all');
  const [livestreamPace, setLivestreamPace] = useState<LivestreamPace>('normal');
  const [livestreamQueue, setLivestreamQueue] = useState<Incident[]>([]);
  const [livestreamCurrent, setLivestreamCurrent] = useState<Incident | null>(null);
  const [livestreamStage, setLivestreamStage] = useState<LivestreamStage>('idle');
  const [livestreamStageStartedAt, setLivestreamStageStartedAt] = useState(0);
  const [livestreamStageDurationMs, setLivestreamStageDurationMs] = useState(
    LIVESTREAM_PACE_PRESETS.normal.ritMs
  );
  const [livestreamResolvedLoc, setLivestreamResolvedLoc] = useState<RitLocationResolved | null>(null);
  const [escHoldProgress, setEscHoldProgress] = useState(0);

  const livestreamEnabledRef = useRef(livestreamEnabled);
  livestreamEnabledRef.current = livestreamEnabled;
  const livestreamFilterModeRef = useRef(livestreamFilterMode);
  livestreamFilterModeRef.current = livestreamFilterMode;
  const livestreamPaceRef = useRef(livestreamPace);
  livestreamPaceRef.current = livestreamPace;
  const livestreamCurrentRef = useRef(livestreamCurrent);
  livestreamCurrentRef.current = livestreamCurrent;
  const livestreamResolvedLocRef = useRef(livestreamResolvedLoc);
  livestreamResolvedLocRef.current = livestreamResolvedLoc;
  const escHoldStartRef = useRef<number | null>(null);
  const escHoldRafRef = useRef<number | null>(null);

  // Firebase Auth & Beta Access Gate state
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [accessChecked, setAccessChecked] = useState(false);
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [myAccess, setMyAccess] = useState<BetaAccessRecord | null>(null);

  // Live RSS Feed state (seeded immediately from 48-hour history cache)
  const initialHistoryRef = useRef<Incident[] | null>(null);
  if (initialHistoryRef.current === null) {
    initialHistoryRef.current = pruneAndMergeHistory([], storage.getHistory48h());
  }
  const [incidents, setIncidents] = useState<Incident[]>(initialHistoryRef.current);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [lastUpdatedAt, setLastUpdatedAt] = useState<number | null>(null);
  const [activeSources, setActiveSources] = useState<string[]>([]);
  const [sourceStatuses, setSourceStatuses] = useState<SourceStatus[]>([]);

  // Master Push Notification preferences & Air Support state
  const [pushPrefs, setPushPrefs] = useState<PushPrefs>(() => storage.getPushPrefs());
  const pushPrefsRef = useRef<PushPrefs>(pushPrefs);
  pushPrefsRef.current = pushPrefs;

  const [airPrefs, setAirPrefs] = useState<AirSupportPrefs>(() => storage.getAirSupportPrefs());
  const [aircraft, setAircraft] = useState<AirSupportAircraft[]>([]);
  const [tracks, setTracks] = useState<Record<string, [number, number][]>>({});
  const [aircraftSource, setAircraftSource] = useState('');
  const [loadingAircraft, setLoadingAircraft] = useState(false);
  const [aircraftError, setAircraftError] = useState<string | null>(null);
  const [lastAircraftAt, setLastAircraftAt] = useState<number | null>(null);
  const [userLocation, setUserLocation] = useState<[number, number] | null>(null);
  const [locationError, setLocationError] = useState<string | null>(null);
  const [airToast, setAirToast] = useState<AlertToast | null>(null);

  const prevAircraftOnGroundRef = useRef<Map<string, boolean>>(new Map());
  // Seed FIFO seen IDs buffer (max 2000 newest IDs) from 48h history cache so cached alerts never re-notify
  const seenAlertIdsRef = useRef<Set<string>>(
    new Set(initialHistoryRef.current.slice(0, MAX_SEEN_IDS).map((i) => i.incidentId))
  );
  const hasSeededFeedRef = useRef<boolean>(initialHistoryRef.current.length > 0);
  const markAlertSeen = useCallback((id: string) => {
    const seen = seenAlertIdsRef.current;
    if (seen.has(id)) return;
    seen.add(id);
    if (seen.size > MAX_SEEN_IDS) {
      const oldest = seen.values().next().value;
      if (oldest) seen.delete(oldest);
    }
  }, []);
  const proximityCooldownRef = useRef<Map<string, number>>(new Map());
  const airToastTimerRef = useRef<number | null>(null);
  const profileSyncedUidRef = useRef<string | null>(null);

  // Filters & saved profiles stored locally on device
  const [filters, setFilters] = useState<FilterState>(() => storage.getFilters());
  const filtersRef = useRef<FilterState>(filters);
  filtersRef.current = filters;

  const [filterProfiles, setFilterProfiles] = useState<SavedFilterProfile[]>(() =>
    storage.getFilterProfiles()
  );
  const filterProfilesRef = useRef<SavedFilterProfile[]>(filterProfiles);
  filterProfilesRef.current = filterProfiles;

  const userLocationRef = useRef<[number, number] | null>(userLocation);
  userLocationRef.current = userLocation;

  // Firestore-synced state
  const [favorites, setFavorites] = useState<FavoriteItem[]>(() => storage.getFavorites());
  const [changelog, setChangelog] = useState<ChangelogEntry[]>(() => storage.getChangelog());
  const [broadcasts, setBroadcasts] = useState<AdminBroadcast[]>([]);
  const [activeBroadcast, setActiveBroadcast] = useState<AdminBroadcast | null>(null);
  const [invites, setInvites] = useState<BetaInvite[]>([]);
  const [testers, setTesters] = useState<BetaAccessRecord[]>([]);
  const [feedback, setFeedback] = useState<BetaFeedback[]>([]);
  const [config, setConfig] = useState<AppConfigGlobal>(DEFAULT_CONFIG);
  const [admins, setAdmins] = useState<AdminDirectoryEntry[]>([]);

  const playAlertSound = useCallback(() => {
    if (!pushPrefsRef.current.enabled || !pushPrefsRef.current.sound) return;
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(740, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(988, ctx.currentTime + 0.09);
      gain.gain.setValueAtTime(0.06, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.22);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.24);
      osc.onended = () => {
        void ctx.close().catch(() => {});
      };
    } catch {
      // Ignore autoplay-blocked audio contexts
    }
  }, []);

  const showBrowserNotification = useCallback(
    (title: string, body: string, tag: string) => {
      if (!pushPrefsRef.current.enabled) return;
      if (typeof window === 'undefined' || !('Notification' in window)) return;
      if (Notification.permission !== 'granted') return;
      try {
        new Notification(title, {
          body,
          icon: '/pwa-192x192.png',
          badge: '/pwa-192x192.png',
          tag,
        });
      } catch {
        // Ignore platforms blocking constructor notifications outside SW
      }
    },
    []
  );

  const triggerAlertToast = useCallback(
    (
      title: string,
      body: string,
      tag: string,
      options?: {
        sourceLabel?: string;
        priority?: AdminBroadcast['priority'];
        incident?: Incident;
      }
    ) => {
      if (!pushPrefsRef.current.enabled) return;
      if (pushPrefsRef.current.inAppBanners) {
        setAirToast({
          title,
          body,
          sourceLabel: options?.sourceLabel || 'Luchtsteun Radar',
          priority: options?.priority || 'IMPORTANT',
          incident: options?.incident,
        });
        if (airToastTimerRef.current) window.clearTimeout(airToastTimerRef.current);
        airToastTimerRef.current = window.setTimeout(() => setAirToast(null), 9000);
      }
      playAlertSound();
      showBrowserNotification(title, body, tag);
    },
    [playAlertSound, showBrowserNotification]
  );

  // Clear banners immediately when master push switch or in-app banner switch is turned off
  useEffect(() => {
    if (!pushPrefs.enabled) {
      setActiveBroadcast(null);
    }
    if (!pushPrefs.enabled || !pushPrefs.inAppBanners) {
      setAirToast(null);
      if (airToastTimerRef.current) {
        window.clearTimeout(airToastTimerRef.current);
        airToastTimerRef.current = null;
      }
    }
  }, [pushPrefs.enabled, pushPrefs.inAppBanners]);

  // Derive Beta Gate status early so Firestore subscriptions strictly respect access rules
  const hasBetaAccess = Boolean(
    user && (isAdmin || myAccess?.status === 'active')
  );

  // Auth listener & admin_directory check
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      setSyncError(null);
      setAuthError(null);
      if (!nextUser) {
        setIsAdmin(false);
        setMyAccess(null);
        setAccessChecked(true);
        setInvites([]);
        setTesters([]);
        setFeedback([]);
        setAdmins([]);
        setRitHudIncident(null);
        setAuthReady(true);
        return;
      }
      setAccessChecked(false);
      const adminOk = await checkIsCoAdmin(nextUser.email);
      setIsAdmin(adminOk);
      if (adminOk) {
        setAccessChecked(true);
      }
      setAuthReady(true);
    });
    return unsub;
  }, []);

  // Subscribe to app_config/global & changelog_updates ONLY when beta_access is active or admin
  useEffect(() => {
    if (!authReady || !user || !hasBetaAccess) return;
    const unsubCfg = subscribeAppConfig(
      (cfg) => setConfig(cfg),
      () => {}
    );
    const unsubChangelog = subscribePublishedChangelog(
      (entries) => setChangelog(entries),
      () => {}
    );
    return () => {
      unsubCfg();
      unsubChangelog();
    };
  }, [authReady, user, hasBetaAccess]);

  // Subscribe to admin_broadcasts ONLY when beta_access is active or admin AND push is enabled (or admin Push tab)
  useEffect(() => {
    if (!authReady || !user || !hasBetaAccess) return;
    const needAdminList = isAdmin && activeTab === 'beheer';
    if (!pushPrefs.enabled && !needAdminList) return;

    const unsubBroadcasts = subscribeAdminBroadcasts(
      (items) => {
        setBroadcasts(items);
        if (!pushPrefsRef.current.enabled || items.length === 0) return;
        const newest = items[0];
        const lastSeen = storage.getLastSeenBroadcastId();
        if (!lastSeen) {
          storage.setLastSeenBroadcastId(newest.id);
          return;
        }
        if (newest.id !== lastSeen) {
          storage.setLastSeenBroadcastId(newest.id);
          if (!pushPrefsRef.current.enabled) return;
          setActiveBroadcast(newest);
          playAlertSound();
          showBrowserNotification(
            newest.priority === 'URGENT' ? `URGENT: ${newest.title}` : newest.title,
            newest.message,
            `broadcast-${newest.id}`
          );
        }
      },
      () => {}
    );
    return unsubBroadcasts;
  }, [authReady, user, hasBetaAccess, isAdmin, activeTab, pushPrefs.enabled, playAlertSound, showBrowserNotification]);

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
      (rec) => {
        setMyAccess(rec);
        setAccessChecked(true);
      },
      () => {
        setAccessChecked(true);
      }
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

  // Keep hasBetaAccess derived above (single source of truth)

  // Silently refresh active non-admin beta_access profile metadata once per session
  useEffect(() => {
    if (!authReady || !user || isAdmin || myAccess?.status !== 'active') return;
    if (profileSyncedUidRef.current === user.uid) return;
    profileSyncedUidRef.current = user.uid;
    void syncActiveBetaAccessProfileFs(user, filtersRef.current.region || 'Nederland').catch(
      () => {}
    );
  }, [authReady, user, isAdmin, myAccess?.status]);

  // Fetch live P2000 RSS feed via proxy using the union of active profiles + main filters
  const activeProfileFetchKey = useMemo(() => {
    const active = filterProfiles.filter((p) => p.enabled);
    if (active.length === 0) {
      return `main|${filters.city}|${filters.region}|${[...filters.disciplines].sort().join(',')}`;
    }
    const cities = new Set<string>();
    const regions = new Set<string>();
    const discs = new Set<string>();
    for (const p of active) {
      for (const c of splitCityList(p.filters.city)) cities.add(c);
      if (p.filters.region) regions.add(p.filters.region);
      for (const d of p.filters.disciplines) discs.add(d);
    }
    if (filters.radiusKm > 0) {
      for (const c of splitCityList(filters.city)) cities.add(c);
      if (filters.region) regions.add(filters.region);
      for (const d of filters.disciplines) discs.add(d);
    }
    return `union|${[...cities].sort().join(',')}|${[...regions].sort().join(',')}|${[...discs].sort().join(',')}`;
  }, [filterProfiles, filters.city, filters.region, filters.disciplines, filters.radiusKm]);

  const fetchFeed = useCallback(async (): Promise<boolean> => {
    if (!hasBetaAccess) return true;
    setLoading(true);
    try {
      let url: string;
      if (filters.feedSource === 'combined') {
        const params = new URLSearchParams();
        const active = filterProfilesRef.current.filter((p) => p.enabled);
        const citySet = new Set<string>();
        const regionSet = new Set<string>();
        const discSet = new Set<string>();

        if (active.length > 0) {
          for (const p of active) {
            for (const c of splitCityList(p.filters.city)) citySet.add(c);
            if (p.filters.region) regionSet.add(p.filters.region);
            for (const d of p.filters.disciplines) discSet.add(d);
          }
          if (filtersRef.current.radiusKm > 0) {
            for (const c of splitCityList(filtersRef.current.city)) citySet.add(c);
            if (filtersRef.current.region) regionSet.add(filtersRef.current.region);
            for (const d of filtersRef.current.disciplines) discSet.add(d);
          }
        } else {
          for (const c of splitCityList(filtersRef.current.city)) citySet.add(c);
          if (filtersRef.current.region) regionSet.add(filtersRef.current.region);
          for (const d of filtersRef.current.disciplines) discSet.add(d);
        }

        if (citySet.size > 0) {
          params.set('city', [...citySet].join(','));
        }
        if (regionSet.size > 0) {
          params.set('regions', [...regionSet].join(','));
        }
        if (discSet.size >= 1 && discSet.size <= 3) {
          params.set('disciplines', [...discSet].join(',').toLowerCase());
        }
        const qs = params.toString();
        url = qs ? `/api/rss/combined?${qs}` : '/api/rss/combined';
      } else {
        url = `/api/rss?source=${encodeURIComponent(filters.feedSource)}`;
      }
      const res = await authFetch(url);
      if (!res.ok) {
        const errBody = (await res.json().catch(() => ({}))) as { error?: string };
        const detail = errBody.error
          ? `${errBody.error} (HTTP ${res.status})`
          : `Kan live P2000-feeds niet ophalen (HTTP ${res.status}).`;
        throw new Error(detail);
      }
      const data = (await res.json()) as {
        items?: Incident[];
        activeSources?: string[];
        sourceStatuses?: SourceStatus[];
        sourceName?: string;
        fetchedAt?: number;
        offline?: boolean;
        message?: string;
        error?: string;
      };
      if (Array.isArray(data.sourceStatuses)) {
        setSourceStatuses(data.sourceStatuses);
      } else if (data.offline && data.message) {
        setSourceStatuses([
          {
            source: filters.feedSource,
            sourceName: data.sourceName || filters.feedSource,
            ok: false,
            count: 0,
            message: data.message,
          },
        ]);
      } else {
        setSourceStatuses([]);
      }

      const incoming = Array.isArray(data.items) ? data.items : [];

      // Always merge & prune 48h cache even when a poll returns empty (never touches Firestore favorites)
      setIncidents((prev) => {
        const merged = pruneAndMergeHistory(prev, incoming);
        storage.saveHistory48h(merged);
        return merged;
      });

      // Notify only truly new alerts within MAX_PUSH_AGE_MS (15 min) not already seen in the 2000-ID ring
      if (incoming.length > 0) {
        const seen = seenAlertIdsRef.current;
        if (!hasSeededFeedRef.current) {
          hasSeededFeedRef.current = true;
          for (const inc of incoming) markAlertSeen(inc.incidentId);
        } else {
          const freshNew: Incident[] = [];
          const nowTs = Date.now();
          for (const inc of incoming) {
            if (!seen.has(inc.incidentId)) {
              markAlertSeen(inc.incidentId);
              if (nowTs - inc.incidentTimestampMillis <= MAX_PUSH_AGE_MS) {
                freshNew.push(inc);
              }
            }
          }
          if (livestreamEnabledRef.current && freshNew.length > 0) {
            const matching = freshNew.filter((inc) => {
              if (livestreamFilterModeRef.current === 'all') return true;
              if (isAirSupport(inc)) return true;
              return incidentMatchesActiveFiltersOrProfiles(
                inc,
                filtersRef.current,
                filterProfilesRef.current,
                userLocationRef.current
              );
            });
            if (matching.length > 0) {
              const ordered = [...matching].reverse();
              setLivestreamQueue((prev) => {
                const seenIds = new Set(prev.map((i) => i.incidentId));
                const activeId = livestreamCurrentRef.current?.incidentId;
                const additions = ordered.filter(
                  (i) => i.incidentId !== activeId && !seenIds.has(i.incidentId)
                );
                return additions.length > 0 ? [...prev, ...additions] : prev;
              });
            }
          }
          if (pushPrefsRef.current.enabled && freshNew.length > 0) {
            for (const inc of freshNew.slice(0, 3)) {
              if (!pushPrefsRef.current.enabled) break;
              if (isAirSupport(inc)) {
                if (!airPrefs.departureAlerts) continue;
                const rawTitle = inc.title || inc.readableSummary;
                const matchUnit = rawTitle.match(/\b(lifeliner\s?\d|medic\s?01|zulu\s?\d*|mmt)\b/i);
                const unitLabel = matchUnit ? formatAlertTitle(matchUnit[1]) : 'Luchtsteun';
                const dest = getIncidentDestination(inc);
                triggerAlertToast(
                  dest ? `${unitLabel} vertrokken` : `${unitLabel} is opgestegen`,
                  `📍 ${dest || 'Onbekende bestemming'}`,
                  `p2000-air-${inc.incidentId}`,
                  {
                    sourceLabel: 'Luchtsteun P2000',
                    priority: 'URGENT',
                    incident: inc,
                  }
                );
              } else {
                if (
                  !incidentMatchesActiveFiltersOrProfiles(
                    inc,
                    filtersRef.current,
                    filterProfilesRef.current,
                    userLocationRef.current
                  )
                ) {
                  continue;
                }
                const formatted = formatP2000Notification(inc);
                triggerAlertToast(formatted.title, formatted.body, `p2000-${inc.incidentId}`, {
                  sourceLabel: 'P2000 Melding',
                  priority: inc.priority === 1 ? 'URGENT' : 'IMPORTANT',
                  incident: inc,
                });
              }
            }
          }
        }
      }

      if (incoming.length > 0) {
        setLastUpdatedAt(data.fetchedAt || Date.now());
        setActiveSources(data.activeSources || (data.sourceName ? [data.sourceName] : []));
        setError(null);
      } else if (data.offline && data.message) {
        setLastUpdatedAt(data.fetchedAt || Date.now());
        setActiveSources([]);
        setError(null);
      } else if (data.error) {
        setError(data.error);
      } else {
        setLastUpdatedAt(Date.now());
        setError(null);
      }
      return true;
    } catch (err) {
      // Still prune stale >48h cache entries even on failed poll
      setIncidents((prev) => {
        const pruned = pruneAndMergeHistory(prev, []);
        storage.saveHistory48h(pruned);
        return pruned;
      });
      const msg =
        err instanceof Error && err.message && err.message !== 'Failed to fetch'
          ? err.message
          : 'Kan live P2000-feeds niet ophalen. Automatisch opnieuw proberen…';
      setError(msg);
      return false;
    } finally {
      setLoading(false);
    }
  }, [filters.feedSource, activeProfileFetchKey, hasBetaAccess, airPrefs.departureAlerts, triggerAlertToast, markAlertSeen]);

  // Resilient self-scheduling polling with exponential backoff + visibility/online refresh
  useEffect(() => {
    if (!hasBetaAccess) return;
    let cancelled = false;
    let timerId: number | null = null;
    let consecutiveFailures = 0;

    const schedule = (delayMs: number) => {
      if (cancelled) return;
      if (timerId !== null) window.clearTimeout(timerId);
      timerId = window.setTimeout(() => {
        void runPoll();
      }, delayMs);
    };

    const runPoll = async () => {
      if (cancelled) return;
      const ok = await fetchFeed();
      if (ok) {
        consecutiveFailures = 0;
        schedule(30_000);
      } else {
        consecutiveFailures += 1;
        const backoff = Math.min(120_000, Math.round(30_000 * Math.pow(1.5, consecutiveFailures)));
        schedule(backoff);
      }
    };

    const handleResume = () => {
      if (document.visibilityState === 'visible') {
        consecutiveFailures = 0;
        void runPoll();
      }
    };

    void runPoll();
    document.addEventListener('visibilitychange', handleResume);
    window.addEventListener('online', handleResume);

    return () => {
      cancelled = true;
      if (timerId !== null) window.clearTimeout(timerId);
      document.removeEventListener('visibilitychange', handleResume);
      window.removeEventListener('online', handleResume);
    };
  }, [fetchFeed, hasBetaAccess]);

  // Poll live ADS-B air-support aircraft with resilient backoff
  const fetchAirSupport = useCallback(async (): Promise<boolean> => {
    if (!hasBetaAccess) return true;
    setLoadingAircraft(true);
    try {
      const res = await authFetch('/api/airsupport');
      if (!res.ok) {
        const errBody = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(errBody.error ? `${errBody.error} (HTTP ${res.status})` : `HTTP ${res.status}`);
      }
      const data = (await res.json()) as {
        aircraft?: AirSupportAircraft[];
        source?: string;
        fetchedAt?: number;
        error?: string;
      };
      if (Array.isArray(data.aircraft)) {
        const list = data.aircraft;
        setAircraft(list);
        setAircraftSource(data.source || '');
        setLastAircraftAt(data.fetchedAt || Date.now());
        setAircraftError(data.error || null);

        // Append positions to flight tracks (keep last 30 points per hex)
        setTracks((prev) => {
          const next = { ...prev };
          for (const ac of list) {
            if (!Number.isFinite(ac.lat) || !Number.isFinite(ac.lon)) continue;
            const existing = next[ac.hex] || [];
            const last = existing[existing.length - 1];
            if (!last || Math.abs(last[0] - ac.lat) > 0.0004 || Math.abs(last[1] - ac.lon) > 0.0004) {
              next[ac.hex] = [...existing.slice(-29), [ac.lat, ac.lon]];
            }
          }
          return next;
        });

        // Departure transition alerts (onGround -> airborne)
        const prevMap = prevAircraftOnGroundRef.current;
        if (pushPrefsRef.current.enabled && airPrefs.departureAlerts && prevMap.size > 0) {
          for (const ac of list) {
            const wasOnGround = prevMap.get(ac.hex);
            if (wasOnGround === true && !ac.onGround && pushPrefsRef.current.enabled) {
              triggerAlertToast(
                `${ac.name} is opgestegen`,
                '📍 Onbekende bestemming',
                `dep-${ac.hex}`,
                {
                  sourceLabel: 'Luchtsteun Radar',
                  priority: 'URGENT',
                }
              );
            }
          }
        }
        const nextGroundMap = new Map<string, boolean>();
        for (const ac of list) {
          nextGroundMap.set(ac.hex, ac.onGround);
        }
        prevAircraftOnGroundRef.current = nextGroundMap;
      }
      return true;
    } catch {
      setAircraftError('ADS-B radar tijdelijk niet bereikbaar.');
      return false;
    } finally {
      setLoadingAircraft(false);
    }
  }, [hasBetaAccess, airPrefs.departureAlerts, triggerAlertToast]);

  useEffect(() => {
    if (!hasBetaAccess) return;
    let cancelled = false;
    let timerId: number | null = null;
    let consecutiveFailures = 0;

    const schedule = (delayMs: number) => {
      if (cancelled) return;
      if (timerId !== null) window.clearTimeout(timerId);
      timerId = window.setTimeout(() => {
        void runPoll();
      }, delayMs);
    };

    const runPoll = async () => {
      if (cancelled) return;
      const ok = await fetchAirSupport();
      if (ok) {
        consecutiveFailures = 0;
        schedule(20_000);
      } else {
        consecutiveFailures += 1;
        const backoff = Math.min(90_000, Math.round(20_000 * Math.pow(1.5, consecutiveFailures)));
        schedule(backoff);
      }
    };

    const handleResume = () => {
      if (document.visibilityState === 'visible') {
        consecutiveFailures = 0;
        void runPoll();
      }
    };

    void runPoll();
    document.addEventListener('visibilitychange', handleResume);
    window.addEventListener('online', handleResume);

    return () => {
      cancelled = true;
      if (timerId !== null) window.clearTimeout(timerId);
      document.removeEventListener('visibilitychange', handleResume);
      window.removeEventListener('online', handleResume);
    };
  }, [fetchAirSupport, hasBetaAccess]);

  // Determine whether live GPS watch is needed (air proximity alert OR "In mijn buurt" filter/profile)
  const activeProfiles = useMemo(
    () => filterProfiles.filter((p) => p.enabled),
    [filterProfiles]
  );

  const needsFilterLiveLocation = useMemo(() => {
    const mainLive = Boolean(filters.useLiveLocation && filters.radiusKm > 0);
    const profileLive = activeProfiles.some(
      (p) => p.filters.useLiveLocation && p.filters.radiusKm > 0
    );
    return mainLive || profileLive;
  }, [activeProfiles, filters.useLiveLocation, filters.radiusKm]);

  const needsLiveLocation =
    (pushPrefs.enabled && airPrefs.proximityAlerts) || needsFilterLiveLocation;

  // Watch browser geolocation while air proximity OR "In mijn buurt" filter is active
  useEffect(() => {
    if (!hasBetaAccess || !needsLiveLocation) {
      return;
    }
    if (!('geolocation' in navigator)) {
      setLocationError('Locatiebepaling wordt niet ondersteund op dit apparaat.');
      return;
    }
    setLocationError(null);
    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        setUserLocation([pos.coords.latitude, pos.coords.longitude]);
        setLocationError(null);
      },
      () => {
        setLocationError('Geen toestemming voor locatie of GPS niet beschikbaar.');
      },
      { enableHighAccuracy: false, maximumAge: 30_000, timeout: 10_000 }
    );
    return () => navigator.geolocation.clearWatch(watchId);
  }, [hasBetaAccess, needsLiveLocation]);

  // Trigger 5 km proximity alerts with 15-minute cooldown per aircraft
  useEffect(() => {
    if (!pushPrefs.enabled || !airPrefs.proximityAlerts || !userLocation || aircraft.length === 0) return;
    const now = Date.now();
    const cooldownMs = 15 * 60_000;
    for (const ac of aircraft) {
      if (ac.onGround || !Number.isFinite(ac.lat) || !Number.isFinite(ac.lon)) continue;
      const dist = haversineKm(userLocation[0], userLocation[1], ac.lat, ac.lon);
      if (dist <= 5) {
        const lastAlert = proximityCooldownRef.current.get(ac.hex) || 0;
        if (now - lastAlert >= cooldownMs && pushPrefsRef.current.enabled) {
          proximityCooldownRef.current.set(ac.hex, now);
          triggerAlertToast(
            `${ac.name} in de buurt`,
            `📍 Ongeveer ${dist.toFixed(1)} km bij je vandaan`,
            `prox-${ac.hex}`,
            {
              sourceLabel: 'Luchtsteun Radar',
              priority: 'IMPORTANT',
            }
          );
        }
      }
    }
  }, [aircraft, pushPrefs.enabled, airPrefs.proximityAlerts, userLocation, triggerAlertToast]);

  const requestNotificationPermission = async () => {
    if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'default') {
      try {
        await Notification.requestPermission();
      } catch {
        // Ignore denied prompt
      }
    }
  };

  const handleTogglePushEnabled = async () => {
    const nextVal = !pushPrefs.enabled;
    if (nextVal) {
      // Seed current alerts/broadcasts silently so re-enabling push never replays old backlog
      for (const inc of incidents) markAlertSeen(inc.incidentId);
      if (broadcasts.length > 0) storage.setLastSeenBroadcastId(broadcasts[0].id);
      await requestNotificationPermission();
    }
    const next: PushPrefs = { ...pushPrefs, enabled: nextVal };
    pushPrefsRef.current = next;
    setPushPrefs(next);
    storage.savePushPrefs(next);
  };

  const handleTogglePushSound = () => {
    const next: PushPrefs = { ...pushPrefs, sound: !pushPrefs.sound };
    pushPrefsRef.current = next;
    setPushPrefs(next);
    storage.savePushPrefs(next);
  };

  const handleToggleInAppBanners = () => {
    const next: PushPrefs = { ...pushPrefs, inAppBanners: !pushPrefs.inAppBanners };
    pushPrefsRef.current = next;
    setPushPrefs(next);
    storage.savePushPrefs(next);
  };

  const handleCycleTheme = () => {
    setThemeMode((prev) => (prev === 'system' ? 'light' : prev === 'light' ? 'dark' : 'system'));
  };

  const handleToggleDepartureAlerts = async () => {
    const nextVal = !airPrefs.departureAlerts;
    if (nextVal && pushPrefsRef.current.enabled) await requestNotificationPermission();
    const next: AirSupportPrefs = { ...airPrefs, departureAlerts: nextVal };
    setAirPrefs(next);
    storage.saveAirSupportPrefs(next);
  };

  const handleToggleProximityAlerts = async () => {
    const nextVal = !airPrefs.proximityAlerts;
    if (nextVal && pushPrefsRef.current.enabled) await requestNotificationPermission();
    const next: AirSupportPrefs = { ...airPrefs, proximityAlerts: nextVal };
    setAirPrefs(next);
    storage.saveAirSupportPrefs(next);
  };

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
    stopLivestream();
    await signOutFirebase();
    setRitHudIncident(null);
    setRiskMapOpen(false);
    setRiskMapFocus(null);
    setActiveTab('monitor');
  };

  const stopLivestream = useCallback(() => {
    if (escHoldRafRef.current !== null) {
      window.cancelAnimationFrame(escHoldRafRef.current);
      escHoldRafRef.current = null;
    }
    escHoldStartRef.current = null;
    setEscHoldProgress(0);
    setLivestreamEnabled(false);
    setLivestreamQueue([]);
    setLivestreamCurrent(null);
    setLivestreamStage('idle');
    setLivestreamResolvedLoc(null);
    setRitHudIncident(null);
    setRiskMapOpen(false);
    setRiskMapFocus(null);
    setActiveTab('monitor');
  }, []);

  const handleToggleLivestream = useCallback(
    (next: boolean) => {
      if (!next) {
        stopLivestream();
        return;
      }
      setRitHudIncident(null);
      setRiskMapOpen(false);
      setRiskMapFocus(null);
      setLivestreamQueue([]);
      setLivestreamCurrent(null);
      setLivestreamStage('idle');
      setLivestreamResolvedLoc(null);
      setLivestreamEnabled(true);
      setActiveTab('monitor');
    },
    [stopLivestream]
  );

  // Dequeue next live incident only when nothing is currently playing
  useEffect(() => {
    if (!livestreamEnabled || livestreamCurrent || livestreamQueue.length === 0) return;
    const [nextInc, ...rest] = livestreamQueue;
    setLivestreamQueue(rest);
    setLivestreamCurrent(nextInc);
    setLivestreamResolvedLoc(null);
    const preset = LIVESTREAM_PACE_PRESETS[livestreamPaceRef.current];
    setLivestreamStage('rit');
    setLivestreamStageStartedAt(Date.now());
    setLivestreamStageDurationMs(preset.ritMs);
    setRitHudIncident(null);
    setRiskMapOpen(false);
    setRiskMapFocus(null);
    try {
      window.scrollTo(0, 0);
    } catch {
      // Ignore
    }
  }, [livestreamEnabled, livestreamCurrent, livestreamQueue]);

  // Pre-resolve coordinates & nearby REV site as soon as a livestream incident starts
  useEffect(() => {
    if (!livestreamEnabled || !livestreamCurrent) return;
    let cancelled = false;
    const inc = livestreamCurrent;

    async function prefetchLocationAndRev() {
      let lat: number | undefined =
        typeof inc.latitude === 'number' && Number.isFinite(inc.latitude)
          ? inc.latitude
          : undefined;
      let lon: number | undefined =
        typeof inc.longitude === 'number' && Number.isFinite(inc.longitude)
          ? inc.longitude
          : undefined;

      if (lat === undefined || lon === undefined) {
        const q = [inc.street, inc.city].filter(Boolean).join(', ');
        if (q.length >= 3) {
          try {
            const controller = new AbortController();
            const timer = window.setTimeout(() => controller.abort(), 4500);
            const gr = await authFetch(`/api/geocode?q=${encodeURIComponent(q)}`, {
              signal: controller.signal,
            });
            window.clearTimeout(timer);
            if (gr.ok) {
              const g = (await gr.json()) as { lat?: number; lon?: number };
              if (Number.isFinite(g.lat) && Number.isFinite(g.lon)) {
                lat = g.lat;
                lon = g.lon;
              }
            }
          } catch {
            // Fall through to approximate centroid
          }
        }
      }

      if (lat === undefined || lon === undefined) {
        const approx = resolveApproxCoords(inc);
        if (approx && Number.isFinite(approx[0]) && Number.isFinite(approx[1])) {
          [lat, lon] = approx;
        }
      }

      if (cancelled || lat === undefined || lon === undefined) return;
      setLivestreamResolvedLoc((prev) => prev ?? { lat: lat!, lon: lon!, riskSite: null });

      try {
        const rr = await authFetch(`/api/rev?action=nearby&lat=${lat}&lon=${lon}&radiusM=850`);
        if (!rr.ok || cancelled) return;
        const rj = (await rr.json()) as {
          nearest?: {
            siteId: string;
            name: string;
            lat: number;
            lon: number;
            distanceMeters?: number;
          } | null;
        };
        if (!cancelled && rj.nearest && rj.nearest.name) {
          setLivestreamResolvedLoc({
            lat: lat!,
            lon: lon!,
            riskSite: rj.nearest,
          });
        }
      } catch {
        // Optional REV lookup failure should never halt livestream
      }
    }

    void prefetchLocationAndRev();
    return () => {
      cancelled = true;
    };
  }, [livestreamEnabled, livestreamCurrent]);

  // Automated stage progression: real Rit-HUD (butter-smooth eased rAF auto-scroll) -> real REV-kaart -> idle/next queued
  useEffect(() => {
    if (!livestreamEnabled || !livestreamCurrent || livestreamStage === 'idle') return;

    const preset = LIVESTREAM_PACE_PRESETS[livestreamPaceRef.current];
    const duration = livestreamStage === 'rit' ? preset.ritMs : preset.revMs;
    let scrollRafId: number | null = null;
    let scrollStartTimer: number | null = null;

    if (livestreamStage === 'rit') {
      // Hold top -> glide smoothly down -> hold bottom -> glide gently back up before REV map
      const holdTopMs = Math.round(duration * 0.22);
      const glideDownMs = Math.round(duration * 0.28);
      const holdBottomMs = Math.round(duration * 0.28);
      const glideUpMs = Math.round(duration * 0.16);
      const animStart = Date.now() + holdTopMs;

      const animateScroll = () => {
        const now = Date.now();
        const elapsed = now - animStart;
        const maxScroll = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);

        if (maxScroll > 80) {
          if (elapsed < glideDownMs) {
            const p = easeInOutCubic(Math.min(1, Math.max(0, elapsed / glideDownMs)));
            window.scrollTo(0, Math.round(maxScroll * p));
          } else if (elapsed < glideDownMs + holdBottomMs) {
            // Keep cleanly at bottom so countdown & timeline stay framed
          } else if (elapsed < glideDownMs + holdBottomMs + glideUpMs) {
            const upElapsed = elapsed - glideDownMs - holdBottomMs;
            const p = easeInOutCubic(Math.min(1, Math.max(0, upElapsed / glideUpMs)));
            window.scrollTo(0, Math.round(maxScroll * (1 - p)));
          } else {
            return;
          }
        }
        scrollRafId = window.requestAnimationFrame(animateScroll);
      };

      scrollStartTimer = window.setTimeout(() => {
        scrollRafId = window.requestAnimationFrame(animateScroll);
      }, holdTopMs);
    }

    const timer = window.setTimeout(() => {
      if (livestreamStage === 'rit') {
        const resolved = livestreamResolvedLocRef.current;
        const hasFallbackCoords =
          (typeof livestreamCurrent.latitude === 'number' &&
            Number.isFinite(livestreamCurrent.latitude) &&
            typeof livestreamCurrent.longitude === 'number' &&
            Number.isFinite(livestreamCurrent.longitude)) ||
          Boolean(resolveApproxCoords(livestreamCurrent));
        if (resolved || hasFallbackCoords) {
          setLivestreamStage('rev');
          setLivestreamStageStartedAt(Date.now());
          setLivestreamStageDurationMs(preset.revMs);
          try {
            window.scrollTo(0, 0);
          } catch {
            // Ignore
          }
          return;
        }
      }
      // Finished this incident -> clear so next queued incident starts, or stay on Monitor
      setLivestreamCurrent(null);
      setLivestreamStage('idle');
      setLivestreamResolvedLoc(null);
      try {
        window.scrollTo(0, 0);
      } catch {
        // Ignore
      }
    }, duration);

    return () => {
      window.clearTimeout(timer);
      if (scrollStartTimer !== null) window.clearTimeout(scrollStartTimer);
      if (scrollRafId !== null) window.cancelAnimationFrame(scrollRafId);
    };
  }, [livestreamEnabled, livestreamCurrent, livestreamStage]);

  // Hold Escape key for 2 seconds to turn off Livestream mode
  useEffect(() => {
    if (!livestreamEnabled) {
      if (escHoldRafRef.current !== null) {
        window.cancelAnimationFrame(escHoldRafRef.current);
        escHoldRafRef.current = null;
      }
      escHoldStartRef.current = null;
      setEscHoldProgress(0);
      return;
    }

    const resetHold = () => {
      if (escHoldRafRef.current !== null) {
        window.cancelAnimationFrame(escHoldRafRef.current);
        escHoldRafRef.current = null;
      }
      escHoldStartRef.current = null;
      setEscHoldProgress(0);
    };

    const tick = () => {
      if (escHoldStartRef.current === null) return;
      const elapsed = Date.now() - escHoldStartRef.current;
      const pct = Math.min(1, elapsed / ESC_HOLD_EXIT_MS);
      setEscHoldProgress(pct);
      if (elapsed >= ESC_HOLD_EXIT_MS) {
        stopLivestream();
        return;
      }
      escHoldRafRef.current = window.requestAnimationFrame(tick);
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.repeat) return;
      if (escHoldStartRef.current !== null) return;
      escHoldStartRef.current = Date.now();
      setEscHoldProgress(0);
      escHoldRafRef.current = window.requestAnimationFrame(tick);
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'Escape') resetHold();
    };

    const onVisibility = () => {
      if (document.hidden) resetHold();
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', resetHold);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', resetHold);
      document.removeEventListener('visibilitychange', onVisibility);
      resetHold();
    };
  }, [livestreamEnabled, stopLivestream]);

  const handleRedeemInvite = async (code: string) => {
    if (!user) throw new Error('Log eerst in met Google.');
    await redeemInviteCodeFs(user, code, filters.region || 'Nederland');
  };

  // Split incidents strictly: normal Monitor vs Luchtsteun (MMT / Lifeliner / Politie Zulu)
  const airSupportIncidents = useMemo(
    () => incidents.filter((inc) => isAirSupport(inc)),
    [incidents]
  );

  const monitorBaseIncidents = useMemo(
    () => incidents.filter((inc) => !isAirSupport(inc)),
    [incidents]
  );

  // Filtered normal Monitor incidents (multiple active profiles OR-logic, or main filters)
  const filteredIncidents = useMemo(
    () =>
      monitorBaseIncidents.filter((inc) =>
        incidentMatchesActiveFiltersOrProfiles(inc, filters, filterProfiles, userLocation)
      ),
    [monitorBaseIncidents, filters, filterProfiles, userLocation]
  );

  const proximityRadiusKm = useMemo(() => {
    const radii = [
      ...(filters.radiusKm > 0 ? [filters.radiusKm] : []),
      ...activeProfiles.map((p) => p.filters.radiusKm).filter((r) => r > 0),
    ];
    return radii.length > 0 ? Math.max(...radii) : 0;
  }, [activeProfiles, filters.radiusKm]);

  const filterChipLabel = useMemo(() => {
    if (activeProfiles.length > 0 && filters.radiusKm > 0) {
      const profPart =
        activeProfiles.length === 1
          ? activeProfiles[0].name
          : `${activeProfiles.length} profielen`;
      const radPart = `${filters.radiusKm} km${filters.useLiveLocation ? ' bij mij' : ''}`;
      return `${profPart} + ${radPart}`;
    }
    if (activeProfiles.length === 1) {
      const p = activeProfiles[0];
      if (p.filters.radiusKm > 0) {
        return `${p.name} · ${p.filters.radiusKm} km${p.filters.useLiveLocation ? ' bij mij' : ''}`;
      }
      return p.name;
    }
    if (activeProfiles.length > 1) {
      return `${activeProfiles.length} profielen actief`;
    }
    if (filters.radiusKm > 0) {
      return `${filters.radiusKm} km${filters.useLiveLocation ? ' bij mij' : ''}`;
    }
    return null;
  }, [activeProfiles, filters.radiusKm, filters.useLiveLocation]);

  const activeFilterCount = useMemo(() => {
    if (activeProfiles.length > 0) {
      return activeProfiles.length + (filters.radiusKm > 0 ? 1 : 0);
    }
    let count = 0;
    if (filters.disciplines.length < 4) count += 1;
    if (filters.priorities.length < 4) count += 1;
    if (filters.province) count += 1;
    if (filters.region) count += 1;
    if (filters.city.trim()) count += 1;
    if (filters.capcodeQuery.trim()) count += 1;
    if (filters.radiusKm > 0) count += 1;
    if (filters.feedSource !== 'combined') count += 1;
    return count;
  }, [activeProfiles.length, filters]);

  const favoriteIds = useMemo(() => new Set(favorites.map((f) => f.incidentId)), [favorites]);

  const livestreamRevFocus = useMemo<RiskMapFocus | null>(() => {
    if (!livestreamCurrent) return null;
    if (livestreamResolvedLoc) {
      return {
        lat: livestreamResolvedLoc.riskSite?.lat ?? livestreamResolvedLoc.lat,
        lon: livestreamResolvedLoc.riskSite?.lon ?? livestreamResolvedLoc.lon,
        siteId: livestreamResolvedLoc.riskSite?.siteId,
        siteName: livestreamResolvedLoc.riskSite?.name,
      };
    }
    if (
      typeof livestreamCurrent.latitude === 'number' &&
      Number.isFinite(livestreamCurrent.latitude) &&
      typeof livestreamCurrent.longitude === 'number' &&
      Number.isFinite(livestreamCurrent.longitude)
    ) {
      return { lat: livestreamCurrent.latitude, lon: livestreamCurrent.longitude };
    }
    const approx = resolveApproxCoords(livestreamCurrent);
    if (approx && Number.isFinite(approx[0]) && Number.isFinite(approx[1])) {
      return { lat: approx[0], lon: approx[1] };
    }
    return null;
  }, [livestreamCurrent, livestreamResolvedLoc]);

  const handleTestLivestreamLatest = useCallback(() => {
    const pool =
      livestreamFilterMode === 'filtered' && filteredIncidents.length > 0
        ? filteredIncidents
        : monitorBaseIncidents.length > 0
          ? monitorBaseIncidents
          : incidents;
    const target = pool[0];
    if (!target) return;
    setRitHudIncident(null);
    setRiskMapOpen(false);
    setRiskMapFocus(null);
    setActiveTab('monitor');
    setLivestreamEnabled(true);
    setLivestreamQueue([]);
    setLivestreamCurrent(target);
    setLivestreamResolvedLoc(null);
    const preset = LIVESTREAM_PACE_PRESETS[livestreamPaceRef.current];
    setLivestreamStage('rit');
    setLivestreamStageStartedAt(Date.now());
    setLivestreamStageDurationMs(preset.ritMs);
    try {
      window.scrollTo(0, 0);
    } catch {
      // Ignore
    }
  }, [livestreamFilterMode, filteredIncidents, monitorBaseIncidents, incidents]);

  const updateFilters = (next: FilterState) => {
    setFilters(next);
    storage.saveFilters(next);
  };

  // Silent baseline: mark all currently loaded incidents as seen without pushing when profiles change
  const seedSeenFromCurrent = () => {
    for (const inc of incidents) markAlertSeen(inc.incidentId);
  };

  const handleSaveProfile = (name: string) => {
    const clean = name.trim().slice(0, 40);
    if (!clean) return;
    seedSeenFromCurrent();
    const newProfile: SavedFilterProfile = {
      id: `prof-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: clean,
      enabled: true,
      filters: {
        disciplines: [...filters.disciplines],
        priorities: [...filters.priorities],
        province: filters.province,
        region: filters.region,
        city: filters.city,
        capcodeQuery: filters.capcodeQuery,
        searchQuery: filters.searchQuery,
        radiusKm: filters.radiusKm,
        centerLat: filters.centerLat,
        centerLon: filters.centerLon,
        centerLabel: filters.centerLabel,
        useLiveLocation: Boolean(filters.useLiveLocation),
      },
      createdAt: Date.now(),
    };
    const next = [newProfile, ...filterProfiles];
    setFilterProfiles(next);
    storage.saveFilterProfiles(next);
  };

  const handleToggleProfile = (id: string) => {
    seedSeenFromCurrent();
    const next = filterProfiles.map((p) => (p.id === id ? { ...p, enabled: !p.enabled } : p));
    setFilterProfiles(next);
    storage.saveFilterProfiles(next);
  };

  const handleDeleteProfile = (id: string) => {
    seedSeenFromCurrent();
    const next = filterProfiles.filter((p) => p.id !== id);
    setFilterProfiles(next);
    storage.saveFilterProfiles(next);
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
        ...(incident.postalCode ? { postalCode: incident.postalCode } : {}),
        city: incident.city,
        ...(incident.municipality ? { municipality: incident.municipality } : {}),
        region: incident.region,
        province: incident.province,
        road: incident.road,
        timeDisplay: incident.timeDisplay,
        incidentTimestampMillis: incident.incidentTimestampMillis,
        ...(incident.latitude !== undefined ? { latitude: incident.latitude } : {}),
        ...(incident.longitude !== undefined ? { longitude: incident.longitude } : {}),
        exactLocation: incident.exactLocation,
        capcodes: Array.isArray(incident.capcodes) ? incident.capcodes : [],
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
    await submitBetaFeedbackFs(user, category, message, region);
  };

  const handleOpenRitHud = (incident: Incident) => {
    setRiskMapOpen(false);
    setRitHudIncident(incident);
    try {
      window.scrollTo(0, 0);
    } catch {
      // Ignore scroll errors in restricted WebViews
    }
  };

  const handleOpenRiskMap = (focus?: RiskMapFocus) => {
    setRitHudIncident(null);
    setRiskMapFocus(focus || null);
    setRiskMapOpen(true);
    try {
      window.scrollTo(0, 0);
    } catch {
      // Ignore scroll errors in restricted WebViews
    }
  };

  const handleSelectTab = (tab: NavTab) => {
    setRitHudIncident(null);
    setRiskMapOpen(false);
    setActiveTab(tab);
    try {
      window.scrollTo(0, 0);
    } catch {
      // Ignore scroll errors in restricted WebViews
    }
  };

  // Mandatory Beta Gate: always require Google Sign-In + Admin/Approved Invite Code
  if (!authReady || (user && !accessChecked)) {
    return (
      <BetaGateView
        mode="loading"
        user={user}
        myAccess={myAccess}
        authLoading={authLoading}
        authError={authError}
        onSignIn={handleSignIn}
        onSignOut={handleSignOut}
        onRedeemCode={handleRedeemInvite}
      />
    );
  }

  if (!user) {
    return (
      <BetaGateView
        mode="signin"
        user={null}
        myAccess={null}
        authLoading={authLoading}
        authError={authError}
        onSignIn={handleSignIn}
        onSignOut={handleSignOut}
        onRedeemCode={handleRedeemInvite}
      />
    );
  }

  if (!isAdmin && myAccess?.status !== 'active') {
    return (
      <BetaGateView
        mode="invite"
        user={user}
        myAccess={myAccess}
        authLoading={authLoading}
        authError={authError}
        onSignIn={handleSignIn}
        onSignOut={handleSignOut}
        onRedeemCode={handleRedeemInvite}
      />
    );
  }

  return (
    <ErrorBoundary
      fallbackTitle="Weergavefout in Pulse 112"
      onReset={() => {
        setRitHudIncident(null);
        setActiveTab('monitor');
      }}
    >
      <div className="min-h-dvh p112-bg p112-text pt-safe px-safe flex flex-col">
        {!livestreamEnabled && <OfflineBanner />}
        {!livestreamEnabled && <InstallBanner />}
        {!livestreamEnabled && pushPrefs.enabled && activeBroadcast && (
          <BroadcastBanner
            broadcast={activeBroadcast}
            onDismiss={() => setActiveBroadcast(null)}
          />
        )}
        {!livestreamEnabled && pushPrefs.enabled && pushPrefs.inAppBanners && !activeBroadcast && airToast && (
          <BroadcastBanner
            broadcast={{
              id: 'alert-toast',
              title: airToast.title,
              message: airToast.body,
              priority: airToast.priority,
              visibility: 'published',
              createdByUid: 'radar',
              createdByEmail: airToast.sourceLabel,
              createdAt: Date.now(),
              updatedAt: Date.now(),
            }}
            sourceLabel={airToast.sourceLabel}
            onOpen={
              airToast.incident
                ? () => {
                    const inc = airToast.incident!;
                    setAirToast(null);
                    handleOpenRitHud(inc);
                  }
                : undefined
            }
            onDismiss={() => setAirToast(null)}
          />
        )}

        <main className="flex-1 min-h-0">
          <div
            key={
              livestreamEnabled && livestreamCurrent
                ? `ls-${livestreamCurrent.incidentId}-${livestreamStage}`
                : riskMapOpen
                  ? 'risk-map'
                  : ritHudIncident
                    ? `hud-${ritHudIncident.incidentId}`
                    : activeTab
            }
            className={
              riskMapOpen ||
              ritHudIncident ||
              (livestreamEnabled && livestreamCurrent) ||
              activeTab === 'monitor' ||
              activeTab === 'luchtsteun' ||
              activeTab === 'filters'
                ? 'animate-p112-fade'
                : 'animate-p112-in'
            }
          >
          {livestreamEnabled && livestreamCurrent ? (
            livestreamStage === 'rit' ? (
              <ErrorBoundary
                fallbackTitle="Livestream Rit-HUD kon niet worden geopend"
                resetLabel="Volgende melding"
                onReset={() => {
                  setLivestreamCurrent(null);
                  setLivestreamStage('idle');
                }}
              >
                <RitHudView
                  incident={livestreamCurrent}
                  isDark={isDark}
                  isFavorite={favoriteIds.has(livestreamCurrent.incidentId)}
                  onToggleFavorite={toggleFavorite}
                  onBack={() => {}}
                  onOpenRiskMap={() => {}}
                  livestreamMode
                  onLocationResolved={(info) => {
                    setLivestreamResolvedLoc((prev) => ({
                      lat: info.lat,
                      lon: info.lon,
                      riskSite: info.riskSite ?? prev?.riskSite ?? null,
                    }));
                  }}
                />
              </ErrorBoundary>
            ) : (
              <ErrorBoundary
                fallbackTitle="Livestream Risicokaart kon niet worden geopend"
                resetLabel="Volgende melding"
                onReset={() => {
                  setLivestreamCurrent(null);
                  setLivestreamStage('idle');
                }}
              >
                <RiskMapView
                  isDark={isDark}
                  initialFocus={livestreamRevFocus}
                  livestreamMode
                  livestreamLabel={
                    formatAlertTitle(
                      livestreamCurrent.title || livestreamCurrent.readableSummary,
                      livestreamCurrent.street,
                      livestreamCurrent.city
                    ) || undefined
                  }
                  onBack={() => {}}
                />
              </ErrorBoundary>
            )
          ) : riskMapOpen ? (
            <ErrorBoundary
              fallbackTitle="Risicokaart kon niet worden geopend"
              resetLabel="← Terug naar Monitor"
              onReset={() => {
                setRiskMapOpen(false);
                setRiskMapFocus(null);
              }}
            >
              <RiskMapView
                isDark={isDark}
                initialFocus={riskMapFocus}
                onBack={() => {
                  setRiskMapOpen(false);
                  setRiskMapFocus(null);
                }}
              />
            </ErrorBoundary>
          ) : ritHudIncident ? (
            <ErrorBoundary
              fallbackTitle="Rit-HUD kon niet worden geopend"
              resetLabel="← Terug naar Monitor"
              onReset={() => setRitHudIncident(null)}
            >
              <RitHudView
                incident={ritHudIncident}
                isDark={isDark}
                isFavorite={favoriteIds.has(ritHudIncident.incidentId)}
                onToggleFavorite={toggleFavorite}
                onBack={() => setRitHudIncident(null)}
                onOpenRiskMap={(focus) => handleOpenRiskMap(focus)}
              />
            </ErrorBoundary>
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
                totalUnfilteredCount={monitorBaseIncidents.length}
                loading={loading}
                error={error}
                lastUpdatedAt={lastUpdatedAt}
                activeSources={activeSources}
                sourceStatuses={sourceStatuses}
                filters={filters}
                onUpdateFilters={updateFilters}
                activeProfilesCount={activeProfiles.length}
                proximityRadiusKm={proximityRadiusKm}
                proximityLiveActive={needsFilterLiveLocation}
                userLocation={userLocation}
                filterChipLabel={filterChipLabel}
                onOpenFilters={() => handleSelectTab('filters')}
                favoriteIds={favoriteIds}
                onToggleFavorite={toggleFavorite}
                onOpenRitHud={handleOpenRitHud}
                onOpenRiskMap={() => handleOpenRiskMap()}
                onRefresh={() => void fetchFeed()}
                isDark={isDark}
                themeMode={themeMode}
                onCycleTheme={handleCycleTheme}
                announcementBanner={config.announcementBanner}
              />
            )
          ) : activeTab === 'luchtsteun' ? (
            <AirSupportView
              incidents={airSupportIncidents}
              aircraft={aircraft}
              tracks={tracks}
              sourceName={aircraftSource}
              loadingAircraft={loadingAircraft}
              aircraftError={aircraftError}
              lastAircraftAt={lastAircraftAt}
              onRefreshAircraft={fetchAirSupport}
              pushPrefs={pushPrefs}
              onTogglePushEnabled={handleTogglePushEnabled}
              onTogglePushSound={handleTogglePushSound}
              prefs={airPrefs}
              onToggleDepartureAlerts={handleToggleDepartureAlerts}
              onToggleProximityAlerts={handleToggleProximityAlerts}
              userLocation={userLocation}
              locationError={locationError}
              favoriteIds={favoriteIds}
              onToggleFavorite={toggleFavorite}
              onOpenRitHud={handleOpenRitHud}
              isDark={isDark}
            />
          ) : activeTab === 'favorieten' ? (
            <FavoritesView
              favorites={favorites}
              onUpdateNote={updateFavoriteNote}
              onDelete={deleteFavorite}
              onOpenRitHud={handleOpenRitHud}
              isDark={isDark}
            />
          ) : activeTab === 'filters' ? (
            <FiltersView
              filters={filters}
              onUpdate={updateFilters}
              profiles={filterProfiles}
              onSaveProfile={handleSaveProfile}
              onToggleProfile={handleToggleProfile}
              onDeleteProfile={handleDeleteProfile}
              liveLocationError={needsFilterLiveLocation ? locationError : null}
              isDark={isDark}
              matchingCount={filteredIncidents.length}
              liveIncidents={incidents}
            />
          ) : activeTab === 'systeem' ? (
            <SystemView
              themeMode={themeMode}
              onChangeTheme={setThemeMode}
              pushPrefs={pushPrefs}
              onTogglePushEnabled={handleTogglePushEnabled}
              onTogglePushSound={handleTogglePushSound}
              onToggleInAppBanners={handleToggleInAppBanners}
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
            isAdmin && (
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
                      expiresAtMillis: 0,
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
                broadcasts={broadcasts}
                onSendBroadcast={async (input) => {
                  await createAdminBroadcastFs(input, user);
                }}
                onDeleteBroadcast={deleteAdminBroadcastFs}
                config={config}
                onSaveConfig={(next) => saveAppConfigFs(next, user.uid)}
                admins={admins}
                onAddCoAdmin={async (email) => {
                  await addCoAdminFs(email, user.uid);
                  const nextExtras = Array.from(new Set([...extraAdminEmails, email.trim().toLowerCase()]));
                  await syncCoAdminEmailsToCollections(nextExtras);
                }}
                onRemoveCoAdmin={async (id) => {
                  const nextExtras = admins.filter((a) => a.id !== id).map((a) => a.email);
                  await removeCoAdminFs(id);
                  await syncCoAdminEmailsToCollections(nextExtras);
                }}
                feedback={feedback}
                onDeleteFeedback={deleteBetaFeedbackFs}
                livestreamEnabled={livestreamEnabled}
                livestreamFilterMode={livestreamFilterMode}
                livestreamPace={livestreamPace}
                livestreamQueueCount={livestreamQueue.length}
                hasLiveIncidents={incidents.length > 0}
                onToggleLivestream={handleToggleLivestream}
                onChangeLivestreamFilterMode={setLivestreamFilterMode}
                onChangeLivestreamPace={setLivestreamPace}
                onTestLivestreamLatest={handleTestLivestreamLatest}
              />
            )
          )}
          </div>
        </main>

        <FloatingBottomNav
          activeTab={
            livestreamEnabled && livestreamCurrent
              ? 'monitor'
              : ritHudIncident
                ? 'monitor'
                : activeTab
          }
          onSelect={livestreamEnabled ? () => {} : handleSelectTab}
          favoritesCount={favorites.length}
          showAdmin={isAdmin}
          activeFilterCount={activeFilterCount}
          airSupportCount={airSupportIncidents.length}
        />

        {livestreamEnabled && (
          <LivestreamHud
            stage={livestreamStage}
            incident={livestreamCurrent}
            queueCount={livestreamQueue.length}
            stageStartedAt={livestreamStageStartedAt}
            stageDurationMs={livestreamStageDurationMs}
            escHoldProgress={escHoldProgress}
          />
        )}
      </div>
    </ErrorBoundary>
  );
}
