/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer as createViteServer } from 'vite';
import {
  applySameOriginCors,
  authorizeRequest,
  buildVerifySuccessResponse,
  extractServerId,
  fetchFeedChangelogFromFirestore,
  fetchFeedSetsFromFirestore,
  sendJson,
  verifyAndBindLicense,
} from './lib/pluginApi.mjs';
import {
  generateSetsWithAi,
  getAiProviderStatus,
  verifyOwnerBearerToken,
} from './lib/aiGenerator.mjs';
import { runSkillCreatorStream, type SkillCreatorModelInput } from './lib/skillCreator.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function startServer() {
  const app = express();
  const PORT = Number(process.env.PORT) || 3000;

  app.use(express.json({ limit: '2mb' }));

  app.use('/api/public', (req, res, next) => {
    if (applySameOriginCors(req, res)) return;
    next();
  });

  app.use('/api/ai', (req, res, next) => {
    if (applySameOriginCors(req, res)) return;
    next();
  });

  // Owner-only AI Set Generator proxy (keeps Xkiro & OpenRouter API keys server-side)
  app.post('/api/ai/generate-set', async (req, res) => {
    try {
      const auth = await verifyOwnerBearerToken(req);
      if (!auth.ok) {
        sendJson(res, auth.status, { ok: false, error: auth.error });
        return;
      }

      const body = (req.body ?? {}) as {
        provider?: unknown;
        model?: unknown;
        prompt?: unknown;
        count?: unknown;
        serverName?: unknown;
      };
      const result = await generateSetsWithAi({
        provider: typeof body.provider === 'string' ? body.provider : '',
        model: typeof body.model === 'string' ? body.model : '',
        prompt: typeof body.prompt === 'string' ? body.prompt : '',
        count: typeof body.count === 'number' ? body.count : 1,
        serverName: typeof body.serverName === 'string' ? body.serverName : '',
      });
      if (!result.ok) {
        sendJson(res, result.status, { ok: false, error: result.error });
        return;
      }
      sendJson(res, 200, result);
    } catch (err) {
      sendJson(res, 500, {
        ok: false,
        error: err instanceof Error ? err.message : 'Internal server error',
      });
    }
  });

  // Owner-only AI provider availability (booleans only, never exposes secrets)
  app.get('/api/ai/status', async (req, res) => {
    const auth = await verifyOwnerBearerToken(req);
    if (!auth.ok) {
      sendJson(res, auth.status, { ok: false, error: auth.error });
      return;
    }
    sendJson(res, 200, { ok: true, providers: getAiProviderStatus() });
  });

  // Owner-only streaming multi-model Skill Creator endpoint (NDJSON)
  app.post('/api/ai/create-skill', async (req, res) => {
    const auth = await verifyOwnerBearerToken(req);
    if (!auth.ok) {
      sendJson(res, auth.status, { ok: false, error: auth.error });
      return;
    }

    const abortController = new AbortController();
    req.on('close', () => {
      if (!res.writableEnded) abortController.abort();
    });

    res.status(200);
    res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');

    const writeEvent = (event: unknown) => {
      if (!res.writableEnded) {
        res.write(`${JSON.stringify(event)}\n`);
      }
    };

    try {
      const body = (req.body ?? {}) as {
        skillName?: unknown;
        goal?: unknown;
        urls?: unknown;
        selectedModels?: unknown;
      };
      const urls = Array.isArray(body.urls)
        ? body.urls.filter((u): u is string => typeof u === 'string')
        : [];
      const selectedModels: SkillCreatorModelInput[] = Array.isArray(body.selectedModels)
        ? body.selectedModels
            .filter(
              (m): m is SkillCreatorModelInput =>
                Boolean(m) &&
                typeof m === 'object' &&
                typeof (m as { provider?: unknown }).provider === 'string' &&
                typeof (m as { model?: unknown }).model === 'string',
            )
            .map((m) => ({ provider: m.provider, model: m.model }))
        : [];

      await runSkillCreatorStream({
        skillName: typeof body.skillName === 'string' ? body.skillName : '',
        goal: typeof body.goal === 'string' ? body.goal : '',
        urls,
        selectedModels,
        onEvent: writeEvent,
        signal: abortController.signal,
      });
    } catch (err) {
      writeEvent({
        type: 'error',
        error: err instanceof Error ? err.message : 'Błąd wewnętrzny serwera.',
      });
    } finally {
      if (!res.writableEnded) {
        res.end();
      }
    }
  });

  // Public Plugin API: verify & bind license to calling server via POST
  app.post('/api/public/licenses/verify', async (req, res) => {
    const body = req.body as { key?: unknown; serverId?: unknown };
    const key = typeof body?.key === 'string' ? body.key : '';
    const explicitServerId = typeof body?.serverId === 'string' ? body.serverId : '';
    const serverId = extractServerId(req, explicitServerId);
    const result = await verifyAndBindLicense(key, serverId);
    if (!result.ok) {
      sendJson(res, result.status, {
        valid: false,
        authorized: false,
        error: result.error,
      });
      return;
    }
    sendJson(res, 200, buildVerifySuccessResponse(result.license));
  });

  // Public Plugin API: verify & bind license to calling server via GET
  app.get('/api/public/licenses/:key', async (req, res) => {
    const queryServerId =
      typeof req.query?.serverId === 'string' ? req.query.serverId : '';
    const serverId = extractServerId(req, queryServerId);
    const result = await verifyAndBindLicense(req.params.key, serverId);
    if (!result.ok) {
      sendJson(res, result.status, {
        valid: false,
        authorized: false,
        error: result.error,
      });
      return;
    }
    sendJson(res, 200, buildVerifySuccessResponse(result.license));
  });

  // Protected Plugin API: list all published sets for the licensed owner feed
  app.get('/api/public/sets', async (req, res) => {
    try {
      const authResult = await authorizeRequest(req);
      if (!authResult.ok) {
        sendJson(res, authResult.status, { authorized: false, error: authResult.error });
        return;
      }
      const sets = await fetchFeedSetsFromFirestore(authResult.license.feedId);
      sendJson(res, 200, {
        authorized: true,
        count: sets.length,
        sets,
      });
    } catch (err) {
      sendJson(res, 502, {
        authorized: false,
        error: err instanceof Error ? err.message : 'Failed to load published sets',
      });
    }
  });

  // Protected Plugin API: get a single published set by slug or id
  app.get('/api/public/sets/:identifier', async (req, res) => {
    try {
      const authResult = await authorizeRequest(req);
      if (!authResult.ok) {
        sendJson(res, authResult.status, { authorized: false, error: authResult.error });
        return;
      }
      const identifier = req.params.identifier;
      const sets = await fetchFeedSetsFromFirestore(authResult.license.feedId);
      const found = sets.find(
        (entry) =>
          entry.slug === identifier || entry.id === identifier || entry.setId === identifier,
      );
      if (!found) {
        sendJson(res, 404, { error: 'Published set not found' });
        return;
      }
      sendJson(res, 200, found);
    } catch (err) {
      sendJson(res, 502, {
        authorized: false,
        error: err instanceof Error ? err.message : 'Failed to load published set',
      });
    }
  });

  // Protected Plugin API: list changelog releases for the licensed owner feed
  app.get('/api/public/changelog', async (req, res) => {
    try {
      const authResult = await authorizeRequest(req);
      if (!authResult.ok) {
        sendJson(res, authResult.status, { authorized: false, error: authResult.error });
        return;
      }
      const releases = await fetchFeedChangelogFromFirestore(authResult.license.feedId);
      sendJson(res, 200, {
        authorized: true,
        count: releases.length,
        releases,
      });
    } catch (err) {
      sendJson(res, 502, {
        authorized: false,
        error: err instanceof Error ? err.message : 'Failed to load changelog',
      });
    }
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
