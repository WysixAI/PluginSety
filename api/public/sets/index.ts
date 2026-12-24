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

    const sets = await fetchFeedSetsFromFirestore(authResult.license.feedId);
    sendJson(res, 200, {
      authorized: true,
      count: sets.length,
      sets,
    });
  } catch (err) {
    sendJson(res, 500, {
      authorized: false,
      error: err instanceof Error ? err.message : 'Internal server error',
    });
  }
}
