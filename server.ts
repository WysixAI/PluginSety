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
