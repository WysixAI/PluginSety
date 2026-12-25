/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  Timestamp,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { buildNormalizedHeadPayload } from '../lib/skullTexture';
import type { SlotItemData } from '../types/creator';

export const LICENSE_KEY_REGEX =
  /^[A-Za-z0-9]{5}-[A-Za-z0-9]{5}-[A-Za-z0-9]{5}-[A-Za-z0-9]{5}$/;
const SAFE_ID_REGEX = /^[a-zA-Z0-9_\-]+$/;

export type LicenseDurationPreset = '1D' | '1Week' | '1Month' | '1Year' | 'Custom';

export interface CloudLicenseRecord {
  id: string;
  key: string;
  feedId: string;
  note: string;
  durationPreset: LicenseDurationPreset;
  durationLabel: string;
  createdAt: string;
  expiresAt: string;
  boundServerId: string;
  boundAt: string | null;
}

export interface CloudPublishedSetRecord {
  id: string;
  slug: string;
  serverId: string;
  serverName: string;
  serverSymbolId: string;
  setId: string;
  setName: string;
  version: string;
  publishedAt: string;
  updatedAt: string;
  slots: Record<string, SlotItemData>;
}

export interface CloudChangelogEntryRecord {
  id: string;
  version: string;
  title: string;
  serverName: string;
  changes: string[];
  publishedSetSlugs: string[];
  createdAt: string;
}

function generateFeedId(): string {
  const charset = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-';
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  let out = '';
  for (let i = 0; i < bytes.length; i += 1) {
    out += charset[bytes[i] % charset.length];
  }
  return out;
}

function generateSafeId(prefix: string): string {
  const cleanPrefix = prefix.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 16) || 'id';
  const raw =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  return `${cleanPrefix}-${raw}`.slice(0, 128);
}

export function slugifyForFirestore(input: string): string {
  const cleaned = input
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 90);
  return cleaned || 'set';
}

function timestampToIso(value: unknown): string {
  if (value instanceof Timestamp) {
    return value.toDate().toISOString();
  }
  if (value instanceof Date) {
    return value.toISOString();
  }
  if (typeof value === 'string') {
    return value;
  }
  return new Date().toISOString();
}

