/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { IncomingMessage, ServerResponse } from 'node:http';
import { applySameOriginCors, readJsonBody, sendJson } from '../../lib/pluginApi.mjs';
import { generateSetsWithAi, verifyOwnerBearerToken } from '../../lib/aiGenerator.mjs';

export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  if (applySameOriginCors(req, res)) return;

  if (req.method !== 'POST') {
    sendJson(res, 405, { ok: false, error: 'Method not allowed' });
    return;
  }

  try {
    const auth = await verifyOwnerBearerToken(req);
    if (!auth.ok) {
      sendJson(res, auth.status, { ok: false, error: auth.error });
      return;
    }

    const body = await readJsonBody(req);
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
}
