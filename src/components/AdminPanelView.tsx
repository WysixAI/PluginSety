/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import { motion } from 'motion/react';
import {
  AlertCircle,
  Check,
  Loader2,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  Users,
} from 'lucide-react';
import {
  deleteUserAccount,
  listAllUserAccounts,
  updateUserAccountRole,
  type CloudUserAccount,
} from '../data/userRolesApi';
import { RankText } from './RankText';
import { USER_ROLES, type UserRole } from '../lib/roles';
import { isOwnerEmail } from '../lib/owner';

type RoleFilter = 'all' | UserRole;

const FILTER_OPTIONS: ReadonlyArray<{ id: RoleFilter; label: string }> = [
  { id: 'all', label: 'Wszystkie' },
  { id: 'User', label: 'User' },
  { id: 'Plus', label: 'Plus' },
  { id: 'Pro', label: 'Pro' },
  { id: 'Ultra', label: 'Ultra' },
];

function formatDate(iso: string): string {
  try {
    return new Intl.DateTimeFormat('pl-PL', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

function getInitials(name: string, email: string): string {
  const source = (name || email || 'U').trim();
  const parts = source.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return source.slice(0, 2).toUpperCase();
}

export function AdminPanelView() {
  const [accounts, setAccounts] = useState<CloudUserAccount[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [savingUid, setSavingUid] = useState<string | null>(null);
  const [savedUid, setSavedUid] = useState<string | null>(null);
  const [roleFilter, setRoleFilter] = useState<RoleFilter>('all');
  const [search, setSearch] = useState('');

  const loadAccounts = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const items = await listAllUserAccounts();
      setAccounts(items);
    } catch {
      setErrorMsg('Nie udało się wczytać listy kont. Sprawdź połączenie i uprawnienia Firestore.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAccounts();
  }, [loadAccounts]);

  const handleRoleChange = async (account: CloudUserAccount, nextRole: UserRole) => {
    if (account.role === nextRole) return;
    const prevRole = account.role;
    setSavingUid(account.uid);
    setErrorMsg(null);
    setAccounts((prev) =>
      prev.map((a) => (a.uid === account.uid ? { ...a, role: nextRole } : a)),
    );

    try {
      await updateUserAccountRole(account.uid, nextRole);
      setSavedUid(account.uid);
      window.setTimeout(() => {
        setSavedUid((curr) => (curr === account.uid ? null : curr));
      }, 1500);
    } catch {
      setAccounts((prev) =>
        prev.map((a) => (a.uid === account.uid ? { ...a, role: prevRole } : a)),
      );
      setErrorMsg(`Nie udało się zmienić rangi dla ${account.email}.`);
    } finally {
      setSavingUid((curr) => (curr === account.uid ? null : curr));
    }
  };

  const handleDeleteAccount = async (account: CloudUserAccount) => {
    setSavingUid(account.uid);
    setErrorMsg(null);
    try {
      await deleteUserAccount(account.uid);
      setAccounts((prev) => prev.filter((a) => a.uid !== account.uid));
    } catch {
      setErrorMsg(`Nie udało się usunąć wpisu konta ${account.email}.`);
    } finally {
      setSavingUid((curr) => (curr === account.uid ? null : curr));
    }
  };

  const counts = useMemo(() => {
    const map: Record<UserRole, number> = { User: 0, Plus: 0, Pro: 0, Ultra: 0 };
    for (const acc of accounts) {
      map[acc.role] += 1;
    }
    return map;
  }, [accounts]);

  const filteredAccounts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return accounts.filter((acc) => {
      if (roleFilter !== 'all' && acc.role !== roleFilter) return false;
      if (!q) return true;
      return (
        acc.displayName.toLowerCase().includes(q) ||
        acc.email.toLowerCase().includes(q) ||
        acc.role.toLowerCase().includes(q)
      );
    });
  }, [accounts, roleFilter, search]);

  return (
    <section
      aria-label="Admin Panel"
      className="h-full w-full px-4 py-5 sm:px-6 sm:py-7 lg:px-10 lg:py-8 overflow-y-auto"
    >
      <div className="w-full space-y-5">
        {/* Header */}
        <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <span className="inline-flex items-center justify-center w-9 h-9 rounded-lg bg-[#668CFF]/15 text-[#8BA8FF] border border-[#668CFF]/30 shrink-0">
              <ShieldCheck className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <div className="flex items-baseline gap-3 flex-wrap">
                <h1 className="text-xl font-bold tracking-[-0.01em] text-zinc-100">
                  Admin Panel
                </h1>
                <span className="text-xs text-zinc-500 tabular-nums">
                  {accounts.length} kont · Plus: {counts.Plus} · Pro: {counts.Pro} · Ultra:{' '}
                  {counts.Ultra}
                </span>
              </div>
              <p className="text-xs text-zinc-500 mt-0.5 truncate">
                Zarządzanie kontami Google i nadawanie rang User / Plus / Pro / Ultra dla Library
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={loading}
            onClick={() => void loadAccounts()}
            className="wyx-btn-dark-textured ui-stroke-hover inline-flex items-center gap-1.5 h-9 px-3 rounded-lg bg-white/[0.06] hover:bg-white/[0.1] border border-white/[0.1] text-xs font-medium text-zinc-200 cursor-pointer disabled:opacity-50 self-start sm:self-auto"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            <span>Odśwież listę</span>
          </button>
        </header>

        {errorMsg && (
          <div className="rounded-lg bg-red-500/10 border border-red-500/25 px-3.5 py-2.5 text-xs text-red-300 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* Filters & Search */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div
            role="tablist"
            aria-label="Filtr rang"
            className="inline-flex items-center p-0.5 rounded-lg bg-[#0E1014] border border-white/[0.08] overflow-x-auto max-w-full"
          >
            {FILTER_OPTIONS.map((opt) => {
              const isActive = roleFilter === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  onClick={() => setRoleFilter(opt.id)}
                  className={`relative px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                    isActive ? 'text-zinc-100' : 'text-zinc-500 hover:text-zinc-300'
                  }`}
                >
                  {isActive && (
                    <motion.span
                      layoutId="admin-role-filter-pill"
                      transition={{ type: 'spring', stiffness: 450, damping: 34 }}
                      aria-hidden="true"
                      className="absolute inset-0 rounded-md bg-white/[0.1] border border-[#668CFF]/35"
                    />
                  )}
                  <span className="relative z-10">{opt.label}</span>
                </button>
              );
            })}
          </div>

          <div className="relative w-full sm:w-72">
            <Search
              className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Szukaj po nazwie lub emailu..."
              className="w-full min-h-[38px] pl-9 pr-3 py-1.5 rounded-lg bg-[#0E1014] border border-white/[0.08] text-xs text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-[#668CFF] transition-colors"
            />
          </div>
        </div>

        {/* Accounts List */}
        {loading ? (
          <div className="ui-stroke-panel rounded-xl bg-[#13161D]/95 border border-white/[0.08] px-6 py-12 flex items-center justify-center gap-2 text-xs text-zinc-500">
            <Loader2 className="w-4 h-4 animate-spin text-[#8BA8FF]" aria-hidden="true" />
            <span>Wczytywanie kont...</span>
          </div>
        ) : filteredAccounts.length === 0 ? (
          <div className="ui-stroke-panel rounded-xl bg-[#13161D]/95 border border-white/[0.08] px-6 py-12 flex flex-col items-center justify-center gap-2 text-center text-xs text-zinc-500">
            <Users className="w-5 h-5 text-zinc-600" aria-hidden="true" />
            <span>
              {accounts.length === 0
                ? 'Brak zarejestrowanych kont. Każda osoba, która zaloguje się przez Google, pojawi się tutaj automatycznie z rangą User.'
                : 'Brak kont pasujących do filtra lub wyszukiwania.'}
            </span>
          </div>
        ) : (
          <div className="ui-stroke-panel rounded-xl bg-[#13161D]/95 border border-white/[0.08] divide-y divide-white/[0.06]">
            {filteredAccounts.map((acc) => {
              const isAccOwner = isOwnerEmail(acc.email, true);
              const isSaving = savingUid === acc.uid;
              const isSaved = savedUid === acc.uid;

              return (
                <div
                  key={acc.uid}
                  className="px-5 py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4 hover:bg-white/[0.02] transition-colors"
                >
                  <div className="flex items-center gap-3.5 min-w-0">
                    {acc.photoURL ? (
                      <img
                        src={acc.photoURL}
                        alt={acc.displayName}
                        referrerPolicy="no-referrer"
                        className="w-10 h-10 rounded-full object-cover border border-white/[0.1] shrink-0"
                      />
                    ) : (
                      <div className="w-10 h-10 rounded-full bg-[#668CFF]/15 border border-[#668CFF]/30 text-[#8BA8FF] text-xs font-bold flex items-center justify-center shrink-0">
                        {getInitials(acc.displayName, acc.email)}
                      </div>
                    )}

                    <div className="min-w-0 space-y-0.5">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-bold text-zinc-100 truncate">
                          {acc.displayName}
                        </span>
                        <RankText role={acc.role} isOwner={isAccOwner} size="xs" />
                        {isSaving && (
                          <Loader2
                            className="w-3.5 h-3.5 animate-spin text-[#8BA8FF]"
                            aria-hidden="true"
                          />
                        )}
                        {isSaved && (
                          <Check className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                        )}
                      </div>
                      <div className="text-xs text-zinc-400 truncate">{acc.email}</div>
                      <div className="text-[11px] text-zinc-500 tabular-nums">
                        Dołączył: {formatDate(acc.createdAt)} · Ostatnio:{' '}
                        {formatDate(acc.lastLoginAt)}
                      </div>
                    </div>
                  </div>

                  {/* Role selector */}
                  <div className="flex items-center gap-2 shrink-0 flex-wrap">
                    <div
                      role="group"
                      aria-label={`Ranga dla ${acc.email}`}
                      className="inline-flex items-center p-0.5 rounded-lg bg-[#0E1014] border border-white/[0.08]"
                    >
                      {USER_ROLES.map((roleOpt) => {
                        const selected = acc.role === roleOpt;
                        return (
                          <button
                            key={roleOpt}
                            type="button"
                            disabled={isSaving || isAccOwner}
                            onClick={() => void handleRoleChange(acc, roleOpt)}
                            className={`px-2.5 py-1 rounded-md text-xs transition-all cursor-pointer disabled:opacity-40 ${
                              selected
                                ? 'bg-white/[0.09]'
                                : 'opacity-45 hover:opacity-100'
                            }`}
                          >
                            <RankText role={roleOpt} size="xs" />
                          </button>
                        );
                      })}
                    </div>

                    {!isAccOwner && (
                      <button
                        type="button"
                        disabled={isSaving}
                        onClick={() => void handleDeleteAccount(acc)}
                        title="Usuń konto z listy"
                        aria-label={`Usuń konto ${acc.email}`}
                        className="ui-btn-icon inline-flex items-center justify-center w-8 h-8 rounded-lg text-zinc-500 hover:text-red-400 hover:bg-red-500/10 cursor-pointer disabled:opacity-35"
                      >
                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
