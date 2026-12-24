/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  applySameOriginCors,
  buildVerifySuccessResponse,
  extractServerId,
  sendJson,
  verifyAndBindLicense,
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
    const key = extractParam(req, 'key');
    const urlObj = new URL(req.url ?? '/', 'http://localhost');
    const queryServerId = urlObj.searchParams.get('serverId') ?? '';
    const serverId = extractServerId(req, queryServerId);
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
  } catch (err) {
    sendJson(res, 500, {
      valid: false,
      authorized: false,
      error: err instanceof Error ? err.message : 'Internal server error',
    });
  }
}
