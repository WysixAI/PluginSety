/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  AlertCircle,
  Archive,
  Blocks,
  Check,
  Copy,
  Download,
  FileText,
  Link2,
  Loader2,
  Play,
  Plus,
  Square,
  Terminal,
  Trash2,
} from 'lucide-react';
import { AI_PROVIDERS, type AiProviderId } from '../lib/aiModels';
import { useAuth } from '../contexts/AuthContext';
import {
  createSavedSkillRecord,
  loadSavedSkills,
  persistSavedSkills,
  triggerDownloadTxt,
  triggerDownloadZip,
  type SavedSkillRecord,
} from '../data/skillLibraryStorage';
import { SkillLibrarySection } from './SkillLibrarySection';

type PipelinePhase = 'idle' | 'fetching' | 'analyzing' | 'merging' | 'done' | 'error';

type LogLevel = 'info' | 'fetch' | 'model' | 'merge' | 'ok' | 'warn' | 'err';

interface TerminalLogEntry {
  id: string;
  level: LogLevel;
  message: string;
  ts: string;
}

interface WorkerState {
  status: 'idle' | 'busy' | 'done' | 'error';
  detail: string;
}

interface ReferenceFile {
  filename: string;
  title: string;
  sourceUrl: string;
  modelUsed: string;
  content: string;
}

interface SkillResult {
  skillName: string;
  slug: string;
  finalSkillMd: string;
  readmeTxt: string;
  sourcesJson: string;
  referenceFiles: ReferenceFile[];
  stats: {
    totalSources: number;
    totalFilesRead: number;
    totalModelsUsed: number;
    durationMs: number;
    mergeModelUsed: string;
  };
}

interface FlatModelOption {
  id: string;
  provider: AiProviderId;
  providerLabel: string;
  model: string;
}

const ALL_MODELS: FlatModelOption[] = AI_PROVIDERS.flatMap((provider) =>
  provider.models.map((m) => ({
    id: `${provider.id}:${m.id}`,
    provider: provider.id,
    providerLabel: provider.label,
    model: m.id,
  })),
);

const DEFAULT_SELECTED_IDS = [
  'xkiro:qwen/qwen3.8-max:free',
  'xkiro:qwen/qwen3.7-flash:free',
  'openrouter:z-ai/glm-5.3:free',
  'openrouter:nvidia/nemotron-3.5-lightning:free',
];

const PHASE_STEPS: ReadonlyArray<{ id: Exclude<PipelinePhase, 'idle' | 'error'>; label: string }> = [
  { id: 'fetching', label: '1. Pobieranie linków' },
  { id: 'analyzing', label: '2. Praca równoległa' },
  { id: 'merging', label: '3. Synteza skilla' },
  { id: 'done', label: '4. Gotowe' },
];

const LEVEL_BADGE_STYLE: Record<LogLevel, string> = {
  info: 'text-zinc-400',
  fetch: 'text-sky-400',
  model: 'text-[#8BA8FF]',
  merge: 'text-indigo-300',
  ok: 'text-emerald-400',
  warn: 'text-amber-400',
  err: 'text-red-400',
};

const LEVEL_LABEL: Record<LogLevel, string> = {
  info: 'INFO ',
  fetch: 'FETCH',
  model: 'MODEL',
  merge: 'MERGE',
  ok: 'OK   ',
  warn: 'WARN ',
  err: 'ERR  ',
};

function formatClock(iso: string): string {
  try {
    const d = new Date(iso);
    return d.toLocaleTimeString('pl-PL', { hour12: false });
  } catch {
    return '--:--:--';
  }
}

const LogRow = memo(function LogRow({ entry }: { entry: TerminalLogEntry }) {
  return (
    <div className="flex items-start gap-2.5 break-words">
      <span className="text-zinc-600 tabular-nums shrink-0">{formatClock(entry.ts)}</span>
      <span className={`${LEVEL_BADGE_STYLE[entry.level]} font-semibold shrink-0`}>
        {LEVEL_LABEL[entry.level]}
      </span>
      <span className="text-zinc-200 min-w-0 flex-1 whitespace-pre-wrap">{entry.message}</span>
    </div>
  );
});

