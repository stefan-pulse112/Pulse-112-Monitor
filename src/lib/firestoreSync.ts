import {
  Unsubscribe,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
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
  Discipline,
  FavoriteItem,
} from '../types/pulse';
import { OperationType, db, handleFirestoreError, toMillis } from './firebase';
import { sha256HexClient } from './geo';
import { APP_VERSION_CODE, APP_VERSION_NAME, PRIMARY_ADMIN_EMAIL } from './storage';
import { sanitizeHttpUrl, sanitizeHttpsUrl } from './urlSafety';

const VALID_DISCIPLINES: Discipline[] = [
  'BRANDWEER',
  'AMBULANCE',
  'POLITIE',
  'TRAUMAHELI',
  'KNRM',
  'OVERIG',
];

function safeDiscipline(val: unknown): Discipline {
  const s = String(val || 'OVERIG').toUpperCase() as Discipline;
  return VALID_DISCIPLINES.includes(s) ? s : 'OVERIG';
}

function buildAdminEmails(extra: string[] = []): string[] {
  const set = new Set<string>([PRIMARY_ADMIN_EMAIL.toLowerCase()]);
  for (const e of extra) {
    const clean = e.trim().toLowerCase();
    if (clean) set.add(clean);
  }
  return Array.from(set);
}

// ==========================================
// 1. admin_directory/{sha256LowerEmail}
// ==========================================
export async function checkIsCoAdmin(email: string | null | undefined): Promise<boolean> {
  if (!email) return false;
  const lower = email.trim().toLowerCase();
  if (lower === PRIMARY_ADMIN_EMAIL.toLowerCase()) return true;
  try {
    const id = await sha256HexClient(lower);
    const snap = await getDoc(doc(db, 'admin_directory', id));
    return snap.exists();
  } catch {
    return false;
  }
}

export function subscribeAdminDirectory(
  onData: (items: AdminDirectoryEntry[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const q = query(collection(db, 'admin_directory'), limit(50));
  return onSnapshot(
    q,
    (snap) => {
      const items: AdminDirectoryEntry[] = snap.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          email: String(data.email || ''),
          addedAt: toMillis(data.addedAt || data.createdAt || data.updatedAt),
        };
      });
      onData(items);
    },
    (err) => onError?.(handleFirestoreError(err, OperationType.LIST, 'admin_directory'))
  );
}

