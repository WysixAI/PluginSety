/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { IncomingMessage, ServerResponse } from 'node:http';
import { applySameOriginCors, readJsonBody, sendJson } from '../../lib/pluginApi.mjs';
import { verifyOwnerBearerToken } from '../../lib/aiGenerator.mjs';
import { runSkillCreatorStream, type SkillCreatorModelInput } from '../../lib/skillCreator.mjs';

export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  if (applySameOriginCors(req, res)) return;

  if (req.method !== 'POST') {
    sendJson(res, 405, { ok: false, error: 'Method not allowed' });
    return;
  }

  const auth = await verifyOwnerBearerToken(req);
  if (!auth.ok) {
    sendJson(res, auth.status, { ok: false, error: auth.error });
    return;
  }

  let body: Record<string, unknown> = {};
  try {
    body = (await readJsonBody(req)) as Record<string, unknown>;
  } catch {
    sendJson(res, 400, { ok: false, error: 'Nieprawidłowe dane żądania JSON.' });
    return;
  }

  const abortController = new AbortController();
  req.on('close', () => {
    if (!res.writableEnded) abortController.abort();
  });

  res.statusCode = 200;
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
      error: err instanceof Error ? err.message : 'Błąd wewnętrzny podczas tworzenia skilla.',
    });
  } finally {
    if (!res.writableEnded) {
      res.end();
    }
  }
}
