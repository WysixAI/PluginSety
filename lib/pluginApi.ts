/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { IncomingMessage, ServerResponse } from 'node:http';

interface FirebaseAppletConfig {
  projectId: string;
  firestoreDatabaseId: string;
}

let cachedFirebaseConfig: FirebaseAppletConfig | null = null;

function loadFirebaseConfig(): FirebaseAppletConfig {
  if (cachedFirebaseConfig) return cachedFirebaseConfig;
  const moduleDir = path.dirname(fileURLToPath(import.meta.url));
  const candidates = [
    path.resolve(moduleDir, '../firebase-applet-config.json'),
    path.resolve(process.cwd(), 'firebase-applet-config.json'),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      const parsed = JSON.parse(fs.readFileSync(candidate, 'utf-8')) as Partial<FirebaseAppletConfig>;
      if (parsed.projectId && parsed.firestoreDatabaseId) {
        cachedFirebaseConfig = {
          projectId: parsed.projectId,
          firestoreDatabaseId: parsed.firestoreDatabaseId,
        };
        return cachedFirebaseConfig;
      }
    }
  }
  const projectId = process.env.FIREBASE_PROJECT_ID?.trim() || '';
  const firestoreDatabaseId = process.env.FIREBASE_DATABASE_ID?.trim() || '(default)';
  if (projectId) {
    cachedFirebaseConfig = { projectId, firestoreDatabaseId };
    return cachedFirebaseConfig;
  }
  throw new Error('Missing firebase-applet-config.json');
}

export const LICENSE_KEY_REGEX =
  /^[A-Za-z0-9]{5}-[A-Za-z0-9]{5}-[A-Za-z0-9]{5}-[A-Za-z0-9]{5}$/;
const SAFE_FEED_ID_REGEX = /^[a-zA-Z0-9_\-]{20,64}$/;
const SESSION_MAX_TTL_MS = 24 * 60 * 60 * 1000;

// In-memory fallback secret when SESSION_SECRET env var is unset (never hardcoded)
const EPHEMERAL_SECRET = crypto.randomBytes(32).toString('hex');

function getSigningSecret(): string {
  const configured = process.env.SESSION_SECRET?.trim();
  return configured && configured.length >= 16 ? configured : EPHEMERAL_SECRET;
}

function getFirestoreBaseUrl(): string {
  const cfg = loadFirebaseConfig();
  return `https://firestore.googleapis.com/v1/projects/${cfg.projectId}/databases/${cfg.firestoreDatabaseId}/documents`;
}

interface FirestoreValue {
  stringValue?: string;
  integerValue?: string;
  doubleValue?: number;
  booleanValue?: boolean;
  timestampValue?: string;
  nullValue?: null;
  arrayValue?: { values?: FirestoreValue[] };
  mapValue?: { fields?: Record<string, FirestoreValue> };
}

interface FirestoreDoc {
  name: string;
  fields?: Record<string, FirestoreValue>;
}

function decodeFirestoreValue(value: FirestoreValue | undefined): unknown {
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
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value.mapValue?.fields ?? {})) {
      out[k] = decodeFirestoreValue(v);
    }
    return out;
  }
  return null;
}

function decodeDocFields(doc: FirestoreDoc): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(doc.fields ?? {})) {
    out[k] = decodeFirestoreValue(v);
  }
  return out;
}

function signPayload(payloadB64: string): string {
  return crypto
    .createHmac('sha256', getSigningSecret())
    .update(payloadB64, 'utf-8')
    .digest('base64url');
}

function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf-8');
  const bufB = Buffer.from(b, 'utf-8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function createSessionToken(licenseKey: string, expiresAtIso: string): {
  token: string;
  sessionExpiresAt: string;
} {
  const now = Date.now();
  const licenseExpMs = new Date(expiresAtIso).getTime();
  const expMs = Math.min(licenseExpMs, now + SESSION_MAX_TTL_MS);
  const payloadB64 = Buffer.from(JSON.stringify({ k: licenseKey, exp: expMs }), 'utf-8').toString(
    'base64url',
  );
  const signature = signPayload(payloadB64);
  return {
    token: `${payloadB64}.${signature}`,
    sessionExpiresAt: new Date(expMs).toISOString(),
  };
}

function verifySessionToken(token: string): { licenseKey: string } | null {
  const dotIdx = token.indexOf('.');
  if (dotIdx <= 0) return null;
  const payloadB64 = token.slice(0, dotIdx);
  const sig = token.slice(dotIdx + 1);
  if (!payloadB64 || !sig) return null;

  const expectedSig = signPayload(payloadB64);
  if (!safeEqual(sig, expectedSig)) return null;

  try {
    const parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf-8')) as {
      k?: unknown;
      exp?: unknown;
    };
    if (
      typeof parsed.k !== 'string' ||
      !LICENSE_KEY_REGEX.test(parsed.k) ||
      typeof parsed.exp !== 'number' ||
      parsed.exp <= Date.now()
    ) {
      return null;
    }
    return { licenseKey: parsed.k };
  } catch {
    return null;
  }
}

export interface VerifiedLicenseData {
  key: string;
  feedId: string;
  note: string;
  durationPreset: string;
  durationLabel: string;
  createdAt: string;
  expiresAt: string;
}

export async function fetchActiveLicenseFromFirestore(
  rawKey: string,
): Promise<
  | { ok: true; license: VerifiedLicenseData }
  | { ok: false; status: number; error: string }
