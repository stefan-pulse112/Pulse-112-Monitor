import {
  AdminDirectoryEntry,
  AirSupportPrefs,
  AppConfigGlobal,
  BetaAccessRecord,
  BetaFeedback,
  BetaInvite,
  ChangelogEntry,
  FavoriteItem,
  FilterState,
  Incident,
  PushPrefs,
  SavedFilterProfile,
  ThemeMode,
} from '../types/pulse';

export const PRIMARY_ADMIN_EMAIL = 'geerdsstefan5@gmail.com';
export const APP_VERSION_NAME = '1.5.4';
export const APP_VERSION_CODE = 2;

const KEYS = {
  theme: 'p112_theme',
  favorites: 'p112_favorites_v1',
  filters: 'p112_filters_v1',
  changelog: 'p112_changelog_v1',
  invites: 'p112_invites_v1',
  testers: 'p112_testers_v1',
  feedback: 'p112_feedback_v1',
  config: 'p112_config_v1',
  admins: 'p112_admins_v1',
  installBannerDismissed: 'p112_install_banner_dismissed',
  adminMode: 'p112_admin_mode',
  airSupportPrefs: 'p112_air_support_prefs_v1',
  pushPrefs: 'p112_push_prefs_v1',
  history48h: 'p112_history_48h_v1',
  filterProfiles: 'p112_filter_profiles_v1',
  lastSeenBroadcastId: 'p112_last_seen_broadcast_id',
} as const;

export const DEFAULT_FILTERS: FilterState = {
  disciplines: ['BRANDWEER', 'AMBULANCE', 'POLITIE', 'KNRM'],
  priorities: [1, 2, 3, 0],
  province: '',
  region: '',
  city: '',
  capcodeQuery: '',
  searchQuery: '',
  radiusKm: 0,
  centerLat: 52.0907,
  centerLon: 5.1214,
  centerLabel: 'Utrecht (centrum)',
  useLiveLocation: false,
  feedSource: 'combined',
};

const SEED_CHANGELOG: ChangelogEntry[] = [
  {
    id: 'cl-154',
    versionLabel: 'v1.5.4',
    dateLabel: '24 dec 2026',
    headline: 'Gemeenten, OF-profielen & micro-animaties',
    category: 'NEW',
    itemTitle: 'Build 2 update',
    description: 'Uitgebreide gemeentekiezer met zoekveld, meerdere actieve profielen + straal tegelijk, 25 regiofeeds zonder 404-fouten, schaalbare brandtitels en soepele micro-animaties.',
    visibility: 'published',
    createdByUid: 'admin-local',
    createdAt: Date.now(),
    updatedAt: Date.now(),
  },
  {
    id: 'cl-240',
    versionLabel: 'v2.4.0',
    dateLabel: '19 dec 2026',
    headline: 'iPhone Web Install & Rit-HUD',
    category: 'NEW',
    itemTitle: 'Volledige iOS Safari PWA',
    description: 'Installeerbaar via Deel → Zet op beginscherm met safe-area insets, offline cache en identieke Paper & Slate / Matte Graphite thema’s.',
    visibility: 'published',
    createdByUid: 'admin-local',
    createdAt: Date.now() - 86400_000,
    updatedAt: Date.now() - 86400_000,
  },
  {
    id: 'cl-235',
    versionLabel: 'v2.3.5',
    dateLabel: '14 dec 2026',
    headline: 'Snellere Rit-HUD routeberekening',
    category: 'IMPROVED',
    itemTitle: 'Overpass + OSRM fallback',
    description: 'Koppeling met dichtstbijzijnde brandweerkazerne, ambulancepost, politiebureau of KNRM-station met aftelklok en 3-staps tijdlijn.',
    visibility: 'published',
    createdByUid: 'admin-local',
    createdAt: Date.now() - 5 * 86400_000,
    updatedAt: Date.now() - 5 * 86400_000,
  },
  {
    id: 'cl-230',
    versionLabel: 'v2.3.0',
    dateLabel: '06 dec 2026',
    headline: 'Gecombineerde P2000-feeds',
    category: 'FIXED',
    itemTitle: 'Dubbele meldingen ontdubbeld',
    description: 'Alarmeringen.nl en Sirenes.app worden samengevoegd via een veilige server-proxy en automatisch gefilterd op duplicaten.',
    visibility: 'published',
    createdByUid: 'admin-local',
    createdAt: Date.now() - 12 * 86400_000,
    updatedAt: Date.now() - 12 * 86400_000,
  },
];

const SEED_CONFIG: AppConfigGlobal = {
  betaGateRequired: false,
  maintenanceMode: false,
  announcementBanner: '',
  minVersionCode: 200,
  downloadUrl: '',
  updatedByUid: 'admin-local',
  updatedAt: Date.now() - 86400_000,
};

const SEED_INVITES: BetaInvite[] = [
  {
    code: 'PULSE-IOS-2026',
    note: 'Eerste testgroep iPhone Web Install',
    maxUses: 25,
    usedCount: 3,
    active: true,
    expiresAtMillis: null,
    createdByUid: 'admin-local',
    adminEmails: [PRIMARY_ADMIN_EMAIL],
    createdAt: Date.now() - 3 * 86400_000,
    updatedAt: Date.now() - 3 * 86400_000,
  },
];

const SEED_TESTERS: BetaAccessRecord[] = [
  {
    userId: 'local-owner',
    email: PRIMARY_ADMIN_EMAIL,
    displayName: 'Stefan Geerds (Hoofdbeheerder)',
    inviteCode: 'OWNER',
    status: 'active',
    appVersionName: APP_VERSION_NAME,
    appVersionCode: APP_VERSION_CODE,
    deviceModel: 'iPhone Safari PWA',
    lastRegion: 'Nederland',
    adminEmails: [PRIMARY_ADMIN_EMAIL],
    createdAt: Date.now() - 7 * 86400_000,
    updatedAt: Date.now(),
  },
];

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeJson<T>(key: string, value: T): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage quota full or unavailable
  }
}

