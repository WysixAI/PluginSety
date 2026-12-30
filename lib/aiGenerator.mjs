/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const OWNER_EMAILS = ['pdalota56@gmail.com'];

const PROVIDER_CONFIG = {
  xkiro: {
    baseUrl: 'https://api.xkiro.com/v1/chat/completions',
    envKey: 'XKIRO_API_KEY',
    label: 'Xkiro',
    models: [
      'qwen/qwen3.8-max:free',
      'qwen/qwen3.7-flash:free',
      'stealth/crux-alpha:free',
      'cohere/command-a-plus',
    ],
  },
  openrouter: {
    baseUrl: 'https://openrouter.ai/api/v1/chat/completions',
    envKey: 'OPENROUTER_API_KEY',
    label: 'OpenRouter',
    models: [
      'perplexity/pplx-decider-flash-v1.3:free',
      'nvidia/nemotron-3.5-super-vl:free',
      'nvidia/nemotron-3.5-lightning:free',
      'z-ai/glm-5.3:free',
      'google/gemma-4-26b-a4b-it:free',
      'liquid/lfm-3-1.7b:free',
    ],
  },
};

const ALLOWED_MATERIALS = new Set([
  'NETHERITE_SWORD',
  'NETHERITE_PICKAXE',
  'NETHERITE_SHOVEL',
  'NETHERITE_HELMET',
  'NETHERITE_CHESTPLATE',
  'NETHERITE_LEGGINGS',
  'NETHERITE_BOOTS',
  'DIAMOND_SWORD',
  'DIAMOND_PICKAXE',
  'DIAMOND_SHOVEL',
  'DIAMOND_HELMET',
  'DIAMOND_CHESTPLATE',
  'DIAMOND_LEGGINGS',
  'DIAMOND_BOOTS',
  'BOW',
  'CROSSBOW',
  'ARROW',
  'ELYTRA',
  'SHEARS',
  'TOTEM_OF_UNDYING',
  'PLAYER_HEAD',
]);

const ALLOWED_ENCHANTS = new Set([
  'sharpness',
  'smite',
  'bane_of_arthropods',
  'knockback',
  'fire_aspect',
  'looting',
  'sweeping_edge',
  'protection',
  'fire_protection',
  'blast_protection',
  'projectile_protection',
  'thorns',
  'feather_falling',
  'depth_strider',
  'frost_walker',
  'soul_speed',
  'swift_sneak',
  'respiration',
  'aqua_affinity',
  'unbreaking',
  'mending',
  'efficiency',
  'fortune',
  'silk_touch',
  'power',
  'punch',
  'flame',
  'infinity',
  'quick_charge',
  'multishot',
  'piercing',
  'loyalty',
  'riptide',
  'channeling',
  'impaling',
  'density',
  'breach',
  'wind_burst',
  'vanishing_curse',
  'binding_curse',
]);

const ALLOWED_SYMBOL_IDS = new Set([
  'star',
  'moon',
  'home',
  'crown',
  'swords',
  'shield',
  'flame',
  'compass',
  'gem',
  'castle',
  'sun',
  'cloud',
  'anchor',
  'mountain',
  'trees',
  'axe',
  'pickaxe',
  'hammer',
  'key',
  'lock',
  'heart',
  'zap',
  'snowflake',
  'feather',
  'skull',
  'ghost',
  'fish',
  'bird',
  'cat',
  'dog',
  'leaf',
  'flower',
  'apple',
  'cherry',
  'bomb',
  'target',
  'trophy',
  'medal',
  'flag',
  'map',
  'globe',
  'rocket',
  'ship',
  'tent',
  'landmark',
  'book',
  'scroll',
  'wand',
  'diamond',
  'bell',
  'layers',
]);

const SAFE_USERNAME_REGEX = /^[a-zA-Z0-9_]{2,16}$/;
const TEXTURE_HASH_REGEX = /^[a-fA-F0-9]{40,80}$/;

let cachedWebApiKey = null;

function loadFirebaseWebApiKey() {
  if (cachedWebApiKey) return cachedWebApiKey;
  const fromEnv = process.env.FIREBASE_WEB_API_KEY?.trim() || process.env.VITE_FIREBASE_API_KEY?.trim();
  if (fromEnv) {
    cachedWebApiKey = fromEnv;
    return cachedWebApiKey;
  }
  try {
    const moduleDir = path.dirname(fileURLToPath(import.meta.url));
    const candidates = [
      path.resolve(moduleDir, '../firebase-applet-config.json'),
      path.resolve(process.cwd(), 'firebase-applet-config.json'),
    ];
    for (const candidate of candidates) {
      if (fs.existsSync(candidate)) {
        const parsed = JSON.parse(fs.readFileSync(candidate, 'utf-8'));
        if (parsed && typeof parsed.apiKey === 'string' && parsed.apiKey.trim()) {
          cachedWebApiKey = parsed.apiKey.trim();
          return cachedWebApiKey;
        }
      }
    }
  } catch {
    // Fall through
  }
  return '';
}