> {
  const key = rawKey.trim();
  if (!LICENSE_KEY_REGEX.test(key)) {
    return {
      ok: false,
      status: 400,
      error: 'Invalid license format (expected XXXXX-XXXXX-XXXXX-XXXXX)',
    };
  }

  const url = `${getFirestoreBaseUrl()}/licenses/${encodeURIComponent(key)}`;
  let response: Response;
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

  const doc = (await response.json()) as FirestoreDoc;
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
    license: {
      key,
      feedId,
      note: typeof fields.note === 'string' ? fields.note : '',
      durationPreset:
        typeof fields.durationPreset === 'string' ? fields.durationPreset : '1D',
      durationLabel: typeof fields.durationLabel === 'string' ? fields.durationLabel : '1D',
      createdAt: typeof fields.createdAt === 'string' ? fields.createdAt : '',
      expiresAt,
    },
  };
}

export async function authorizeRequest(
  req: IncomingMessage,
): Promise<
  | { ok: true; license: VerifiedLicenseData }
  | { ok: false; status: number; error: string }
> {
  const authHeader = req.headers.authorization;
  if (typeof authHeader === 'string' && authHeader.toLowerCase().startsWith('bearer ')) {
    const token = authHeader.slice(7).trim();
    const verifiedToken = verifySessionToken(token);
    if (!verifiedToken) {
      return {
        ok: false,
        status: 403,
        error: 'Session token is invalid or expired. Verify your license again.',
      };
    }
    return fetchActiveLicenseFromFirestore(verifiedToken.licenseKey);
  }

  const sessionHeader = req.headers['x-session-token'];
  if (typeof sessionHeader === 'string' && sessionHeader.trim()) {
    const verifiedToken = verifySessionToken(sessionHeader.trim());
    if (!verifiedToken) {
      return {
        ok: false,
        status: 403,
        error: 'Session token is invalid or expired. Verify your license again.',
      };
    }
    return fetchActiveLicenseFromFirestore(verifiedToken.licenseKey);
  }

  const licenseHeader = req.headers['x-license-key'];
  if (typeof licenseHeader === 'string' && licenseHeader.trim()) {
    return fetchActiveLicenseFromFirestore(licenseHeader.trim());
  }

  return {
    ok: false,
    status: 401,
    error: 'License authorization required. Verify your license first at /api/public/licenses/verify.',
  };
}

export async function fetchFeedSetsFromFirestore(
  feedId: string,
): Promise<Array<Record<string, unknown>>> {
  const url = `${getFirestoreBaseUrl()}/apiFeeds/${encodeURIComponent(feedId)}/sets?pageSize=100`;
  const response = await fetch(url);
  if (!response.ok) return [];
  const data = (await response.json()) as { documents?: FirestoreDoc[] };
  const docs = data.documents ?? [];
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
        slots: fields.slots ?? {},
      };
    })
    .sort(
      (a, b) =>
        new Date(String(b.updatedAt)).getTime() - new Date(String(a.updatedAt)).getTime(),
    );
}

export async function fetchFeedChangelogFromFirestore(
  feedId: string,
): Promise<Array<Record<string, unknown>>> {
  const url = `${getFirestoreBaseUrl()}/apiFeeds/${encodeURIComponent(feedId)}/changelog?pageSize=100`;
  const response = await fetch(url);
  if (!response.ok) return [];
  const data = (await response.json()) as { documents?: FirestoreDoc[] };
  const docs = data.documents ?? [];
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
        publishedSetSlugs: Array.isArray(fields.publishedSetSlugs)
          ? fields.publishedSetSlugs
          : [],
        createdAt: fields.createdAt ?? '',
      };
    })
    .sort(
      (a, b) =>
        new Date(String(b.createdAt)).getTime() - new Date(String(a.createdAt)).getTime(),
    );
}

export function applySameOriginCors(req: IncomingMessage, res: ServerResponse): boolean {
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
    'Content-Type, Authorization, X-License-Key, X-Session-Token',
  );
  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    res.end();
    return true;
  }
  return false;
}

export function sendJson(res: ServerResponse, status: number, payload: unknown): void {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(payload));
}

export async function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  const maybeReq = req as IncomingMessage & { body?: unknown };
  if (maybeReq.body && typeof maybeReq.body === 'object') {
    return maybeReq.body as Record<string, unknown>;
  }
  if (typeof maybeReq.body === 'string') {
    try {
      const parsed = JSON.parse(maybeReq.body) as unknown;
      return typeof parsed === 'object' && parsed !== null
        ? (parsed as Record<string, unknown>)
        : {};
    } catch {
      return {};
    }
  }
  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('end', () => {
      try {
        const text = Buffer.concat(chunks).toString('utf-8');
        const parsed = JSON.parse(text) as unknown;
        resolve(
          typeof parsed === 'object' && parsed !== null
            ? (parsed as Record<string, unknown>)
            : {},
        );
      } catch {
        resolve({});
      }
    });
    req.on('error', () => resolve({}));
  });
}

export function buildVerifySuccessResponse(license: VerifiedLicenseData): Record<string, unknown> {
  const { token, sessionExpiresAt } = createSessionToken(license.key, license.expiresAt);
  return {
    valid: true,
    expired: false,
    authorized: true,
    token,
    tokenType: 'Bearer',
    tokenExpiresAt: sessionExpiresAt,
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
