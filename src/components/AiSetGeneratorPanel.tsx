/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useState, type FormEvent } from 'react';
import { motion } from 'motion/react';
import { AlertCircle, Check, Loader2, Sparkles } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { sanitizeSlotData } from '../data/creatorStorage';
import { isServerSymbolId } from '../data/serverSymbols';
import { AI_PROVIDERS, type AiProviderId } from '../lib/aiModels';
import type { ServerSetItem, SlotItemData } from '../types/creator';

interface AiSetGeneratorPanelProps {
  serverName: string;
  onSetsGenerated: (sets: ServerSetItem[]) => void;
}

function generateId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export function AiSetGeneratorPanel({
  serverName,
  onSetsGenerated,
}: AiSetGeneratorPanelProps) {
  const { user } = useAuth();
  const [provider, setProvider] = useState<AiProviderId>('xkiro');
  const [model, setModel] = useState<string>(AI_PROVIDERS[0].models[0].id);
  const [count, setCount] = useState<number>(1);
  const [prompt, setPrompt] = useState<string>('');
  const [isGenerating, setIsGenerating] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const activeProvider =
    AI_PROVIDERS.find((item) => item.id === provider) ?? AI_PROVIDERS[0];

  const handleProviderChange = (nextProvider: AiProviderId) => {
    setProvider(nextProvider);
    const found = AI_PROVIDERS.find((item) => item.id === nextProvider);
    if (found && found.models.length > 0) {
      setModel(found.models[0].id);
    }
    setError(null);
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const trimmedPrompt = prompt.trim();
    if (!trimmedPrompt || isGenerating) return;

    setError(null);
    setSuccessMessage(null);

    if (!user) {
      setError('Zaloguj się kontem właściciela, aby użyć generatora AI.');
      return;
    }

    setIsGenerating(true);
    try {
      const idToken = await user.getIdToken();
      const response = await fetch('/api/ai/generate-set', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          provider,
          model,
          prompt: trimmedPrompt,
          count,
          serverName,
        }),
      });

      let payload: {
        ok?: boolean;
        error?: string;
        sets?: Array<Record<string, unknown>>;
      } | null = null;
      try {
        payload = (await response.json()) as {
          ok?: boolean;
          error?: string;
          sets?: Array<Record<string, unknown>>;
        };
      } catch {
        payload = null;
      }

      if (!response.ok || !payload?.ok || !Array.isArray(payload.sets)) {
        setError(
          payload?.error ||
            `Błąd generowania (HTTP ${response.status}). Sprawdź konfigurację klucza API na serwerze.`,
        );
        return;
      }

      const validSets: ServerSetItem[] = [];
      for (const rawSet of payload.sets) {
        if (!rawSet || typeof rawSet !== 'object') continue;
        const name = typeof rawSet.name === 'string' ? rawSet.name.trim() : '';
        if (!name) continue;
        const slots: Record<number, SlotItemData> = {};
        if (typeof rawSet.slots === 'object' && rawSet.slots !== null) {
          for (const [key, value] of Object.entries(rawSet.slots as Record<string, unknown>)) {
            const idx = Number.parseInt(key, 10);
            if (!Number.isNaN(idx) && idx >= 0 && idx < 27) {
              slots[idx] = sanitizeSlotData(value);
            }
          }
        }
        if (Object.keys(slots).length === 0) continue;
        validSets.push({
          id: typeof rawSet.id === 'string' && rawSet.id ? rawSet.id : generateId(),
          name,
          symbolId: isServerSymbolId(rawSet.symbolId) ? rawSet.symbolId : 'layers',
          createdAt:
            typeof rawSet.createdAt === 'number' && Number.isFinite(rawSet.createdAt)
              ? rawSet.createdAt
              : Date.now(),
          slots,
        });
      }

      if (validSets.length === 0) {
        setError('Model nie zwrócił żadnych poprawnych setów. Spróbuj doprecyzować opis.');
        return;
      }

      onSetsGenerated(validSets);
      setSuccessMessage(
        validSets.length === 1
          ? `Dodano set: ${validSets[0].name}`
          : `Dodano ${validSets.length} sety: ${validSets.map((s) => s.name).join(', ')}`,
      );
      setPrompt('');
    } catch {
      setError('Nie udało się połączyć z serwerem generatora AI.');
    } finally {
      setIsGenerating(false);
    }
  };

  return (
    <section
      aria-label="AI Generator setów"
      className="ui-stroke-panel mt-8 rounded-xl bg-[#14171F]/90 border border-white/[0.08] p-5 sm:p-6"
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-5">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-[#668CFF]/15 text-[#668CFF] border border-[#668CFF]/25 shrink-0">
            <Sparkles className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <h2 className="text-sm sm:text-base font-bold text-zinc-100 leading-tight">
              AI Generator
            </h2>
            <p className="text-xs text-zinc-500 truncate">
              Wygeneruj sety przy pomocy AI dla serwera {serverName}
            </p>
          </div>
        </div>

        {/* Provider Switcher */}
        <div
          role="radiogroup"
          aria-label="Dostawca modelu AI"
          className="inline-flex items-center p-0.5 rounded-lg bg-[#0E1014] border border-white/[0.08] self-start sm:self-auto shrink-0"
        >
          {AI_PROVIDERS.map((option) => {
            const isSelected = provider === option.id;
            return (
              <button
                key={option.id}
                type="button"
                role="radio"
                aria-checked={isSelected}
                onClick={() => handleProviderChange(option.id)}
                className={`relative px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                  isSelected ? 'text-zinc-100' : 'text-zinc-500 hover:text-zinc-300'
                }`}
              >
                {isSelected && (
                  <motion.span
                    layoutId="ai-provider-pill"
                    transition={{ type: 'spring', stiffness: 450, damping: 34 }}
                    aria-hidden="true"
                    className="absolute inset-0 rounded-md bg-white/[0.1] border border-[#668CFF]/35"
                  />
                )}
                <span className="relative z-10">{option.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-[1fr_110px] gap-3">
          <div>
            <label
              htmlFor="ai-model-select"
              className="block text-xs font-medium text-zinc-400 mb-1.5"
            >
              Model ({activeProvider.label})
            </label>
            <select
              id="ai-model-select"
              value={model}
              onChange={(event) => setModel(event.target.value)}
              disabled={isGenerating}
              className="w-full min-h-[38px] px-3 py-1.5 rounded-lg bg-[#0E1014] border border-white/[0.1] text-xs font-mono text-zinc-100 focus:outline-none focus:border-[#668CFF] transition-colors disabled:opacity-50"
            >
              {activeProvider.models.map((item) => (
                <option key={item.id} value={item.id} className="bg-[#14171F]">
                  {item.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="ai-set-count"
              className="block text-xs font-medium text-zinc-400 mb-1.5"
            >
              Ilość setów
            </label>
            <select
              id="ai-set-count"
              value={count}
              onChange={(event) => setCount(Number(event.target.value))}
              disabled={isGenerating}
              className="w-full min-h-[38px] px-3 py-1.5 rounded-lg bg-[#0E1014] border border-white/[0.1] text-xs tabular-nums text-zinc-100 focus:outline-none focus:border-[#668CFF] transition-colors disabled:opacity-50"
            >
              <option value={1} className="bg-[#14171F]">
                1 set
              </option>
              <option value={2} className="bg-[#14171F]">
                2 sety
              </option>
              <option value={3} className="bg-[#14171F]">
                3 sety
              </option>
            </select>
          </div>
        </div>

        <div>
          <label
            htmlFor="ai-set-prompt"
            className="block text-xs font-medium text-zinc-400 mb-1.5"
          >
            Opis setów do wygenerowania
          </label>
          <textarea
            id="ai-set-prompt"
            rows={3}
            value={prompt}
            onChange={(event) => setPrompt(event.target.value)}
            disabled={isGenerating}
            maxLength={1200}
            placeholder="Np. Stwórz świąteczny set 4/3 z głową bałwana, mieczem Sharpness 5, kilofem Efficiency 5 i kolorowym lore w odcieniach błękitu..."
            className="w-full px-3.5 py-2.5 rounded-lg bg-[#0E1014] border border-white/[0.1] text-sm text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-[#668CFF] transition-colors resize-none disabled:opacity-50"
          />
        </div>

        {error && (
          <div className="rounded-lg bg-red-500/10 border border-red-500/25 px-3.5 py-2.5 text-xs text-red-300 flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" strokeWidth={1.75} aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}

        {successMessage && (
          <div className="rounded-lg bg-emerald-500/10 border border-emerald-500/25 px-3.5 py-2.5 text-xs text-emerald-300 flex items-start gap-2">
            <Check className="w-4 h-4 shrink-0 mt-0.5" strokeWidth={1.75} aria-hidden="true" />
            <span>{successMessage}</span>
          </div>
        )}

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
          <p className="text-[11px] text-zinc-500">
            Wygenerowane sety trafiają bezpośrednio do listy powyżej. Klucze API działają wyłącznie po stronie serwera.
          </p>
          <button
            type="submit"
            disabled={isGenerating || prompt.trim().length < 3}
            className="wyx-btn-textured ui-btn-shimmer inline-flex items-center justify-center gap-2 min-h-[38px] px-4 py-2 rounded-lg bg-[#668CFF] text-zinc-950 hover:bg-[#7A9BFF] disabled:opacity-40 disabled:cursor-not-allowed text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
          >
            {isGenerating ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin shrink-0" strokeWidth={2} aria-hidden="true" />
                <span>Generowanie...</span>
              </>
            ) : (
              <>
                <Sparkles className="w-4 h-4 shrink-0" strokeWidth={2} aria-hidden="true" />
                <span>Wygeneruj sety</span>
              </>
            )}
          </button>
        </div>
      </form>
    </section>
  );
}
