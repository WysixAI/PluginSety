/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export type AiProviderId = 'xkiro' | 'openrouter';

export interface AiModelOption {
  id: string;
  label: string;
}

export interface AiProviderOption {
  id: AiProviderId;
  label: string;
  models: AiModelOption[];
}

export const AI_PROVIDERS: AiProviderOption[] = [
  {
    id: 'xkiro',
    label: 'Xkiro',
    models: [
      { id: 'qwen/qwen3.8-max:free', label: 'qwen/qwen3.8-max:free' },
      { id: 'qwen/qwen3.7-flash:free', label: 'qwen/qwen3.7-flash:free' },
      { id: 'stealth/crux-alpha:free', label: 'stealth/crux-alpha:free' },
      { id: 'cohere/command-a-plus', label: 'cohere/command-a-plus' },
    ],
  },
  {
    id: 'openrouter',
    label: 'OpenRouter',
    models: [
      {
        id: 'perplexity/pplx-decider-flash-v1.3:free',
        label: 'perplexity/pplx-decider-flash-v1.3:free',
      },
      {
        id: 'nvidia/nemotron-3.5-super-vl:free',
        label: 'nvidia/nemotron-3.5-super-vl:free',
      },
      {
        id: 'nvidia/nemotron-3.5-lightning:free',
        label: 'nvidia/nemotron-3.5-lightning:free',
      },
      { id: 'z-ai/glm-5.3:free', label: 'z-ai/glm-5.3:free' },
      { id: 'google/gemma-4-26b-a4b-it:free', label: 'google/gemma-4-26b-a4b-it:free' },
      { id: 'liquid/lfm-3-1.7b:free', label: 'liquid/lfm-3-1.7b:free' },
    ],
  },
];
