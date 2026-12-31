/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { AssetKind } from './assetLibraryDb';

export type PayloadEncoding = 'dataurl' | 'gzip-b64' | 'raw-text';

export interface CompressedPayloadResult {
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

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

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

function canvasToBlob(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), type, quality);
  });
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

async function gzipBytesIfSupported(bytes: Uint8Array): Promise<Uint8Array | null> {
  if (typeof CompressionStream === 'undefined') return null;
  try {
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    const cs = new CompressionStream('gzip');
    const stream = new Blob([copy]).stream().pipeThrough(cs);
    const ab = await new Response(stream).arrayBuffer();
    return new Uint8Array(ab);
  } catch {
    return null;
  }
}

async function gunzipBytesIfSupported(bytes: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('Przeglądarka nie obsługuje dekompresji gzip.');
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
): Promise<CompressedPayloadResult> {
  const originalSizeBytes = file.size;

  // SVG: minify whitespace/comments safely (always rendered via <img>, never inline HTML)
  const isSvg = file.type === 'image/svg+xml' || /\.svg$/i.test(file.name);
  if (kind === 'image' && isSvg) {
    const rawSvg = await file.text();
    const minified = rawSvg
      .replace(/<!--[\s\S]*?-->/g, '')
      .replace(/\s{2,}/g, ' ')
      .trim();
    const svgBytes = new TextEncoder().encode(minified);
    const dataUrl = `data:image/svg+xml;base64,${uint8ToBase64(svgBytes)}`;
    if (dataUrl.length > MAX_FIRESTORE_PAYLOAD_CHARS) {
      throw new Error('Plik SVG jest zbyt duży dla bazy Firestore (max ~640 KB po kompresji).');
    }
    return {
      encoding: 'dataurl',
      mimeType: 'image/svg+xml',
      data: dataUrl,
      originalSizeBytes,
      sizeBytes: svgBytes.byteLength,
      compressed: svgBytes.byteLength < originalSizeBytes,
    };
  }

  // Raster images/icons: compress to WebP via canvas with adaptive resizing & quality
  if (kind === 'image') {
    const img = await loadImageElement(file);
    const naturalW = img.naturalWidth || 64;
    const naturalH = img.naturalHeight || 64;

    // For pixel-art / small icons keep exact dimensions; for large photos bound dimension to stay ultra-light
    const isSmallIcon = naturalW <= 128 && naturalH <= 128;
    const attempts: Array<{ maxDim: number; quality: number }> = isSmallIcon
      ? [
          { maxDim: 128, quality: 0.92 },
          { maxDim: 128, quality: 0.78 },
        ]
      : [
          { maxDim: 512, quality: 0.84 },
          { maxDim: 384, quality: 0.72 },
          { maxDim: 256, quality: 0.6 },
          { maxDim: 192, quality: 0.5 },
        ];

    // If tiny original file already fits easily, compare against WebP and pick the smallest
    let bestBlob: Blob | null = null;
    let bestW = naturalW;
    let bestH = naturalH;

    for (const attempt of attempts) {
      const scale = Math.min(1, attempt.maxDim / Math.max(naturalW, naturalH));
      const targetW = Math.max(1, Math.round(naturalW * scale));
      const targetH = Math.max(1, Math.round(naturalH * scale));
      const canvas = document.createElement('canvas');
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext('2d');
      if (!ctx) continue;
      ctx.imageSmoothingEnabled = !isSmallIcon;
      ctx.clearRect(0, 0, targetW, targetH);
      ctx.drawImage(img, 0, 0, targetW, targetH);

      const webpBlob = await canvasToBlob(canvas, 'image/webp', attempt.quality);
      if (webpBlob && webpBlob.size > 0) {
        bestBlob = webpBlob;
        bestW = targetW;
        bestH = targetH;
        // Stop early once nicely small
        const estimatedChars = Math.ceil(webpBlob.size * 1.37) + 32;
        if (estimatedChars <= MAX_FIRESTORE_PAYLOAD_CHARS) {
          break;
        }
      }
    }

    // Keep original if smaller (for tiny PNG icons / animated GIFs)
    const isGif = file.type === 'image/gif' || /\.gif$/i.test(file.name);
    let chosenBlob: Blob = file;
    let chosenW = naturalW;
    let chosenH = naturalH;
    let compressed = false;

    if (!isGif && bestBlob && bestBlob.size < file.size) {
      chosenBlob = bestBlob;
      chosenW = bestW;
      chosenH = bestH;
      compressed = true;
    } else if (isGif && file.size > 620_000 && bestBlob) {
      chosenBlob = bestBlob;
      chosenW = bestW;
      chosenH = bestH;
      compressed = true;
    }

    const dataUrl = await readBlobAsDataUrl(chosenBlob);
    if (dataUrl.length > MAX_FIRESTORE_PAYLOAD_CHARS) {
      throw new Error('Obraz nawet po kompresji jest zbyt duży dla bazy Firestore (max ~640 KB).');
    }

    return {
      encoding: 'dataurl',
      mimeType: chosenBlob.type || file.type || 'image/webp',
      data: dataUrl,
      originalSizeBytes,
      sizeBytes: chosenBlob.size,
      compressed,
      width: chosenW,
      height: chosenH,
    };
  }

  // Audio & other binary/text assets: try gzip compression
  const rawBuffer = new Uint8Array(await file.arrayBuffer());
  const durationSec = kind === 'audio' ? await probeAudioDuration(file) : undefined;
  const gzipped = await gzipBytesIfSupported(rawBuffer);

  if (gzipped && gzipped.byteLength < rawBuffer.byteLength) {
    const b64 = uint8ToBase64(gzipped);
    if (b64.length <= MAX_FIRESTORE_PAYLOAD_CHARS) {
      return {
        encoding: 'gzip-b64',
        mimeType: file.type || (kind === 'audio' ? 'audio/mpeg' : 'application/octet-stream'),
        data: b64,
        originalSizeBytes,
        sizeBytes: gzipped.byteLength,
        compressed: true,
        durationSec,
      };
    }
  }

  const rawDataUrl = await readBlobAsDataUrl(file);
  if (rawDataUrl.length > MAX_FIRESTORE_PAYLOAD_CHARS) {
    throw new Error(
      `Plik „${file.name}” przekracza limit bazy Firestore (~640 KB po kompresji). Dla audio użyj krótszego klipu lub mocniej skompresowanego MP3/OGG.`,
    );
  }

  return {
    encoding: 'dataurl',
    mimeType: file.type || (kind === 'audio' ? 'audio/mpeg' : 'application/octet-stream'),
    data: rawDataUrl,
    originalSizeBytes,
    sizeBytes: rawBuffer.byteLength,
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
