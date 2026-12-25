/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DEFAULT_PROJECT_ID = 'continual-expanse-gsjh2';
const DEFAULT_DATABASE_ID = 'ai-studio-workspace-90e5db92-9f58-42a1-b0aa-4161ce503db5';

let cachedFirebaseConfig = null;

function loadFirebaseConfig() {
  if (cachedFirebaseConfig) return cachedFirebaseConfig;

  try {
    const moduleDir = path.dirname(fileURLToPath(import.meta.url));
    const candidates = [
      path.resolve(moduleDir, '../firebase-applet-config.json'),
      path.resolve(process.cwd(), 'firebase-applet-config.json'),
    ];
    for (const candidate of candidates) {
      if (fs.existsSync(candidate)) {
        const parsed = JSON.parse(fs.readFileSync(candidate, 'utf-8'));
        if (parsed && parsed.projectId && parsed.firestoreDatabaseId) {
          cachedFirebaseConfig = {
            projectId: parsed.projectId,
            firestoreDatabaseId: parsed.firestoreDatabaseId,
          };
          return cachedFirebaseConfig;
        }
      }
    }
  } catch {
    // Fall through to env vars / public project config fallback
  }

  const projectId = process.env.FIREBASE_PROJECT_ID?.trim() || DEFAULT_PROJECT_ID;
  const firestoreDatabaseId =
    process.env.FIREBASE_DATABASE_ID?.trim() || DEFAULT_DATABASE_ID;
  cachedFirebaseConfig = { projectId, firestoreDatabaseId };
  return cachedFirebaseConfig;
}

export const LICENSE_KEY_REGEX =
  /^[A-Za-z0-9]{5}-[A-Za-z0-9]{5}-[A-Za-z0-9]{5}-[A-Za-z0-9]{5}$/;
const SAFE_FEED_ID_REGEX = /^[a-zA-Z0-9_\-]{20,64}$/;
export const SAFE_SERVER_ID_REGEX = /^[a-zA-Z0-9._:\-]{3,128}$/;
const SESSION_MAX_TTL_MS = 24 * 60 * 60 * 1000;

// In-memory fallback secret when SESSION_SECRET env var is unset (never hardcoded)
const EPHEMERAL_SECRET = crypto.randomBytes(32).toString('hex');

function getSigningSecret() {
  const configured = process.env.SESSION_SECRET?.trim();
  return configured && configured.length >= 16 ? configured : EPHEMERAL_SECRET;
}

function getFirestoreBaseUrl() {
  const cfg = loadFirebaseConfig();
  return `https://firestore.googleapis.com/v1/projects/${cfg.projectId}/databases/${cfg.firestoreDatabaseId}/documents`;
}

function decodeFirestoreValue(value) {
  if (!value) return null;
  if ('stringValue' in value) return value.stringValue ?? '';
  if ('booleanValue' in value) return Boolean(value.booleanValue);
  if ('integerValue' in value) return Number.parseInt(value.integerValue ?? '0', 10);
  if ('doubleValue' in value) return value.doubleValue ?? 0;
  if ('timestampValue' in value) return value.timestampValue ?? '';
  if ('nullValue' in value) return null;
  if ('arrayValue' in value) {
    return (value.arrayValue?.values ?? []).map((item) => decodeFirestoreValue(item));
  }
  if ('mapValue' in value) {
    const out = {};
    for (const [k, v] of Object.entries(value.mapValue?.fields ?? {})) {
      out[k] = decodeFirestoreValue(v);
    }
    return out;
  }
  return null;
}

function decodeDocFields(doc) {
  const out = {};
  for (const [k, v] of Object.entries(doc.fields ?? {})) {
    out[k] = decodeFirestoreValue(v);
  }
  return out;
}

function signPayload(payloadB64) {
  return crypto
    .createHmac('sha256', getSigningSecret())
    .update(payloadB64, 'utf-8')
    .digest('base64url');
}

