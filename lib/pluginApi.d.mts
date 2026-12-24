/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { IncomingMessage, ServerResponse } from 'node:http';

export const LICENSE_KEY_REGEX: RegExp;
export const SAFE_SERVER_ID_REGEX: RegExp;

export interface VerifiedLicenseData {
  key: string;
  feedId: string;
  note: string;
  durationPreset: string;
  durationLabel: string;
  createdAt: string;
  expiresAt: string;
  boundServerId: string;
  boundAt: string | null;
}

export type AuthCheckResult =
  | { ok: true; license: VerifiedLicenseData }
  | { ok: false; status: number; error: string };

export function extractServerId(req: IncomingMessage, explicitServerId?: string): string;

export function createSessionToken(
  licenseKey: string,
  expiresAtIso: string,
  serverId?: string,
): {
  token: string;
  sessionExpiresAt: string;
};

export function fetchActiveLicenseFromFirestore(rawKey: string): Promise<AuthCheckResult>;

export function verifyAndBindLicense(
  rawKey: string,
  rawServerId: string,
): Promise<AuthCheckResult>;

export function authorizeRequest(req: IncomingMessage): Promise<AuthCheckResult>;

export function fetchFeedSetsFromFirestore(
  feedId: string,
): Promise<Array<Record<string, unknown>>>;

export function fetchFeedChangelogFromFirestore(
  feedId: string,
): Promise<Array<Record<string, unknown>>>;

export function applySameOriginCors(req: IncomingMessage, res: ServerResponse): boolean;

export function sendJson(res: ServerResponse, status: number, payload: unknown): void;

export function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown>>;

export function buildVerifySuccessResponse(
  license: VerifiedLicenseData,
): Record<string, unknown>;
