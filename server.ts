/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import express, { type NextFunction, type Request, type Response } from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer as createViteServer } from 'vite';

interface PublishedSlotItem {
  material: string;
  displayName: string;
  amount: number;
  customModelData: string;
  enchantments: Array<{ id: string; enchantId: string; level: number }>;
  lore: string[];
  unbreakable: boolean;
  hideEnchants: boolean;
  hideAttributes: boolean;
  hideUnbreakable: boolean;
  customNbt: Array<{ id: string; key: string; value: string }>;
}

interface PublishedSetRecord {
  id: string;
  slug: string;
  serverId: string;
  serverName: string;
  serverSymbolId: string;
  setId: string;
  setName: string;
  version: string;
  publishedAt: string;
  updatedAt: string;
  slots: Record<string, PublishedSlotItem>;
}

interface ChangelogEntryRecord {
  id: string;
  version: string;
  title: string;
  serverName: string;
  changes: string[];
  publishedSetSlugs: string[];
  createdAt: string;
}

interface PublishStoreData {
  publishedSets: PublishedSetRecord[];
  changelog: ChangelogEntryRecord[];
}

type LicenseDurationPreset = '1D' | '1Week' | '1Month' | '1Year' | 'Custom';

interface LicenseRecord {
  id: string;
  key: string;
  note: string;
  durationPreset: LicenseDurationPreset;
  durationLabel: string;
  createdAt: string;
  expiresAt: string;
}

interface LicensesStoreData {
  licenses: LicenseRecord[];
}

interface LicenseSessionRecord {
  id: string;
  tokenHash: string;
  licenseId: string;
  createdAt: string;
  expiresAt: string;
}

interface LicenseSessionsStoreData {
  sessions: LicenseSessionRecord[];
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DATA_DIR = path.resolve(__dirname, 'data');
const STORE_PATH = path.join(DATA_DIR, 'publish-store.json');
const LICENSES_STORE_PATH = path.join(DATA_DIR, 'licenses-store.json');
const SESSIONS_STORE_PATH = path.join(DATA_DIR, 'license-sessions.json');
const LICENSE_KEY_REGEX = /^[A-Za-z0-9]{5}-[A-Za-z0-9]{5}-[A-Za-z0-9]{5}-[A-Za-z0-9]{5}$/;
const SESSION_MAX_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours, capped by license expiration

function readStore(): PublishStoreData {
  try {
    if (!fs.existsSync(STORE_PATH)) {
      return { publishedSets: [], changelog: [] };
    }
    const raw = fs.readFileSync(STORE_PATH, 'utf-8');
    const parsed = JSON.parse(raw) as Partial<PublishStoreData>;
    return {
      publishedSets: Array.isArray(parsed.publishedSets) ? parsed.publishedSets : [],
      changelog: Array.isArray(parsed.changelog) ? parsed.changelog : [],
    };
  } catch {
    return { publishedSets: [], changelog: [] };
  }
}

function writeStore(data: PublishStoreData): void {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(STORE_PATH, JSON.stringify(data, null, 2), 'utf-8');
}

function readLicensesStore(): LicensesStoreData {
  try {
    if (!fs.existsSync(LICENSES_STORE_PATH)) {
      return { licenses: [] };
    }
    const raw = fs.readFileSync(LICENSES_STORE_PATH, 'utf-8');
    const parsed = JSON.parse(raw) as Partial<LicensesStoreData>;
    return {
      licenses: Array.isArray(parsed.licenses) ? parsed.licenses : [],
    };
  } catch {
    return { licenses: [] };
  }
}

function writeLicensesStore(data: LicensesStoreData): void {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(LICENSES_STORE_PATH, JSON.stringify(data, null, 2), 'utf-8');
}

function readSessionsStore(): LicenseSessionsStoreData {
  try {
    if (!fs.existsSync(SESSIONS_STORE_PATH)) {
      return { sessions: [] };
    }
    const raw = fs.readFileSync(SESSIONS_STORE_PATH, 'utf-8');
    const parsed = JSON.parse(raw) as Partial<LicenseSessionsStoreData>;
    return {
      sessions: Array.isArray(parsed.sessions) ? parsed.sessions : [],
    };
  } catch {
    return { sessions: [] };
  }
}

function writeSessionsStore(data: LicenseSessionsStoreData): void {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(SESSIONS_STORE_PATH, JSON.stringify(data, null, 2), 'utf-8');
}

function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token, 'utf-8').digest('hex');
}

