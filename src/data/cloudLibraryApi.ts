/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  Timestamp,
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { getAllowedRolesFor, isValidUserRole, type UserRole } from '../lib/roles';
import {
  compressAssetForFirestore,
  convertWebpBlobToPng,
  decodeFirestorePayloadToBlob,
  generateWatermarkedPreviewDataUrl,
  type PayloadEncoding,
} from './assetCompression';
import { detectAssetKind, getFileExtension, type AssetKind } from './assetLibraryDb';

export interface CloudLibraryCatalogItem {
  id: string;
  ownerId: string;
  name: string;
  filename: string;
  kind: AssetKind;
  ext: string;
  mimeType: string;
  sizeBytes: number;
  originalSizeBytes: number;
  compressed: boolean;
  encoding: PayloadEncoding;
  minRole: UserRole;
  tag: string;
  pixelated: boolean;
  width: number;
  height: number;
  durationSec: number;
  previewDataUrl: string;
  createdAt: string;
  updatedAt: string;
}

export interface CloudLibraryPayload {
  id: string;
  minRole: UserRole;
  mimeType: string;
  encoding: PayloadEncoding;
  data: string;
}

function toIso(value: unknown): string {
  if (value instanceof Timestamp) return value.toDate().toISOString();
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'string') return value;
  return new Date().toISOString();
}

function makeAssetId(): string {
  const raw =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  return `ast-${raw}`.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128);
}

function sanitizeExt(filename: string): string {
  const ext = getFileExtension(filename)
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
    .slice(0, 12);
  return ext || 'bin';
}

function sanitizeKind(value: unknown): AssetKind {
  return value === 'image' || value === 'audio' || value === 'other' ? value : 'other';
}

function sanitizeEncoding(value: unknown): PayloadEncoding {
  return value === 'dataurl' || value === 'gzip-b64' || value === 'raw-text' ? value : 'dataurl';
}