export const storage = {
  getTheme(): ThemeMode {
    const t = localStorage.getItem(KEYS.theme);
    if (t === 'light' || t === 'dark' || t === 'system') return t;
    return 'dark';
  },
  setTheme(mode: ThemeMode): void {
    localStorage.setItem(KEYS.theme, mode);
  },

  getFavorites(): FavoriteItem[] {
    return readJson<FavoriteItem[]>(KEYS.favorites, []);
  },
  saveFavorites(items: FavoriteItem[]): void {
    writeJson(KEYS.favorites, items);
  },

  getFilters(): FilterState {
    const saved = readJson<Partial<FilterState>>(KEYS.filters, {});
    const merged: FilterState = { ...DEFAULT_FILTERS, ...saved };
    // MMT / Lifeliner / Traumaheli live exclusively on the Luchtsteun tab
    const cleanedDisciplines = Array.isArray(merged.disciplines)
      ? merged.disciplines.filter((d) => d !== 'TRAUMAHELI')
      : DEFAULT_FILTERS.disciplines;
    merged.disciplines =
      cleanedDisciplines.length > 0 ? cleanedDisciplines : DEFAULT_FILTERS.disciplines;
    if ((merged.feedSource as string) === 'p2000alarm') {
      merged.feedSource = 'combined';
    }
    return merged;
  },
  saveFilters(filters: FilterState): void {
    writeJson(KEYS.filters, filters);
  },

  getChangelog(): ChangelogEntry[] {
    return readJson<ChangelogEntry[]>(KEYS.changelog, SEED_CHANGELOG);
  },
  saveChangelog(entries: ChangelogEntry[]): void {
    writeJson(KEYS.changelog, entries);
  },

  getInvites(): BetaInvite[] {
    return readJson<BetaInvite[]>(KEYS.invites, SEED_INVITES);
  },
  saveInvites(invites: BetaInvite[]): void {
    writeJson(KEYS.invites, invites);
  },

  getTesters(): BetaAccessRecord[] {
    return readJson<BetaAccessRecord[]>(KEYS.testers, SEED_TESTERS);
  },
  saveTesters(testers: BetaAccessRecord[]): void {
    writeJson(KEYS.testers, testers);
  },

  getFeedback(): BetaFeedback[] {
    return readJson<BetaFeedback[]>(KEYS.feedback, []);
  },
  saveFeedback(list: BetaFeedback[]): void {
    writeJson(KEYS.feedback, list);
  },

  getConfig(): AppConfigGlobal {
    return readJson<AppConfigGlobal>(KEYS.config, SEED_CONFIG);
  },
  saveConfig(cfg: AppConfigGlobal): void {
    writeJson(KEYS.config, cfg);
  },

  getAdmins(): AdminDirectoryEntry[] {
    return readJson<AdminDirectoryEntry[]>(KEYS.admins, []);
  },
  saveAdmins(list: AdminDirectoryEntry[]): void {
    writeJson(KEYS.admins, list);
  },

  isInstallBannerDismissed(): boolean {
    return localStorage.getItem(KEYS.installBannerDismissed) === '1';
  },
  dismissInstallBanner(): void {
    localStorage.setItem(KEYS.installBannerDismissed, '1');
  },

  isAdminMode(): boolean {
    const v = localStorage.getItem(KEYS.adminMode);
    return v === null ? true : v === '1';
  },
  setAdminMode(enabled: boolean): void {
    localStorage.setItem(KEYS.adminMode, enabled ? '1' : '0');
  },

  getAirSupportPrefs(): AirSupportPrefs {
    return readJson<AirSupportPrefs>(KEYS.airSupportPrefs, {
      departureAlerts: false,
      proximityAlerts: false,
    });
  },
  saveAirSupportPrefs(prefs: AirSupportPrefs): void {
    writeJson(KEYS.airSupportPrefs, prefs);
  },

  getLastSeenBroadcastId(): string | null {
    try {
      return localStorage.getItem(KEYS.lastSeenBroadcastId);
    } catch {
      return null;
    }
  },
  setLastSeenBroadcastId(id: string): void {
    try {
      localStorage.setItem(KEYS.lastSeenBroadcastId, id);
    } catch {
      // Storage unavailable
    }
  },

  getPushPrefs(): PushPrefs {
    const saved = readJson<Partial<PushPrefs>>(KEYS.pushPrefs, {});
    return {
      enabled: typeof saved.enabled === 'boolean' ? saved.enabled : true,
      sound: typeof saved.sound === 'boolean' ? saved.sound : true,
      inAppBanners: typeof saved.inAppBanners === 'boolean' ? saved.inAppBanners : false,
    };
  },
  savePushPrefs(prefs: PushPrefs): void {
    writeJson(KEYS.pushPrefs, prefs);
  },

  getHistory48h(): Incident[] {
    const raw = readJson<Incident[]>(KEYS.history48h, []);
    return Array.isArray(raw) ? raw : [];
  },
  saveHistory48h(items: Incident[]): void {
    writeJson(KEYS.history48h, items.slice(0, 1500));
  },

  getFilterProfiles(): SavedFilterProfile[] {
    const raw = readJson<SavedFilterProfile[]>(KEYS.filterProfiles, []);
    return Array.isArray(raw) ? raw : [];
  },
  saveFilterProfiles(profiles: SavedFilterProfile[]): void {
    writeJson(KEYS.filterProfiles, profiles);
  },
};