function makeId() {
  return crypto.randomUUID();
}

function cleanString(value, maxLen = 240) {
  if (typeof value !== 'string') return '';
  return value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim().slice(0, maxLen);
}

/**
 * Verifies the caller's Firebase ID token server-side and ensures the email is
 * verified and matches the owner allowlist.
 */
export async function verifyOwnerBearerToken(req) {
  const authHeader = req?.headers?.authorization;
  if (typeof authHeader !== 'string' || !authHeader.startsWith('Bearer ')) {
    return { ok: false, status: 401, error: 'Wymagane zalogowanie właściciela.' };
  }
  const idToken = authHeader.slice(7).trim();
  if (!idToken || idToken.length > 4096) {
    return { ok: false, status: 401, error: 'Nieprawidłowy token logowania.' };
  }

  const webApiKey = loadFirebaseWebApiKey();
  if (!webApiKey) {
    return { ok: false, status: 500, error: 'Brak konfiguracji autoryzacji Firebase na serwerze.' };
  }

  try {
    const response = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(webApiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
      },
    );
    if (!response.ok) {
      return { ok: false, status: 401, error: 'Sesja logowania wygasła lub jest nieprawidłowa.' };
    }
    const data = await response.json();
    const user = Array.isArray(data?.users) ? data.users[0] : null;
    const email = typeof user?.email === 'string' ? user.email.trim().toLowerCase() : '';
    const verified = Boolean(user?.emailVerified);
    if (!email || !verified || !OWNER_EMAILS.includes(email)) {
      return { ok: false, status: 403, error: 'Brak uprawnień właściciela do generatora AI.' };
    }
    return { ok: true, email };
  } catch {
    return { ok: false, status: 502, error: 'Nie udało się zweryfikować sesji w Firebase Auth.' };
  }
}

export function getAiProviderStatus() {
  return {
    xkiro: Boolean(process.env.XKIRO_API_KEY?.trim()),
    openrouter: Boolean(process.env.OPENROUTER_API_KEY?.trim()),
  };
}

function extractJsonObject(text) {
  const raw = String(text ?? '').trim();
  if (!raw) return null;

  // Try direct parse first
  try {
    return JSON.parse(raw);
  } catch {
    // Strip markdown code fences if present
  }

  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced?.[1]) {
    try {
      return JSON.parse(fenced[1].trim());
    } catch {
      // Fall through
    }
  }

  const firstBrace = raw.indexOf('{');
  const lastBrace = raw.lastIndexOf('}');
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    try {
      return JSON.parse(raw.slice(firstBrace, lastBrace + 1));
    } catch {
      return null;
    }
  }

  return null;
}

function sanitizeHead(rawHead) {
  if (!rawHead || typeof rawHead !== 'object') {
    return { mode: 'player', value: 'MHF_Steve' };
  }
  const mode = String(rawHead.mode ?? 'player').toLowerCase();
  const value = cleanString(rawHead.value, 600);
  if (!value) return { mode: 'player', value: 'MHF_Steve' };

  if (mode === 'player') {
    return SAFE_USERNAME_REGEX.test(value)
      ? { mode: 'player', value }
      : { mode: 'player', value: 'MHF_Steve' };
  }

  if (TEXTURE_HASH_REGEX.test(value)) {
    const textureUrl = `https://textures.minecraft.net/texture/${value}`;
    const textureValue = Buffer.from(
      JSON.stringify({ textures: { SKIN: { url: textureUrl } } }),
      'utf-8',
    ).toString('base64');
    return { mode: 'base64', value: textureValue };
  }

  if (value.startsWith('eyJ')) {
    return { mode: 'base64', value };
  }

  try {
    const parsed = new URL(value);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return {
        mode: parsed.hostname.includes('textures.minecraft.net') ? 'base64' : 'url',
        value: parsed.toString(),
      };
    }
  } catch {
    // Fall through
  }

  return { mode: 'player', value: 'MHF_Steve' };
}

