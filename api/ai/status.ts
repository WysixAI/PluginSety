/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { IncomingMessage, ServerResponse } from 'node:http';
import { applySameOriginCors, sendJson } from '../../lib/pluginApi.mjs';
import { getAiProviderStatus, verifyOwnerBearerToken } from '../../lib/aiGenerator.mjs';

export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  if (applySameOriginCors(req, res)) return;

  if (req.method !== 'GET') {
    sendJson(res, 405, { ok: false, error: 'Method not allowed' });
    return;
  }

  const auth = await verifyOwnerBearerToken(req);
  if (!auth.ok) {
    sendJson(res, auth.status, { ok: false, error: auth.error });
    return;
  }

  sendJson(res, 200, { ok: true, providers: getAiProviderStatus() });
}