function safeEqual(a, b) {
  const bufA = Buffer.from(a, 'utf-8');
  const bufB = Buffer.from(b, 'utf-8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function normalizeClientIp(rawIp) {
  const cleaned = String(rawIp ?? '')
    .split(',')[0]
    .trim()
    .replace(/^::ffff:/i, '')
    .replace(/[^a-zA-Z0-9._:\-]/g, '');
  if (!cleaned) return '';
  return `ip:${cleaned}`.slice(0, 128);
}

export function extractServerId(req, explicitServerId = '') {
  const explicit = String(explicitServerId ?? '').trim();
  if (explicit) {
    return SAFE_SERVER_ID_REGEX.test(explicit) ? explicit : '';
  }

  const headerServerId = req?.headers?.['x-server-id'];
  if (typeof headerServerId === 'string' && headerServerId.trim()) {
    const candidate = headerServerId.trim();
    return SAFE_SERVER_ID_REGEX.test(candidate) ? candidate : '';
  }

  const forwarded = req?.headers?.['x-forwarded-for'];
  const ipCandidate = normalizeClientIp(
    typeof forwarded === 'string' ? forwarded : req?.socket?.remoteAddress,
  );
  return SAFE_SERVER_ID_REGEX.test(ipCandidate) ? ipCandidate : '';
}

export function createSessionToken(licenseKey, expiresAtIso, serverId = '') {
  const now = Date.now();
  const licenseExpMs = new Date(expiresAtIso).getTime();
  const expMs = Math.min(licenseExpMs, now + SESSION_MAX_TTL_MS);
  const payload = { k: licenseKey, exp: expMs };
  if (serverId) payload.sid = serverId;
  const payloadB64 = Buffer.from(JSON.stringify(payload), 'utf-8').toString('base64url');
  const signature = signPayload(payloadB64);
  return {
    token: `${payloadB64}.${signature}`,
    sessionExpiresAt: new Date(expMs).toISOString(),
  };
}

function verifySessionToken(token) {
  const dotIdx = token.indexOf('.');
  if (dotIdx <= 0) return null;
  const payloadB64 = token.slice(0, dotIdx);
  const sig = token.slice(dotIdx + 1);
  if (!payloadB64 || !sig) return null;

  const expectedSig = signPayload(payloadB64);
  if (!safeEqual(sig, expectedSig)) return null;

  try {
    const parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf-8'));
    if (
      typeof parsed.k !== 'string' ||
      !LICENSE_KEY_REGEX.test(parsed.k) ||
      typeof parsed.exp !== 'number' ||
      parsed.exp <= Date.now()
    ) {
      return null;
    }
    const serverId = typeof parsed.sid === 'string' ? parsed.sid : '';
    return { licenseKey: parsed.k, serverId };
  } catch {
    return null;
  }
}

async function fetchLicenseDocRaw(rawKey) {
  const key = String(rawKey ?? '').trim();
  if (!LICENSE_KEY_REGEX.test(key)) {
    return {
      ok: false,
      status: 400,
      error: 'Invalid license format (expected XXXXX-XXXXX-XXXXX-XXXXX)',
    };
  }

  const url = `${getFirestoreBaseUrl()}/licenses/${encodeURIComponent(key)}`;
  let response;
  try {
    response = await fetch(url);
  } catch {
    return { ok: false, status: 502, error: 'Failed to reach license database' };
  }

  if (response.status === 404 || response.status === 403) {
    return { ok: false, status: 403, error: 'License not found or expired' };
  }

  if (!response.ok) {
    return { ok: false, status: 502, error: 'License database error' };
  }

  const doc = await response.json();
  const fields = decodeDocFields(doc);
  const expiresAt = typeof fields.expiresAt === 'string' ? fields.expiresAt : '';
  const feedId = typeof fields.feedId === 'string' ? fields.feedId : '';

  if (!expiresAt || new Date(expiresAt).getTime() <= Date.now()) {
    return { ok: false, status: 403, error: 'License has expired' };
  }

  if (!SAFE_FEED_ID_REGEX.test(feedId)) {
    return { ok: false, status: 403, error: 'License feed is invalid' };
  }

  return {
    ok: true,
    docName: doc.name,
    updateTime: doc.updateTime,
    license: {
      key,
      feedId,
      note: typeof fields.note === 'string' ? fields.note : '',
      durationPreset: typeof fields.durationPreset === 'string' ? fields.durationPreset : '1D',
      durationLabel: typeof fields.durationLabel === 'string' ? fields.durationLabel : '1D',
      createdAt: typeof fields.createdAt === 'string' ? fields.createdAt : '',
      expiresAt,
      boundServerId: typeof fields.boundServerId === 'string' ? fields.boundServerId : '',
      boundAt: typeof fields.boundAt === 'string' && fields.boundAt ? fields.boundAt : null,
    },
  };
}

export async function fetchActiveLicenseFromFirestore(rawKey) {
  const result = await fetchLicenseDocRaw(rawKey);
  if (!result.ok) return result;
  return { ok: true, license: result.license };
}

async function commitLicenseServerBind(docName, updateTime, serverId) {
  const url = `${getFirestoreBaseUrl()}:commit`;
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      writes: [
        {
          update: {
            name: docName,
            fields: {
              boundServerId: { stringValue: serverId },
            },
          },
          updateMask: {
            fieldPaths: ['boundServerId'],
          },
          updateTransforms: [
            {
              fieldPath: 'boundAt',
              setToServerValue: 'REQUEST_TIME',
            },
          ],
          currentDocument: updateTime ? { updateTime } : { exists: true },
        },
      ],
    }),
  });

  if (!response.ok) {
    return { ok: false, status: response.status };
  }

  const data = await response.json();
  const writeResult = data?.writeResults?.[0];
  return {
    ok: true,
    boundAt: typeof writeResult?.updateTime === 'string' ? writeResult.updateTime : new Date().toISOString(),
  };
}

