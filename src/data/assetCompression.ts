/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { AssetKind } from './assetLibraryDb';

export type PayloadEncoding = 'dataurl' | 'gzip-b64' | 'raw-text';

export interface PreparedPayloadResult {
  encoding: PayloadEncoding;
  mimeType: string;
  data: string;
  originalSizeBytes: number;
  sizeBytes: number;
  compressed: boolean;
  width?: number;
  height?: number;
  durationSec?: number;
}

// Keep comfortably below Firestore's 1 MiB document size limit
export const MAX_FIRESTORE_PAYLOAD_CHARS = 860_000;

function base64ToUint8(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function readBlobAsDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(reader.error ?? new Error('Błąd odczytu pliku.'));
    reader.readAsDataURL(blob);
  });
}

function loadImageElement(blob: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Nie udało się odczytać obrazu.'));
    };
    img.src = url;
  });
}

function canvasToPngBlob(canvas: HTMLCanvasElement): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), 'image/png');
  });
}

export async function convertWebpBlobToPng(blob: Blob): Promise<Blob> {
  const img = await loadImageElement(blob);
  const width = img.naturalWidth || 1;
  const height = img.naturalHeight || 1;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Nie udało się przekonwertować pliku WebP na PNG.');
  }
  ctx.clearRect(0, 0, width, height);
  ctx.drawImage(img, 0, 0, width, height);
  const pngBlob = await canvasToPngBlob(canvas);
  if (!pngBlob || pngBlob.size === 0) {
    throw new Error('Nie udało się wygenerować pliku PNG.');
  }
  return pngBlob;
}

function probeAudioDuration(blob: Blob): Promise<number | undefined> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(blob);
    const audio = document.createElement('audio');
    audio.preload = 'metadata';
    const done = (val?: number) => {
      window.clearTimeout(timer);
      audio.src = '';
      URL.revokeObjectURL(url);
      resolve(val);
    };
    const timer = window.setTimeout(() => done(undefined), 3000);
    audio.onloadedmetadata = () => {
      done(Number.isFinite(audio.duration) ? Math.round(audio.duration * 10) / 10 : undefined);
    };
    audio.onerror = () => done(undefined);
    audio.src = url;
  });
}

async function gunzipBytesIfSupported(bytes: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('Przeglądarka nie obsługuje dekompresji pliku.');
  }
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const ds = new DecompressionStream('gzip');
  const stream = new Blob([copy]).stream().pipeThrough(ds);
  const ab = await new Response(stream).arrayBuffer();
  return new Uint8Array(ab);
}

export async function compressAssetForFirestore(
  file: File,
  kind: AssetKind,
): Promise<PreparedPayloadResult> {
  if (kind === 'image') {
    const isSvg = file.type === 'image/svg+xml' || /\.svg$/i.test(file.name);
    if (isSvg) {
      const dataUrl = await readBlobAsDataUrl(file);
      if (dataUrl.length > MAX_FIRESTORE_PAYLOAD_CHARS) {
        throw new Error(`Plik „${file.name}” jest za duży dla bazy Firestore (max ~640 KB).`);
      }
      return {
        encoding: 'dataurl',
        mimeType: 'image/svg+xml',
        data: dataUrl,
        originalSizeBytes: file.size,
        sizeBytes: file.size,
        compressed: false,
      };
    }

    const isWebp = file.type === 'image/webp' || /\.webp$/i.test(file.name);
    const isPng = file.type === 'image/png' || /\.png$/i.test(file.name);

    const img = await loadImageElement(file);
    const naturalW = img.naturalWidth || 0;
    const naturalH = img.naturalHeight || 0;

    // Keep PNG originals untouched; convert WebP uploads to PNG so users always download .png
    let targetBlob: Blob = file;
    let mimeType = file.type || (isPng ? 'image/png' : 'application/octet-stream');

    if (isWebp) {
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, naturalW);
      canvas.height = Math.max(1, naturalH);
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        throw new Error('Nie udało się przekonwertować obrazu WebP na PNG.');
      }
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      const pngBlob = await canvasToPngBlob(canvas);
      if (!pngBlob || pngBlob.size === 0) {
        throw new Error('Nie udało się wygenerować pliku PNG.');
      }
      targetBlob = pngBlob;
      mimeType = 'image/png';
    } else if (isPng) {
      mimeType = 'image/png';
    }

    const dataUrl = await readBlobAsDataUrl(targetBlob);
    if (dataUrl.length > MAX_FIRESTORE_PAYLOAD_CHARS) {
      throw new Error(`Obraz „${file.name}” jest za duży dla bazy Firestore (max ~640 KB).`);
    }

    return {
      encoding: 'dataurl',
      mimeType,
      data: dataUrl,
      originalSizeBytes: targetBlob.size,
      sizeBytes: targetBlob.size,
      compressed: false,
      width: naturalW,
      height: naturalH,
    };
  }

  // Audio & other binary/text assets: keep exact original bytes untouched
  const durationSec = kind === 'audio' ? await probeAudioDuration(file) : undefined;
  const rawDataUrl = await readBlobAsDataUrl(file);
  if (rawDataUrl.length > MAX_FIRESTORE_PAYLOAD_CHARS) {
    throw new Error(`Plik „${file.name}” jest za duży dla bazy Firestore (max ~640 KB).`);
  }

  return {
    encoding: 'dataurl',
    mimeType: file.type || (kind === 'audio' ? 'audio/mpeg' : 'application/octet-stream'),
    data: rawDataUrl,
    originalSizeBytes: file.size,
    sizeBytes: file.size,
    compressed: false,
    durationSec,
  };
}

export async function decodeFirestorePayloadToBlob(
  data: string,
  encoding: PayloadEncoding,
  mimeType: string,
): Promise<Blob> {
  if (encoding === 'gzip-b64') {
    const compressedBytes = base64ToUint8(data);
    const plainBytes = await gunzipBytesIfSupported(compressedBytes);
    const copy = new Uint8Array(plainBytes.byteLength);
    copy.set(plainBytes);
    return new Blob([copy], { type: mimeType || 'application/octet-stream' });
  }
  if (encoding === 'raw-text') {
    return new Blob([data], { type: mimeType || 'text/plain;charset=utf-8' });
  }
  const response = await fetch(data);
  return response.blob();
}
