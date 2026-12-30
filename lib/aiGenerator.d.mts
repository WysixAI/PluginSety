/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { IncomingMessage } from 'node:http';

export type OwnerAuthResult =
  | { ok: true; email: string }
  | { ok: false; status: number; error: string };

export type AiGenerateResult =
  | {
      ok: true;
      provider: string;
      model: string;
      sets: Array<Record<string, unknown>>;
    }
  | { ok: false; status: number; error: string };

export function verifyOwnerBearerToken(req: IncomingMessage): Promise<OwnerAuthResult>;

export function getAiProviderStatus(): {
  xkiro: boolean;
  openrouter: boolean;
};

export function generateSetsWithAi(params: {
  provider: string;
  model: string;
  prompt: string;
  count?: number;
  serverName?: string;
}): Promise<AiGenerateResult>;
