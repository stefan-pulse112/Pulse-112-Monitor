export type Discipline =
  | 'BRANDWEER'
  | 'AMBULANCE'
  | 'POLITIE'
  | 'TRAUMAHELI'
  | 'KNRM'
  | 'OVERIG';

export type NavTab = 'monitor' | 'luchtsteun' | 'favorieten' | 'filters' | 'systeem' | 'beheer';

export type ThemeMode = 'light' | 'dark' | 'system';

export type ChangelogCategory = 'NEW' | 'IMPROVED' | 'FIXED';

export type BroadcastPriority = 'INFO' | 'IMPORTANT' | 'URGENT';

export interface Incident {
  incidentId: string;
  title: string;
  readableSummary: string;
  rawMessage: string;
  discipline: Discipline;
  priority: number; // 1 = PRIO 1 / A1, 2 = PRIO 2 / A2, 3 = PRIO 3 / B1/B2, 0 = INFO
  priorityCode: string;
  street: string;
  postalCode?: string;
  city: string;
  municipality?: string;
  region: string;
  province: string;
  road: string;
  timeDisplay: string;
  incidentTimestampMillis: number;
  latitude?: number;
  longitude?: number;
  exactLocation: boolean;
  capcodes: string[];
  callSigns: string[];
  groupedRawMessages?: string[];
  sources?: string[];
  subLabel?: string;
  sourceName: string;
  sourceUrl: string;
}

export interface SourceStatus {
  source: string;
  sourceName: string;
  ok: boolean;
  count: number;
  message?: string;
}

export interface FavoriteItem {
  userId: string;
  incidentId: string;
  title: string;
  readableSummary: string;
  rawMessage: string;
  discipline: Discipline;
  priority: number;
  priorityCode: string;
  street: string;
  postalCode?: string;
  city: string;
  municipality?: string;
  region: string;
  province: string;
  road: string;
  timeDisplay: string;
  incidentTimestampMillis: number;
  latitude?: number;
  longitude?: number;
  exactLocation: boolean;
  capcodes: string[];
  sourceName: string;
  sourceUrl: string;
  note: string;
  createdAt: number;
  updatedAt: number;
}

export interface FilterState {
  disciplines: Discipline[];
  priorities: number[];
  province: string;
  region: string;
  city: string;
  capcodeQuery: string;
  searchQuery: string;
  radiusKm: number; // 0 = disabled
  centerLat: number;
  centerLon: number;
  centerLabel: string;
  useLiveLocation?: boolean;
  feedSource:
    | 'combined'
    | 'all'
    | 'sirenes'
    | 'brandweer'
    | 'ambulance'
    | 'politie'
    | 'knrm';
}

export interface SavedFilterProfile {
  id: string;
  name: string;
  enabled: boolean;
  filters: Pick<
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
    | 'centerLabel'
    | 'useLiveLocation'
  >;
  createdAt: number;
}

export interface StationInfo {
  name: string;
  lat: number;
  lon: number;
  city: string;
  distKm: number;
}

export interface RouteEstimate {
  station: StationInfo;
  targetLat: number;
  targetLon: number;
  distanceMeters: number;
  durationSeconds: number;
  turnoutSeconds: number;
  totalEtaSeconds: number;
  coordinates: [number, number][];
  calculatedAt: number;
  approximate: boolean;
}

export interface AirSupportAircraft {
  hex: string;
  registration: string;
  callsign: string;
  name: string;
  role: 'trauma' | 'police' | 'medical';
  lat: number;
  lon: number;
  altitudeMeters: number;
  speedKmh: number;
  heading: number;
  onGround: boolean;
  type: string;
}

export interface AirSupportPrefs {
  departureAlerts: boolean;
  proximityAlerts: boolean;
}

export interface PushPrefs {
  enabled: boolean;
  sound: boolean;
  inAppBanners?: boolean;
}

export interface AdminBroadcast {
  id: string;
  title: string;
  message: string;
  priority: BroadcastPriority;
  visibility: 'published';
  createdByUid: string;
  createdByEmail: string;
  createdAt: number;
  updatedAt: number;
}

export interface ChangelogEntry {
  id: string;
  versionLabel: string;
  dateLabel: string;
  headline: string;
  category: ChangelogCategory;
  itemTitle: string;
  description: string;
  visibility: 'published' | 'draft';
  createdByUid: string;
  createdAt: number;
  updatedAt: number;
}

export interface BetaInvite {
  code: string;
  note: string;
  maxUses: number;
  usedCount: number;
  active: boolean;
  expiresAtMillis: number | null;
  createdByUid: string;
  adminEmails: string[];
  createdAt: number;
  updatedAt: number;
}

export interface BetaAccessRecord {
  userId: string;
  email: string;
  displayName: string;
  inviteCode: string;
  status: 'active' | 'revoked';
  appVersionName: string;
  appVersionCode: number;
  deviceModel: string;
  lastRegion: string;
  adminEmails: string[];
  createdAt: number;
  updatedAt: number;
}

export interface BetaFeedback {
  id: string;
  userId: string;
  userEmail: string;
  category: 'bug' | 'idee' | 'kaart' | 'overig';
  message: string;
  region: string;
  appVersion: string;
  status: 'nieuw' | 'in_behandeling' | 'opgelost';
  adminEmails: string[];
  createdAt: number;
  updatedAt: number;
}

export interface AppConfigGlobal {
  betaGateRequired: boolean;
  maintenanceMode: boolean;
  announcementBanner: string;
  minVersionCode: number;
  downloadUrl: string;
  updatedByUid: string;
  updatedAt: number;
}

export interface AdminDirectoryEntry {
  id: string; // sha256 lower email
  email: string;
  addedAt: number;
}
