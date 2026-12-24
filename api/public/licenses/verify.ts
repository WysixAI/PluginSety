/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  applySameOriginCors,
  buildVerifySuccessResponse,
  fetchActiveLicenseFromFirestore,
  readJsonBody,
  sendJson,
} from '../../../lib/pluginApi.mjs';

export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  if (applySameOriginCors(req, res)) return;

  if (req.method !== 'POST') {
    sendJson(res, 405, { authorized: false, error: 'Method not allowed' });
    return;
  }

  try {
    const body = await readJsonBody(req);
    const key = typeof body.key === 'string' ? body.key : '';
    const result = await fetchActiveLicenseFromFirestore(key);
    if (!result.ok) {
      sendJson(res, result.status, {
        valid: false,
        authorized: false,
        error: result.error,
      });
      return;
    }

    sendJson(res, 200, buildVerifySuccessResponse(result.license));
  } catch (err) {
    sendJson(res, 500, {
      valid: false,
      authorized: false,
      error: err instanceof Error ? err.message : 'Internal server error',
    });
  }
}