export async function verifyAndBindLicense(rawKey, rawServerId) {
  const serverId = String(rawServerId ?? '').trim();
  if (!SAFE_SERVER_ID_REGEX.test(serverId)) {
    return {
      ok: false,
      status: 400,
      error: 'Valid serverId is required (3-128 chars: letters, digits, ., _, :, -)',
    };
  }

  const fetched = await fetchLicenseDocRaw(rawKey);
  if (!fetched.ok) return fetched;

  const { license, docName, updateTime } = fetched;
  if (license.boundServerId) {
    if (license.boundServerId !== serverId) {
      return {
        ok: false,
        status: 403,
        error: 'License is already bound to another server',
      };
    }
    return { ok: true, license };
  }

  // First activation: atomically lock this license to the calling server
  const commitResult = await commitLicenseServerBind(docName, updateTime, serverId);
  if (commitResult.ok) {
    return {
      ok: true,
      license: {
        ...license,
        boundServerId: serverId,
        boundAt: commitResult.boundAt,
      },
    };
  }

  // If another server raced us and locked the key first, re-read to return accurate error
  const refetched = await fetchLicenseDocRaw(rawKey);
  if (!refetched.ok) return refetched;
  if (refetched.license.boundServerId === serverId) {
    return { ok: true, license: refetched.license };
  }
  if (refetched.license.boundServerId) {
    return {
      ok: false,
      status: 403,
      error: 'License is already bound to another server',
    };
  }

  return {
    ok: false,
    status: 502,
    error: 'Failed to bind license to server',
  };
}

export async function authorizeRequest(req) {
  const callerServerId = extractServerId(req);
  const authHeader = req.headers.authorization;
  const sessionHeader = req.headers['x-session-token'];
  const bearerToken =
    typeof authHeader === 'string' && authHeader.toLowerCase().startsWith('bearer ')
      ? authHeader.slice(7).trim()
      : typeof sessionHeader === 'string' && sessionHeader.trim()
        ? sessionHeader.trim()
        : '';

  if (bearerToken) {
    const verifiedToken = verifySessionToken(bearerToken);
    if (!verifiedToken) {
      return {
        ok: false,
        status: 403,
        error: 'Session token is invalid or expired. Verify your license again.',
      };
    }
    const fetched = await fetchActiveLicenseFromFirestore(verifiedToken.licenseKey);
    if (!fetched.ok) return fetched;

    const boundServerId = fetched.license.boundServerId;
    if (!boundServerId) {
      return {
        ok: false,
        status: 403,
        error: 'License server binding was reset. Verify your license again.',
      };
    }

    const expectedServerId = verifiedToken.serverId || callerServerId;
    const explicitHeader =
      typeof req.headers['x-server-id'] === 'string' ? req.headers['x-server-id'].trim() : '';

    if (explicitHeader && explicitHeader !== boundServerId) {
      return {
        ok: false,
        status: 403,
        error: 'License is already bound to another server',
      };
    }

    if (boundServerId !== expectedServerId) {
      return {
        ok: false,
        status: 403,
        error: 'License is already bound to another server',
      };
    }

    if (callerServerId && boundServerId !== callerServerId && !explicitHeader) {
      return {
        ok: false,
        status: 403,
        error: 'License is already bound to another server',
      };
    }

    return fetched;
  }

  const licenseHeader = req.headers['x-license-key'];
  if (typeof licenseHeader === 'string' && licenseHeader.trim()) {
    return verifyAndBindLicense(licenseHeader.trim(), callerServerId);
  }

  return {
    ok: false,
    status: 401,
    error: 'License authorization required. Verify your license first at /api/public/licenses/verify.',
  };
}

