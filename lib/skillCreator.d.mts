/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export interface SkillCreatorModelInput {
  provider: string;
  model: string;
}

export interface SkillReferenceFile {
  filename: string;
  title: string;
  sourceUrl: string;
  modelUsed: string;
  content: string;
}

export interface SkillCreatorResult {
  skillName: string;
  slug: string;
  finalSkillMd: string;
  readmeTxt: string;
  sourcesJson: string;
  referenceFiles: SkillReferenceFile[];
  stats: {
    totalSources: number;
    totalFilesRead: number;
    totalModelsUsed: number;
    durationMs: number;
    mergeModelUsed: string;
  };
}

export type SkillCreatorStreamEvent =
  | { type: 'phase'; phase: 'fetching' | 'analyzing' | 'merging' | 'done' }
  | { type: 'log'; level: 'info' | 'fetch' | 'model' | 'merge' | 'ok' | 'warn' | 'err'; message: string; ts: string }
  | { type: 'worker'; modelId: string; status: 'idle' | 'busy' | 'done' | 'error'; detail?: string }
  | { type: 'result'; result: SkillCreatorResult }
  | { type: 'error'; error: string };

export function slugifySkillName(name: string): string;

export function runSkillCreatorStream(params: {
  skillName: string;
  goal?: string;
  urls: string[];
  selectedModels?: SkillCreatorModelInput[];
  onEvent: (event: SkillCreatorStreamEvent) => void;
  signal?: AbortSignal;
}): Promise<void>;
