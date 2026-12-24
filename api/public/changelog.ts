/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  applySameOriginCors,
  authorizeRequest,
  fetchFeedChangelogFromFirestore,
  sendJson,
} from '../../lib/pluginApi';

export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  if (applySameOriginCors(req, res)) return;

  if (req.method !== 'GET') {
    sendJson(res, 405, { authorized: false, error: 'Method not allowed' });
    return;
  }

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
}