export async function listLibraryCatalog(): Promise<CloudLibraryCatalogItem[]> {
  const path = 'libraryCatalog';
  try {
    const q = query(collection(db, 'libraryCatalog'), limit(200));
    const snap = await getDocs(q);
    const items: CloudLibraryCatalogItem[] = snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        ownerId: typeof data.ownerId === 'string' ? data.ownerId : '',
        name: typeof data.name === 'string' ? data.name : 'Asset',
        filename: typeof data.filename === 'string' ? data.filename : 'asset',
        kind: sanitizeKind(data.kind),
        ext: typeof data.ext === 'string' ? data.ext : 'bin',
        mimeType: typeof data.mimeType === 'string' ? data.mimeType : 'application/octet-stream',
        sizeBytes: typeof data.sizeBytes === 'number' ? data.sizeBytes : 0,
        originalSizeBytes:
          typeof data.originalSizeBytes === 'number' ? data.originalSizeBytes : 0,
        compressed: Boolean(data.compressed),
        encoding: sanitizeEncoding(data.encoding),
        minRole: isValidUserRole(data.minRole) ? data.minRole : 'User',
        tag: typeof data.tag === 'string' ? data.tag : '',
        pixelated: Boolean(data.pixelated),
        width: typeof data.width === 'number' ? data.width : 0,
        height: typeof data.height === 'number' ? data.height : 0,
        durationSec: typeof data.durationSec === 'number' ? data.durationSec : 0,
        previewDataUrl: typeof data.previewDataUrl === 'string' ? data.previewDataUrl : '',
        createdAt: toIso(data.createdAt),
        updatedAt: toIso(data.updatedAt),
      };
    });
    items.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return items;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function listUnlockedLibraryPayloads(
  userRole: UserRole,
  isOwner: boolean,
): Promise<Map<string, CloudLibraryPayload>> {
  const path = 'libraryAssets';
  try {
    const allowedRoles = getAllowedRolesFor(userRole);
    const q = isOwner
      ? query(collection(db, 'libraryAssets'), limit(200))
      : allowedRoles.length === 1
        ? query(
            collection(db, 'libraryAssets'),
            where('minRole', '==', allowedRoles[0]),
            limit(200),
          )
        : query(
            collection(db, 'libraryAssets'),
            where('minRole', 'in', allowedRoles),
            limit(200),
          );
    const snap = await getDocs(q);
    const map = new Map<string, CloudLibraryPayload>();
    for (const d of snap.docs) {
      const data = d.data();
      if (typeof data.data === 'string') {
        map.set(d.id, {
          id: d.id,
          minRole: isValidUserRole(data.minRole) ? data.minRole : 'User',
          mimeType: typeof data.mimeType === 'string' ? data.mimeType : 'application/octet-stream',
          encoding: sanitizeEncoding(data.encoding),
          data: data.data,
        });
      }
    }
    return map;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function getCloudLibraryPayload(
  assetId: string,
): Promise<CloudLibraryPayload | null> {
  const path = `libraryAssets/${assetId}`;
  try {
    const snap = await getDoc(doc(db, 'libraryAssets', assetId));
    if (!snap.exists()) return null;
    const data = snap.data();
    if (typeof data.data !== 'string') return null;
    return {
      id: snap.id,
      minRole: isValidUserRole(data.minRole) ? data.minRole : 'User',
      mimeType: typeof data.mimeType === 'string' ? data.mimeType : 'application/octet-stream',
      encoding: sanitizeEncoding(data.encoding),
      data: data.data,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function uploadCompressedLibraryAsset(params: {
  ownerId: string;
  file: File;
  minRole: UserRole;
  tag?: string;
}): Promise<{ item: CloudLibraryCatalogItem; blob: Blob }> {
  const kind = detectAssetKind(params.file);
  const compressed = await compressAssetForFirestore(params.file, kind);
  const assetId = makeAssetId();

  // Always persist PNG extension for PNG/WebP uploads (even if stored as WebP fallback to fit Firestore)
  const isPngOrWebpUpload =
    kind === 'image' &&
    (compressed.mimeType === 'image/png' ||
      compressed.mimeType === 'image/webp' ||
      params.file.type === 'image/png' ||
      params.file.type === 'image/webp' ||
      /\.(png|webp)$/i.test(params.file.name));
  const finalExt = isPngOrWebpUpload ? 'png' : sanitizeExt(params.file.name);

  const displayName = (params.file.name.replace(/\.[^/.]+$/, '').trim() || params.file.name).slice(
    0,
    120,
  );
  const baseFilename = params.file.name.replace(/\.[^/.]+$/, '').trim() || params.file.name;
  const filename = (
    kind === 'image' && finalExt === 'png' && /\.webp$/i.test(params.file.name)
      ? `${baseFilename}.png`
      : params.file.name
  ).slice(0, 160);
  const width = compressed.width ?? 0;
  const height = compressed.height ?? 0;
  const durationSec = compressed.durationSec ?? 0;
  const pixelated = kind === 'image' && width > 0 && height > 0 && width <= 128 && height <= 128;
  const tag = (params.tag || '').trim().slice(0, 80);
  const previewDataUrl =
    kind === 'image'
      ? await generateWatermarkedPreviewDataUrl(
          params.file,
          `${params.ownerId}:${params.file.name}:${params.file.size}`,
        )
      : '';

  const catalogDoc = {
    ownerId: params.ownerId,
    name: displayName,
    filename,
    kind,
    ext: finalExt,
    mimeType: compressed.mimeType.slice(0, 100),
    sizeBytes: compressed.sizeBytes,
    originalSizeBytes: compressed.originalSizeBytes,
    compressed: compressed.compressed,
    encoding: compressed.encoding,
    minRole: params.minRole,
    tag,
    pixelated,
    width,
    height,
    durationSec,
    previewDataUrl,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  const payloadDoc = {
    ownerId: params.ownerId,
    minRole: params.minRole,
    mimeType: compressed.mimeType.slice(0, 100),
    encoding: compressed.encoding,
    data: compressed.data,
    updatedAt: serverTimestamp(),
  };

  const path = `libraryCatalog/${assetId}`;
  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'libraryCatalog', assetId), catalogDoc);
    batch.set(doc(db, 'libraryAssets', assetId), payloadDoc);
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }

  const nowIso = new Date().toISOString();
  let blob = await decodeFirestorePayloadToBlob(
    compressed.data,
    compressed.encoding,
    compressed.mimeType,
  );
  if (kind === 'image' && finalExt === 'png' && blob.type === 'image/webp') {
    blob = await convertWebpBlobToPng(blob);
  }

  return {
    item: {
      id: assetId,
      ownerId: params.ownerId,
      name: displayName,
      filename,
      kind,
      ext: finalExt,
      mimeType: compressed.mimeType,
      sizeBytes: compressed.sizeBytes,
      originalSizeBytes: compressed.originalSizeBytes,
      compressed: compressed.compressed,
      encoding: compressed.encoding,
      minRole: params.minRole,
      tag,
      pixelated,
      width,
      height,
      durationSec,
      previewDataUrl,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    blob,
  };
}

export async function saveLibraryCatalogPreview(
  assetId: string,
  previewDataUrl: string,
): Promise<void> {
  if (!previewDataUrl) return;
  const path = `libraryCatalog/${assetId}`;
  try {
    await updateDoc(doc(db, 'libraryCatalog', assetId), {
      previewDataUrl,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateCloudLibraryAsset(
  assetId: string,
  patch: {
    name: string;
    kind: AssetKind;
    tag: string;
    pixelated: boolean;
    minRole: UserRole;
  },
): Promise<void> {
  const path = `libraryCatalog/${assetId}`;
  const cleanName = patch.name.trim().slice(0, 120);
  const cleanTag = patch.tag.trim().slice(0, 80);

  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'libraryCatalog', assetId), {
      name: cleanName,
      kind: patch.kind,
      tag: cleanTag,
      pixelated: patch.pixelated,
      minRole: patch.minRole,
      updatedAt: serverTimestamp(),
    });
    batch.update(doc(db, 'libraryAssets', assetId), {
      minRole: patch.minRole,
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteCloudLibraryAsset(assetId: string): Promise<void> {
  const path = `libraryCatalog/${assetId}`;
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'libraryCatalog', assetId));
    batch.delete(doc(db, 'libraryAssets', assetId));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function payloadToBlob(payload: CloudLibraryPayload): Promise<Blob> {
  return decodeFirestorePayloadToBlob(payload.data, payload.encoding, payload.mimeType);
}
