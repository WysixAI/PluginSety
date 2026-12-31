/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export type AssetKind = 'image' | 'audio' | 'other';

export interface StoredAssetRecord {
  id: string;
  name: string;
  filename: string;
  kind: AssetKind;
  mimeType: string;
  ext: string;
  sizeBytes: number;
  width?: number;
  height?: number;
  durationSec?: number;
  tag: string;
  pixelated?: boolean;
  createdAt: string;
  updatedAt: string;
  blob: Blob;
}

export const MAX_ASSET_BYTES = 25 * 1024 * 1024;

const DB_NAME = 'wyx-asset-library-v1';
const DB_VERSION = 1;
const STORE_NAME = 'assets';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('Przeglądarka nie obsługuje IndexedDB.'));
      return;
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Nie udało się otworzyć bazy assetów.'));
  });
}

export async function getAllAssets(): Promise<StoredAssetRecord[]> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const store = tx.objectStore(STORE_NAME);
    const req = store.getAll();
    req.onsuccess = () => {
      const items = (req.result as StoredAssetRecord[]) ?? [];
      items.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
      resolve(items);
    };
    req.onerror = () => reject(req.error ?? new Error('Błąd odczytu biblioteki assetów.'));
    tx.oncomplete = () => db.close();
  });
}

export async function putAsset(record: StoredAssetRecord): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(record);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error ?? new Error('Błąd zapisu assetu.'));
    };
  });
}

export async function removeAsset(id: string): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).delete(id);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error ?? new Error('Błąd usuwania assetu.'));
    };
  });
}

export function getFileExtension(filename: string): string {
  const match = filename.toLowerCase().match(/\.([a-z0-9]{1,10})$/);
  return match ? match[1] : 'bin';
}

export function detectAssetKind(file: File): AssetKind {
  const mime = (file.type || '').toLowerCase();
  const ext = getFileExtension(file.name);
  if (
    mime.startsWith('image/') ||
    ['png', 'jpg', 'jpeg', 'webp', 'gif', 'svg', 'bmp', 'ico', 'avif'].includes(ext)
  ) {
    return 'image';
  }
  if (
    mime.startsWith('audio/') ||
    ['mp3', 'ogg', 'wav', 'flac', 'm4a', 'aac', 'opus', 'weba'].includes(ext)
  ) {
    return 'audio';
  }
  return 'other';
}

function makeId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `asset-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function cleanDisplayName(filename: string): string {
  const base = filename.replace(/\.[^/.]+$/, '').trim();
  return base || filename || 'Nowy asset';
}

function probeImageMeta(blob: Blob): Promise<{ width: number; height: number } | null> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      const dims = { width: img.naturalWidth, height: img.naturalHeight };
      URL.revokeObjectURL(url);
      resolve(dims);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(null);
    };
    img.src = url;
  });
}

function probeAudioDuration(blob: Blob): Promise<number | null> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(blob);
    const audio = document.createElement('audio');
    audio.preload = 'metadata';
    const cleanup = () => {
      audio.src = '';
      URL.revokeObjectURL(url);
    };
    const timer = window.setTimeout(() => {
      cleanup();
      resolve(null);
    }, 3000);
    audio.onloadedmetadata = () => {
      window.clearTimeout(timer);
      const dur = Number.isFinite(audio.duration) ? audio.duration : null;
      cleanup();
      resolve(dur);
    };
    audio.onerror = () => {
      window.clearTimeout(timer);
      cleanup();
      resolve(null);
    };
    audio.src = url;
  });
}

export async function createAssetRecordFromFile(
  file: File,
  overrides?: Partial<Pick<StoredAssetRecord, 'name' | 'tag' | 'kind'>>,
): Promise<StoredAssetRecord> {
  const kind = overrides?.kind ?? detectAssetKind(file);
  const ext = getFileExtension(file.name);
  const now = new Date().toISOString();

  let width: number | undefined;
  let height: number | undefined;
  let durationSec: number | undefined;

  if (kind === 'image') {
    const dims = await probeImageMeta(file);
    if (dims) {
      width = dims.width;
      height = dims.height;
    }
  } else if (kind === 'audio') {
    const dur = await probeAudioDuration(file);
    if (dur !== null) {
      durationSec = dur;
    }
  }

  // Default small square icons (<= 128px) to crisp pixel-art rendering
  const pixelated = kind === 'image' && Boolean(width && height && width <= 128 && height <= 128);

  return {
    id: makeId(),
    name: overrides?.name?.trim() || cleanDisplayName(file.name),
    filename: file.name,
    kind,
    mimeType: file.type || (kind === 'image' ? 'image/png' : kind === 'audio' ? 'audio/mpeg' : 'application/octet-stream'),
    ext,
    sizeBytes: file.size,
    width,
    height,
    durationSec,
    tag: overrides?.tag?.trim() || '',
    pixelated,
    createdAt: now,
    updatedAt: now,
    blob: file,
  };
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function formatDuration(seconds?: number): string {
  if (!seconds || !Number.isFinite(seconds) || seconds <= 0) return '';
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export function safeDownloadAsset(asset: StoredAssetRecord, url: string): void {
  const a = document.createElement('a');
  a.href = url;
  const cleanName = asset.name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9._-]+/g, '_')
    .replace(/^_+|_+$/g, '');
  a.download = cleanName ? `${cleanName}.${asset.ext}` : asset.filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

export async function exportAssetsAsZip(assets: StoredAssetRecord[]): Promise<void> {
  const { default: JSZip } = await import('jszip');
  const zip = new JSZip();
  const used = new Set<string>();

  for (const asset of assets) {
    const folder =
      asset.kind === 'image' ? 'ikony' : asset.kind === 'audio' ? 'dzwieki' : 'inne';
    const base =
      asset.name
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-zA-Z0-9_-]+/g, '_')
        .replace(/^_+|_+$/g, '') || 'asset';
    let entryName = `${folder}/${base}.${asset.ext}`;
    let counter = 2;
    while (used.has(entryName.toLowerCase())) {
      entryName = `${folder}/${base}_${counter}.${asset.ext}`;
      counter += 1;
    }
    used.add(entryName.toLowerCase());
    zip.file(entryName, asset.blob);
  }

  const blob = await zip.generateAsync({ type: 'blob' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'wyx-library-assets.zip';
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1200);
}
