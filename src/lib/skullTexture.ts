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
const BASE64_IN_TEXT_REGEX = /eyJ[A-Za-z0-9+/=_-]{20,}/;
const TEXTURE_URL_IN_TEXT_REGEX = /https?:\/\/textures\.minecraft\.net\/texture\/([a-fA-F0-9]{40,80})/;

export function isMinecraftHeadsPageUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.toLowerCase();
    return (host === 'minecraft-heads.com' || host.endsWith('.minecraft-heads.com'));
  } catch {
    return false;
  }
}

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

/**
 * Extracts a clean Base64 texture value or textures.minecraft.net URL from
 * pasted /give commands (1.13–1.21+), NBT/component snippets, or raw JSON.
 * Returns null if the input is not a compound snippet that needs extraction.
 */
export function extractCleanTextureValue(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  // If it's a compound command/NBT/JSON snippet containing a Base64 value
  if (
    (trimmed.includes(' ') || trimmed.includes('{') || trimmed.includes('[')) &&
    BASE64_IN_TEXT_REGEX.test(trimmed)
  ) {
    const match = trimmed.match(BASE64_IN_TEXT_REGEX);
    if (match && extractTextureUrlFromBase64(match[0])) {
      return match[0];
    }
  }

  // If it's a snippet containing a textures.minecraft.net URL
  if (
    (trimmed.includes(' ') || trimmed.includes('{') || trimmed.includes('[')) &&
    TEXTURE_URL_IN_TEXT_REGEX.test(trimmed)
  ) {
    const match = trimmed.match(TEXTURE_URL_IN_TEXT_REGEX);
    if (match) {
      return `https://textures.minecraft.net/texture/${match[1]}`;
    }
  }

  return null;
}

export function resolveHeadPreview(head: SlotHeadData | undefined): ResolvedHeadPreview | null {
  const rawValue = head?.value?.trim() ?? '';
  if (!rawValue) return null;

  if (head?.mode === 'player') {
    if (!SAFE_USERNAME_REGEX.test(rawValue)) return null;
    return {
      kind: 'avatar',
      url: `https://mc-heads.net/avatar/${encodeURIComponent(rawValue)}/64`,
      label: rawValue,
    };
  }

  // Reject minecraft-heads.com webpage links (they are HTML pages behind Cloudflare, not textures)
  if (isMinecraftHeadsPageUrl(rawValue)) {
    return null;
  }

  // Auto-extract from pasted /give commands or NBT/JSON snippets
  const value = extractCleanTextureValue(rawValue) ?? rawValue;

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
  if (isMinecraftHeadsPageUrl(value)) {
    return 'To link do strony, nie do tekstury. Na minecraft-heads.com zjedź do „For Developers” i wklej „Value” (Base64), „Minecraft-URL” albo komendę /give.';
  }
  const resolved = resolveHeadPreview(head);
  if (!resolved) {
    return 'Nie rozpoznano tekstury. Wklej „Value” (Base64), link textures.minecraft.net, hash lub całą komendę /give.';
  }
  if (extractCleanTextureValue(value)) {
    return 'Wyciągnięto teksturę z wklejonej komendy /give.';
  }
  if (resolved.kind === 'skin') {
    return 'Rozpoznano teksturę skina Minecraft.';
  }
  return 'Rozpoznano bezpośredni link do grafiki.';
}

/**
 * Builds a clean, Firestore-safe and Minecraft-plugin-ready head payload.
 * Never includes undefined values.
 */
export function buildNormalizedHeadPayload(
  head: SlotHeadData | undefined,
): SlotHeadData | null {
  if (!head) return null;
  const rawValue = head.value?.trim() ?? '';
  if (!rawValue) return null;

  if (head.mode === 'player') {
    return {
      mode: 'player',
      value: rawValue,
      owner: rawValue,
    };
  }

  if (isMinecraftHeadsPageUrl(rawValue)) {
    return {
      mode: 'texture',
      value: rawValue,
    };
  }

  const cleanValue = extractCleanTextureValue(rawValue) ?? rawValue;

  if (TEXTURE_HASH_REGEX.test(cleanValue)) {
    const textureUrl = `https://textures.minecraft.net/texture/${cleanValue}`;
    const textureValue = btoa(JSON.stringify({ textures: { SKIN: { url: textureUrl } } }));
    return {
      mode: 'texture',
      value: textureValue,
      textureValue,
      textureUrl,
    };
  }

  const fromBase64 = extractTextureUrlFromBase64(cleanValue);
  if (fromBase64) {
    const normalizedBase64 = cleanValue.replace(/\s+/g, '');
    return {
      mode: 'texture',
      value: normalizedBase64,
      textureValue: normalizedBase64,
      textureUrl: fromBase64,
    };
  }

  const directUrl = toSafeHttpsUrl(cleanValue);
  if (directUrl) {
    if (directUrl.includes('textures.minecraft.net/texture/')) {
      const textureValue = btoa(JSON.stringify({ textures: { SKIN: { url: directUrl } } }));
      return {
        mode: 'texture',
        value: textureValue,
        textureValue,
        textureUrl: directUrl,
      };
    }
    return {
      mode: 'texture',
      value: directUrl,
      textureUrl: directUrl,
    };
  }

  return {
    mode: 'texture',
    value: cleanValue,
  };
}
