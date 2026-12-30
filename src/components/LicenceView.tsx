/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  KeyRound,
  Plus,
  Search,
  Server,
  Shuffle,
  Trash2,
  Unlink,
  X,
} from 'lucide-react';
import { loadCreatorServers } from '../data/creatorStorage';
import {
  LICENSE_KEY_REGEX,
  createCloudLicense,
  deleteCloudLicense,
  ensureUserFeedId,
  listUserLicenses,
  resetCloudLicenseServer,
  type CloudLicenseRecord,
  type LicenseDurationPreset,
} from '../data/firestoreApi';
import { useAuth } from '../contexts/AuthContext';
import { CloudSignInCard } from './CloudSignInCard';

type CustomUnit = 'hours' | 'days' | 'weeks' | 'months' | 'years';
type CustomMode = 'duration' | 'date';
type StatusFilter = 'all' | 'active' | 'expired';

type LicenseRecord = CloudLicenseRecord;
const LICENSE_CHARSET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';

const DURATION_PRESETS: Array<{ id: LicenseDurationPreset; label: string; hint: string }> = [
  { id: '1D', label: '1D', hint: '24 godziny' },
  { id: '1Week', label: '1Week', hint: '7 dni' },
  { id: '1Month', label: '1Month', hint: '1 miesiąc' },
  { id: '1Year', label: '1Year', hint: '1 rok' },
  { id: 'Custom', label: 'Custom', hint: 'Własny czas' },
];

const CUSTOM_UNIT_LABELS: Record<CustomUnit, string> = {
  hours: 'Godzin',
  days: 'Dni',
  weeks: 'Tygodni',
  months: 'Miesięcy',
  years: 'Lat',
};

function generateFiveChars(): string {
  const chars: string[] = [];
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const arr = new Uint32Array(5);
    crypto.getRandomValues(arr);
    for (let i = 0; i < 5; i += 1) {
      chars.push(LICENSE_CHARSET[arr[i] % LICENSE_CHARSET.length]);
    }
    return chars.join('');
  }
  for (let i = 0; i < 5; i += 1) {
    chars.push(LICENSE_CHARSET[Math.floor(Math.random() * LICENSE_CHARSET.length)]);
  }
  return chars.join('');
}

function generateLicenseKey(): string {
  return [
    generateFiveChars(),
    generateFiveChars(),
    generateFiveChars(),
    generateFiveChars(),
  ].join('-');
}

function formatCharsAsLicenseKey(raw: string): string {
  const clean = raw.replace(/[^A-Za-z0-9]/g, '').slice(0, 20);
  const groups: string[] = [];
  for (let i = 0; i < clean.length; i += 5) {
    groups.push(clean.slice(i, i + 5));
  }
  return groups.join('-');
}

