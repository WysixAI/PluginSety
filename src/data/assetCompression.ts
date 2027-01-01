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

// Keep comfortably below Firestore's 1 MiB document size limit (and firestore.rules 920k limit)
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

function canvasToBlob(
  canvas: HTMLCanvasElement,
  type: string,
  quality?: number,
): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), type, quality);
  });
}

export async function convertWebpBlobToPng(blob: Blob): Promise<Blob> {
  const img = await loadImageElement(blob);
  const width = Math.max(1, img.naturalWidth || 1);
  const height = Math.max(1, img.naturalHeight || 1);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Nie udało się przekonwertować pliku WebP na PNG.');
  }
  ctx.clearRect(0, 0, width, height);
  ctx.drawImage(img, 0, 0, width, height);
  const pngBlob = await canvasToBlob(canvas, 'image/png');
  if (!pngBlob || pngBlob.size === 0) {
    throw new Error('Nie udało się wygenerować pliku PNG.');
  }
  return pngBlob;
}

export const MAX_PREVIEW_DATA_URL_CHARS = 28_000;

function hashStringSeed(input: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function createSeededRng(seedStr: string): () => number {
  let state = hashStringSeed(seedStr) || 0x9e3779b9;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const WATERMARK_PALETTE_ON_ICON: ReadonlyArray<string> = [
  'rgba(255, 255, 255, 0.72)',
  'rgba(102, 140, 255, 0.78)',
  'rgba(56, 189, 248, 0.74)',
  'rgba(245, 196, 81, 0.72)',
  'rgba(251, 113, 133, 0.70)',
  'rgba(16, 18, 24, 0.78)',
];

const WATERMARK_PALETTE_GLOBAL: ReadonlyArray<string> = [
  'rgba(244, 244, 245, 0.42)',
  'rgba(139, 168, 255, 0.46)',
  'rgba(125, 211, 252, 0.42)',
  'rgba(245, 196, 81, 0.36)',
  'rgba(251, 113, 133, 0.34)',
];

const WATERMARK_BLENDS: ReadonlyArray<GlobalCompositeOperation> = [
  'difference',
  'overlay',
  'hard-light',
  'source-over',
];

function drawThinIntersectingGrid(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  rng: () => number,
  mode: 'icon' | 'global',
): void {
  const cx = w / 2;
  const cy = h / 2;
  const span = Math.max(w, h) * 1.65;

  const angleA = -0.35 - rng() * 0.45;
  const angleB = angleA + 1.05 + rng() * 0.45;
  const stepA = Math.max(10, Math.round(w * (mode === 'icon' ? 0.095 + rng() * 0.04 : 0.14 + rng() * 0.04)));
  const stepB = Math.max(11, Math.round(w * (mode === 'icon' ? 0.105 + rng() * 0.04 : 0.16 + rng() * 0.05)));

  const drawSet = (angle: number, step: number, phase: number) => {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(angle);

    let lineIdx = 0;
    for (let y = -span; y <= span; y += step) {
      const jitter = (rng() - 0.5) * (step * 0.28);
      const yPos = y + phase + jitter;
      if (mode === 'icon') {
        ctx.globalCompositeOperation = lineIdx % 3 === 0 ? 'difference' : 'overlay';
        ctx.strokeStyle =
          lineIdx % 3 === 0
            ? 'rgba(255, 255, 255, 0.45)'
            : lineIdx % 2 === 0
              ? 'rgba(102, 140, 255, 0.55)'
              : 'rgba(12, 14, 18, 0.65)';
        ctx.lineWidth = lineIdx % 4 === 0 ? 1.35 : 0.9;
      } else {
        ctx.globalCompositeOperation = 'source-over';
        ctx.strokeStyle =
          lineIdx % 2 === 0 ? 'rgba(244, 244, 245, 0.11)' : 'rgba(102, 140, 255, 0.14)';
        ctx.lineWidth = 0.75;
      }

      ctx.beginPath();
      ctx.moveTo(-span, yPos);
      ctx.lineTo(span, yPos);
      ctx.stroke();
      lineIdx += 1;
    }
    ctx.restore();
  };

  drawSet(angleA, stepA, (rng() - 0.5) * stepA);
  drawSet(angleB, stepB, (rng() - 0.5) * stepB);

  // Add 3 extra diagonal lines cutting sharply across the very center of the icon
  if (mode === 'icon') {
    ctx.save();
    ctx.translate(cx, cy);
    for (let i = 0; i < 3; i += 1) {
      ctx.save();
      ctx.rotate(-0.9 + rng() * 1.8);
      ctx.globalCompositeOperation = i === 0 ? 'difference' : 'source-over';
      ctx.strokeStyle =
        i === 0
          ? 'rgba(255, 255, 255, 0.5)'
          : i === 1
            ? 'rgba(251, 113, 133, 0.42)'
            : 'rgba(10, 12, 16, 0.55)';
      ctx.lineWidth = 1.1;
      const offset = (rng() - 0.5) * (h * 0.24);
      ctx.beginPath();
      ctx.moveTo(-span, offset);
      ctx.lineTo(span, offset);
      ctx.stroke();
      ctx.restore();
    }
    ctx.restore();
  }
}

export async function generateWatermarkedPreviewDataUrl(
  source: Blob,
  seed?: string,
): Promise<string> {
  try {
    const img = await loadImageElement(source);
    const naturalW = Math.max(1, img.naturalWidth || 1);
    const naturalH = Math.max(1, img.naturalHeight || 1);
    const seedKey = seed || `${source.size}:${source.type}:${naturalW}x${naturalH}`;

    const sizes = [
      { maxDim: 200, quality: 0.66 },
      { maxDim: 200, quality: 0.52 },
      { maxDim: 176, quality: 0.52 },
      { maxDim: 160, quality: 0.48 },
      { maxDim: 140, quality: 0.46 },
      { maxDim: 120, quality: 0.44 },
      { maxDim: 96, quality: 0.38 },
    ];

    for (const { maxDim, quality } of sizes) {
      const rng = createSeededRng(seedKey);
      const w = maxDim;
      const h = maxDim;
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) continue;

      const fxCanvas = document.createElement('canvas');
      fxCanvas.width = w;
      fxCanvas.height = h;
      const fxCtx = fxCanvas.getContext('2d');

      const maskCanvas = document.createElement('canvas');
      maskCanvas.width = w;
      maskCanvas.height = h;
      const maskCtx = maskCanvas.getContext('2d');

      if (!fxCtx || !maskCtx) continue;

      const smooth = Math.max(naturalW, naturalH) > 64;
      ctx.imageSmoothingEnabled = smooth;
      ctx.imageSmoothingQuality = 'high';
      fxCtx.imageSmoothingEnabled = smooth;
      fxCtx.imageSmoothingQuality = 'high';
      maskCtx.imageSmoothingEnabled = smooth;
      maskCtx.imageSmoothingQuality = 'high';

      ctx.clearRect(0, 0, w, h);
      fxCtx.clearRect(0, 0, w, h);
      maskCtx.clearRect(0, 0, w, h);

      // Fit image centered cleanly
      const drawScale = Math.min((w * 0.86) / naturalW, (h * 0.86) / naturalH);
      const dw = Math.max(1, Math.round(naturalW * drawScale));
      const dh = Math.max(1, Math.round(naturalH * drawScale));
      const dx = Math.round((w - dw) / 2);
      const dy = Math.round((h - dh) / 2);

      // Alpha silhouette mask
      maskCtx.drawImage(img, dx, dy, dw, dh);

      // Base icon with strong anti-AI interference clipped strictly to icon pixels
      fxCtx.drawImage(img, dx, dy, dw, dh);
      drawThinIntersectingGrid(fxCtx, w, h, rng, 'icon');

      // Irregular multi-color, multi-size, multi-angle bold stamps using difference/overlay over icon pixels
      const iconStamps = 9;
      for (let i = 0; i < iconStamps; i += 1) {
        const fontSize = Math.max(10, Math.round(Math.min(w, h) * (0.088 + rng() * 0.068)));
        const angle = -0.82 + rng() * 1.48;
        const px = dx + dw * (0.12 + rng() * 0.76);
        const py = dy + dh * (0.12 + rng() * 0.76);
        const blend = WATERMARK_BLENDS[Math.floor(rng() * WATERMARK_BLENDS.length)];
        const fillColor =
          WATERMARK_PALETTE_ON_ICON[Math.floor(rng() * WATERMARK_PALETTE_ON_ICON.length)];

        fxCtx.save();
        fxCtx.translate(px, py);
        fxCtx.rotate(angle);
        fxCtx.globalCompositeOperation = blend;
        fxCtx.font = `800 ${fontSize}px "Plus Jakarta Sans", system-ui, sans-serif`;
        fxCtx.textAlign = 'center';
        fxCtx.textBaseline = 'middle';
        fxCtx.lineWidth = Math.max(1, fontSize * 0.09);
        fxCtx.strokeStyle =
          blend === 'difference' ? 'rgba(255, 255, 255, 0.55)' : 'rgba(10, 12, 16, 0.72)';
        fxCtx.strokeText('WYX-STUDIO', 0, 0);
        fxCtx.fillStyle = fillColor;
        fxCtx.fillText('WYX-STUDIO', 0, 0);
        fxCtx.restore();
      }

      // Clip all difference/overlay icon damage strictly to original icon alpha (no boxy background artifacts)
      fxCtx.save();
      fxCtx.globalCompositeOperation = 'destination-in';
      fxCtx.drawImage(maskCanvas, 0, 0);
      fxCtx.restore();

      // Layer 1: full-canvas subtle crisscrossing thin grid corner-to-corner
      drawThinIntersectingGrid(ctx, w, h, rng, 'global');

      // Layer 2: protected icon
      ctx.save();
      ctx.globalAlpha = 0.88;
      ctx.drawImage(fxCanvas, 0, 0);
      ctx.restore();

      // Layer 3: irregular full-tile corner-to-corner WYX-STUDIO layer (no empty corners)
      ctx.save();
      ctx.translate(w / 2, h / 2);
      const baseAngle = -0.36 - rng() * 0.24;
      ctx.rotate(baseAngle);
      const baseFont = Math.max(9, Math.round(Math.min(w, h) * 0.092));
      const stepX = baseFont * 7.2;
      const stepY = baseFont * 2.55;
      const span = Math.max(w, h) * 1.85;
      let row = 0;
      for (let y = -span; y <= span; y += stepY) {
        const rowShift = (row % 2 === 1 ? stepX * 0.5 : 0) + (rng() - 0.5) * (stepX * 0.22);
        for (let x = -span; x <= span; x += stepX) {
          const jitterX = (rng() - 0.5) * (baseFont * 1.4);
          const jitterY = (rng() - 0.5) * (baseFont * 0.9);
          const localSize = Math.max(8, Math.round(baseFont * (0.86 + rng() * 0.34)));
          const localAngle = (rng() - 0.5) * 0.34;
          const color =
            WATERMARK_PALETTE_GLOBAL[Math.floor(rng() * WATERMARK_PALETTE_GLOBAL.length)];

          ctx.save();
          ctx.translate(x + rowShift + jitterX, y + jitterY);
          ctx.rotate(localAngle);
          ctx.font = `800 ${localSize}px "Plus Jakarta Sans", system-ui, sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.lineWidth = 1;
          ctx.strokeStyle = 'rgba(8, 10, 14, 0.62)';
          ctx.strokeText('WYX-STUDIO', 0, 0);
          ctx.fillStyle = color;
          ctx.fillText('WYX-STUDIO', 0, 0);
          ctx.restore();
        }
        row += 1;
      }
      ctx.restore();

      const webpBlob = await canvasToBlob(canvas, 'image/webp', quality);
      if (webpBlob && webpBlob.size > 0) {
        const dataUrl = await readBlobAsDataUrl(webpBlob);
        if (
          dataUrl.length <= MAX_PREVIEW_DATA_URL_CHARS &&
          /^data:image\/(webp|png);base64,[A-Za-z0-9+/=]+$/.test(dataUrl)
        ) {
          return dataUrl;
        }
      }
    }
    return '';
  } catch {
    return '';
  }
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
    throw new Error('Przeglądarka nie obsługuje dekompresji pliku.');
  }
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const ds = new DecompressionStream('gzip');
  const stream = new Blob([copy]).stream().pipeThrough(ds);
  const ab = await new Response(stream).arrayBuffer();
  return new Uint8Array(ab);
}

// High-quality fallback ladder used ONLY when an image exceeds Firestore's ~640 KB document limit
const OVERSIZED_IMAGE_ATTEMPTS: ReadonlyArray<{ maxDim: number; quality: number }> = [
  { maxDim: 1600, quality: 0.92 },
  { maxDim: 1280, quality: 0.9 },
  { maxDim: 1024, quality: 0.88 },
  { maxDim: 1024, quality: 0.8 },
  { maxDim: 896, quality: 0.8 },
  { maxDim: 768, quality: 0.75 },
  { maxDim: 640, quality: 0.7 },
  { maxDim: 512, quality: 0.65 },
  { maxDim: 384, quality: 0.58 },
  { maxDim: 256, quality: 0.52 },
  { maxDim: 192, quality: 0.48 },
  { maxDim: 160, quality: 0.44 },
  { maxDim: 128, quality: 0.4 },
  { maxDim: 96, quality: 0.36 },
  { maxDim: 64, quality: 0.32 },
];

const LAST_RESORT_JPEG_ATTEMPTS: ReadonlyArray<{ maxDim: number; quality: number }> = [
  { maxDim: 640, quality: 0.7 },
  { maxDim: 512, quality: 0.6 },
  { maxDim: 384, quality: 0.52 },
  { maxDim: 256, quality: 0.45 },
  { maxDim: 128, quality: 0.38 },
  { maxDim: 64, quality: 0.3 },
];

export async function compressAssetForFirestore(
  file: File,
  kind: AssetKind,
): Promise<PreparedPayloadResult> {
  const safeOriginalSize = Math.min(file.size, 50_000_000);

  if (kind === 'image') {
    const isSvg = file.type === 'image/svg+xml' || /\.svg$/i.test(file.name);
    if (isSvg) {
      const dataUrl = await readBlobAsDataUrl(file);
      if (dataUrl.length <= MAX_FIRESTORE_PAYLOAD_CHARS) {
        return {
          encoding: 'dataurl',
          mimeType: 'image/svg+xml',
          data: dataUrl,
          originalSizeBytes: safeOriginalSize,
          sizeBytes: file.size,
          compressed: false,
        };
      }

      // Only optimize SVG when the raw file exceeds Firestore's limit
      const rawSvg = await file.text();
      const minified = rawSvg
        .replace(/<!--[\s\S]*?-->/g, '')
        .replace(/\s{2,}/g, ' ')
        .trim();
      const svgBytes = new TextEncoder().encode(minified);
      const minDataUrl = `data:image/svg+xml;base64,${uint8ToBase64(svgBytes)}`;
      if (minDataUrl.length <= MAX_FIRESTORE_PAYLOAD_CHARS) {
        return {
          encoding: 'dataurl',
          mimeType: 'image/svg+xml',
          data: minDataUrl,
          originalSizeBytes: safeOriginalSize,
          sizeBytes: svgBytes.byteLength,
          compressed: true,
        };
      }

      const gzipped = await gzipBytesIfSupported(svgBytes);
      if (gzipped) {
        const b64 = uint8ToBase64(gzipped);
        if (b64.length <= MAX_FIRESTORE_PAYLOAD_CHARS) {
          return {
            encoding: 'gzip-b64',
            mimeType: 'image/svg+xml',
            data: b64,
            originalSizeBytes: safeOriginalSize,
            sizeBytes: gzipped.byteLength,
            compressed: true,
          };
        }
      }

      throw new Error(`Plik SVG „${file.name}” jest za duży dla bazy Firestore (max ~640 KB).`);
    }

    const isWebp = file.type === 'image/webp' || /\.webp$/i.test(file.name);
    const isPng = file.type === 'image/png' || /\.png$/i.test(file.name);
    const isJpeg =
      file.type === 'image/jpeg' ||
      file.type === 'image/jpg' ||
      /\.(jpe?g)$/i.test(file.name);

    const img = await loadImageElement(file);
    const naturalW = img.naturalWidth || 0;
    const naturalH = img.naturalHeight || 0;

    // 1. Keep PNG (and other non-WebP images) completely untouched if they already fit
    if (!isWebp) {
      const directDataUrl = await readBlobAsDataUrl(file);
      if (directDataUrl.length <= MAX_FIRESTORE_PAYLOAD_CHARS) {
        return {
          encoding: 'dataurl',
          mimeType: file.type || (isPng ? 'image/png' : 'application/octet-stream'),
          data: directDataUrl,
          originalSizeBytes: safeOriginalSize,
          sizeBytes: file.size,
          compressed: false,
          width: naturalW,
          height: naturalH,
        };
      }
    } else {
      // For WebP uploads, try storing directly as PNG first if it fits
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, naturalW);
      canvas.height = Math.max(1, naturalH);
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const pngBlob = await canvasToBlob(canvas, 'image/png');
        if (pngBlob && pngBlob.size > 0) {
          const pngDataUrl = await readBlobAsDataUrl(pngBlob);
          if (pngDataUrl.length <= MAX_FIRESTORE_PAYLOAD_CHARS) {
            return {
              encoding: 'dataurl',
              mimeType: 'image/png',
              data: pngDataUrl,
              originalSizeBytes: pngBlob.size,
              sizeBytes: pngBlob.size,
              compressed: false,
              width: naturalW,
              height: naturalH,
            };
          }
        }
      }
    }

    // 2. Fallback ONLY when the image exceeds Firestore's ~640 KB limit:
    //    preserve alpha transparency with high-quality WebP (or JPEG for JPEG uploads).
    //    On download/display, PNG & WebP uploads are automatically served back as .png.
    const fallbackMime = isJpeg ? 'image/jpeg' : 'image/webp';
    const maxDimBase = Math.max(1, naturalW, naturalH);

    for (const attempt of OVERSIZED_IMAGE_ATTEMPTS) {
      const scale = Math.min(1, attempt.maxDim / maxDimBase);
      const targetW = Math.max(1, Math.round(naturalW * scale));
      const targetH = Math.max(1, Math.round(naturalH * scale));
      const canvas = document.createElement('canvas');
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext('2d');
      if (!ctx) continue;

      ctx.imageSmoothingEnabled = maxDimBase > 128;
      ctx.imageSmoothingQuality = 'high';
      ctx.clearRect(0, 0, targetW, targetH);
      ctx.drawImage(img, 0, 0, targetW, targetH);

      const candidateBlob = await canvasToBlob(canvas, fallbackMime, attempt.quality);
      if (!candidateBlob || candidateBlob.size === 0) continue;

      const candidateDataUrl = await readBlobAsDataUrl(candidateBlob);
      if (candidateDataUrl.length <= MAX_FIRESTORE_PAYLOAD_CHARS) {
        return {
          encoding: 'dataurl',
          mimeType: candidateBlob.type || fallbackMime,
          data: candidateDataUrl,
          originalSizeBytes: safeOriginalSize,
          sizeBytes: candidateBlob.size,
          compressed: true,
          width: targetW,
          height: targetH,
        };
      }
    }

    if (fallbackMime !== 'image/jpeg') {
      for (const attempt of LAST_RESORT_JPEG_ATTEMPTS) {
        const scale = Math.min(1, attempt.maxDim / maxDimBase);
        const targetW = Math.max(1, Math.round(naturalW * scale));
        const targetH = Math.max(1, Math.round(naturalH * scale));
        const canvas = document.createElement('canvas');
        canvas.width = targetW;
        canvas.height = targetH;
        const ctx = canvas.getContext('2d');
        if (!ctx) continue;

        ctx.imageSmoothingEnabled = maxDimBase > 128;
        ctx.imageSmoothingQuality = 'high';
        ctx.fillStyle = '#14171F';
        ctx.fillRect(0, 0, targetW, targetH);
        ctx.drawImage(img, 0, 0, targetW, targetH);

        const candidateBlob = await canvasToBlob(canvas, 'image/jpeg', attempt.quality);
        if (!candidateBlob || candidateBlob.size === 0) continue;

        const candidateDataUrl = await readBlobAsDataUrl(candidateBlob);
        if (candidateDataUrl.length <= MAX_FIRESTORE_PAYLOAD_CHARS) {
          return {
            encoding: 'dataurl',
            mimeType: 'image/jpeg',
            data: candidateDataUrl,
            originalSizeBytes: safeOriginalSize,
            sizeBytes: candidateBlob.size,
            compressed: true,
            width: targetW,
            height: targetH,
          };
        }
      }
    }

    throw new Error(
      `Obraz „${file.name}” nawet po automatycznym zmniejszeniu jest za duży dla bazy Firestore (max ~640 KB).`,
    );
  }

  // Audio & other binary/text assets: store exact original bytes if they fit
  const durationSec = kind === 'audio' ? await probeAudioDuration(file) : undefined;
  const rawDataUrl = await readBlobAsDataUrl(file);
  if (rawDataUrl.length <= MAX_FIRESTORE_PAYLOAD_CHARS) {
    return {
      encoding: 'dataurl',
      mimeType: file.type || (kind === 'audio' ? 'audio/mpeg' : 'application/octet-stream'),
      data: rawDataUrl,
      originalSizeBytes: safeOriginalSize,
      sizeBytes: file.size,
      compressed: false,
      durationSec,
    };
  }

  // Only attempt gzip when the raw file exceeds Firestore's limit
  const rawBuffer = new Uint8Array(await file.arrayBuffer());
  const gzipped = await gzipBytesIfSupported(rawBuffer);
  if (gzipped && gzipped.byteLength < rawBuffer.byteLength) {
    const b64 = uint8ToBase64(gzipped);
    if (b64.length <= MAX_FIRESTORE_PAYLOAD_CHARS) {
      return {
        encoding: 'gzip-b64',
        mimeType: file.type || (kind === 'audio' ? 'audio/mpeg' : 'application/octet-stream'),
        data: b64,
        originalSizeBytes: safeOriginalSize,
        sizeBytes: gzipped.byteLength,
        compressed: true,
        durationSec,
      };
    }
  }

  throw new Error(`Plik „${file.name}” jest za duży dla bazy Firestore (max ~640 KB).`);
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