async function runFeedSubcollectionQuery(feedId, collectionId) {
  const url = `${getFirestoreBaseUrl()}/apiFeeds/${encodeURIComponent(feedId)}:runQuery`;
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      structuredQuery: {
        from: [{ collectionId }],
        limit: 100,
      },
    }),
  });
  if (!response.ok) {
    throw new Error(`Firestore query failed for ${collectionId} (HTTP ${response.status})`);
  }
  const rows = await response.json();
  if (!Array.isArray(rows)) return [];
  return rows.map((row) => row?.document).filter(Boolean);
}

const HEAD_HASH_REGEX = /^[a-fA-F0-9]{40,80}$/;
const HEAD_BASE64_IN_TEXT_REGEX = /eyJ[A-Za-z0-9+/=_-]{20,}/;
const HEAD_TEXTURE_URL_REGEX = /https?:\/\/textures\.minecraft\.net\/texture\/([a-fA-F0-9]{40,80})/;

function extractSkinUrlFromBase64Server(raw) {
  const cleaned = String(raw ?? '').trim().replace(/\s+/g, '');
  if (cleaned.length < 16) return null;
  try {
    const padded = cleaned.padEnd(Math.ceil(cleaned.length / 4) * 4, '=');
    const decoded = Buffer.from(padded, 'base64').toString('utf-8');
    const parsed = JSON.parse(decoded);
    const url = parsed?.textures?.SKIN?.url;
    if (typeof url !== 'string') return null;
    const u = new URL(url);
    if (u.protocol === 'http:' && u.hostname === 'textures.minecraft.net') {
      u.protocol = 'https:';
    }
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.toString() : null;
  } catch {
    return null;
  }
}

function normalizeHeadForApi(rawHead) {
  if (!rawHead || typeof rawHead !== 'object') return null;
  const rawMode = String(rawHead.mode ?? 'player').toLowerCase();
  const isCustomMode =
    rawMode === 'texture' || rawMode === 'base64' || rawMode === 'url';
  const rawValue = typeof rawHead.value === 'string' ? rawHead.value.trim() : '';
  if (!rawValue) return null;

  if (!isCustomMode) {
    return {
      mode: 'player',
      value: rawValue,
      owner: rawValue,
    };
  }

  let cleanValue = rawValue;
  if (
    (rawValue.includes(' ') || rawValue.includes('{') || rawValue.includes('[')) &&
    HEAD_BASE64_IN_TEXT_REGEX.test(rawValue)
  ) {
    const m = rawValue.match(HEAD_BASE64_IN_TEXT_REGEX);
    if (m && extractSkinUrlFromBase64Server(m[0])) cleanValue = m[0];
  } else if (
    (rawValue.includes(' ') || rawValue.includes('{') || rawValue.includes('[')) &&
    HEAD_TEXTURE_URL_REGEX.test(rawValue)
  ) {
    const m = rawValue.match(HEAD_TEXTURE_URL_REGEX);
    if (m) cleanValue = `https://textures.minecraft.net/texture/${m[1]}`;
  }

  if (HEAD_HASH_REGEX.test(cleanValue)) {
    const textureUrl = `https://textures.minecraft.net/texture/${cleanValue}`;
    const textureValue = Buffer.from(
      JSON.stringify({ textures: { SKIN: { url: textureUrl } } }),
      'utf-8',
    ).toString('base64');
    return { mode: 'base64', value: textureValue, textureValue, textureUrl };
  }

  const fromB64 = extractSkinUrlFromBase64Server(cleanValue);
  if (fromB64) {
    const textureValue = cleanValue.replace(/\s+/g, '');
    return { mode: 'base64', value: textureValue, textureValue, textureUrl: fromB64 };
  }

  try {
    const parsed = new URL(cleanValue);
    if (parsed.protocol === 'http:' && parsed.hostname === 'textures.minecraft.net') {
      parsed.protocol = 'https:';
    }
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      const normalizedUrl = parsed.toString();
      if (normalizedUrl.includes('textures.minecraft.net/texture/')) {
        const textureValue = Buffer.from(
          JSON.stringify({ textures: { SKIN: { url: normalizedUrl } } }),
          'utf-8',
        ).toString('base64');
        return { mode: 'base64', value: textureValue, textureValue, textureUrl: normalizedUrl };
      }
      return { mode: 'url', value: normalizedUrl, textureUrl: normalizedUrl };
    }
  } catch {
    // Fall through
  }

  return { mode: rawMode === 'url' ? 'url' : 'base64', value: cleanValue };
}

