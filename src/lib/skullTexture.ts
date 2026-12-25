/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { SlotHeadData } from '../types/creator';

export interface HeadPreset {
  id: string;
  label: string;
  mode: 'player';
  value: string;
}

export const HEAD_PRESETS: HeadPreset[] = [
  { id: 'steve', label: 'Steve', mode: 'player', value: 'MHF_Steve' },
  { id: 'alex', label: 'Alex', mode: 'player', value: 'MHF_Alex' },
  { id: 'notch', label: 'Notch', mode: 'player', value: 'Notch' },
  { id: 'herobrine', label: 'Herobrine', mode: 'player', value: 'Herobrine' },
  { id: 'creeper', label: 'Creeper', mode: 'player', value: 'MHF_Creeper' },
  { id: 'enderman', label: 'Enderman', mode: 'player', value: 'MHF_Enderman' },
  { id: 'skeleton', label: 'Skeleton', mode: 'player', value: 'MHF_Skeleton' },
  { id: 'chest', label: 'Chest', mode: 'player', value: 'MHF_Chest' },
];

export type ResolvedHeadPreview =
  | { kind: 'avatar'; url: string; label: string }
  | { kind: 'skin'; url: string; label: string }
  | { kind: 'image'; url: string; label: string };

const SAFE_USERNAME_REGEX = /^[a-zA-Z0-9_]{2,16}$/;
const TEXTURE_HASH_REGEX = /^[a-fA-F0-9]{40,80}$/;

function toSafeHttpsUrl(raw: string): string | null {
  try {
    const parsed = new URL(raw);
    if (parsed.protocol === 'http:' && parsed.hostname === 'textures.minecraft.net') {
      parsed.protocol = 'https:';
    }
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

export function extractTextureUrlFromBase64(raw: string): string | null {
  const cleaned = raw.trim().replace(/\s+/g, '');
  if (!cleaned || cleaned.length < 16) return null;

  try {
    const padded = cleaned.padEnd(Math.ceil(cleaned.length / 4) * 4, '=');
    const decoded = atob(padded);
    const parsed = JSON.parse(decoded) as {
      textures?: { SKIN?: { url?: unknown } };
    };
    const skinUrl = parsed?.textures?.SKIN?.url;
    if (typeof skinUrl !== 'string') return null;
    return toSafeHttpsUrl(skinUrl);
  } catch {
    return null;
  }
}

export function resolveHeadPreview(head: SlotHeadData | undefined): ResolvedHeadPreview | null {
  const value = head?.value?.trim() ?? '';
  if (!value) return null;

  if (head?.mode === 'player') {
    if (!SAFE_USERNAME_REGEX.test(value)) return null;
    return {
      kind: 'avatar',
      url: `https://mc-heads.net/avatar/${encodeURIComponent(value)}/64`,
      label: value,
    };
  }

  // mode === 'texture': supports bare hash, textures.minecraft.net URL, Base64 JSON, or direct https image URL
  if (TEXTURE_HASH_REGEX.test(value)) {
    return {
      kind: 'skin',
      url: `https://textures.minecraft.net/texture/${value}`,
      label: 'Custom skin',
    };
  }

  const fromBase64 = extractTextureUrlFromBase64(value);
  if (fromBase64) {
    return {
      kind: fromBase64.includes('textures.minecraft.net/texture/') ? 'skin' : 'image',
      url: fromBase64,
      label: 'Custom skin',
    };
  }

  const directUrl = toSafeHttpsUrl(value);
  if (directUrl) {
    if (directUrl.includes('textures.minecraft.net/texture/')) {
      return {
        kind: 'skin',
        url: directUrl,
        label: 'Custom skin',
      };
    }
    return {
      kind: 'image',
      url: directUrl,
      label: 'Custom head',
    };
  }

  return null;
}

export function getHeadFormatHint(head: SlotHeadData | undefined): string {
  const value = head?.value?.trim() ?? '';
  if (!value) return '';
  if (head?.mode === 'player') {
    return SAFE_USERNAME_REGEX.test(value)
      ? `Rozpoznano nick: ${value}`
      : 'Nick powinien mieć 2–16 znaków (litery, cyfry, _).';
  }
  const resolved = resolveHeadPreview(head);
  if (!resolved) {
    return 'Nie rozpoznano tekstury. Wklej wartość Base64, link textures.minecraft.net lub hash.';
  }
  if (resolved.kind === 'skin') {
    return 'Rozpoznano teksturę skina Minecraft.';
  }
  return 'Rozpoznano bezpośredni link do grafiki.';
}