function sanitizeSlot(rawSlot) {
  if (!rawSlot || typeof rawSlot !== 'object') return null;
  const rawMaterial = cleanString(rawSlot.material, 64).toUpperCase().replace(/\s+/g, '_');
  const material = ALLOWED_MATERIALS.has(rawMaterial) ? rawMaterial : '';
  if (!material) return null;

  const amountNum = Number.parseInt(String(rawSlot.amount ?? 1), 10);
  const amount = Number.isFinite(amountNum) ? Math.max(1, Math.min(64, amountNum)) : 1;

  const enchantments = [];
  if (Array.isArray(rawSlot.enchantments)) {
    const seen = new Set();
    for (const entry of rawSlot.enchantments.slice(0, 12)) {
      if (!entry || typeof entry !== 'object') continue;
      const enchantId = cleanString(entry.enchantId ?? entry.id, 48)
        .toLowerCase()
        .replace(/\s+/g, '_');
      if (!ALLOWED_ENCHANTS.has(enchantId) || seen.has(enchantId)) continue;
      seen.add(enchantId);
      const lvl = Number.parseInt(String(entry.level ?? 1), 10);
      enchantments.push({
        id: makeId(),
        enchantId,
        level: Number.isFinite(lvl) ? Math.max(1, Math.min(255, lvl)) : 1,
      });
    }
  }

  const lore = Array.isArray(rawSlot.lore)
    ? rawSlot.lore
        .map((line) => cleanString(line, 240))
        .filter((line) => line.length > 0)
        .slice(0, 12)
    : [];

  const customNbt = Array.isArray(rawSlot.customNbt)
    ? rawSlot.customNbt
        .filter((entry) => entry && typeof entry === 'object' && cleanString(entry.key, 64))
        .slice(0, 8)
        .map((entry) => ({
          id: makeId(),
          key: cleanString(entry.key, 64),
          value: cleanString(entry.value, 160),
        }))
    : [];

  const rawCmd =
    typeof rawSlot.customModelData === 'number'
      ? String(Math.floor(rawSlot.customModelData))
      : cleanString(rawSlot.customModelData, 16);
  const customModelData = /^\d{1,10}$/.test(rawCmd) ? rawCmd : '';

  const slot = {
    material,
    displayName: cleanString(rawSlot.displayName, 240),
    amount,
    customModelData,
    enchantments,
    lore,
    unbreakable: Boolean(rawSlot.unbreakable),
    hideEnchants: Boolean(rawSlot.hideEnchants),
    hideAttributes: Boolean(rawSlot.hideAttributes),
    hideUnbreakable: Boolean(rawSlot.hideUnbreakable),
    customNbt,
  };

  if (material === 'PLAYER_HEAD') {
    slot.head = sanitizeHead(rawSlot.head);
  }

  return slot;
}

function sanitizeGeneratedSets(parsed, expectedCount) {
  const rawList = Array.isArray(parsed?.sets)
    ? parsed.sets
    : Array.isArray(parsed)
      ? parsed
      : parsed && typeof parsed === 'object' && parsed.slots
        ? [parsed]
        : [];

  const now = Date.now();
  const sets = [];

  for (const rawSet of rawList.slice(0, expectedCount)) {
    if (!rawSet || typeof rawSet !== 'object') continue;
    const name = cleanString(rawSet.name, 80);
    if (!name) continue;

    const symbolCandidate = cleanString(rawSet.symbolId, 32).toLowerCase();
    const symbolId = ALLOWED_SYMBOL_IDS.has(symbolCandidate) ? symbolCandidate : 'layers';

    const slots = {};
    if (rawSet.slots && typeof rawSet.slots === 'object') {
      for (const [key, value] of Object.entries(rawSet.slots)) {
        const idx = Number.parseInt(key, 10);
        if (Number.isNaN(idx) || idx < 0 || idx >= 27) continue;
        const clean = sanitizeSlot(value);
        if (clean) slots[idx] = clean;
      }
    }

    if (Object.keys(slots).length === 0) continue;

    sets.push({
      id: makeId(),
      name,
      symbolId,
      createdAt: now + sets.length,
      slots,
    });
  }

  return sets;
}

function buildSystemPrompt(serverName, count) {
  return [
    'Jesteś generatorem setów GUI do serwera Minecraft (WYX GUI Studio).',
    `Zwróć WYŁĄCZNIE poprawny obiekt JSON bez żadnego dodatkowego tekstu ani komentarzy.`,
    `Wygeneruj dokładnie ${count} ${count === 1 ? 'set' : 'sety'} dopasowany do serwera "${serverName}".`,
    'Schemat JSON:',
    '{',
    '  "sets": [',
    '    {',
    '      "name": "Nazwa setu (max 60 znaków)",',
    '      "symbolId": "layers",',
    '      "slots": {',
    '        "0": {',
    '          "material": "NETHERITE_SWORD",',
    '          "displayName": "&#FFAA00Nazwa itemu",',
    '          "amount": 1,',
    '          "customModelData": "",',
    '          "enchantments": [{ "enchantId": "sharpness", "level": 5 }],',
    '          "lore": ["&7Opis linii 1"],',
    '          "unbreakable": false,',
    '          "hideEnchants": false,',
    '          "hideAttributes": false,',
    '          "hideUnbreakable": false,',
    '          "customNbt": []',
    '        }',
    '      }',
    '    }',
    '  ]',
    '}',
    `Dozwolone wartości material (UŻYWAJ TYLKO TYCH): ${[...ALLOWED_MATERIALS].join(', ')}.`,
    `Dozwolone wartości enchantId (UŻYWAJ TYLKO TYCH): ${[...ALLOWED_ENCHANTS].join(', ')}.`,
    `Dozwolone wartości symbolId: ${[...ALLOWED_SYMBOL_IDS].join(', ')}.`,
    'Klucze w slots to liczby całkowite w stringach od "0" do "26" (maksymalnie 27 slotów).',
    'Jeśli użyjesz material "PLAYER_HEAD", dodaj pole "head": { "mode": "player", "value": "MHF_Steve" } (lub prawdziwy nick gracza Minecraft).',
    'Używaj polskich nazw i lore z kodami kolorów Minecraft (&a, &6, &7, &#HEX itp.). Nie używaj markdown.',
  ].join('\n');
}

