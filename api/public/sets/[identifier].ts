/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  applySameOriginCors,
  authorizeRequest,
  fetchFeedSetsFromFirestore,
  sendJson,
} from '../../../lib/pluginApi.mjs';

function extractParam(req: IncomingMessage, name: string): string {
  const maybeReq = req as IncomingMessage & { query?: Record<string, string | string[]> };
  const fromQuery = maybeReq.query?.[name];
  if (typeof fromQuery === 'string') return fromQuery;
  if (Array.isArray(fromQuery) && fromQuery[0]) return fromQuery[0];

  const urlPath = (req.url ?? '').split('?')[0];
  return decodeURIComponent(urlPath.split('/').pop() ?? '');
}

export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  if (applySameOriginCors(req, res)) return;

  if (req.method !== 'GET') {
    sendJson(res, 405, { authorized: false, error: 'Method not allowed' });
    return;
  }

  try {
    const authResult = await authorizeRequest(req);
    if (!authResult.ok) {
      sendJson(res, authResult.status, { authorized: false, error: authResult.error });
      return;
    }

    const identifier = extractParam(req, 'identifier');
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
    sendJson(res, 500, {
      authorized: false,
      error: err instanceof Error ? err.message : 'Internal server error',
    });
  }
}