export async function ensureUserFeedId(uid: string): Promise<string> {
  const configPath = `userConfigs/${uid}`;
  try {
    const configRef = doc(db, 'userConfigs', uid);
    const snap = await getDoc(configRef);
    if (snap.exists()) {
      const existingFeedId = snap.data().feedId;
      if (typeof existingFeedId === 'string' && SAFE_ID_REGEX.test(existingFeedId)) {
        return existingFeedId;
      }
    }

    const newFeedId = generateFeedId();
    const batch = writeBatch(db);
    batch.set(doc(db, 'apiFeeds', newFeedId), {
      ownerId: uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(configRef, {
      ownerId: uid,
      feedId: newFeedId,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
    return newFeedId;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, configPath);
  }
}

export async function listUserLicenses(uid: string): Promise<CloudLicenseRecord[]> {
  const colPath = 'licenses';
  try {
    const q = query(collection(db, colPath), where('ownerId', '==', uid), limit(100));
    const snap = await getDocs(q);
    const items = snap.docs.map((docSnap) => {
      const data = docSnap.data();
      return {
        id: docSnap.id,
        key: String(data.key ?? docSnap.id),
        feedId: String(data.feedId ?? ''),
        note: String(data.note ?? ''),
        durationPreset: (data.durationPreset ?? '1D') as LicenseDurationPreset,
        durationLabel: String(data.durationLabel ?? data.durationPreset ?? '1D'),
        createdAt: timestampToIso(data.createdAt),
        expiresAt: timestampToIso(data.expiresAt),
        boundServerId: typeof data.boundServerId === 'string' ? data.boundServerId : '',
        boundAt: data.boundAt ? timestampToIso(data.boundAt) : null,
      };
    });
    return items.sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, colPath);
  }
}

export async function createCloudLicense(params: {
  uid: string;
  feedId: string;
  key: string;
  note: string;
  durationPreset: LicenseDurationPreset;
  durationLabel: string;
  expiresAt: Date;
}): Promise<CloudLicenseRecord> {
  const key = params.key.trim();
  if (!LICENSE_KEY_REGEX.test(key)) {
    throw new Error('INVALID_KEY_FORMAT');
  }
  const safeNote = params.note.trim().slice(0, 80);
  const safeDurationLabel = (params.durationLabel.trim() || params.durationPreset).slice(0, 40);
  const docPath = `licenses/${key}`;

  try {
    const ref = doc(db, 'licenses', key);
    await setDoc(ref, {
      ownerId: params.uid,
      key,
      feedId: params.feedId,
      note: safeNote,
      durationPreset: params.durationPreset,
      durationLabel: safeDurationLabel,
      createdAt: serverTimestamp(),
      expiresAt: Timestamp.fromDate(params.expiresAt),
      boundServerId: '',
      boundAt: null,
    });

    return {
      id: key,
      key,
      feedId: params.feedId,
      note: safeNote,
      durationPreset: params.durationPreset,
      durationLabel: safeDurationLabel,
      createdAt: new Date().toISOString(),
      expiresAt: params.expiresAt.toISOString(),
      boundServerId: '',
      boundAt: null,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, docPath);
  }
}

export async function resetCloudLicenseServer(key: string): Promise<void> {
  const docPath = `licenses/${key}`;
  try {
    await updateDoc(doc(db, 'licenses', key), {
      boundServerId: '',
      boundAt: null,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, docPath);
  }
}

export async function deleteCloudLicense(key: string): Promise<void> {
  const docPath = `licenses/${key}`;
  try {
    await deleteDoc(doc(db, 'licenses', key));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, docPath);
  }
}

export async function listPublishedSets(feedId: string): Promise<CloudPublishedSetRecord[]> {
  const colPath = `apiFeeds/${feedId}/sets`;
  try {
    const q = query(collection(db, 'apiFeeds', feedId, 'sets'), limit(100));
    const snap = await getDocs(q);
    const items = snap.docs.map((docSnap) => {
      const data = docSnap.data();
      return {
        id: docSnap.id,
        slug: String(data.slug ?? docSnap.id),
        serverId: String(data.serverId ?? ''),
        serverName: String(data.serverName ?? ''),
        serverSymbolId: String(data.serverSymbolId ?? 'star'),
        setId: String(data.setId ?? ''),
        setName: String(data.setName ?? ''),
        version: String(data.version ?? 'v1.0.0'),
        publishedAt: timestampToIso(data.createdAt),
        updatedAt: timestampToIso(data.updatedAt),
        slots: (data.slots ?? {}) as Record<string, SlotItemData>,
      };
    });
    return items.sort(
      (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime(),
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, colPath);
  }
}

export async function publishCloudSet(params: {
  uid: string;
  feedId: string;
  existing?: CloudPublishedSetRecord;
  serverId: string;
  serverName: string;
  serverSymbolId: string;
  setId: string;
  setName: string;
  version: string;
  slots: Record<string, SlotItemData>;
  existingSlugs: string[];
}): Promise<CloudPublishedSetRecord> {
  const trimmedVersion = (params.version.trim() || 'v1.0.0').slice(0, 40);
  const trimmedServerName = (params.serverName.trim() || 'Serwer').slice(0, 120);
  const trimmedSetName = (params.setName.trim() || 'Set').slice(0, 120);
  const trimmedSymbol = (params.serverSymbolId.trim() || 'star').slice(0, 64);

  // Enforce max 27 slot keys matching firestore.rules and enrich PLAYER_HEAD data for plugins
  const boundedSlots: Record<string, SlotItemData> = {};
  for (const [k, v] of Object.entries(params.slots).slice(0, 27)) {
    const cleanSlot: SlotItemData = { ...v };
    delete cleanSlot.head;
    if (v.material === 'PLAYER_HEAD' || v.head?.value?.trim()) {
      const normalizedHead = buildNormalizedHeadPayload(
        v.head ?? (v.material === 'PLAYER_HEAD' ? { mode: 'player', value: 'MHF_Steve' } : undefined),
      );
      if (normalizedHead) {
        cleanSlot.head = normalizedHead;
      }
    }
    boundedSlots[String(k)] = cleanSlot;
  }

  let slug = params.existing?.slug;
  if (!slug) {
    const base = `${slugifyForFirestore(trimmedServerName)}-${slugifyForFirestore(trimmedSetName)}`.slice(
      0,
      110,
    );
    const taken = new Set(params.existingSlugs);
    slug = base;
    let suffix = 2;
    while (taken.has(slug)) {
      slug = `${base}-${suffix}`.slice(0, 128);
      suffix += 1;
    }
  }

  const docPath = `apiFeeds/${params.feedId}/sets/${slug}`;
  try {
    const ref = doc(db, 'apiFeeds', params.feedId, 'sets', slug);
    if (params.existing) {
      await setDoc(
        ref,
        {
          serverName: trimmedServerName,
          serverSymbolId: trimmedSymbol,
          setName: trimmedSetName,
          version: trimmedVersion,
          slots: boundedSlots,
          updatedAt: serverTimestamp(),
        },
        { merge: true },
      );
    } else {
      await setDoc(ref, {
        ownerId: params.uid,
        slug,
        serverId: params.serverId.slice(0, 128),
        serverName: trimmedServerName,
        serverSymbolId: trimmedSymbol,
        setId: params.setId.slice(0, 128),
        setName: trimmedSetName,
        version: trimmedVersion,
        slots: boundedSlots,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    const nowIso = new Date().toISOString();
    return {
      id: slug,
      slug,
      serverId: params.existing?.serverId ?? params.serverId,
      serverName: trimmedServerName,
      serverSymbolId: trimmedSymbol,
      setId: params.existing?.setId ?? params.setId,
      setName: trimmedSetName,
      version: trimmedVersion,
      publishedAt: params.existing?.publishedAt ?? nowIso,
      updatedAt: nowIso,
      slots: boundedSlots,
    };
  } catch (error) {
    handleFirestoreError(
      error,
      params.existing ? OperationType.UPDATE : OperationType.CREATE,
      docPath,
    );
  }
}

export async function unpublishCloudSet(feedId: string, slug: string): Promise<void> {
  const docPath = `apiFeeds/${feedId}/sets/${slug}`;
  try {
    await deleteDoc(doc(db, 'apiFeeds', feedId, 'sets', slug));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, docPath);
  }
}

export async function listChangelogEntries(
  feedId: string,
): Promise<CloudChangelogEntryRecord[]> {
  const colPath = `apiFeeds/${feedId}/changelog`;
  try {
    const q = query(collection(db, 'apiFeeds', feedId, 'changelog'), limit(100));
    const snap = await getDocs(q);
    const items = snap.docs.map((docSnap) => {
      const data = docSnap.data();
      return {
        id: docSnap.id,
        version: String(data.version ?? ''),
        title: String(data.title ?? ''),
        serverName: String(data.serverName ?? ''),
        changes: Array.isArray(data.changes) ? data.changes.map(String) : [],
        publishedSetSlugs: Array.isArray(data.publishedSetSlugs)
          ? data.publishedSetSlugs.map(String)
          : [],
        createdAt: timestampToIso(data.createdAt),
      };
    });
    return items.sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, colPath);
  }
}

export async function createCloudChangelogEntry(params: {
  uid: string;
  feedId: string;
  version: string;
  title: string;
  serverName: string;
  changes: string[];
  publishedSetSlugs: string[];
}): Promise<CloudChangelogEntryRecord> {
  const releaseId = generateSafeId('rel');
  const version = params.version.trim().slice(0, 40);
  const title = params.title.trim().slice(0, 120);
  const serverName = params.serverName.trim().slice(0, 120);
  const changes = params.changes
    .map((c) => c.trim().slice(0, 300))
    .filter(Boolean)
    .slice(0, 50);
  const publishedSetSlugs = params.publishedSetSlugs
    .map((s) => s.trim().slice(0, 128))
    .filter(Boolean)
    .slice(0, 30);

  const docPath = `apiFeeds/${params.feedId}/changelog/${releaseId}`;
  try {
    await setDoc(doc(db, 'apiFeeds', params.feedId, 'changelog', releaseId), {
      ownerId: params.uid,
      version,
      title,
      serverName,
      changes,
      publishedSetSlugs,
      createdAt: serverTimestamp(),
    });

    return {
      id: releaseId,
      version,
      title,
      serverName,
      changes,
      publishedSetSlugs,
      createdAt: new Date().toISOString(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, docPath);
  }
}

export async function deleteCloudChangelogEntry(
  feedId: string,
  releaseId: string,
): Promise<void> {
  const docPath = `apiFeeds/${feedId}/changelog/${releaseId}`;
  try {
    await deleteDoc(doc(db, 'apiFeeds', feedId, 'changelog', releaseId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, docPath);
  }
}