export async function addCoAdminFs(email: string, addedByUid: string): Promise<AdminDirectoryEntry> {
  const clean = email.trim().toLowerCase();
  const id = await sha256HexClient(clean);
  const path = `admin_directory/${id}`;
  try {
    await setDoc(doc(db, 'admin_directory', id), {
      email: clean,
      active: true,
      addedByUid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return { id, email: clean, addedAt: Date.now() };
  } catch (err) {
    throw handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function removeCoAdminFs(id: string): Promise<void> {
  const path = `admin_directory/${id}`;
  try {
    await deleteDoc(doc(db, 'admin_directory', id));
  } catch (err) {
    throw handleFirestoreError(err, OperationType.DELETE, path);
  }
}

/**
 * Propagates the current co-admin email list to beta_invites and beta_access
 * in batches of at most 400 operations (never silently stopping at 400).
 */
export async function syncCoAdminEmailsToCollections(extraAdmins: string[]): Promise<number> {
  const adminEmails = buildAdminEmails(extraAdmins).slice(0, 20);
  const refsToUpdate: ReturnType<typeof doc>[] = [];

  for (const colName of ['beta_invites', 'beta_access'] as const) {
    const snap = await getDocs(collection(db, colName));
    for (const d of snap.docs) {
      refsToUpdate.push(doc(db, colName, d.id));
    }
  }

  const MAX_BATCH_OPS = 400;
  let updated = 0;
  for (let i = 0; i < refsToUpdate.length; i += MAX_BATCH_OPS) {
    const chunk = refsToUpdate.slice(i, i + MAX_BATCH_OPS);
    const batch = writeBatch(db);
    for (const ref of chunk) {
      batch.update(ref, {
        adminEmails,
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
    updated += chunk.length;
  }
  return updated;
}

// ==========================================
// 2. app_config/global
// ==========================================
export function subscribeAppConfig(
  onData: (cfg: AppConfigGlobal) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  return onSnapshot(
    doc(db, 'app_config', 'global'),
    (snap) => {
      if (!snap.exists()) return;
      const d = snap.data();
      onData({
        betaGateRequired: Boolean(d.betaGateRequired),
        maintenanceMode: Boolean(d.maintenanceMode),
        announcementBanner: String(d.announcementBanner || ''),
        minVersionCode: typeof d.minVersionCode === 'number' ? d.minVersionCode : 0,
        downloadUrl: String(d.downloadUrl || ''),
        updatedByUid: String(d.updatedByUid || ''),
        updatedAt: toMillis(d.updatedAt),
      });
    },
    (err) => onError?.(handleFirestoreError(err, OperationType.GET, 'app_config/global'))
  );
}

export async function saveAppConfigFs(cfg: AppConfigGlobal, uid: string): Promise<void> {
  const rawUrl = cfg.downloadUrl.trim();
  const safeDownloadUrl = rawUrl ? sanitizeHttpsUrl(rawUrl) : '';
  if (rawUrl && !safeDownloadUrl) {
    throw new Error('Download-URL moet beginnen met https:// en mag geen spaties bevatten.');
  }
  const path = 'app_config/global';
  try {
    await setDoc(
      doc(db, 'app_config', 'global'),
      {
        betaGateRequired: Boolean(cfg.betaGateRequired),
        maintenanceMode: Boolean(cfg.maintenanceMode),
        announcementBanner: cfg.announcementBanner.trim(),
        minVersionCode: Number(cfg.minVersionCode) || 0,
        downloadUrl: safeDownloadUrl,
        updatedByUid: uid,
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
  } catch (err) {
    throw handleFirestoreError(err, OperationType.WRITE, path);
  }
}

// ==========================================
// 3. changelog_updates (always where visibility == 'published')
// ==========================================
export function subscribePublishedChangelog(
  onData: (entries: ChangelogEntry[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const q = query(
    collection(db, 'changelog_updates'),
    where('visibility', '==', 'published'),
    limit(60)
  );
  return onSnapshot(
    q,
    (snap) => {
      const items: ChangelogEntry[] = snap.docs
        .map((d) => {
          const data = d.data();
          const catRaw = String(data.category || 'NEW').toUpperCase();
          const category: ChangelogCategory =
            catRaw === 'IMPROVED' || catRaw === 'FIXED' ? catRaw : 'NEW';
          return {
            id: d.id,
            versionLabel: String(data.versionLabel || ''),
            dateLabel: String(data.dateLabel || ''),
            headline: String(data.headline || data.itemTitle || ''),
            category,
            itemTitle: String(data.itemTitle || data.headline || ''),
            description: String(data.description || ''),
            visibility: 'published' as const,
            createdByUid: String(data.createdByUid || ''),
            createdAt: toMillis(data.createdAt),
            updatedAt: toMillis(data.updatedAt),
          };
        })
        .sort((a, b) => b.createdAt - a.createdAt);
      onData(items);
    },
    (err) => onError?.(handleFirestoreError(err, OperationType.LIST, 'changelog_updates'))
  );
}

export async function publishChangelogFs(
  entry: Omit<ChangelogEntry, 'id' | 'createdAt' | 'updatedAt'>,
  uid: string
): Promise<void> {
  const entryId = `web-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const path = `changelog_updates/${entryId}`;
  try {
    await setDoc(doc(db, 'changelog_updates', entryId), {
      versionLabel: entry.versionLabel.trim(),
      dateLabel: entry.dateLabel.trim(),
      headline: entry.headline.trim(),
      category: entry.category,
      itemTitle: entry.itemTitle.trim(),
      description: entry.description.trim(),
      visibility: 'published',
      createdByUid: uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    throw handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function deleteChangelogFs(entryId: string): Promise<void> {
  const path = `changelog_updates/${entryId}`;
  try {
    await deleteDoc(doc(db, 'changelog_updates', entryId));
  } catch (err) {
    throw handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// ==========================================
// 4. users/{userId}/favorites/{sha256IncidentId}
// ==========================================
export function subscribeFavorites(
  userId: string,
  onData: (items: FavoriteItem[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const path = `users/${userId}/favorites`;
  const q = query(collection(db, 'users', userId, 'favorites'), limit(200));
  return onSnapshot(
    q,
    (snap) => {
      const items: FavoriteItem[] = snap.docs
        .map((d) => {
          const data = d.data();
          const lat = typeof data.latitude === 'number' ? data.latitude : undefined;
          const lon = typeof data.longitude === 'number' ? data.longitude : undefined;
          return {
            userId: String(data.userId || userId),
            incidentId: String(data.incidentId || d.id),
            title: String(data.title || ''),
            readableSummary: String(data.readableSummary || data.title || ''),
            rawMessage: String(data.rawMessage || ''),
            discipline: safeDiscipline(data.discipline),
            priority: typeof data.priority === 'number' ? data.priority : 0,
            priorityCode: String(data.priorityCode || 'INFO'),
            street: String(data.street || ''),
            ...(data.postalCode ? { postalCode: String(data.postalCode) } : {}),
            city: String(data.city || ''),
            ...(data.municipality ? { municipality: String(data.municipality) } : {}),
            region: String(data.region || ''),
            province: String(data.province || ''),
            road: String(data.road || ''),
            timeDisplay: String(data.timeDisplay || ''),
            incidentTimestampMillis: toMillis(data.incidentTimestampMillis),
            ...(lat !== undefined ? { latitude: lat } : {}),
            ...(lon !== undefined ? { longitude: lon } : {}),
            exactLocation: Boolean(data.exactLocation),
            capcodes: Array.isArray(data.capcodes) ? data.capcodes.map(String) : [],
            sourceName: String(data.sourceName || ''),
            sourceUrl: sanitizeHttpUrl(data.sourceUrl),
            note: String(data.note || ''),
            createdAt: toMillis(data.createdAt),
            updatedAt: toMillis(data.updatedAt),
          };
        })
        .sort((a, b) => b.createdAt - a.createdAt);
      onData(items);
    },
    (err) => onError?.(handleFirestoreError(err, OperationType.LIST, path))
  );
}

export async function upsertFavoriteFs(userId: string, item: FavoriteItem): Promise<void> {
  const docId = /^[a-f0-9]{64}$/i.test(item.incidentId)
    ? item.incidentId.toLowerCase()
    : await sha256HexClient(item.incidentId);
  const path = `users/${userId}/favorites/${docId}`;
  const payload: Record<string, unknown> = {
    userId,
    incidentId: item.incidentId,
    title: item.title,
    readableSummary: item.readableSummary,
    rawMessage: item.rawMessage,
    discipline: item.discipline,
    priority: item.priority,
    priorityCode: item.priorityCode,
    street: item.street,
    ...(item.postalCode ? { postalCode: item.postalCode } : {}),
    city: item.city,
    ...(item.municipality ? { municipality: item.municipality } : {}),
    region: item.region,
    province: item.province,
    road: item.road,
    timeDisplay: item.timeDisplay,
    incidentTimestampMillis: item.incidentTimestampMillis,
    exactLocation: Boolean(item.exactLocation),
    capcodes: item.capcodes.slice(0, 30),
    sourceName: item.sourceName,
    sourceUrl: sanitizeHttpUrl(item.sourceUrl),
    note: item.note,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (typeof item.latitude === 'number' && Number.isFinite(item.latitude)) {
    payload.latitude = item.latitude;
  }
  if (typeof item.longitude === 'number' && Number.isFinite(item.longitude)) {
    payload.longitude = item.longitude;
  }
  try {
    await setDoc(doc(db, 'users', userId, 'favorites', docId), payload, { merge: true });
  } catch (err) {
    throw handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function updateFavoriteNoteFs(
  userId: string,
  incidentId: string,
  note: string
): Promise<void> {
  const docId = /^[a-f0-9]{64}$/i.test(incidentId)
    ? incidentId.toLowerCase()
    : await sha256HexClient(incidentId);
  const path = `users/${userId}/favorites/${docId}`;
  try {
    await updateDoc(doc(db, 'users', userId, 'favorites', docId), {
      note,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    throw handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteFavoriteFs(userId: string, incidentId: string): Promise<void> {
  const docId = /^[a-f0-9]{64}$/i.test(incidentId)
    ? incidentId.toLowerCase()
    : await sha256HexClient(incidentId);
  const path = `users/${userId}/favorites/${docId}`;
  try {
    await deleteDoc(doc(db, 'users', userId, 'favorites', docId));
  } catch (err) {
    throw handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// ==========================================
// 5. beta_invites/{inviteCode}
// ==========================================
export function subscribeBetaInvites(
  onData: (items: BetaInvite[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const q = query(collection(db, 'beta_invites'), limit(100));
  return onSnapshot(
    q,
    (snap) => {
      const items: BetaInvite[] = snap.docs
        .map((d) => {
          const data = d.data();
          return {
            code: String(data.code || d.id),
            note: String(data.note || ''),
            maxUses: typeof data.maxUses === 'number' ? data.maxUses : 1,
            usedCount: typeof data.usedCount === 'number' ? data.usedCount : 0,
            active: Boolean(data.active),
            expiresAtMillis:
              typeof data.expiresAtMillis === 'number' && Number.isFinite(data.expiresAtMillis)
                ? Math.max(0, Math.trunc(data.expiresAtMillis))
                : 0,
            createdByUid: String(data.createdByUid || ''),
            adminEmails: Array.isArray(data.adminEmails)
              ? data.adminEmails.map(String)
              : [PRIMARY_ADMIN_EMAIL],
            createdAt: toMillis(data.createdAt),
            updatedAt: toMillis(data.updatedAt),
          };
        })
        .sort((a, b) => b.createdAt - a.createdAt);
      onData(items);
    },
    (err) => onError?.(handleFirestoreError(err, OperationType.LIST, 'beta_invites'))
  );
}

export async function upsertBetaInviteFs(
  invite: BetaInvite,
  uid: string,
  extraAdmins: string[]
): Promise<void> {
  const code = invite.code.trim().toUpperCase().replace(/\s+/g, '-');
  if (!/^[A-Z0-9\-]{4,32}$/.test(code)) {
    throw new Error('Code mag alleen hoofdletters (A–Z), cijfers (0–9) en streepjes (-) bevatten (4–32 tekens).');
  }
  const note = invite.note.trim().slice(0, 120);
  const maxUses = Math.max(1, Math.min(1000, Math.trunc(Number(invite.maxUses) || 1)));
  const expiresAtMillis =
    typeof invite.expiresAtMillis === 'number' && Number.isFinite(invite.expiresAtMillis) && invite.expiresAtMillis > 0
      ? Math.trunc(invite.expiresAtMillis)
      : 0;
  const adminEmails = buildAdminEmails(extraAdmins).slice(0, 20);

  const path = `beta_invites/${code}`;
  // Exact 10 fields required by Android firestore.rules (hasAll & hasOnly)
  const payload = {
    code,
    note,
    maxUses,
    usedCount: 0,
    active: Boolean(invite.active),
    expiresAtMillis,
    createdByUid: uid,
    adminEmails,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  try {
    await setDoc(doc(db, 'beta_invites', code), payload);
  } catch (err) {
    throw handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function toggleBetaInviteFs(code: string, active: boolean): Promise<void> {
  const path = `beta_invites/${code}`;
  try {
    await updateDoc(doc(db, 'beta_invites', code), {
      active,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    throw handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteBetaInviteFs(code: string): Promise<void> {
  const path = `beta_invites/${code}`;
  try {
    await deleteDoc(doc(db, 'beta_invites', code));
  } catch (err) {
    throw handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// ==========================================
// 6. beta_access/{userId}
// ==========================================
export function subscribeMyBetaAccess(
  userId: string,
  onData: (record: BetaAccessRecord | null) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const path = `beta_access/${userId}`;
  return onSnapshot(
    doc(db, 'beta_access', userId),
    (snap) => {
      if (!snap.exists()) {
        onData(null);
        return;
      }
      const d = snap.data();
      onData({
        userId: String(d.userId || userId),
        email: String(d.email || ''),
        displayName: String(d.displayName || ''),
        inviteCode: String(d.inviteCode || ''),
        status: d.status === 'active' ? 'active' : 'revoked',
        appVersionName: String(d.appVersionName || APP_VERSION_NAME),
        appVersionCode: typeof d.appVersionCode === 'number' ? d.appVersionCode : APP_VERSION_CODE,
        deviceModel: String(d.deviceModel || 'iPhone Safari PWA'),
        lastRegion: String(d.lastRegion || 'Nederland'),
        adminEmails: Array.isArray(d.adminEmails)
          ? d.adminEmails.map(String)
          : [PRIMARY_ADMIN_EMAIL],
        createdAt: toMillis(d.createdAt),
        updatedAt: toMillis(d.updatedAt),
      });
    },
    (err) => onError?.(handleFirestoreError(err, OperationType.GET, path))
  );
}

export function subscribeBetaAccessList(
  onData: (items: BetaAccessRecord[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const q = query(collection(db, 'beta_access'), limit(150));
  return onSnapshot(
    q,
    (snap) => {
      const items: BetaAccessRecord[] = snap.docs
        .map((docSnap) => {
          const d = docSnap.data();
          return {
            userId: String(d.userId || docSnap.id),
            email: String(d.email || ''),
            displayName: String(d.displayName || ''),
            inviteCode: String(d.inviteCode || ''),
            status: (d.status === 'active' ? 'active' : 'revoked') as BetaAccessRecord['status'],
            appVersionName: String(d.appVersionName || ''),
            appVersionCode: typeof d.appVersionCode === 'number' ? d.appVersionCode : 0,
            deviceModel: String(d.deviceModel || ''),
            lastRegion: String(d.lastRegion || 'Nederland'),
            adminEmails: Array.isArray(d.adminEmails)
              ? d.adminEmails.map(String)
              : [PRIMARY_ADMIN_EMAIL],
            createdAt: toMillis(d.createdAt),
            updatedAt: toMillis(d.updatedAt),
          };
        })
        .sort((a, b) => b.updatedAt - a.updatedAt);
      onData(items);
    },
    (err) => onError?.(handleFirestoreError(err, OperationType.LIST, 'beta_access'))
  );
}

export async function updateBetaAccessStatusFs(
  userId: string,
  status: BetaAccessRecord['status']
): Promise<void> {
  const path = `beta_access/${userId}`;
  try {
    await updateDoc(doc(db, 'beta_access', userId), {
      status,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    throw handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function redeemInviteCodeFs(
  user: { uid: string; email: string | null; displayName: string | null },
  rawCode: string,
  lastRegion: string
): Promise<void> {
  const code = rawCode.trim().toUpperCase().replace(/\s+/g, '-');
  if (!code) throw new Error('Vul een uitnodigingscode in.');
  if (!/^[A-Z0-9\-]{4,32}$/.test(code)) {
    throw new Error('Ongeldig codeformaat. Gebruik alleen hoofdletters, cijfers en streepjes (4–32 tekens).');
  }

  const inviteRef = doc(db, 'beta_invites', code);
  const accessRef = doc(db, 'beta_access', user.uid);
  const deviceModel = (/iphone|ipad|ipod/i.test(navigator.userAgent)
    ? 'iPhone Safari PWA'
    : 'Web PWA'
  ).slice(0, 120);

  try {
    await runTransaction(db, async (tx) => {
      // allow create on beta_access only succeeds when no doc exists yet
      const existingAccessSnap = await tx.get(accessRef);
      if (existingAccessSnap.exists()) {
        const existingStatus = String(existingAccessSnap.data().status || '');
        if (existingStatus === 'active') return;
        throw new Error(
          'Je account heeft al een bestaand (ingetrokken) beta-profiel. Vraag een beheerder om je status weer op Actief te zetten.'
        );
      }

      const inviteSnap = await tx.get(inviteRef);
      if (!inviteSnap.exists()) {
        throw new Error('Deze uitnodigingscode bestaat niet.');
      }
      const inv = inviteSnap.data();
      if (inv.active !== true) {
        throw new Error('Deze uitnodigingscode is gepauzeerd.');
      }
      const expires =
        typeof inv.expiresAtMillis === 'number' && Number.isFinite(inv.expiresAtMillis)
          ? Math.trunc(inv.expiresAtMillis)
          : 0;
      if (expires > 0 && Date.now() > expires) {
        throw new Error('Deze uitnodigingscode is verlopen.');
      }
      const usedCount = typeof inv.usedCount === 'number' ? Math.trunc(inv.usedCount) : 0;
      const maxUses = typeof inv.maxUses === 'number' ? Math.trunc(inv.maxUses) : 1;
      if (usedCount >= maxUses) {
        throw new Error('Deze uitnodigingscode is al volledig gebruikt.');
      }

      // Copy adminEmails verbatim from the invite document to match Firestore rule equality check
      const adminEmails = Array.isArray(inv.adminEmails)
        ? inv.adminEmails.filter((e): e is string => typeof e === 'string').slice(0, 20)
        : [];

      // Exact 12 fields required by isValidBetaAccess() (hasAll & hasOnly)
      tx.set(accessRef, {
        userId: user.uid,
        email: (user.email || '').trim().toLowerCase().slice(0, 200),
        displayName: (user.displayName || user.email || 'Tester').trim().slice(0, 120),
        inviteCode: code,
        status: 'active',
        appVersionName: APP_VERSION_NAME.slice(0, 32),
        appVersionCode: Math.max(1, Math.min(1000000, Math.trunc(APP_VERSION_CODE) || 1)),
        deviceModel,
        lastRegion: (lastRegion || 'Nederland').trim().slice(0, 120),
        adminEmails,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      // Only touch ['usedCount', 'updatedAt'] per Android firestore.rules
      tx.update(inviteRef, {
        usedCount: usedCount + 1,
        updatedAt: serverTimestamp(),
      });
    });
  } catch (err) {
    const fbCode =
      typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code?: unknown }).code)
        : '';
    if (fbCode === 'permission-denied') {
      throw new Error(
        'Geen toestemming om deze code te verzilveren. Controleer of de code actief is en neem contact op met een beheerder.'
      );
    }
    if (fbCode === 'unavailable' || fbCode === 'deadline-exceeded') {
      throw new Error('Verbinding met Firestore mislukt. Controleer je internet en probeer opnieuw.');
    }
    if (err instanceof Error) throw err;
    throw new Error('Code controleren mislukt. Probeer het opnieuw.');
  }
}

export async function syncActiveBetaAccessProfileFs(
  user: { uid: string; email: string | null; displayName: string | null },
  lastRegion: string
): Promise<void> {
  const deviceModel = (/iphone|ipad|ipod/i.test(navigator.userAgent)
    ? 'iPhone Safari PWA'
    : 'Web PWA'
  ).slice(0, 120);
  // Active user update may only change these 7 keys (userId, inviteCode, createdAt unchanged)
  await updateDoc(doc(db, 'beta_access', user.uid), {
    email: (user.email || '').trim().toLowerCase().slice(0, 200),
    displayName: (user.displayName || user.email || 'Tester').trim().slice(0, 120),
    appVersionName: APP_VERSION_NAME.slice(0, 32),
    appVersionCode: Math.max(1, Math.min(1000000, Math.trunc(APP_VERSION_CODE) || 1)),
    deviceModel,
    lastRegion: (lastRegion || 'Nederland').trim().slice(0, 120),
    updatedAt: serverTimestamp(),
  });
}

// ==========================================
// 7. beta_feedback/{feedbackId}
// ==========================================
export function subscribeBetaFeedback(
  onData: (items: BetaFeedback[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const q = query(collection(db, 'beta_feedback'), limit(100));
  return onSnapshot(
    q,
    (snap) => {
      const items: BetaFeedback[] = snap.docs
        .map((docSnap) => {
          const d = docSnap.data();
          const catRaw = String(d.category || 'overig').toLowerCase();
          const category: BetaFeedback['category'] =
            catRaw === 'bug' || catRaw === 'idee' || catRaw === 'kaart'
              ? catRaw
              : 'overig';
          const statusRaw = String(d.status || 'nieuw').toLowerCase();
          const status: BetaFeedback['status'] =
            statusRaw === 'in_behandeling' || statusRaw === 'opgelost'
              ? statusRaw
              : 'nieuw';
          return {
            id: docSnap.id,
            userId: String(d.userId || ''),
            userEmail: String(d.userEmail || ''),
            category,
            message: String(d.message || ''),
            region: String(d.region || 'Nederland'),
            appVersion: String(d.appVersion || ''),
            status,
            adminEmails: Array.isArray(d.adminEmails)
              ? d.adminEmails.map(String)
              : [PRIMARY_ADMIN_EMAIL],
            createdAt: toMillis(d.createdAt),
            updatedAt: toMillis(d.updatedAt),
          };
        })
        .sort((a, b) => b.createdAt - a.createdAt);
      onData(items);
    },
    (err) => onError?.(handleFirestoreError(err, OperationType.LIST, 'beta_feedback'))
  );
}

export async function submitBetaFeedbackFs(
  user: { uid: string; email: string | null },
  category: BetaFeedback['category'],
  message: string,
  region: string
): Promise<void> {
  const id = `fb-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const path = `beta_feedback/${id}`;
  try {
    await setDoc(doc(db, 'beta_feedback', id), {
      userId: user.uid,
      userEmail: (user.email || '').trim().toLowerCase(),
      category,
      message: message.trim().slice(0, 2000),
      region: region.trim() || 'Nederland',
      appVersion: APP_VERSION_NAME,
      status: 'nieuw',
      adminEmails: [],
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    throw handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function deleteBetaFeedbackFs(id: string): Promise<void> {
  const path = `beta_feedback/${id}`;
  try {
    await deleteDoc(doc(db, 'beta_feedback', id));
  } catch (err) {
    throw handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// ==========================================
// 8. admin_broadcasts/{broadcastId} (immutable: create & delete only)
//    Mandatory where('visibility', '==', 'published') for security rules
// ==========================================
export function subscribeAdminBroadcasts(
  onData: (items: AdminBroadcast[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const q = query(
    collection(db, 'admin_broadcasts'),
    where('visibility', '==', 'published'),
    limit(50)
  );
  return onSnapshot(
    q,
    (snap) => {
      const items: AdminBroadcast[] = snap.docs
        .map((docSnap) => {
          const d = docSnap.data();
          const prRaw = String(d.priority || 'INFO').toUpperCase();
          const priority: BroadcastPriority =
            prRaw === 'URGENT' || prRaw === 'IMPORTANT' ? prRaw : 'INFO';
          return {
            id: docSnap.id,
            title: String(d.title || ''),
            message: String(d.message || ''),
            priority,
            visibility: 'published' as const,
            createdByUid: String(d.createdByUid || ''),
            createdByEmail: String(d.createdByEmail || '').toLowerCase(),
            createdAt: toMillis(d.createdAt),
            updatedAt: toMillis(d.updatedAt),
          };
        })
        .sort((a, b) => b.createdAt - a.createdAt);
      onData(items);
    },
    (err) => onError?.(handleFirestoreError(err, OperationType.LIST, 'admin_broadcasts'))
  );
}

export async function createAdminBroadcastFs(
  input: { title: string; message: string; priority: BroadcastPriority },
  user: { uid: string; email: string | null }
): Promise<string> {
  const title = input.title.trim();
  const message = input.message.trim();
  if (title.length < 2 || title.length > 100) {
    throw new Error('Titel moet tussen 2 en 100 tekens zijn.');
  }
  if (message.length < 2 || message.length > 500) {
    throw new Error('Bericht moet tussen 2 en 500 tekens zijn.');
  }
  const priority: BroadcastPriority =
    input.priority === 'URGENT' || input.priority === 'IMPORTANT' ? input.priority : 'INFO';
  const rand = Math.random().toString(36).replace(/[^a-z0-9]/g, '').slice(0, 8) || 'msg';
  const docId = `bc_${Date.now()}_${rand}`;
  const path = `admin_broadcasts/${docId}`;
  try {
    await setDoc(doc(db, 'admin_broadcasts', docId), {
      title,
      message,
      priority,
      visibility: 'published',
      createdByUid: user.uid,
      createdByEmail: (user.email || '').trim().toLowerCase(),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return docId;
  } catch (err) {
    throw handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function deleteAdminBroadcastFs(id: string): Promise<void> {
  const path = `admin_broadcasts/${id}`;
  try {
    await deleteDoc(doc(db, 'admin_broadcasts', id));
  } catch (err) {
    throw handleFirestoreError(err, OperationType.DELETE, path);
  }
}
