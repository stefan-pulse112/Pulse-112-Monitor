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
  SourceStatus,
  ThemeMode,
} from './types/pulse';
import { PRIMARY_ADMIN_EMAIL, storage } from './lib/storage';
import { haversineKm, isAirSupport, resolveApproxCoords } from './lib/geo';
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
import { RitHudView } from './components/RitHudView';
import { BetaGateView } from './components/BetaGateView';
import { ErrorBoundary } from './components/ErrorBoundary';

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

export default function App() {
  const [themeMode, setThemeMode] = useState<ThemeMode>(() => storage.getTheme());
  const [isDark, setIsDark] = useState<boolean>(() => resolveIsDark(storage.getTheme()));
  const [activeTab, setActiveTab] = useState<NavTab>('monitor');
  const [ritHudIncident, setRitHudIncident] = useState<Incident | null>(null);

  // Firebase Auth & Beta Access Gate state
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [accessChecked, setAccessChecked] = useState(false);
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [myAccess, setMyAccess] = useState<BetaAccessRecord | null>(null);

  // Live RSS Feed state
  const [incidents, setIncidents] = useState<Incident[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [lastUpdatedAt, setLastUpdatedAt] = useState<number | null>(null);
  const [activeSources, setActiveSources] = useState<string[]>([]);
  const [sourceStatuses, setSourceStatuses] = useState<SourceStatus[]>([]);

  // Air Support (ADS-B + notifications) state
  const [airPrefs, setAirPrefs] = useState<AirSupportPrefs>(() => storage.getAirSupportPrefs());
  const [aircraft, setAircraft] = useState<AirSupportAircraft[]>([]);
  const [tracks, setTracks] = useState<Record<string, [number, number][]>>({});
  const [aircraftSource, setAircraftSource] = useState('');
  const [loadingAircraft, setLoadingAircraft] = useState(false);
  const [aircraftError, setAircraftError] = useState<string | null>(null);
  const [lastAircraftAt, setLastAircraftAt] = useState<number | null>(null);
  const [userLocation, setUserLocation] = useState<[number, number] | null>(null);
  const [locationError, setLocationError] = useState<string | null>(null);
  const [airToast, setAirToast] = useState<{ title: string; body: string } | null>(null);

  const prevAircraftOnGroundRef = useRef<Map<string, boolean>>(new Map());
  const seenAirIncidentIdsRef = useRef<Set<string> | null>(null);
  const proximityCooldownRef = useRef<Map<string, number>>(new Map());
  const airToastTimerRef = useRef<number | null>(null);

  // Filters stored locally on device
  const [filters, setFilters] = useState<FilterState>(() => storage.getFilters());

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

  const showBrowserNotification = useCallback((title: string, body: string, tag: string) => {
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
  }, []);

  const triggerAirAlert = useCallback(
    (title: string, body: string, tag: string) => {
      setAirToast({ title, body });
      if (airToastTimerRef.current) window.clearTimeout(airToastTimerRef.current);
      airToastTimerRef.current = window.setTimeout(() => setAirToast(null), 9000);
      showBrowserNotification(title, body, tag);
    },
    [showBrowserNotification]
  );

  // Boot Firestore connection check once
  useEffect(() => {
    void testFirestoreConnection();
  }, []);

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

  // Subscribe to app_config/global, changelog_updates & admin_broadcasts once signed in
  useEffect(() => {
    if (!authReady || !user) return;
    const unsubCfg = subscribeAppConfig(
      (cfg) => setConfig(cfg),
      () => {}
    );
    const unsubChangelog = subscribePublishedChangelog(
      (entries) => setChangelog(entries),
      () => {}
    );
    const unsubBroadcasts = subscribeAdminBroadcasts(
      (items) => {
        setBroadcasts(items);
        if (items.length === 0) return;
        const newest = items[0];
        const lastSeen = storage.getLastSeenBroadcastId();
        if (!lastSeen) {
          // Very first load: silently record newest ID so users are not spammed
          storage.setLastSeenBroadcastId(newest.id);
          return;
        }
        if (newest.id !== lastSeen) {
          storage.setLastSeenBroadcastId(newest.id);
          setActiveBroadcast(newest);
          showBrowserNotification(
            newest.priority === 'URGENT' ? `URGENT: ${newest.title}` : newest.title,
            newest.message,
            `broadcast-${newest.id}`
          );
        }
      },
      () => {}
    );
    return () => {
      unsubCfg();
      unsubChangelog();
      unsubBroadcasts();
    };
  }, [authReady, user, showBrowserNotification]);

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

  // Determine Beta Gate access state
  const hasBetaAccess = Boolean(
    user && (isAdmin || myAccess?.status === 'approved')
  );

  // Fetch live P2000 RSS feed via proxy once user has beta access
  const fetchFeed = useCallback(async () => {
    if (!hasBetaAccess) return;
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

      if (Array.isArray(data.items) && data.items.length > 0) {
        setIncidents(data.items);
        setLastUpdatedAt(data.fetchedAt || Date.now());
        setActiveSources(data.activeSources || (data.sourceName ? [data.sourceName] : []));
        setError(null);
      } else if (data.offline && data.message) {
        setIncidents([]);
        setLastUpdatedAt(data.fetchedAt || Date.now());
        setActiveSources([]);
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
  }, [filters.feedSource, hasBetaAccess]);

  useEffect(() => {
    if (!hasBetaAccess) return;
    void fetchFeed();
    const id = window.setInterval(fetchFeed, 30_000);
    return () => window.clearInterval(id);
  }, [fetchFeed, hasBetaAccess]);

  // Poll live ADS-B air-support aircraft every 20 seconds
  const fetchAirSupport = useCallback(async () => {
    if (!hasBetaAccess) return;
    setLoadingAircraft(true);
    try {
      const res = await fetch('/api/airsupport');
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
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
        if (airPrefs.departureAlerts && prevMap.size > 0) {
          for (const ac of list) {
            const wasOnGround = prevMap.get(ac.hex);
            if (wasOnGround === true && !ac.onGround) {
              triggerAirAlert(
                `${ac.name} opgestegen`,
                `${ac.registration || ac.hex.toUpperCase()} is zojuist vertrokken (${ac.altitudeMeters} m, ${ac.speedKmh} km/u).`,
                `dep-${ac.hex}`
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
    } catch {
      setAircraftError('ADS-B radar tijdelijk niet bereikbaar.');
    } finally {
      setLoadingAircraft(false);
    }
  }, [hasBetaAccess, airPrefs.departureAlerts, triggerAirAlert]);

  useEffect(() => {
    if (!hasBetaAccess) return;
    void fetchAirSupport();
    const id = window.setInterval(fetchAirSupport, 20_000);
    return () => window.clearInterval(id);
  }, [fetchAirSupport, hasBetaAccess]);

  // Watch browser geolocation while 5 km proximity alert is enabled
  useEffect(() => {
    if (!hasBetaAccess || !airPrefs.proximityAlerts) {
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
  }, [hasBetaAccess, airPrefs.proximityAlerts]);

  // Trigger 5 km proximity alerts with 15-minute cooldown per aircraft
  useEffect(() => {
    if (!airPrefs.proximityAlerts || !userLocation || aircraft.length === 0) return;
    const now = Date.now();
    const cooldownMs = 15 * 60_000;
    for (const ac of aircraft) {
      if (ac.onGround || !Number.isFinite(ac.lat) || !Number.isFinite(ac.lon)) continue;
      const dist = haversineKm(userLocation[0], userLocation[1], ac.lat, ac.lon);
      if (dist <= 5) {
        const lastAlert = proximityCooldownRef.current.get(ac.hex) || 0;
        if (now - lastAlert >= cooldownMs) {
          proximityCooldownRef.current.set(ac.hex, now);
          triggerAirAlert(
            `${ac.name} in de buurt`,
            `${ac.name} vliegt ongeveer 5 km boven je — kijk nu naar buiten!`,
            `prox-${ac.hex}`
          );
        }
      }
    }
  }, [aircraft, airPrefs.proximityAlerts, userLocation, triggerAirAlert]);

  const requestNotificationPermission = async () => {
    if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'default') {
      try {
        await Notification.requestPermission();
      } catch {
        // Ignore denied prompt
      }
    }
  };

  const handleToggleDepartureAlerts = async () => {
    const nextVal = !airPrefs.departureAlerts;
    if (nextVal) await requestNotificationPermission();
    const next: AirSupportPrefs = { ...airPrefs, departureAlerts: nextVal };
    setAirPrefs(next);
    storage.saveAirSupportPrefs(next);
  };

  const handleToggleProximityAlerts = async () => {
    const nextVal = !airPrefs.proximityAlerts;
    if (nextVal) await requestNotificationPermission();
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
    await signOutFirebase();
    setRitHudIncident(null);
    setActiveTab('monitor');
  };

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

  // Trigger departure notification on new air-support P2000 alerts (silent seed on first load)
  useEffect(() => {
    if (airSupportIncidents.length === 0) return;
    if (seenAirIncidentIdsRef.current === null) {
      seenAirIncidentIdsRef.current = new Set(airSupportIncidents.map((i) => i.incidentId));
      return;
    }
    const seen = seenAirIncidentIdsRef.current;
    for (const inc of airSupportIncidents) {
      if (!seen.has(inc.incidentId)) {
        seen.add(inc.incidentId);
        if (airPrefs.departureAlerts) {
          const rawTitle = inc.title || inc.readableSummary;
          const place =
            inc.city && !['nederland', 'onbekend'].includes(inc.city.trim().toLowerCase())
              ? inc.city
              : inc.region !== 'Nederland'
                ? inc.region
                : '';
          const matchUnit = rawTitle.match(/\b(lifeliner\s?\d|medic\s?01|zulu\s?\d*|mmt)\b/i);
          const unitLabel = matchUnit ? matchUnit[1] : 'Luchtsteun';
          triggerAirAlert(
            place ? `${unitLabel} vertrokken naar ${place}` : `${unitLabel} gealarmeerd`,
            rawTitle,
            `p2000-air-${inc.incidentId}`
          );
        }
      }
    }
  }, [airSupportIncidents, airPrefs.departureAlerts, triggerAirAlert]);

  // Filtered normal Monitor incidents
  const filteredIncidents = useMemo(() => {
    const capTokens = filters.capcodeQuery
      .split(/[,;\s]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    const searchLower = filters.searchQuery.trim().toLowerCase();
    const cityLower = filters.city.trim().toLowerCase();

    return monitorBaseIncidents.filter((inc) => {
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
  }, [monitorBaseIncidents, filters]);

  const activeFilterCount = useMemo(() => {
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
    await submitBetaFeedbackFs(user, category, message, region, extraAdminEmails);
  };

  const handleOpenRitHud = (incident: Incident) => {
    setRitHudIncident(incident);
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  };

  const handleSelectTab = (tab: NavTab) => {
    setRitHudIncident(null);
    setActiveTab(tab);
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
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

  if (!isAdmin && myAccess?.status !== 'approved') {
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
        <OfflineBanner />
        <InstallBanner />
        {activeBroadcast && (
          <BroadcastBanner
            broadcast={activeBroadcast}
            onDismiss={() => setActiveBroadcast(null)}
          />
        )}
        {!activeBroadcast && airToast && (
          <BroadcastBanner
            broadcast={{
              id: 'air-toast',
              title: airToast.title,
              message: airToast.body,
              priority: 'IMPORTANT',
              visibility: 'published',
              createdByUid: 'radar',
              createdByEmail: 'Luchtsteun Radar',
              createdAt: Date.now(),
              updatedAt: Date.now(),
            }}
            onDismiss={() => setAirToast(null)}
          />
        )}

        <main className="flex-1 min-h-0">
          {ritHudIncident ? (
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
                favoriteIds={favoriteIds}
                onToggleFavorite={toggleFavorite}
                onOpenRitHud={handleOpenRitHud}
                onRefresh={fetchFeed}
                isDark={isDark}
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
          airSupportCount={airSupportIncidents.length}
        />
      </div>
    </ErrorBoundary>
  );
}