function safeEqualString(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf-8');
  const bufB = Buffer.from(b, 'utf-8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function findLicenseByKey(key: string): LicenseRecord | null {
  const store = readLicensesStore();
  let matched: LicenseRecord | null = null;
  for (const entry of store.licenses) {
    if (safeEqualString(entry.key, key)) {
      matched = entry;
    }
  }
  return matched;
}

function issueLicenseSession(license: LicenseRecord): { token: string; sessionExpiresAt: string } {
  const now = Date.now();
  const licenseExpMs = new Date(license.expiresAt).getTime();
  const sessionExpMs = Math.min(licenseExpMs, now + SESSION_MAX_TTL_MS);
  const sessionExpiresAt = new Date(sessionExpMs).toISOString();
  const token = crypto.randomBytes(24).toString('hex');
  const tokenHash = hashToken(token);

  const sessionsStore = readSessionsStore();
  // Prune expired sessions and cap active sessions per license so the file stays compact
  const activeSessions = sessionsStore.sessions.filter(
    (s) => new Date(s.expiresAt).getTime() > now,
  );
  const sameLicense = activeSessions.filter((s) => s.licenseId === license.id);
  const otherLicenses = activeSessions.filter((s) => s.licenseId !== license.id);
  const keptForLicense = sameLicense.slice(0, 9);

  const record: LicenseSessionRecord = {
    id: createId(),
    tokenHash,
    licenseId: license.id,
    createdAt: new Date(now).toISOString(),
    expiresAt: sessionExpiresAt,
  };

  writeSessionsStore({ sessions: [record, ...keptForLicense, ...otherLicenses] });
  return { token, sessionExpiresAt };
}

function extractBearerToken(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (typeof authHeader === 'string' && authHeader.toLowerCase().startsWith('bearer ')) {
    const token = authHeader.slice(7).trim();
    if (token) return token;
  }
  const sessionHeader = req.headers['x-session-token'];
  if (typeof sessionHeader === 'string' && sessionHeader.trim()) {
    return sessionHeader.trim();
  }
  return null;
}

function verifyRequestLicense(
  req: Request,
): { ok: true; license: LicenseRecord } | { ok: false; status: number; error: string } {
  const now = Date.now();
  const bearerToken = extractBearerToken(req);

  if (bearerToken) {
    const providedHash = hashToken(bearerToken);
    const sessionsStore = readSessionsStore();
    let matchedSession: LicenseSessionRecord | null = null;
    for (const session of sessionsStore.sessions) {
      if (safeEqualString(session.tokenHash, providedHash)) {
        matchedSession = session;
      }
    }

    if (!matchedSession || new Date(matchedSession.expiresAt).getTime() <= now) {
      return {
        ok: false,
        status: 403,
        error: 'Session token is invalid or expired. Verify your license again.',
      };
    }

    const licensesStore = readLicensesStore();
    const license = licensesStore.licenses.find((entry) => entry.id === matchedSession.licenseId);
    if (!license || new Date(license.expiresAt).getTime() <= now) {
      return {
        ok: false,
        status: 403,
        error: 'License is expired or revoked.',
      };
    }

    return { ok: true, license };
  }

  const headerKey = req.headers['x-license-key'];
  if (typeof headerKey === 'string' && headerKey.trim()) {
    const trimmedKey = headerKey.trim();
    if (!LICENSE_KEY_REGEX.test(trimmedKey)) {
      return {
        ok: false,
        status: 400,
        error: 'Invalid license format (expected XXXXX-XXXXX-XXXXX-XXXXX).',
      };
    }

    const license = findLicenseByKey(trimmedKey);
    if (!license) {
      return {
        ok: false,
        status: 403,
        error: 'License not found.',
      };
    }

    if (new Date(license.expiresAt).getTime() <= now) {
      return {
        ok: false,
        status: 403,
        error: 'License has expired.',
      };
    }

    return { ok: true, license };
  }

  return {
    ok: false,
    status: 401,
    error: 'License authorization required. Verify your license first at /api/public/licenses/:key.',
  };
}

function requireActiveLicense(req: Request, res: Response, next: NextFunction): void {
  const result = verifyRequestLicense(req);
  if (!result.ok) {
    res.status(result.status).json({
      authorized: false,
      error: result.error,
    });
    return;
  }
  next();
}

function slugify(input: string): string {
  return (
    input
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'item'
  );
}

function makeUniqueSlug(
  serverName: string,
  setName: string,
  existing: PublishedSetRecord[],
  ignoreSetId?: string,
): string {
  const base = `${slugify(serverName)}-${slugify(setName)}`;
  const taken = new Set(
    existing.filter((item) => item.setId !== ignoreSetId).map((item) => item.slug),
  );
  if (!taken.has(base)) return base;

  let suffix = 2;
  while (taken.has(`${base}-${suffix}`)) {
    suffix += 1;
  }
  return `${base}-${suffix}`;
}

function createId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

async function startServer() {
  const app = express();
  const PORT = Number(process.env.PORT) || 3000;

  app.use(express.json({ limit: '2mb' }));

  // Restrict browser cross-origin access to same-origin on authenticated API routes
  // (server-to-server Minecraft plugins do not require wildcard CORS).
  app.use('/api/public', (req, res, next) => {
    const origin = req.headers.origin;
    const host = req.headers['x-forwarded-host'] || req.headers.host;
    if (typeof origin === 'string' && typeof host === 'string') {
      try {
        const parsedOrigin = new URL(origin);
        if (parsedOrigin.host === host.split(',')[0].trim()) {
          res.setHeader('Access-Control-Allow-Origin', origin);
          res.setHeader('Vary', 'Origin');
        }
      } catch {
        // Ignore malformed Origin header
      }
    }
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader(
      'Access-Control-Allow-Headers',
      'Content-Type, Authorization, X-License-Key, X-Session-Token',
    );
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  // Protected Plugin API: list all published sets (requires verified active license)
  app.get('/api/public/sets', requireActiveLicense, (_req, res) => {
    const store = readStore();
    res.json({
      authorized: true,
      count: store.publishedSets.length,
      sets: store.publishedSets,
    });
  });

  // Protected Plugin API: get a single published set by slug or id (requires verified active license)
  app.get('/api/public/sets/:identifier', requireActiveLicense, (req, res) => {
    const identifier = req.params.identifier;
    const store = readStore();
    const found = store.publishedSets.find(
      (entry) => entry.slug === identifier || entry.id === identifier || entry.setId === identifier,
    );
    if (!found) {
      res.status(404).json({ error: 'Published set not found' });
      return;
    }
    res.json(found);
  });

  // Protected Plugin API: list changelog updates (requires verified active license)
  app.get('/api/public/changelog', requireActiveLicense, (_req, res) => {
    const store = readStore();
    res.json({
      authorized: true,
      count: store.changelog.length,
      releases: store.changelog,
    });
  });

  // Internal Publish API: fetch combined state
  app.get('/api/publish/state', (_req, res) => {
    const store = readStore();
    res.json(store);
  });

  // Internal Publish API: publish or update a set
  app.post('/api/publish/sets', (req, res) => {
    const body = req.body as Partial<PublishedSetRecord> & {
      slots?: Record<string, PublishedSlotItem>;
    };

    if (
      typeof body.serverId !== 'string' ||
      typeof body.serverName !== 'string' ||
      typeof body.setId !== 'string' ||
      typeof body.setName !== 'string'
    ) {
      res.status(400).json({ error: 'Missing required server or set fields' });
      return;
    }

    const store = readStore();
    const now = new Date().toISOString();
    const existingIndex = store.publishedSets.findIndex(
      (entry) => entry.setId === body.setId && entry.serverId === body.serverId,
    );

    const version =
      typeof body.version === 'string' && body.version.trim()
        ? body.version.trim()
        : '1.0.0';

    const cleanSlots: Record<string, PublishedSlotItem> =
      typeof body.slots === 'object' && body.slots !== null ? body.slots : {};

    if (existingIndex >= 0) {
      const prev = store.publishedSets[existingIndex];
      const updated: PublishedSetRecord = {
        ...prev,
        serverName: body.serverName.trim(),
        serverSymbolId:
          typeof body.serverSymbolId === 'string' ? body.serverSymbolId : prev.serverSymbolId,
        setName: body.setName.trim(),
        version,
        updatedAt: now,
        slots: cleanSlots,
      };
      store.publishedSets[existingIndex] = updated;
      writeStore(store);
      res.json(updated);
      return;
    }

    const created: PublishedSetRecord = {
      id: createId(),
      slug: makeUniqueSlug(body.serverName, body.setName, store.publishedSets, body.setId),
      serverId: body.serverId,
      serverName: body.serverName.trim(),
      serverSymbolId: typeof body.serverSymbolId === 'string' ? body.serverSymbolId : 'star',
      setId: body.setId,
      setName: body.setName.trim(),
      version,
      publishedAt: now,
      updatedAt: now,
      slots: cleanSlots,
    };

    store.publishedSets.unshift(created);
    writeStore(store);
    res.status(201).json(created);
  });

  // Internal Publish API: unpublish a set
  app.delete('/api/publish/sets/:id', (req, res) => {
    const targetId = req.params.id;
    const store = readStore();
    const beforeCount = store.publishedSets.length;
    store.publishedSets = store.publishedSets.filter(
      (entry) => entry.id !== targetId && entry.setId !== targetId && entry.slug !== targetId,
    );

    if (store.publishedSets.length === beforeCount) {
      res.status(404).json({ error: 'Published set not found' });
      return;
    }

    writeStore(store);
    res.status(204).end();
  });

  // Internal Publish API: create changelog entry
  app.post('/api/publish/changelog', (req, res) => {
    const body = req.body as Partial<ChangelogEntryRecord>;
    const version = typeof body.version === 'string' ? body.version.trim() : '';
    const title = typeof body.title === 'string' ? body.title.trim() : '';

    if (!version || !title) {
      res.status(400).json({ error: 'Version and title are required' });
      return;
    }

    const changes = Array.isArray(body.changes)
      ? body.changes
          .filter((item): item is string => typeof item === 'string')
          .map((item) => item.trim())
          .filter(Boolean)
      : [];

    const publishedSetSlugs = Array.isArray(body.publishedSetSlugs)
      ? body.publishedSetSlugs.filter((item): item is string => typeof item === 'string')
      : [];

    const store = readStore();
    const entry: ChangelogEntryRecord = {
      id: createId(),
      version,
      title,
      serverName: typeof body.serverName === 'string' ? body.serverName.trim() : '',
      changes,
      publishedSetSlugs,
      createdAt: new Date().toISOString(),
    };

    store.changelog.unshift(entry);
    writeStore(store);
    res.status(201).json(entry);
  });

  // Internal Publish API: delete changelog entry
  app.delete('/api/publish/changelog/:id', (req, res) => {
    const targetId = req.params.id;
    const store = readStore();
    const beforeCount = store.changelog.length;
    store.changelog = store.changelog.filter((entry) => entry.id !== targetId);

    if (store.changelog.length === beforeCount) {
      res.status(404).json({ error: 'Changelog entry not found' });
      return;
    }

    writeStore(store);
    res.status(204).end();
  });

  // Shared handler: verify license key and issue an authorized plugin session token
  const handleVerifyLicense = (rawKey: string, res: Response) => {
    const key = rawKey.trim();
    if (!LICENSE_KEY_REGEX.test(key)) {
      res.status(400).json({
        valid: false,
        authorized: false,
        error: 'Invalid license format (expected XXXXX-XXXXX-XXXXX-XXXXX)',
      });
      return;
    }

    const found = findLicenseByKey(key);
    if (!found) {
      res.status(404).json({ valid: false, authorized: false, error: 'License not found' });
      return;
    }

    const active = new Date(found.expiresAt).getTime() > Date.now();
    if (!active) {
      res.status(403).json({
        valid: false,
        expired: true,
        authorized: false,
        durationPreset: found.durationPreset,
        durationLabel: found.durationLabel,
        expiresAt: found.expiresAt,
        error: 'License has expired',
      });
      return;
    }

    const { token, sessionExpiresAt } = issueLicenseSession(found);
    res.json({
      valid: true,
      expired: false,
      authorized: true,
      token,
      tokenType: 'Bearer',
      tokenExpiresAt: sessionExpiresAt,
      note: found.note,
      durationPreset: found.durationPreset,
      durationLabel: found.durationLabel,
      createdAt: found.createdAt,
      expiresAt: found.expiresAt,
      endpoints: {
        sets: '/api/public/sets',
        changelog: '/api/public/changelog',
      },
    });
  };

  // Public Plugin API: verify license via GET
  app.get('/api/public/licenses/:key', (req, res) => {
    handleVerifyLicense(req.params.key, res);
  });

  // Public Plugin API: verify license via POST (avoids putting key in URLs/logs)
  app.post('/api/public/licenses/verify', (req, res) => {
    const body = req.body as { key?: unknown };
    const key = typeof body?.key === 'string' ? body.key : '';
    handleVerifyLicense(key, res);
  });

  // Internal Licenses API: list all licenses
  app.get('/api/licenses', (_req, res) => {
    const store = readLicensesStore();
    res.json({ licenses: store.licenses });
  });

  // Internal Licenses API: create a new license
  app.post('/api/licenses', (req, res) => {
    const body = req.body as Partial<LicenseRecord>;
    const key = typeof body.key === 'string' ? body.key.trim() : '';

    if (!LICENSE_KEY_REGEX.test(key)) {
      res.status(400).json({ error: 'Klucz musi mieć format 5znaków-5znaków-5znaków-5znaków (cyfry, duże i małe litery)' });
      return;
    }

    const allowedPresets: LicenseDurationPreset[] = ['1D', '1Week', '1Month', '1Year', 'Custom'];
    const durationPreset: LicenseDurationPreset = allowedPresets.includes(
      body.durationPreset as LicenseDurationPreset,
    )
      ? (body.durationPreset as LicenseDurationPreset)
      : '1D';

    const expiresAtDate =
      typeof body.expiresAt === 'string' ? new Date(body.expiresAt) : new Date(NaN);
    if (Number.isNaN(expiresAtDate.getTime())) {
      res.status(400).json({ error: 'Nieprawidłowa data wygaśnięcia licencji' });
      return;
    }

    const store = readLicensesStore();
    if (store.licenses.some((entry) => entry.key === key)) {
      res.status(409).json({ error: 'Taki klucz licencji już istnieje' });
      return;
    }

    const created: LicenseRecord = {
      id: createId(),
      key,
      note: typeof body.note === 'string' ? body.note.trim().slice(0, 80) : '',
      durationPreset,
      durationLabel:
        typeof body.durationLabel === 'string' && body.durationLabel.trim()
          ? body.durationLabel.trim()
          : durationPreset,
      createdAt: new Date().toISOString(),
      expiresAt: expiresAtDate.toISOString(),
    };

    store.licenses.unshift(created);
    writeLicensesStore(store);
    res.status(201).json(created);
  });

  // Internal Licenses API: delete a license
  app.delete('/api/licenses/:id', (req, res) => {
    const targetId = req.params.id;
    const store = readLicensesStore();
    const beforeCount = store.licenses.length;
    store.licenses = store.licenses.filter((entry) => entry.id !== targetId);

    if (store.licenses.length === beforeCount) {
      res.status(404).json({ error: 'License not found' });
      return;
    }

    writeLicensesStore(store);

    // Revoke any active plugin sessions tied to the deleted license
    const sessionsStore = readSessionsStore();
    const remainingSessions = sessionsStore.sessions.filter((s) => s.licenseId !== targetId);
    if (remainingSessions.length !== sessionsStore.sessions.length) {
      writeSessionsStore({ sessions: remainingSessions });
    }

    res.status(204).end();
  });

  // Vite middleware for development or static serving for production
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