export async function generateSetsWithAi({ provider, model, prompt, count, serverName }) {
  const safeProvider = typeof provider === 'string' ? provider.trim().toLowerCase() : '';
  const config = PROVIDER_CONFIG[safeProvider];
  if (!config) {
    return { ok: false, status: 400, error: 'Nieobsługiwany dostawca AI (wybierz Xkiro lub OpenRouter).' };
  }

  const safeModel = typeof model === 'string' ? model.trim() : '';
  if (!config.models.includes(safeModel)) {
    return { ok: false, status: 400, error: 'Wybrany model nie jest dozwolony dla tego dostawcy.' };
  }

  const apiKey = process.env[config.envKey]?.trim() || '';
  if (!apiKey) {
    return {
      ok: false,
      status: 503,
      error: `Brak klucza ${config.envKey} w zmiennych środowiskowych serwera.`,
    };
  }

  const safePrompt = cleanString(prompt, 1200);
  if (safePrompt.length < 3) {
    return { ok: false, status: 400, error: 'Wpisz opis setu (minimum 3 znaki).' };
  }

  const parsedCount = Number.parseInt(String(count ?? 1), 10);
  const safeCount = Number.isFinite(parsedCount) ? Math.max(1, Math.min(3, parsedCount)) : 1;
  const safeServerName = cleanString(serverName, 80) || 'Minecraft Server';

  const headers = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${apiKey}`,
  };
  if (safeProvider === 'openrouter') {
    headers['HTTP-Referer'] = 'https://pluginsety.vercel.app';
    headers['X-Title'] = 'WYX GUI Studio';
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 55000);

  let upstreamRes;
  try {
    upstreamRes = await fetch(config.baseUrl, {
      method: 'POST',
      headers,
      signal: controller.signal,
      body: JSON.stringify({
        model: safeModel,
        temperature: 0.7,
        max_tokens: 3500,
        messages: [
          { role: 'system', content: buildSystemPrompt(safeServerName, safeCount) },
          { role: 'user', content: safePrompt },
        ],
      }),
    });
  } catch (err) {
    clearTimeout(timeout);
    const isAbort = err instanceof Error && err.name === 'AbortError';
    return {
      ok: false,
      status: isAbort ? 504 : 502,
      error: isAbort
        ? `Przekroczono limit czasu odpowiedzi od ${config.label}.`
        : `Nie udało się połączyć z ${config.label}.`,
    };
  } finally {
    clearTimeout(timeout);
  }

  const rawText = await upstreamRes.text();
  if (!upstreamRes.ok) {
    let upstreamMessage = `HTTP ${upstreamRes.status}`;
    try {
      const errJson = JSON.parse(rawText);
      const candidate = errJson?.error?.message ?? errJson?.message;
      if (typeof candidate === 'string' && candidate.trim()) {
        upstreamMessage = candidate.trim().slice(0, 220);
      }
    } catch {
      // Keep status message
    }
    return {
      ok: false,
      status: upstreamRes.status === 429 ? 429 : 502,
      error: `${config.label} zwrócił błąd: ${upstreamMessage}`,
    };
  }

  let data;
  try {
    data = JSON.parse(rawText);
  } catch {
    return { ok: false, status: 502, error: `${config.label} zwrócił nieprawidłową odpowiedź.` };
  }

  const content = data?.choices?.[0]?.message?.content;
  const parsedJson = extractJsonObject(content);
  if (!parsedJson) {
    return {
      ok: false,
      status: 502,
      error: `Model nie zwrócił poprawnego JSON-a. Spróbuj ponownie lub wybierz inny model.`,
    };
  }

  const sets = sanitizeGeneratedSets(parsedJson, safeCount);
  if (sets.length === 0) {
    return {
      ok: false,
      status: 502,
      error: 'Model nie wygenerował żadnego poprawnego slotu. Doprecyzuj opis lub zmień model.',
    };
  }

  return {
    ok: true,
    provider: safeProvider,
    model: safeModel,
    sets,
  };
}