function normalizeSlotsForApi(rawSlots) {
  if (!rawSlots || typeof rawSlots !== 'object') return {};
  const out = {};
  for (const [key, slot] of Object.entries(rawSlots)) {
    if (!slot || typeof slot !== 'object') continue;
    const nextSlot = { ...slot };
    if (slot.head && typeof slot.head === 'object') {
      const normalizedHead = normalizeHeadForApi(slot.head);
      if (normalizedHead) {
        nextSlot.head = normalizedHead;
      } else {
        delete nextSlot.head;
      }
    } else if (slot.material === 'PLAYER_HEAD') {
      nextSlot.head = { mode: 'player', value: 'MHF_Steve', owner: 'MHF_Steve' };
    }
    out[key] = nextSlot;
  }
  return out;
}

export async function fetchFeedSetsFromFirestore(feedId) {
  const docs = await runFeedSubcollectionQuery(feedId, 'sets');
  return docs
    .map((doc) => {
      const id = doc.name.split('/').pop() ?? '';
      const fields = decodeDocFields(doc);
      return {
        id,
        slug: fields.slug ?? id,
        serverId: fields.serverId ?? '',
        serverName: fields.serverName ?? '',
        serverSymbolId: fields.serverSymbolId ?? 'star',
        setId: fields.setId ?? '',
        setName: fields.setName ?? '',
        version: fields.version ?? 'v1.0.0',
        publishedAt: fields.createdAt ?? '',
        updatedAt: fields.updatedAt ?? '',
        slots: normalizeSlotsForApi(fields.slots),
      };
    })
    .sort((a, b) => new Date(String(b.updatedAt)).getTime() - new Date(String(a.updatedAt)).getTime());
}

export async function fetchFeedChangelogFromFirestore(feedId) {
  const docs = await runFeedSubcollectionQuery(feedId, 'changelog');
  return docs
    .map((doc) => {
      const id = doc.name.split('/').pop() ?? '';
      const fields = decodeDocFields(doc);
      return {
        id,
        version: fields.version ?? '',
        title: fields.title ?? '',
        serverName: fields.serverName ?? '',
        changes: Array.isArray(fields.changes) ? fields.changes : [],
        publishedSetSlugs: Array.isArray(fields.publishedSetSlugs) ? fields.publishedSetSlugs : [],
        createdAt: fields.createdAt ?? '',
      };
    })
    .sort((a, b) => new Date(String(b.createdAt)).getTime() - new Date(String(a.createdAt)).getTime());
}

export function applySameOriginCors(req, res) {
  const origin = req.headers.origin;
  const hostHeader = req.headers['x-forwarded-host'] || req.headers.host;
  if (typeof origin === 'string' && typeof hostHeader === 'string') {
    const firstHost = hostHeader.split(',')[0].trim();
    try {
      const parsedOrigin = new URL(origin);
      if (parsedOrigin.host === firstHost) {
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Vary', 'Origin');
      }
    } catch {
      // Ignore malformed Origin
    }
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader(
    'Access-Control-Allow-Headers',
    'Content-Type, Authorization, X-License-Key, X-Session-Token, X-Server-Id',
  );
  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    res.end();
    return true;
  }
  return false;
}

export function sendJson(res, status, payload) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(payload));
}

export async function readJsonBody(req) {
  if (req.body && typeof req.body === 'object') {
    return req.body;
  }
  if (typeof req.body === 'string') {
    try {
      const parsed = JSON.parse(req.body);
      return typeof parsed === 'object' && parsed !== null ? parsed : {};
    } catch {
      return {};
    }
  }
  return new Promise((resolve) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => {
      try {
        const text = Buffer.concat(chunks).toString('utf-8');
        const parsed = JSON.parse(text);
        resolve(typeof parsed === 'object' && parsed !== null ? parsed : {});
      } catch {
        resolve({});
      }
    });
    req.on('error', () => resolve({}));
  });
}

export function buildVerifySuccessResponse(license) {
  const { token, sessionExpiresAt } = createSessionToken(
    license.key,
    license.expiresAt,
    license.boundServerId || '',
  );
  return {
    valid: true,
    expired: false,
    authorized: true,
    token,
    tokenType: 'Bearer',
    tokenExpiresAt: sessionExpiresAt,
    serverBound: Boolean(license.boundServerId),
    boundServerId: license.boundServerId || '',
    boundAt: license.boundAt || null,
    note: license.note,
    durationPreset: license.durationPreset,
    durationLabel: license.durationLabel,
    createdAt: license.createdAt,
    expiresAt: license.expiresAt,
    endpoints: {
      sets: '/api/public/sets',
      changelog: '/api/public/changelog',
    },
  };
}