export function SkillCreatorView() {
  const { user } = useAuth();

  const [skillName, setSkillName] = useState('');
  const [goal, setGoal] = useState('');
  const [urls, setUrls] = useState<string[]>(['']);
  const [selectedModelIds, setSelectedModelIds] = useState<string[]>(DEFAULT_SELECTED_IDS);
  const [activeProviderTab, setActiveProviderTab] = useState<AiProviderId | 'all'>('all');
  const [providerStatus, setProviderStatus] = useState<{ xkiro: boolean; openrouter: boolean } | null>(
    null,
  );

  const [phase, setPhase] = useState<PipelinePhase>('idle');
  const [isRunning, setIsRunning] = useState(false);
  const [logs, setLogs] = useState<TerminalLogEntry[]>([]);
  const [workers, setWorkers] = useState<Record<string, WorkerState>>({});
  const [result, setResult] = useState<SkillResult | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [previewTab, setPreviewTab] = useState<'skill' | 'files'>('skill');
  const [copiedKey, setCopiedKey] = useState<'skill' | 'logs' | null>(null);
  const [isZipping, setIsZipping] = useState(false);
  const [savedSkills, setSavedSkills] = useState<SavedSkillRecord[]>(() => loadSavedSkills());

  const abortRef = useRef<AbortController | null>(null);
  const logEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    logEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [logs.length]);

  useEffect(() => {
    let active = true;
    const loadStatus = async () => {
      if (!user) return;
      try {
        const token = await user.getIdToken();
        const res = await fetch('/api/ai/status', {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!res.ok) return;
        const data = (await res.json()) as {
          ok?: boolean;
          providers?: { xkiro: boolean; openrouter: boolean };
        };
        if (active && data.ok && data.providers) {
          setProviderStatus(data.providers);
        }
      } catch {
        // Ignore status probe errors
      }
    };
    void loadStatus();
    return () => {
      active = false;
    };
  }, [user]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const appendLog = useCallback((level: LogLevel, message: string, ts?: string) => {
    setLogs((prev) => [
      ...prev,
      {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        level,
        message,
        ts: ts || new Date().toISOString(),
      },
    ]);
  }, []);

  const handleAddSavedSkill = useCallback((skill: SavedSkillRecord) => {
    setSavedSkills((prev) => {
      const next = [skill, ...prev];
      persistSavedSkills(next);
      return next;
    });
  }, []);

  const handleUpdateSavedSkill = useCallback(
    (
      id: string,
      patch: Partial<Pick<SavedSkillRecord, 'skillName' | 'slug' | 'finalSkillMd'>>,
    ) => {
      setSavedSkills((prev) => {
        const next = prev.map((item) =>
          item.id === id ? { ...item, ...patch, updatedAt: new Date().toISOString() } : item,
        );
        persistSavedSkills(next);
        return next;
      });
    },
    [],
  );

  const handleDeleteSavedSkill = useCallback((id: string) => {
    setSavedSkills((prev) => {
      const next = prev.filter((item) => item.id !== id);
      persistSavedSkills(next);
      return next;
    });
  }, []);

  const toggleModel = (modelId: string) => {
    setSelectedModelIds((prev) =>
      prev.includes(modelId) ? prev.filter((id) => id !== modelId) : [...prev, modelId],
    );
  };

  const handleAddUrl = () => {
    if (urls.length >= 8) return;
    setUrls((prev) => [...prev, '']);
  };

  const handleChangeUrl = (index: number, value: string) => {
    setUrls((prev) => prev.map((u, i) => (i === index ? value : u)));
  };

  const handleRemoveUrl = (index: number) => {
    setUrls((prev) => (prev.length === 1 ? [''] : prev.filter((_, i) => i !== index)));
  };

  const cleanUrls = useMemo(
    () => urls.map((u) => u.trim()).filter((u) => u.length > 0),
    [urls],
  );

  const visibleProviders = useMemo(
    () =>
      activeProviderTab === 'all'
        ? AI_PROVIDERS
        : AI_PROVIDERS.filter((p) => p.id === activeProviderTab),
    [activeProviderTab],
  );

  const handleCopy = async (text: string, key: 'skill' | 'logs') => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey((curr) => (curr === key ? null : curr)), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  const handleDownloadTxt = () => {
    if (!result) return;
    triggerDownloadTxt(result.slug, result.finalSkillMd);
  };

  const handleDownloadZip = async () => {
    if (!result) return;
    setIsZipping(true);
    try {
      await triggerDownloadZip(result);
    } finally {
      setIsZipping(false);
    }
  };

  const handleStart = async () => {
    if (!user) {
      setErrorMsg('Zaloguj się kontem właściciela, aby uruchomić Skill Creator.');
      return;
    }
    if (skillName.trim().length < 2) {
      setErrorMsg('Podaj nazwę skilla (minimum 2 znaki).');
      return;
    }
    if (cleanUrls.length === 0) {
      setErrorMsg('Dodaj przynajmniej jeden link źródłowy (np. repozytorium GitHub).');
      return;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setErrorMsg(null);
    setResult(null);
    setLogs([]);
    setWorkers({});
    setPreviewTab('skill');
    setPhase('fetching');
    setIsRunning(true);

    const selectedModels = ALL_MODELS.filter((m) => selectedModelIds.includes(m.id)).map((m) => ({
      provider: m.provider,
      model: m.model,
    }));

    try {
      const token = await user.getIdToken();
      const response = await fetch('/api/ai/create-skill', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        signal: controller.signal,
        body: JSON.stringify({
          skillName: skillName.trim(),
          goal: goal.trim(),
          urls: cleanUrls,
          selectedModels,
        }),
      });

      if (!response.ok) {
        let serverError = `HTTP ${response.status}`;
        try {
          const data = (await response.json()) as { error?: string };
          if (data.error) serverError = data.error;
        } catch {
          // Keep status code
        }
        throw new Error(serverError);
      }

      if (!response.body) {
        throw new Error('Brak strumienia odpowiedzi z serwera.');
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() ?? '';

        for (const rawLine of lines) {
          const trimmed = rawLine.trim();
          if (!trimmed) continue;
          let event: {
            type?: string;
            phase?: PipelinePhase;
            level?: LogLevel;
            message?: string;
            ts?: string;
            modelId?: string;
            status?: WorkerState['status'];
            detail?: string;
            result?: SkillResult;
            error?: string;
          };
          try {
            event = JSON.parse(trimmed);
          } catch {
            continue;
          }

          if (event.type === 'phase' && event.phase) {
            setPhase(event.phase);
          } else if (event.type === 'log' && event.message) {
            appendLog(event.level ?? 'info', event.message, event.ts);
          } else if (event.type === 'worker' && event.modelId && event.status) {
            setWorkers((prev) => ({
              ...prev,
              [event.modelId!]: { status: event.status!, detail: event.detail ?? '' },
            }));
          } else if (event.type === 'result' && event.result) {
            setResult(event.result);
            setPhase('done');
            handleAddSavedSkill(createSavedSkillRecord(event.result));
            appendLog('ok', `Zapisano „${event.result.skillName}” w Bibliotece skilli.`);
          } else if (event.type === 'error' && event.error) {
            setErrorMsg(event.error);
            setPhase('error');
            appendLog('err', event.error);
          }
        }
      }
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        appendLog('warn', 'Proces został zatrzymany przez użytkownika.');
        setPhase('idle');
      } else {
        const msg = err instanceof Error ? err.message : 'Nieznany błąd podczas tworzenia skilla.';
        setErrorMsg(msg);
        setPhase('error');
        appendLog('err', msg);
      }
    } finally {
      setIsRunning(false);
      abortRef.current = null;
    }
  };

  const phaseIndex = PHASE_STEPS.findIndex((s) => s.id === phase);

  return (
    <section
      aria-label="Skill Creator"
      className="h-full w-full px-4 py-5 sm:px-6 sm:py-7 lg:px-10 lg:py-8 overflow-y-auto"
    >
      <div className="w-full space-y-6">
        {/* Header matching Publish & Creator style */}
        <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <span className="inline-flex items-center justify-center w-9 h-9 rounded-lg bg-[#668CFF]/15 text-[#8BA8FF] border border-[#668CFF]/30 shrink-0">
              <Blocks className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <div className="flex items-baseline gap-3 flex-wrap">
                <h1 className="text-xl font-bold tracking-[-0.01em] text-zinc-100">
                  Skill Creator
                </h1>
                <span className="text-xs text-zinc-500 tabular-nums">
                  {cleanUrls.length} {cleanUrls.length === 1 ? 'link' : 'linki'} ·{' '}
                  {selectedModelIds.length} modeli w puli
                </span>
              </div>
              <p className="text-xs text-zinc-500 mt-0.5 truncate">
                Równoległa analiza linków i repozytoriów przez pierwszy wolny model, połączona w jeden plik .txt lub .zip
              </p>
            </div>
          </div>

          {providerStatus && (
            <div className="flex items-center gap-2.5 text-xs text-zinc-500 shrink-0">
              <span className={providerStatus.xkiro ? 'text-emerald-400' : 'text-zinc-500'}>
                Xkiro: {providerStatus.xkiro ? 'gotowy' : 'brak klucza'}
              </span>
              <span aria-hidden="true">·</span>
              <span className={providerStatus.openrouter ? 'text-emerald-400' : 'text-zinc-500'}>
                OpenRouter: {providerStatus.openrouter ? 'gotowy' : 'brak klucza'}
              </span>
            </div>
          )}
        </header>

        {/* Main 2-column studio layout */}
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
          {/* Left: Form Panel in exact WYX GUI Studio style */}
          <div className="xl:col-span-5 ui-stroke-panel rounded-xl bg-[#14171F]/90 border border-white/[0.08] p-5 sm:p-6 space-y-5">
            {/* Skill name */}
            <div>
              <label
                htmlFor="sc-skill-name"
                className="block text-xs font-medium text-zinc-400 mb-1.5"
              >
                Nazwa skilla
              </label>
              <input
                id="sc-skill-name"
                type="text"
                value={skillName}
                onChange={(e) => setSkillName(e.target.value)}
                disabled={isRunning}
                placeholder="np. Roblox Master Skills"
                className="w-full min-h-[40px] px-3.5 py-2 rounded-lg bg-[#0E1014] border border-white/[0.1] text-sm text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-[#668CFF] transition-colors disabled:opacity-50"
              />
            </div>

            {/* Source URLs */}
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-zinc-400">
                  Linki źródłowe (max 8)
                </span>
                <button
                  type="button"
                  disabled={isRunning || urls.length >= 8}
                  onClick={handleAddUrl}
                  className="wyx-btn-dark-textured ui-stroke-hover inline-flex items-center gap-1.5 h-7 px-2.5 rounded-md bg-white/[0.06] hover:bg-white/[0.1] border border-white/[0.1] text-[11px] font-medium text-zinc-200 cursor-pointer disabled:opacity-40"
                >
                  <Plus className="w-3.5 h-3.5 shrink-0" strokeWidth={2} aria-hidden="true" />
                  <span>Dodaj link</span>
                </button>
              </div>

              <div className="space-y-2">
                {urls.map((url, idx) => (
                  <div key={idx} className="flex items-center gap-2">
                    <div className="relative flex-1 min-w-0">
                      <Link2
                        className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                      <input
                        type="url"
                        value={url}
                        disabled={isRunning}
                        onChange={(e) => handleChangeUrl(idx, e.target.value)}
                        placeholder="https://github.com/AshExplained/roblox-skills"
                        className="w-full min-h-[38px] pl-9 pr-3 py-1.5 rounded-lg bg-[#0E1014] border border-white/[0.1] text-xs font-mono text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-[#668CFF] transition-colors disabled:opacity-50"
                      />
                    </div>
                    <button
                      type="button"
                      disabled={isRunning || urls.length === 1}
                      onClick={() => handleRemoveUrl(idx)}
                      title="Usuń link"
                      aria-label="Usuń link"
                      className="ui-btn-icon inline-flex items-center justify-center w-9 h-9 rounded-lg border border-white/[0.08] bg-white/[0.03] text-zinc-400 hover:text-red-400 hover:bg-red-500/10 disabled:opacity-30 cursor-pointer shrink-0"
                    >
                      <Trash2 className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" />
                    </button>
                  </div>
                ))}
              </div>
            </div>

            {/* Optional merge instructions */}
            <div>
              <label htmlFor="sc-goal" className="block text-xs font-medium text-zinc-400 mb-1.5">
                Wytyczne łączenia (opcjonalnie)
              </label>
              <textarea
                id="sc-goal"
                rows={2}
                value={goal}
                disabled={isRunning}
                onChange={(e) => setGoal(e.target.value)}
                placeholder="Np. Połącz wszystkie zasady w jedną checklistę i zachowaj przykłady kodu Luau..."
                className="w-full px-3.5 py-2.5 rounded-lg bg-[#0E1014] border border-white/[0.1] text-xs text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-[#668CFF] transition-colors resize-none disabled:opacity-50"
              />
            </div>

            {/* Multi-model Pool with segmented filter pill matching AiSetGeneratorPanel */}
            <div className="pt-4 border-t border-white/[0.06] space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-medium text-zinc-400">
                  Pula modeli AI
                </span>
                <div
                  role="tablist"
                  aria-label="Filtr dostawcy modeli"
                  className="inline-flex items-center p-0.5 rounded-lg bg-[#0E1014] border border-white/[0.08]"
                >
                  {(
                    [
                      { id: 'all', label: 'Wszystkie' },
                      { id: 'xkiro', label: 'Xkiro' },
                      { id: 'openrouter', label: 'OpenRouter' },
                    ] as const
                  ).map((tab) => {
                    const isActive = activeProviderTab === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        role="tab"
                        aria-selected={isActive}
                        onClick={() => setActiveProviderTab(tab.id)}
                        className={`relative px-2.5 py-1 rounded-md text-[11px] font-medium whitespace-nowrap transition-colors cursor-pointer ${
                          isActive ? 'text-zinc-100' : 'text-zinc-500 hover:text-zinc-300'
                        }`}
                      >
                        {isActive && (
                          <motion.span
                            layoutId="sc-provider-filter-pill"
                            transition={{ type: 'spring', stiffness: 450, damping: 34 }}
                            aria-hidden="true"
                            className="absolute inset-0 rounded-md bg-white/[0.1] border border-[#668CFF]/35"
                          />
                        )}
                        <span className="relative z-10">{tab.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-3">
                {visibleProviders.map((provider) => {
                  const available = providerStatus ? providerStatus[provider.id] : true;
                  return (
                    <div key={provider.id} className="space-y-1.5">
                      <div className="flex items-center justify-between text-[11px] text-zinc-500">
                        <span>{provider.label}</span>
                        {!available && <span className="text-amber-400">brak klucza na serwerze</span>}
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {provider.models.map((m) => {
                          const id = `${provider.id}:${m.id}`;
                          const selected = selectedModelIds.includes(id);
                          return (
                            <button
                              key={id}
                              type="button"
                              disabled={isRunning}
                              onClick={() => toggleModel(id)}
                              className={`px-2.5 py-1 rounded-md border text-[11px] font-mono transition-colors cursor-pointer disabled:opacity-50 ${
                                selected
                                  ? 'wyx-btn-dark-textured bg-[#668CFF]/15 border-[#668CFF]/45 text-zinc-100'
                                  : 'bg-[#0E1014] border-white/[0.08] text-zinc-400 hover:text-zinc-200 hover:bg-white/[0.04]'
                              }`}
                            >
                              <span>{m.label}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {errorMsg && (
              <div className="rounded-lg bg-red-500/10 border border-red-500/25 px-3.5 py-2.5 text-xs text-red-300 flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" strokeWidth={1.75} aria-hidden="true" />
                <span>{errorMsg}</span>
              </div>
            )}

            {/* Primary CTA with subtle diagonal louver texture + shimmer */}
            <div className="pt-1">
              {isRunning ? (
                <button
                  type="button"
                  onClick={() => abortRef.current?.abort()}
                  className="wyx-btn-dark-textured w-full inline-flex items-center justify-center gap-2 min-h-[40px] px-4 py-2 rounded-lg bg-red-500/15 hover:bg-red-500/25 border border-red-500/35 text-xs font-semibold text-red-200 cursor-pointer transition-colors"
                >
                  <Square className="w-3.5 h-3.5 shrink-0" strokeWidth={2} aria-hidden="true" />
                  <span>Zatrzymaj proces</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void handleStart()}
                  className="wyx-btn-textured ui-btn-shimmer w-full inline-flex items-center justify-center gap-2 min-h-[40px] px-4 py-2 rounded-lg bg-[#668CFF] text-zinc-950 hover:bg-[#7A9BFF] text-xs font-semibold cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5 shrink-0" strokeWidth={2} aria-hidden="true" />
                  <span>Utwórz i połącz skill</span>
                </button>
              )}
            </div>
          </div>

          {/* Right: Pipeline Status + Textured Terminal + Package Output */}
          <div className="xl:col-span-7 space-y-4">
            {/* Pipeline stages */}
            <div className="ui-stroke-panel rounded-xl bg-[#13161D]/95 border border-white/[0.08] p-4 space-y-3">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {PHASE_STEPS.map((step, idx) => {
                  const isActive = phase === step.id;
                  const isDone = phase === 'done' || (phaseIndex >= 0 && idx < phaseIndex);
                  return (
                    <div
                      key={step.id}
                      className={`px-3 py-2 rounded-lg border text-[11px] font-medium flex items-center gap-1.5 whitespace-nowrap ${
                        isActive
                          ? 'bg-[#668CFF]/15 border-[#668CFF]/45 text-zinc-100'
                          : isDone
                            ? 'bg-emerald-500/10 border-emerald-500/25 text-emerald-300'
                            : 'bg-[#0E1014] border-white/[0.06] text-zinc-500'
                      }`}
                    >
                      {isActive && isRunning ? (
                        <Loader2 className="w-3 h-3 animate-spin text-[#8BA8FF] shrink-0" aria-hidden="true" />
                      ) : isDone ? (
                        <Check className="w-3 h-3 text-emerald-400 shrink-0" strokeWidth={2.5} aria-hidden="true" />
                      ) : null}
                      <span className="truncate">{step.label}</span>
                    </div>
                  );
                })}
              </div>

              {Object.keys(workers).length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-2 border-t border-white/[0.06]">
                  {Object.entries(workers).map(([modelId, state]) => {
                    const shortName = modelId.split(':').slice(1).join(':');
                    const colorClass =
                      state.status === 'busy'
                        ? 'border-[#668CFF]/45 bg-[#668CFF]/12 text-zinc-100'
                        : state.status === 'done'
                          ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                          : state.status === 'error'
                            ? 'border-amber-500/30 bg-amber-500/10 text-amber-300'
                            : 'border-white/[0.08] bg-[#0E1014] text-zinc-500';
                    return (
                      <div
                        key={modelId}
                        title={state.detail}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-[11px] font-mono ${colorClass}`}
                      >
                        {state.status === 'busy' && (
                          <Loader2 className="w-3 h-3 animate-spin shrink-0" aria-hidden="true" />
                        )}
                        <span className="truncate max-w-[200px]">{shortName}</span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Process Terminal */}
            <div className="rounded-xl bg-[#0B0D12] border border-white/[0.08] overflow-hidden flex flex-col">
              <div className="h-10 px-4 bg-[#13161D] border-b border-white/[0.06] flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-medium text-zinc-200">
                  <Terminal className="w-3.5 h-3.5 text-[#8BA8FF]" strokeWidth={1.75} aria-hidden="true" />
                  <span>Terminal procesu</span>
                  {logs.length > 0 && (
                    <span className="text-[11px] font-mono tabular-nums text-zinc-500">
                      · {logs.length} linii
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    disabled={logs.length === 0}
                    onClick={() =>
                      void handleCopy(
                        logs
                          .map((l) => `[${formatClock(l.ts)}] [${LEVEL_LABEL[l.level]}] ${l.message}`)
                          .join('\n'),
                        'logs',
                      )
                    }
                    title="Kopiuj logi"
                    aria-label="Kopiuj logi"
                    className="ui-btn-icon inline-flex items-center justify-center w-7 h-7 rounded-md text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.06] disabled:opacity-35 cursor-pointer"
                  >
                    {copiedKey === 'logs' ? (
                      <Check className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                    )}
                  </button>
                  <button
                    type="button"
                    disabled={logs.length === 0 || isRunning}
                    onClick={() => setLogs([])}
                    title="Wyczyść terminal"
                    aria-label="Wyczyść terminal"
                    className="ui-btn-icon inline-flex items-center justify-center w-7 h-7 rounded-md text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.06] disabled:opacity-35 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>

              <div className="h-[260px] overflow-y-auto p-4 font-mono text-[11.5px] leading-relaxed space-y-1">
                {logs.length === 0 ? (
                  <div className="text-zinc-600">
                    Oczekiwanie na uruchomienie... Wklej linki źródłowe i kliknij „Utwórz i połącz
                    skill”, aby zobaczyć pobieranie plików oraz pracę równoległych modeli na żywo.
                  </div>
                ) : (
                  logs.map((entry) => <LogRow key={entry.id} entry={entry} />)
                )}
                <div ref={logEndRef} />
              </div>
            </div>

            {/* Output Package & Download */}
            {result && (
              <div className="ui-stroke-panel rounded-xl bg-[#13161D]/95 border border-white/[0.08] overflow-hidden">
                <div className="px-5 py-4 border-b border-white/[0.06] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="min-w-0 space-y-0.5">
                    <div className="text-sm font-bold text-zinc-100 truncate">
                      {result.skillName}{' '}
                      <span className="font-mono text-xs text-zinc-500 font-normal">
                        ({result.slug})
                      </span>
                    </div>
                    <div className="text-xs text-zinc-500 tabular-nums">
                      {result.stats.totalSources} źródeł · {result.stats.totalFilesRead} plików ·{' '}
                      {result.stats.totalModelsUsed} modeli ·{' '}
                      {(result.stats.durationMs / 1000).toFixed(1)}s
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0 flex-wrap">
                    <button
                      type="button"
                      onClick={() => void handleCopy(result.finalSkillMd, 'skill')}
                      className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.08] text-xs font-medium text-zinc-200 cursor-pointer transition-colors"
                    >
                      {copiedKey === 'skill' ? (
                        <Check className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                      )}
                      <span>Kopiuj</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleDownloadTxt}
                      className="wyx-btn-dark-textured ui-stroke-hover inline-flex items-center gap-1.5 h-9 px-3 rounded-lg bg-white/[0.07] hover:bg-white/[0.12] border border-white/[0.1] text-xs font-medium text-zinc-100 cursor-pointer"
                    >
                      <FileText className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Pobierz .txt</span>
                    </button>
                    <button
                      type="button"
                      disabled={isZipping}
                      onClick={() => void handleDownloadZip()}
                      className="wyx-btn-textured ui-btn-shimmer inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-zinc-100 text-zinc-950 hover:bg-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                    >
                      {isZipping ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                      ) : (
                        <Archive className="w-3.5 h-3.5" aria-hidden="true" />
                      )}
                      <span>Pobierz .zip</span>
                    </button>
                  </div>
                </div>

                {/* Segmented preview tabs */}
                <div className="px-5 py-2.5 border-b border-white/[0.06] bg-[#0E1014]/50">
                  <div className="inline-flex items-center p-0.5 rounded-lg bg-[#0E1014] border border-white/[0.08]">
                    <button
                      type="button"
                      onClick={() => setPreviewTab('skill')}
                      className={`px-3 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                        previewTab === 'skill'
                          ? 'bg-white/[0.09] text-zinc-50'
                          : 'text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      SKILL.md
                    </button>
                    <button
                      type="button"
                      onClick={() => setPreviewTab('files')}
                      className={`px-3 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                        previewTab === 'files'
                          ? 'bg-white/[0.09] text-zinc-50'
                          : 'text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      Pliki w paczce ({result.referenceFiles.length + 3})
                    </button>
                  </div>
                </div>

                {previewTab === 'skill' ? (
                  <pre className="p-5 max-h-[380px] overflow-auto text-xs font-mono leading-relaxed text-zinc-200 whitespace-pre-wrap bg-[#0E1014]">
                    {result.finalSkillMd}
                  </pre>
                ) : (
                  <div className="p-5 space-y-2 bg-[#0E1014] text-xs">
                    {[
                      { path: `${result.slug}/SKILL.md`, note: 'Główny połączony skill' },
                      { path: `${result.slug}/README.txt`, note: 'Podsumowanie źródeł i paczki' },
                      {
                        path: `${result.slug}/sources.json`,
                        note: 'Lista przeanalizowanych plików i modeli',
                      },
                      ...result.referenceFiles.map((ref) => ({
                        path: `${result.slug}/${ref.filename}`,
                        note: `${ref.title} · ${ref.modelUsed}`,
                      })),
                    ].map((file) => (
                      <div
                        key={file.path}
                        className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-lg bg-[#14171F] border border-white/[0.06]"
                      >
                        <div className="min-w-0">
                          <div className="font-mono text-zinc-100 truncate">{file.path}</div>
                          <div className="text-[11px] text-zinc-500 truncate">{file.note}</div>
                        </div>
                        <Download className="w-3.5 h-3.5 text-[#8BA8FF] shrink-0" aria-hidden="true" />
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Biblioteka skilli below Skill Creator */}
        <div className="pt-2 border-t border-white/[0.06]">
          <SkillLibrarySection
            skills={savedSkills}
            onAddSkill={handleAddSavedSkill}
            onUpdateSkill={handleUpdateSavedSkill}
            onDeleteSkill={handleDeleteSavedSkill}
          />
        </div>
      </div>
    </section>
  );
}