function toLocalDateTimeInputValue(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(
    date.getHours(),
  )}:${pad(date.getMinutes())}`;
}

function computeExpiration(
  preset: LicenseDurationPreset,
  customMode: CustomMode,
  customAmount: number,
  customUnit: CustomUnit,
  customDateValue: string,
): { expiresAt: Date | null; durationLabel: string } {
  const now = new Date();

  if (preset === '1D') {
    const expires = new Date(now.getTime() + 24 * 60 * 60 * 1000);
    return { expiresAt: expires, durationLabel: '1D' };
  }
  if (preset === '1Week') {
    const expires = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
    return { expiresAt: expires, durationLabel: '1Week' };
  }
  if (preset === '1Month') {
    const expires = new Date(now);
    expires.setMonth(expires.getMonth() + 1);
    return { expiresAt: expires, durationLabel: '1Month' };
  }
  if (preset === '1Year') {
    const expires = new Date(now);
    expires.setFullYear(expires.getFullYear() + 1);
    return { expiresAt: expires, durationLabel: '1Year' };
  }

  // Custom
  if (customMode === 'date') {
    const parsed = new Date(customDateValue);
    if (Number.isNaN(parsed.getTime()) || parsed.getTime() <= now.getTime()) {
      return { expiresAt: null, durationLabel: 'Custom' };
    }
    return { expiresAt: parsed, durationLabel: 'Custom (data)' };
  }

  const safeAmount = Math.max(1, Math.floor(customAmount) || 0);
  if (safeAmount < 1) {
    return { expiresAt: null, durationLabel: 'Custom' };
  }

  const expires = new Date(now);
  if (customUnit === 'hours') {
    expires.setTime(expires.getTime() + safeAmount * 60 * 60 * 1000);
    return { expiresAt: expires, durationLabel: `Custom (${safeAmount}h)` };
  }
  if (customUnit === 'days') {
    expires.setTime(expires.getTime() + safeAmount * 24 * 60 * 60 * 1000);
    return { expiresAt: expires, durationLabel: `Custom (${safeAmount}d)` };
  }
  if (customUnit === 'weeks') {
    expires.setTime(expires.getTime() + safeAmount * 7 * 24 * 60 * 60 * 1000);
    return { expiresAt: expires, durationLabel: `Custom (${safeAmount}w)` };
  }
  if (customUnit === 'months') {
    expires.setMonth(expires.getMonth() + safeAmount);
    return { expiresAt: expires, durationLabel: `Custom (${safeAmount}m)` };
  }

  expires.setFullYear(expires.getFullYear() + safeAmount);
  return { expiresAt: expires, durationLabel: `Custom (${safeAmount}y)` };
}

function formatDateTime(iso: string | Date): string {
  try {
    const date = typeof iso === 'string' ? new Date(iso) : iso;
    return new Intl.DateTimeFormat('pl-PL', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(date);
  } catch {
    return String(iso);
  }
}

function formatRemaining(expiresAtIso: string, nowMs: number): string {
  const diffMs = new Date(expiresAtIso).getTime() - nowMs;
  if (diffMs <= 0) return 'Wygasła';

  const totalMinutes = Math.floor(diffMs / 60000);
  const days = Math.floor(totalMinutes / (60 * 24));
  const hours = Math.floor((totalMinutes % (60 * 24)) / 60);
  const minutes = totalMinutes % 60;

  if (days >= 365) {
    const years = Math.floor(days / 365);
    const remDays = days % 365;
    return remDays > 0 ? `Pozostało ${years} r. ${remDays} d.` : `Pozostało ${years} r.`;
  }
  if (days >= 1) {
    return hours > 0 ? `Pozostało ${days} d. ${hours} godz.` : `Pozostało ${days} d.`;
  }
  if (hours >= 1) {
    return `Pozostało ${hours} godz. ${minutes} min`;
  }
  return `Pozostało ${Math.max(1, minutes)} min`;
}

export function LicenceView() {
  const { user, authReady } = useAuth();
  const uid = user?.uid ?? null;
  const [feedId, setFeedId] = useState<string | null>(null);
  const [licenses, setLicenses] = useState<LicenseRecord[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  // Add License Modal state
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [keyInput, setKeyInput] = useState(() => generateLicenseKey());
  const [noteInput, setNoteInput] = useState('');
  const [durationPreset, setDurationPreset] = useState<LicenseDurationPreset>('1Month');
  const [customMode, setCustomMode] = useState<CustomMode>('duration');
  const [customAmount, setCustomAmount] = useState(14);
  const [customUnit, setCustomUnit] = useState<CustomUnit>('days');
  const [customDateValue, setCustomDateValue] = useState(() => {
    const nextWeek = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    return toLocalDateTimeInputValue(nextWeek);
  });
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Plugin handshake tester (token stays strictly in React state memory)
  const [testKey, setTestKey] = useState('');
  const [testServerId, setTestServerId] = useState('');
  const [testToken, setTestToken] = useState<string | null>(null);
  const [testStatus, setTestStatus] = useState<{ ok: boolean; message: string } | null>(null);
  const [testResponse, setTestResponse] = useState<string | null>(null);
  const [isTesting, setIsTesting] = useState(false);

  const serverSuggestions = useMemo(() => loadCreatorServers().map((s) => s.name), []);
  const apiOrigin = typeof window !== 'undefined' ? window.location.origin : '';

  const fetchLicenses = useCallback(async () => {
    if (!uid) {
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    setErrorMessage(null);
    try {
      const [nextFeedId, list] = await Promise.all([
        ensureUserFeedId(uid),
        listUserLicenses(uid),
      ]);
      setFeedId(nextFeedId);
      setLicenses(list);
    } catch {
      setErrorMessage('Nie udało się pobrać listy licencji z bazy w chmurze.');
    } finally {
      setIsLoading(false);
    }
  }, [uid]);

  useEffect(() => {
    if (!authReady) return;
    if (!uid) {
      setLicenses([]);
      setFeedId(null);
      setIsLoading(false);
      return;
    }
    void fetchLicenses();
  }, [authReady, uid, fetchLicenses]);

  // Refresh clock every 30s so remaining time stays accurate
  useEffect(() => {
    const interval = window.setInterval(() => setNowMs(Date.now()), 30000);
    return () => window.clearInterval(interval);
  }, []);

  useEffect(() => {
    if (!isAddModalOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsAddModalOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isAddModalOpen]);

  const openAddModal = () => {
    setKeyInput(generateLicenseKey());
    setNoteInput('');
    setDurationPreset('1Month');
    setCustomMode('duration');
    setCustomAmount(14);
    setCustomUnit('days');
    setCustomDateValue(toLocalDateTimeInputValue(new Date(Date.now() + 7 * 24 * 60 * 60 * 1000)));
    setFormError(null);
    setIsAddModalOpen(true);
  };

  const copyToClipboard = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(id);
      window.setTimeout(() => {
        setCopiedKey((current) => (current === id ? null : current));
      }, 1600);
    } catch {
      // Ignore clipboard permission errors
    }
  };

  const computedExpiration = computeExpiration(
    durationPreset,
    customMode,
    customAmount,
    customUnit,
    customDateValue,
  );

  const isKeyValid = LICENSE_KEY_REGEX.test(keyInput);

  const handleCreateLicense = async (event: FormEvent) => {
    event.preventDefault();
    setFormError(null);

    if (!isKeyValid) {
      setFormError('Klucz musi mieć format 5 znaków - 5 znaków - 5 znaków - 5 znaków (cyfry, duże i małe litery).');
      return;
    }

    if (!computedExpiration.expiresAt) {
      setFormError('Wybierz poprawny czas wygaśnięcia w przyszłości.');
      return;
    }

    if (!uid) {
      setFormError('Zaloguj się przez Google, aby zapisać licencję.');
      return;
    }

    if (licenses.some((entry) => entry.key === keyInput.trim())) {
      setFormError('Taki klucz licencji już istnieje.');
      return;
    }

    setIsSubmitting(true);
    try {
      const activeFeedId = feedId ?? (await ensureUserFeedId(uid));
      setFeedId(activeFeedId);
      const created = await createCloudLicense({
        uid,
        feedId: activeFeedId,
        key: keyInput,
        note: noteInput.trim(),
        durationPreset,
        durationLabel: computedExpiration.durationLabel,
        expiresAt: computedExpiration.expiresAt,
      });

      setLicenses((prev) => [created, ...prev]);
      setNowMs(Date.now());
      setIsAddModalOpen(false);
    } catch {
      setFormError('Nie udało się zapisać licencji w bazie. Sprawdź połączenie i spróbuj ponownie.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleVerifyTestKey = async () => {
    const trimmed = testKey.trim();
    const trimmedServerId = testServerId.trim();
    if (!trimmed || isTesting) return;
    setIsTesting(true);
    setTestResponse(null);
    try {
      const payload: { key: string; serverId?: string } = { key: trimmed };
      if (trimmedServerId) payload.serverId = trimmedServerId;

      const response = await fetch('/api/public/licenses/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const contentType = response.headers.get('content-type') ?? '';
      if (response.status === 404 || !contentType.includes('application/json')) {
        const text = (await response.text().catch(() => '')).trim().slice(0, 180);
        setTestToken(null);
        setTestStatus({
          ok: false,
          message: text
            ? `Błąd API (HTTP ${response.status}): ${text}`
            : `Błąd API (HTTP ${response.status}): serwer zwrócił nieprawidłową odpowiedź.`,
        });
        return;
      }
      const data = (await response.json()) as {
        authorized?: boolean;
        valid?: boolean;
        token?: string;
        error?: string;
        durationLabel?: string;
        boundServerId?: string;
        boundAt?: string | null;
      };
      if (response.ok && data.authorized && data.token) {
        setTestToken(data.token);
        const serverLabel = data.boundServerId ? ` · serwer: ${data.boundServerId}` : '';
        setTestStatus({
          ok: true,
          message: `Licencja poprawna (${data.durationLabel ?? 'aktywna'}${serverLabel}). Plugin może pobierać sety i aktualizacje.`,
        });
        if (data.boundServerId) {
          setLicenses((prev) =>
            prev.map((entry) =>
              entry.key === trimmed
                ? {
                    ...entry,
                    boundServerId: data.boundServerId ?? entry.boundServerId,
                    boundAt: data.boundAt ?? entry.boundAt ?? new Date().toISOString(),
                  }
                : entry,
            ),
          );
        }
      } else {
        setTestToken(null);
        setTestStatus({
          ok: false,
          message: data.error ?? 'Licencja nieprawidłowa lub wygasła.',
        });
      }
      setTestResponse(JSON.stringify(data, null, 2));
    } catch {
      setTestToken(null);
      setTestStatus({ ok: false, message: 'Błąd połączenia z API.' });
    } finally {
      setIsTesting(false);
    }
  };

  const handleFetchProtectedResource = async (path: '/api/public/sets' | '/api/public/changelog') => {
    if (!testToken || isTesting) return;
    setIsTesting(true);
    try {
      const headers: Record<string, string> = { Authorization: `Bearer ${testToken}` };
      if (testServerId.trim()) headers['X-Server-Id'] = testServerId.trim();
      const response = await fetch(path, { headers });
      const data = (await response.json()) as { authorized?: boolean; error?: string };
      if (response.ok && data.authorized) {
        setTestStatus({
          ok: true,
          message: `Autoryzacja potwierdzona — pobrano dane z ${path}.`,
        });
      } else {
        setTestStatus({
          ok: false,
          message: data.error ?? 'Brak dostępu do zasobu.',
        });
      }
      setTestResponse(JSON.stringify(data, null, 2));
    } catch {
      setTestStatus({ ok: false, message: 'Błąd połączenia z API.' });
    } finally {
      setIsTesting(false);
    }
  };

  const handleResetLicenseServer = async (key: string) => {
    setErrorMessage(null);
    try {
      await resetCloudLicenseServer(key);
      setLicenses((prev) =>
        prev.map((item) =>
          item.key === key ? { ...item, boundServerId: '', boundAt: null } : item,
        ),
      );
      if (testKey.trim() === key) {
        setTestToken(null);
      }
    } catch {
      setErrorMessage('Nie udało się odłączyć serwera od licencji.');
    }
  };

  const handleDeleteLicense = async (id: string) => {
    setErrorMessage(null);
    try {
      await deleteCloudLicense(id);
      setLicenses((prev) => prev.filter((item) => item.id !== id));
    } catch {
      setErrorMessage('Nie udało się usunąć licencji.');
    }
  };

  const activeCount = licenses.filter(
    (entry) => new Date(entry.expiresAt).getTime() > nowMs,
  ).length;
  const expiredCount = licenses.length - activeCount;

  const filteredLicenses = licenses.filter((entry) => {
    const isActive = new Date(entry.expiresAt).getTime() > nowMs;
    if (statusFilter === 'active' && !isActive) return false;
    if (statusFilter === 'expired' && isActive) return false;

    const q = searchQuery.trim().toLowerCase();
    if (!q) return true;
    return (
      entry.key.toLowerCase().includes(q) ||
      entry.note.toLowerCase().includes(q) ||
      entry.durationLabel.toLowerCase().includes(q)
    );
  });

  if (!authReady) {
    return (
      <section aria-label="Licence" className="h-full w-full px-4 py-5 sm:px-6 sm:py-7 lg:px-10 lg:py-8">
        <div className="rounded-xl bg-[#13161D] border border-white/[0.08] p-8 text-xs text-zinc-500">
          Ładowanie...
        </div>
      </section>
    );
  }

  if (!user) {
    return (
      <section aria-label="Licence" className="h-full w-full px-4 py-5 sm:px-6 sm:py-7 lg:px-10 lg:py-8">
        <div className="space-y-6">
          <h1 className="text-xl font-bold tracking-[-0.01em] text-zinc-100">Licence</h1>
          <CloudSignInCard
            title="Zaloguj się, aby zarządzać licencjami"
            description="Licencje zapisywane są w chmurze (Firebase Firestore), dzięki czemu działają również na Vercelu i synchronizują się z API dla pluginów Minecraft."
          />
        </div>
      </section>
    );
  }

  return (
    <section
      aria-label="Licence"
      className="h-full w-full px-4 py-5 sm:px-6 sm:py-7 lg:px-10 lg:py-8"
    >
      <div className="w-full space-y-6">
        {/* Header */}
        <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-baseline gap-3">
            <h1 className="text-xl font-bold tracking-[-0.01em] text-zinc-100">
              Licence
            </h1>
            <span className="text-xs text-zinc-500 tabular-nums">
              {activeCount} aktywnych · {expiredCount} wygasłych
            </span>
          </div>

          <button
            type="button"
            onClick={openAddModal}
            className="ui-btn-shimmer inline-flex items-center gap-2 min-h-[40px] px-4 py-2 rounded-lg bg-zinc-100 text-zinc-950 hover:bg-white text-xs font-medium whitespace-nowrap shrink-0 self-start sm:self-auto cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-400"
          >
            <Plus className="w-4 h-4 shrink-0" strokeWidth={2} aria-hidden="true" />
            <span>Dodaj licencję</span>
          </button>
        </header>

        {errorMessage && (
          <div className="rounded-lg bg-red-500/10 border border-red-500/25 px-4 py-3 text-xs text-red-300 flex items-center justify-between gap-4">
            <span>{errorMessage}</span>
            <button
              type="button"
              onClick={() => setErrorMessage(null)}
              aria-label="Zamknij komunikat"
              className="text-red-300 hover:text-red-100 cursor-pointer"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        )}

        {/* Plugin License Handshake Tester */}
        <div className="ui-stroke-panel rounded-xl bg-[#13161D]/95 border border-white/[0.08] p-4 sm:p-5 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-baseline justify-between gap-1">
            <h2 className="text-xs font-bold text-zinc-200">
              Test autoryzacji pluginu
            </h2>
            <span className="text-[11px] text-zinc-500">
              Najpierw weryfikuje klucz, a potem daje dostęp do setów i aktualizacji
            </span>
          </div>

          <div className="flex flex-col lg:flex-row gap-2">
            <input
              type="text"
              value={testKey}
              onChange={(event) => {
                setTestKey(formatCharsAsLicenseKey(event.target.value));
                setTestToken(null);
              }}
              placeholder="Wpisz klucz licencji (np. aB3k9-Zp2M1-qR8x4-Lm7N2)"
              aria-label="Klucz licencji do testu"
              maxLength={23}
              spellCheck={false}
              className="flex-1 min-h-[38px] px-3 py-1.5 rounded-lg bg-[#0E1014] border border-white/[0.1] text-xs font-mono text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-zinc-400"
            />
            <input
              type="text"
              value={testServerId}
              onChange={(event) => {
                setTestServerId(event.target.value);
                setTestToken(null);
              }}
              placeholder="ID serwera (opcjonalnie, np. smp-01)"
              aria-label="ID serwera do testu przypisania"
              maxLength={128}
              spellCheck={false}
              className="w-full lg:w-60 min-h-[38px] px-3 py-1.5 rounded-lg bg-[#0E1014] border border-white/[0.1] text-xs font-mono text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-zinc-400"
            />
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => void handleVerifyTestKey()}
                disabled={isTesting || !LICENSE_KEY_REGEX.test(testKey.trim())}
                className="ui-btn-shimmer inline-flex items-center justify-center min-h-[38px] px-3.5 rounded-lg bg-zinc-100 text-zinc-950 hover:bg-white disabled:opacity-40 text-xs font-medium whitespace-nowrap cursor-pointer"
              >
                Sprawdź licencję
              </button>
              <button
                type="button"
                onClick={() => void handleFetchProtectedResource('/api/public/sets')}
                disabled={isTesting || !testToken}
                className="inline-flex items-center justify-center min-h-[38px] px-3 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] disabled:opacity-40 text-xs font-medium text-zinc-200 whitespace-nowrap transition-colors cursor-pointer"
              >
                Pobierz sety
              </button>
              <button
                type="button"
                onClick={() => void handleFetchProtectedResource('/api/public/changelog')}
                disabled={isTesting || !testToken}
                className="inline-flex items-center justify-center min-h-[38px] px-3 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] disabled:opacity-40 text-xs font-medium text-zinc-200 whitespace-nowrap transition-colors cursor-pointer"
              >
                Pobierz aktualizacje
              </button>
            </div>
          </div>

          {testStatus && (
            <div
              className={`text-xs ${
                testStatus.ok ? 'text-emerald-400' : 'text-red-400'
              }`}
            >
              {testStatus.message}
            </div>
          )}

          {testResponse && (
            <pre className="max-h-40 overflow-auto rounded-lg bg-[#0E1014] border border-white/[0.07] p-3 text-[11px] font-mono text-zinc-300 leading-relaxed">
              {testResponse}
            </pre>
          )}
        </div>

        {/* Filter & Search bar */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="inline-flex items-center p-1 rounded-lg bg-[#13161D] border border-white/[0.08] self-start">
            {(
              [
                ['all', `Wszystkie (${licenses.length})`],
                ['active', `Aktywne (${activeCount})`],
                ['expired', `Wygasłe (${expiredCount})`],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setStatusFilter(id)}
                className={`h-8 px-3 rounded-md text-xs font-medium whitespace-nowrap shrink-0 tabular-nums transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-400 ${
                  statusFilter === id
                    ? 'bg-white/[0.09] text-zinc-50'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="relative w-full sm:w-72">
            <Search
              className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="text"
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              placeholder="Szukaj klucza lub notatki..."
              aria-label="Szukaj licencji"
              className="w-full min-h-[38px] pl-8 pr-3 py-1.5 rounded-lg bg-[#13161D] border border-white/[0.08] text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-zinc-400 transition-colors"
            />
          </div>
        </div>

        {/* Existing Licenses List */}
        {isLoading ? (
          <div className="rounded-xl bg-[#13161D] border border-white/[0.08] p-8 text-xs text-zinc-500">
            Ładowanie licencji...
          </div>
        ) : licenses.length === 0 ? (
          <div className="rounded-xl bg-[#13161D] border border-white/[0.08] px-6 py-10 flex flex-col items-start gap-4">
            <div className="space-y-1">
              <p className="text-sm font-medium text-zinc-200">
                Brak utworzonych licencji
              </p>
              <p className="text-xs text-zinc-500">
                Dodaj pierwszą licencję w formacie{' '}
                <span className="font-mono text-zinc-400">aB3k9-Zp2M1-qR8x4-Lm7N2</span> i
                wybierz czas ważności (1D, 1Week, 1Month, 1Year lub Custom).
              </p>
            </div>
            <button
              type="button"
              onClick={openAddModal}
              className="inline-flex items-center gap-2 min-h-[40px] px-4 py-2 rounded-lg bg-zinc-100 text-zinc-950 hover:bg-white text-xs font-medium whitespace-nowrap transition-colors cursor-pointer"
            >
              <Plus className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Dodaj pierwszą licencję</span>
            </button>
          </div>
        ) : filteredLicenses.length === 0 ? (
          <div className="rounded-xl bg-[#13161D] border border-white/[0.08] p-8 text-xs text-zinc-500">
            Brak licencji pasujących do wybranego filtra.
          </div>
        ) : (
          <div className="ui-stroke-panel rounded-xl bg-[#13161D]/95 border border-white/[0.08] divide-y divide-white/[0.06]">
            {filteredLicenses.map((entry) => {
              const isActive = new Date(entry.expiresAt).getTime() > nowMs;
              const verifyUrl = `${apiOrigin}/api/public/licenses/${entry.key}`;
              const copiedKeyActive = copiedKey === `key-${entry.id}`;
              const copiedUrlActive = copiedKey === `url-${entry.id}`;

              return (
                <div
                  key={entry.id}
                  className="px-4 sm:px-5 py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4 hover:bg-white/[0.015] transition-colors"
                >
                  <div className="min-w-0 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                      <span className="inline-flex items-center gap-2 font-mono text-sm font-semibold tracking-wider text-zinc-100 tabular-nums">
                        <KeyRound
                          className="w-4 h-4 text-zinc-400 shrink-0"
                          strokeWidth={1.75}
                          aria-hidden="true"
                        />
                        <span>{entry.key}</span>
                      </span>

                      {entry.note && (
                        <span className="text-xs font-medium text-zinc-300 truncate max-w-[260px]">
                          {entry.note}
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-zinc-500 tabular-nums">
                      <span
                        className={`inline-flex items-center gap-1 font-medium ${
                          isActive ? 'text-emerald-400' : 'text-red-400'
                        }`}
                      >
                        {isActive ? (
                          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        ) : (
                          <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        )}
                        <span>{isActive ? 'Aktywna' : 'Wygasła'}</span>
                      </span>

                      <span aria-hidden="true">·</span>

                      <span className="font-mono text-zinc-300">{entry.durationLabel}</span>

                      <span aria-hidden="true">·</span>

                      <span className="inline-flex items-center gap-1 text-zinc-400">
                        <Clock className="w-3.5 h-3.5 text-zinc-500 shrink-0" aria-hidden="true" />
                        <span>{formatRemaining(entry.expiresAt, nowMs)}</span>
                      </span>

                      <span aria-hidden="true">·</span>

                      <span>Wygasa: {formatDateTime(entry.expiresAt)}</span>

                      <span aria-hidden="true">·</span>

                      <span
                        className={`inline-flex items-center gap-1 ${
                          entry.boundServerId ? 'text-sky-400' : 'text-zinc-500'
                        }`}
                        title={
                          entry.boundServerId
                            ? `Przypisano: ${entry.boundServerId}${
                                entry.boundAt ? ` (${formatDateTime(entry.boundAt)})` : ''
                              }`
                            : 'Przypisze się automatycznie do pierwszego serwera, który użyje klucza'
                        }
                      >
                        <Server className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        <span className={entry.boundServerId ? 'font-mono truncate max-w-[180px]' : ''}>
                          {entry.boundServerId ? entry.boundServerId : 'Wolna'}
                        </span>
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => void copyToClipboard(`key-${entry.id}`, entry.key)}
                      className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] text-xs font-medium text-zinc-200 whitespace-nowrap transition-colors cursor-pointer"
                    >
                      {copiedKeyActive ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" aria-hidden="true" />
                          <span>Skopiowano klucz</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                          <span>Kopiuj klucz</span>
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => void copyToClipboard(`url-${entry.id}`, verifyUrl)}
                      className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] text-xs font-medium text-zinc-200 whitespace-nowrap transition-colors cursor-pointer"
                    >
                      {copiedUrlActive ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" aria-hidden="true" />
                          <span>Skopiowano API</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                          <span>URL API</span>
                        </>
                      )}
                    </button>

                    {entry.boundServerId && (
                      <button
                        type="button"
                        onClick={() => void handleResetLicenseServer(entry.key)}
                        aria-label={`Odłącz serwer od licencji ${entry.key}`}
                        title="Odłącz przypisany serwer (pozwól aktywować na nowym)"
                        className="inline-flex items-center gap-1.5 h-9 px-2.5 rounded-lg bg-sky-500/10 hover:bg-sky-500/20 text-xs font-medium text-sky-300 whitespace-nowrap transition-colors cursor-pointer"
                      >
                        <Unlink className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        <span>Odłącz serwer</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => void handleDeleteLicense(entry.id)}
                      aria-label={`Usuń licencję ${entry.key}`}
                      title="Usuń licencję"
                      className="inline-flex items-center justify-center w-9 h-9 rounded-lg text-zinc-400 hover:text-red-400 hover:bg-red-500/10 transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Add License Modal */}
      {isAddModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="add-license-title"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-[2px]"
          onClick={(event) => {
            if (event.target === event.currentTarget) {
              setIsAddModalOpen(false);
            }
          }}
        >
          <div className="w-full max-w-md rounded-xl bg-[#161A22] border border-white/[0.1] p-5 sm:p-6 shadow-2xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between gap-4 mb-5">
              <h2 id="add-license-title" className="text-base font-bold text-zinc-100">
                Dodaj licencję
              </h2>
              <button
                type="button"
                onClick={() => setIsAddModalOpen(false)}
                aria-label="Zamknij"
                className="inline-flex items-center justify-center w-8 h-8 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.06] cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <form onSubmit={handleCreateLicense} className="space-y-5">
              {/* 5-5-5-5 Alphanumeric Key */}
              <div>
                <div className="flex items-center justify-between gap-2 mb-2">
                  <label
                    htmlFor="license-key-input"
                    className="text-xs font-medium text-zinc-400"
                  >
                    Klucz licencji (5-5-5-5 · cyfry, duże i małe litery)
                  </label>
                  <button
                    type="button"
                    onClick={() => setKeyInput(generateLicenseKey())}
                    className="inline-flex items-center gap-1.5 px-2 py-1 rounded-md text-xs font-medium text-zinc-300 hover:text-white hover:bg-white/[0.06] transition-colors cursor-pointer"
                  >
                    <Shuffle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>Losuj</span>
                  </button>
                </div>

                <input
                  id="license-key-input"
                  type="text"
                  inputMode="text"
                  value={keyInput}
                  onChange={(event) => setKeyInput(formatCharsAsLicenseKey(event.target.value))}
                  placeholder="aB3k9-Zp2M1-qR8x4-Lm7N2"
                  maxLength={23}
                  autoComplete="off"
                  spellCheck={false}
                  className={`w-full min-h-[42px] px-3.5 py-2 rounded-lg bg-[#0E1014] border text-sm font-mono tracking-wider tabular-nums text-zinc-100 placeholder:text-zinc-600 focus:outline-none transition-colors ${
                    isKeyValid
                      ? 'border-white/[0.12] focus:border-zinc-400'
                      : 'border-amber-500/40 focus:border-amber-400'
                  }`}
                />
                {!isKeyValid && (
                  <p className="mt-1.5 text-[11px] text-amber-400">
                    Wymagany ciągły format: 5 znaków - 5 znaków - 5 znaków - 5 znaków (cyfry, A-Z, a-z).
                  </p>
                )}
              </div>

              {/* Duration Presets: 1D, 1Week, 1Month, 1Year, Custom */}
              <div className="space-y-3">
                <span className="block text-xs font-medium text-zinc-400">
                  Czas ważności
                </span>

                <div className="grid grid-cols-3 sm:grid-cols-5 gap-1.5">
                  {DURATION_PRESETS.map((preset) => {
                    const isSelected = durationPreset === preset.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => setDurationPreset(preset.id)}
                        title={preset.hint}
                        className={`min-h-[38px] px-2.5 py-2 rounded-lg border text-xs font-medium whitespace-nowrap transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-400 ${
                          isSelected
                            ? 'bg-zinc-100 text-zinc-950 border-zinc-100'
                            : 'bg-[#0E1014] text-zinc-300 border-white/[0.08] hover:border-white/[0.2] hover:text-zinc-100'
                        }`}
                      >
                        {preset.label}
                      </button>
                    );
                  })}
                </div>

                {/* Custom Duration Sub-controls */}
                {durationPreset === 'Custom' && (
                  <div className="rounded-lg bg-[#0E1014] border border-white/[0.08] p-3.5 space-y-3">
                    <div className="inline-flex items-center p-0.5 rounded-lg bg-[#161A22] border border-white/[0.08]">
                      <button
                        type="button"
                        onClick={() => setCustomMode('duration')}
                        className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                          customMode === 'duration'
                            ? 'bg-white/[0.1] text-zinc-100'
                            : 'text-zinc-500 hover:text-zinc-300'
                        }`}
                      >
                        Własny okres
                      </button>
                      <button
                        type="button"
                        onClick={() => setCustomMode('date')}
                        className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                          customMode === 'date'
                            ? 'bg-white/[0.1] text-zinc-100'
                            : 'text-zinc-500 hover:text-zinc-300'
                        }`}
                      >
                        Konkretna data
                      </button>
                    </div>

                    {customMode === 'duration' ? (
                      <div className="grid grid-cols-[100px_1fr] gap-2">
                        <input
                          type="number"
                          min={1}
                          max={9999}
                          aria-label="Ilość jednostek czasu"
                          value={customAmount}
                          onChange={(event) => {
                            const val = Number.parseInt(event.target.value, 10);
                            setCustomAmount(Number.isNaN(val) ? 1 : Math.max(1, val));
                          }}
                          className="min-h-[38px] px-3 py-1.5 rounded-lg bg-[#161A22] border border-white/[0.1] text-xs font-mono tabular-nums text-zinc-100 focus:outline-none focus:border-zinc-400"
                        />
                        <select
                          aria-label="Jednostka czasu"
                          value={customUnit}
                          onChange={(event) => setCustomUnit(event.target.value as CustomUnit)}
                          className="min-h-[38px] px-3 py-1.5 rounded-lg bg-[#161A22] border border-white/[0.1] text-xs text-zinc-100 focus:outline-none focus:border-zinc-400"
                        >
                          {(Object.keys(CUSTOM_UNIT_LABELS) as CustomUnit[]).map((unit) => (
                            <option key={unit} value={unit} className="bg-[#161A22]">
                              {CUSTOM_UNIT_LABELS[unit]}
                            </option>
                          ))}
                        </select>
                      </div>
                    ) : (
                      <input
                        type="datetime-local"
                        aria-label="Data wygaśnięcia"
                        value={customDateValue}
                        onChange={(event) => setCustomDateValue(event.target.value)}
                        className="w-full min-h-[38px] px-3 py-1.5 rounded-lg bg-[#161A22] border border-white/[0.1] text-xs font-mono text-zinc-100 focus:outline-none focus:border-zinc-400"
                      />
                    )}
                  </div>
                )}

                <div className="text-xs text-zinc-500 tabular-nums">
                  {computedExpiration.expiresAt
                    ? `Wygasa: ${formatDateTime(computedExpiration.expiresAt)}`
                    : 'Wybierz datę wygaśnięcia w przyszłości.'}
                </div>
              </div>

              {/* Optional Note / Server */}
              <div>
                <label
                  htmlFor="license-note-input"
                  className="block text-xs font-medium text-zinc-400 mb-2"
                >
                  Notatka / Serwer (opcjonalnie)
                </label>
                <input
                  id="license-note-input"
                  type="text"
                  list="creator-server-suggestions"
                  value={noteInput}
                  onChange={(event) => setNoteInput(event.target.value)}
                  placeholder="np. Survival SMP lub nick klienta"
                  maxLength={80}
                  autoComplete="off"
                  className="w-full min-h-[40px] px-3.5 py-2 rounded-lg bg-[#0E1014] border border-white/[0.1] text-sm text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-zinc-400"
                />
                {serverSuggestions.length > 0 && (
                  <datalist id="creator-server-suggestions">
                    {serverSuggestions.map((name) => (
                      <option key={name} value={name} />
                    ))}
                  </datalist>
                )}
              </div>

              {formError && (
                <div className="text-xs text-red-400">{formError}</div>
              )}

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setIsAddModalOpen(false)}
                  className="min-h-[40px] px-4 py-2 rounded-lg text-sm font-medium text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.05] cursor-pointer"
                >
                  Anuluj
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting || !isKeyValid || !computedExpiration.expiresAt}
                  className="min-h-[40px] px-4 py-2 rounded-lg text-sm font-medium bg-zinc-100 text-zinc-950 hover:bg-white disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                >
                  {isSubmitting ? 'Zapisywanie...' : 'Dodaj licencję'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </section>
  );
}
