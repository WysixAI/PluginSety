/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  Check,
  Code2,
  Copy,
  FileText,
  Globe,
  Plus,
  RefreshCw,
  Trash2,
  UploadCloud,
  X,
} from 'lucide-react';
import { countPopulatedSlots, loadCreatorServers } from '../data/creatorStorage';
import {
  createCloudChangelogEntry,
  deleteCloudChangelogEntry,
  ensureUserFeedId,
  listChangelogEntries,
  listPublishedSets,
  publishCloudSet,
  unpublishCloudSet,
  type CloudChangelogEntryRecord,
  type CloudPublishedSetRecord,
} from '../data/firestoreApi';
import { getServerSymbolIcon, isServerSymbolId } from '../data/serverSymbols';
import { useAuth } from '../contexts/AuthContext';
import type { MinecraftServer, ServerSetItem } from '../types/creator';
import { CloudSignInCard } from './CloudSignInCard';

type PublishedSetRecord = CloudPublishedSetRecord;
type ChangelogEntryRecord = CloudChangelogEntryRecord;

interface PublishViewProps {
  onOpenCreator: () => void;
}

type PublishTab = 'api' | 'changelog';

function bumpPatchVersion(version?: string): string {
  if (!version) return 'v1.0.0';
  const cleaned = version.replace(/^v/i, '');
  const parts = cleaned.split('.').map((p) => Number.parseInt(p, 10));
  if (parts.length === 3 && parts.every((n) => !Number.isNaN(n))) {
    return `v${parts[0]}.${parts[1]}.${parts[2] + 1}`;
  }
  return 'v1.0.1';
}

function formatDateTime(iso: string): string {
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

export function PublishView({ onOpenCreator }: PublishViewProps) {
  const { user, authReady } = useAuth();
  const uid = user?.uid ?? null;
  const [feedId, setFeedId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<PublishTab>('api');
  const [creatorServers, setCreatorServers] = useState<MinecraftServer[]>(loadCreatorServers);
  const [publishedSets, setPublishedSets] = useState<PublishedSetRecord[]>([]);
  const [changelog, setChangelog] = useState<ChangelogEntryRecord[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Publish set modal state
  const [publishTarget, setPublishTarget] = useState<{
    server: MinecraftServer;
    setItem: ServerSetItem;
    existing?: PublishedSetRecord;
  } | null>(null);
  const [publishVersion, setPublishVersion] = useState('v1.0.0');
  const [isPublishing, setIsPublishing] = useState(false);

  // JSON preview modal state
  const [jsonModal, setJsonModal] = useState<{
    title: string;
    endpoint: string;
    content: string;
    loading: boolean;
  } | null>(null);

  // Add changelog update modal state
  const [isChangelogModalOpen, setIsChangelogModalOpen] = useState(false);
  const [releaseVersion, setReleaseVersion] = useState('v1.0.0');
  const [releaseTitle, setReleaseTitle] = useState('');
  const [releaseServerName, setReleaseServerName] = useState('');
  const [releaseChanges, setReleaseChanges] = useState<string[]>(['']);
  const [releaseSetSlugs, setReleaseSetSlugs] = useState<string[]>([]);
  const [isSavingRelease, setIsSavingRelease] = useState(false);

  const apiOrigin = typeof window !== 'undefined' ? window.location.origin : '';

  const fetchPublishState = useCallback(async () => {
    if (!uid) {
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    setErrorMessage(null);
    try {
      const nextFeedId = await ensureUserFeedId(uid);
      setFeedId(nextFeedId);
      const [setsList, changelogList] = await Promise.all([
        listPublishedSets(nextFeedId),
        listChangelogEntries(nextFeedId),
      ]);
      setPublishedSets(setsList);
      setChangelog(changelogList);
    } catch {
      setErrorMessage('Nie udało się pobrać danych publikacji z bazy w chmurze.');
    } finally {
      setIsLoading(false);
    }
  }, [uid]);

  useEffect(() => {
    setCreatorServers(loadCreatorServers());
    if (!authReady) return;
    if (!uid) {
      setFeedId(null);
      setPublishedSets([]);
      setChangelog([]);
      setIsLoading(false);
      return;
    }
    void fetchPublishState();
  }, [authReady, uid, fetchPublishState]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setPublishTarget(null);
        setJsonModal(null);
        setIsChangelogModalOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const copyToClipboard = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => {
        setCopiedKey((current) => (current === key ? null : current));
      }, 1600);
    } catch {
      // Ignore clipboard permission errors
    }
  };

  const openJsonPreview = (title: string, endpoint: string, payload: unknown) => {
    setJsonModal({
      title,
      endpoint,
      content: JSON.stringify(payload, null, 2),
      loading: false,
    });
  };

  const openPublishModal = (
    server: MinecraftServer,
    setItem: ServerSetItem,
    existing?: PublishedSetRecord,
  ) => {
    setPublishTarget({ server, setItem, existing });
    setPublishVersion(existing ? bumpPatchVersion(existing.version) : 'v1.0.0');
  };

  const handleConfirmPublish = async (event: FormEvent) => {
    event.preventDefault();
    if (!publishTarget || isPublishing || !uid) return;

    setIsPublishing(true);
    setErrorMessage(null);
    try {
      const activeFeedId = feedId ?? (await ensureUserFeedId(uid));
      setFeedId(activeFeedId);
      const saved = await publishCloudSet({
        uid,
        feedId: activeFeedId,
        existing: publishTarget.existing,
        serverId: publishTarget.server.id,
        serverName: publishTarget.server.name,
        serverSymbolId: publishTarget.server.symbolId,
        setId: publishTarget.setItem.id,
        setName: publishTarget.setItem.name,
        version: publishVersion.trim() || 'v1.0.0',
        slots: publishTarget.setItem.slots,
        existingSlugs: publishedSets.map((item) => item.slug),
      });

      setPublishedSets((prev) => {
        const exists = prev.some((item) => item.id === saved.id);
        if (exists) {
          return prev.map((item) => (item.id === saved.id ? saved : item));
        }
        return [saved, ...prev];
      });
      setPublishTarget(null);
    } catch {
      setErrorMessage('Nie udało się opublikować setu do chmury.');
    } finally {
      setIsPublishing(false);
    }
  };

  const handleUnpublish = async (record: PublishedSetRecord) => {
    if (!feedId) return;
    setErrorMessage(null);
    try {
      await unpublishCloudSet(feedId, record.slug);
      setPublishedSets((prev) => prev.filter((item) => item.id !== record.id));
    } catch {
      setErrorMessage('Nie udało się cofnąć publikacji setu.');
    }
  };

  const openNewChangelogModal = () => {
    setReleaseVersion(bumpPatchVersion(changelog[0]?.version));
    setReleaseTitle('');
    setReleaseServerName(creatorServers[0]?.name ?? '');
    setReleaseChanges(['']);
    setReleaseSetSlugs([]);
    setIsChangelogModalOpen(true);
  };

  const handleSaveChangelog = async (event: FormEvent) => {
    event.preventDefault();
    if (!releaseVersion.trim() || !releaseTitle.trim() || isSavingRelease || !uid) return;

    setIsSavingRelease(true);
    setErrorMessage(null);
    try {
      const activeFeedId = feedId ?? (await ensureUserFeedId(uid));
      setFeedId(activeFeedId);
      const created = await createCloudChangelogEntry({
        uid,
        feedId: activeFeedId,
        version: releaseVersion.trim(),
        title: releaseTitle.trim(),
        serverName: releaseServerName.trim(),
        changes: releaseChanges.map((c) => c.trim()).filter(Boolean),
        publishedSetSlugs: releaseSetSlugs,
      });

      setChangelog((prev) => [created, ...prev]);
      setIsChangelogModalOpen(false);
    } catch {
      setErrorMessage('Nie udało się dodać wpisu do changeloga.');
    } finally {
      setIsSavingRelease(false);
    }
  };

  const handleDeleteChangelog = async (id: string) => {
    if (!feedId) return;
    setErrorMessage(null);
    try {
      await deleteCloudChangelogEntry(feedId, id);
      setChangelog((prev) => prev.filter((item) => item.id !== id));
    } catch {
      setErrorMessage('Nie udało się usunąć wpisu z changeloga.');
    }
  };

  // Flatten Creator sets for clean listing
  const creatorSetEntries = useMemo(
    () =>
      creatorServers.flatMap((server) =>
        server.sets.map((setItem) => ({
          server,
          setItem,
          published: publishedSets.find(
            (pub) => pub.serverId === server.id && pub.setId === setItem.id,
          ),
        })),
      ),
    [creatorServers, publishedSets],
  );

  // Published sets whose source set was deleted in Creator
  const orphanedPublished = useMemo(
    () =>
      publishedSets.filter(
        (pub) =>
          !creatorServers.some(
            (server) =>
              server.id === pub.serverId && server.sets.some((s) => s.id === pub.setId),
          ),
      ),
    [creatorServers, publishedSets],
  );

  const toggleReleaseSlug = (slug: string) => {
    setReleaseSetSlugs((prev) =>
      prev.includes(slug) ? prev.filter((item) => item !== slug) : [...prev, slug],
    );
  };

  if (!authReady) {
    return (
      <section aria-label="Publish" className="h-full w-full px-4 py-5 sm:px-6 sm:py-7 lg:px-10 lg:py-8">
        <div className="rounded-xl bg-[#13161D] border border-white/[0.08] p-8 text-xs text-zinc-500">
          Ładowanie...
        </div>
      </section>
    );
  }

  if (!user) {
    return (
      <section aria-label="Publish" className="h-full w-full px-4 py-5 sm:px-6 sm:py-7 lg:px-10 lg:py-8">
        <div className="space-y-6">
          <h1 className="text-xl font-bold tracking-[-0.01em] text-zinc-100">Publish</h1>
          <CloudSignInCard
            title="Zaloguj się, aby publikować sety i aktualizacje"
            description="Opublikowane sety i changelog zapisywane są w chmurze (Firebase Firestore), dzięki czemu działają również na Vercelu i są udostępniane licencjonowanym pluginom."
          />
        </div>
      </section>
    );
  }

  return (
    <section
      aria-label="Publish"
      className="h-full w-full px-4 py-5 sm:px-6 sm:py-7 lg:px-10 lg:py-8"
    >
      <div className="w-full space-y-8">
        {/* Header + Segmented Tabs */}
        <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-baseline gap-3">
            <h1 className="text-xl font-bold tracking-[-0.01em] text-zinc-100">
              Publish
            </h1>
            <span className="text-xs text-zinc-500 tabular-nums">
              {publishedSets.length} w API · {changelog.length} aktualizacji
            </span>
          </div>

          <div className="inline-flex items-center p-1 rounded-lg bg-[#13161D] border border-white/[0.08] self-start">
            <button
              type="button"
              onClick={() => setActiveTab('api')}
              className={`inline-flex items-center gap-2 h-9 px-3.5 rounded-md text-xs font-medium whitespace-nowrap shrink-0 transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-400 ${
                activeTab === 'api'
                  ? 'bg-white/[0.09] text-zinc-50'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <Globe className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              <span>API Setów</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('changelog')}
              className={`inline-flex items-center gap-2 h-9 px-3.5 rounded-md text-xs font-medium whitespace-nowrap shrink-0 transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-400 ${
                activeTab === 'changelog'
                  ? 'bg-white/[0.09] text-zinc-50'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <FileText className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              <span>Changelog</span>
            </button>
          </div>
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

        {activeTab === 'api' ? (
          <div className="space-y-8">
            {/* Public API Endpoints Overview */}
            <div className="rounded-xl ui-stroke-panel bg-[#13161D]/95 border border-white/[0.08] divide-y divide-white/[0.06]">
              {[
                {
                  key: 'verify-license',
                  label: '1. Weryfikacja i przypisanie licencji do serwera (zwraca token sesji)',
                  method: 'POST',
                  path: '/api/public/licenses/verify',
                  preview: {
                    body: {
                      key: 'aB3k9-Zp2M1-qR8x4-Lm7N2',
                      serverId: 'survival-smp-01',
                    },
                    response: {
                      valid: true,
                      authorized: true,
                      serverBound: true,
                      boundServerId: 'survival-smp-01',
                      tokenType: 'Bearer',
                      token: '<otrzymany-token>',
                      endpoints: {
                        sets: '/api/public/sets',
                        changelog: '/api/public/changelog',
                      },
                    },
                  },
                },
                {
                  key: 'all-sets',
                  label: '2. Wszystkie opublikowane sety (wymaga aktywnej licencji)',
                  method: 'GET',
                  path: '/api/public/sets',
                  preview: {
                    authorized: true,
                    count: publishedSets.length,
                    sets: publishedSets,
                  },
                },
                {
                  key: 'all-changelog',
                  label: '2. Aktualizacje / Changelog (wymaga aktywnej licencji)',
                  method: 'GET',
                  path: '/api/public/changelog',
                  preview: {
                    authorized: true,
                    count: changelog.length,
                    releases: changelog,
                  },
                },
              ].map((endpoint) => {
                const fullUrl = `${apiOrigin}${endpoint.path}`;
                const isCopied = copiedKey === endpoint.key;

                return (
                  <div
                    key={endpoint.key}
                    className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="text-xs font-medium text-zinc-300">
                        {endpoint.label}
                      </div>
                      <div className="text-xs font-mono text-zinc-500 truncate">
                        {endpoint.method} {fullUrl}
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => openJsonPreview(endpoint.label, endpoint.path, endpoint.preview)}
                        className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] text-xs font-medium text-zinc-200 whitespace-nowrap transition-colors cursor-pointer"
                      >
                        <Code2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        <span>JSON</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void copyToClipboard(endpoint.key, fullUrl)}
                        className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] text-xs font-medium text-zinc-200 whitespace-nowrap transition-colors cursor-pointer"
                      >
                        {isCopied ? (
                          <>
                            <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" aria-hidden="true" />
                            <span>Skopiowano</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                            <span>Kopiuj URL</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                );
              })}
              <div className="px-5 py-3 bg-[#0E1014]/50 text-[11px] text-zinc-400 leading-relaxed">
                Po poprawnej weryfikacji klucza plugin przekazuje nagłówek{' '}
                <span className="font-mono text-zinc-200">Authorization: Bearer {'<token>'}</span>{' '}
                (lub <span className="font-mono text-zinc-200">X-License-Key: {'<klucz>'}</span>)
                przy każdym kolejnym zapytaniu o sety lub aktualizacje.
              </div>
            </div>

            {/* Sets from Creator ready to publish */}
            <div className="space-y-4">
              <div className="flex items-baseline justify-between gap-4">
                <h2 className="text-sm font-bold text-zinc-100">
                  Sety z Creatora
                </h2>
                <span className="text-xs text-zinc-500 tabular-nums">
                  {creatorSetEntries.length} dostępnych
                </span>
              </div>

              {isLoading ? (
                <div className="rounded-xl bg-[#13161D] border border-white/[0.08] p-8 text-xs text-zinc-500">
                  Ładowanie stanu API...
                </div>
              ) : creatorSetEntries.length === 0 ? (
                <div className="rounded-xl bg-[#13161D] border border-white/[0.08] px-6 py-10 flex flex-col items-start gap-4">
                  <div className="space-y-1">
                    <p className="text-sm font-medium text-zinc-200">
                      Nie masz jeszcze żadnych setów do upublicznienia
                    </p>
                    <p className="text-xs text-zinc-500">
                      Utwórz serwer i dodaj set w zakładce Creator, a potem opublikuj go tutaj do API.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={onOpenCreator}
                    className="inline-flex items-center gap-2 min-h-[40px] px-4 py-2 rounded-lg bg-zinc-100 text-zinc-950 hover:bg-white text-xs font-medium whitespace-nowrap transition-colors cursor-pointer"
                  >
                    Przejdź do Creatora
                  </button>
                </div>
              ) : (
                <div className="rounded-xl ui-stroke-panel bg-[#13161D]/95 border border-white/[0.08] divide-y divide-white/[0.06]">
                  {creatorSetEntries.map(({ server, setItem, published }) => {
                    const ServerIcon = getServerSymbolIcon(server.symbolId);
                    const slotCount = countPopulatedSlots(setItem.slots);
                    const endpointPath = published ? `/api/public/sets/${published.slug}` : '';
                    const fullEndpoint = published ? `${apiOrigin}${endpointPath}` : '';
                    const copyKey = `set-${setItem.id}`;

                    return (
                      <div
                        key={`${server.id}-${setItem.id}`}
                        className="px-5 py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                      >
                        <div className="min-w-0 space-y-1">
                          <div className="flex items-center gap-2 min-w-0">
                            <ServerIcon
                              className="w-4 h-4 text-zinc-400 shrink-0"
                              strokeWidth={1.75}
                              aria-hidden="true"
                            />
                            <span className="text-sm font-bold text-zinc-100 truncate">
                              {setItem.name}
                            </span>
                            <span className="text-xs text-zinc-500 truncate">
                              · {server.name}
                            </span>
                          </div>

                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-zinc-500 tabular-nums">
                            <span>{slotCount} / 27 slotów</span>
                            <span aria-hidden="true">·</span>
                            {published ? (
                              <>
                                <span className="text-emerald-400 font-medium">
                                  Opublikowany
                                </span>
                                <span aria-hidden="true">·</span>
                                <span className="font-mono text-zinc-300">
                                  {published.version}
                                </span>
                                <span aria-hidden="true">·</span>
                                <span className="font-mono text-zinc-500 truncate max-w-[320px]">
                                  {endpointPath}
                                </span>
                              </>
                            ) : (
                              <span>Nieopublikowany</span>
                            )}
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          {published ? (
                            <>
                              <button
                                type="button"
                                onClick={() => openPublishModal(server, setItem, published)}
                                className="wyx-btn-textured ui-btn-shimmer inline-flex items-center gap-1.5 h-9 px-3 rounded-lg bg-zinc-100 text-zinc-950 hover:bg-white text-xs font-medium whitespace-nowrap cursor-pointer"
                              >
                                <RefreshCw className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                                <span>Aktualizuj API</span>
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  openJsonPreview(
                                    `${server.name} / ${setItem.name}`,
                                    endpointPath,
                                    published,
                                  )
                                }
                                className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] text-xs font-medium text-zinc-200 whitespace-nowrap transition-colors cursor-pointer"
                              >
                                <Code2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                                <span>JSON</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => void copyToClipboard(copyKey, fullEndpoint)}
                                className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] text-xs font-medium text-zinc-200 whitespace-nowrap transition-colors cursor-pointer"
                              >
                                {copiedKey === copyKey ? (
                                  <>
                                    <Check
                                      className="w-3.5 h-3.5 text-emerald-400 shrink-0"
                                      aria-hidden="true"
                                    />
                                    <span>Skopiowano</span>
                                  </>
                                ) : (
                                  <>
                                    <Copy className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                                    <span>URL</span>
                                  </>
                                )}
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleUnpublish(published)}
                                aria-label={`Cofnij publikację setu ${setItem.name}`}
                                className="inline-flex items-center justify-center w-9 h-9 rounded-lg text-zinc-400 hover:text-red-400 hover:bg-red-500/10 transition-colors cursor-pointer"
                              >
                                <Trash2 className="w-4 h-4" aria-hidden="true" />
                              </button>
                            </>
                          ) : (
                            <button
                              type="button"
                              onClick={() => openPublishModal(server, setItem)}
                              className="wyx-btn-textured ui-btn-shimmer inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-zinc-100 text-zinc-950 hover:bg-white text-xs font-medium whitespace-nowrap cursor-pointer"
                            >
                              <UploadCloud className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                              <span>Opublikuj do API</span>
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Orphaned published sets (if removed from Creator) */}
            {orphanedPublished.length > 0 && (
              <div className="space-y-3">
                <h2 className="text-sm font-bold text-zinc-300">
                  Inne opublikowane w API
                </h2>
                <div className="rounded-xl ui-stroke-panel bg-[#13161D]/95 border border-white/[0.08] divide-y divide-white/[0.06]">
                  {orphanedPublished.map((record) => {
                    const SymbolIcon = getServerSymbolIcon(
                      isServerSymbolId(record.serverSymbolId) ? record.serverSymbolId : 'star',
                    );
                    const endpointPath = `/api/public/sets/${record.slug}`;
                    return (
                      <div
                        key={record.id}
                        className="px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                      >
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex items-center gap-2">
                            <SymbolIcon className="w-4 h-4 text-zinc-400 shrink-0" aria-hidden="true" />
                            <span className="text-sm font-bold text-zinc-100 truncate">
                              {record.setName}
                            </span>
                            <span className="text-xs text-zinc-500">· {record.serverName}</span>
                          </div>
                          <div className="text-xs font-mono text-zinc-500">
                            {record.version} · {endpointPath}
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() =>
                              openJsonPreview(
                                `${record.serverName} / ${record.setName}`,
                                endpointPath,
                                record,
                              )
                            }
                            className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] text-xs font-medium text-zinc-200 whitespace-nowrap cursor-pointer"
                          >
                            <Code2 className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>JSON</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleUnpublish(record)}
                            className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg text-xs font-medium text-red-400 hover:bg-red-500/10 whitespace-nowrap cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Usuń z API</span>
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        ) : (
          /* Changelog Tab */
          <div className="space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-0.5">
                <h2 className="text-sm font-bold text-zinc-100">
                  Changelog aktualizacji
                </h2>
                <p className="text-xs text-zinc-500">
                  Wpisy są dostępne dla pluginów pod{' '}
                  <span className="font-mono text-zinc-400">/api/public/changelog</span> po
                  poprawnej weryfikacji licencji.
                </p>
              </div>

              <button
                type="button"
                onClick={openNewChangelogModal}
                className="inline-flex items-center gap-2 min-h-[40px] px-4 py-2 rounded-lg bg-zinc-100 text-zinc-950 hover:bg-white text-xs font-medium whitespace-nowrap shrink-0 self-start sm:self-auto transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-400"
              >
                <Plus className="w-4 h-4 shrink-0" strokeWidth={2} aria-hidden="true" />
                <span>Dodaj aktualizację</span>
              </button>
            </div>

            {isLoading ? (
              <div className="rounded-xl bg-[#13161D] border border-white/[0.08] p-8 text-xs text-zinc-500">
                Ładowanie changeloga...
              </div>
            ) : changelog.length === 0 ? (
              <div className="rounded-xl bg-[#13161D] border border-white/[0.08] px-6 py-10 flex flex-col items-start gap-4">
                <div className="space-y-1">
                  <p className="text-sm font-medium text-zinc-200">
                    Brak wpisów w changelogu
                  </p>
                  <p className="text-xs text-zinc-500">
                    Dodaj pierwszą aktualizację, aby rejestrować zmiany w setach i udostępniać historię zmian przez API.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={openNewChangelogModal}
                  className="inline-flex items-center gap-2 min-h-[40px] px-4 py-2 rounded-lg bg-zinc-100 text-zinc-950 hover:bg-white text-xs font-medium whitespace-nowrap transition-colors cursor-pointer"
                >
                  <Plus className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>Dodaj pierwszą aktualizację</span>
                </button>
              </div>
            ) : (
              <div className="rounded-xl ui-stroke-panel bg-[#13161D]/95 border border-white/[0.08] divide-y divide-white/[0.06]">
                {changelog.map((entry) => (
                  <article key={entry.id} className="px-6 py-5 space-y-3">
                    <div className="flex items-start justify-between gap-4">
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
                          <span className="text-xs font-mono font-semibold text-zinc-300 tabular-nums">
                            {entry.version}
                          </span>
                          <h3 className="text-base font-bold text-zinc-100 break-words">
                            {entry.title}
                          </h3>
                        </div>

                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-zinc-500 tabular-nums">
                          {entry.serverName && (
                            <>
                              <span className="text-zinc-400">{entry.serverName}</span>
                              <span aria-hidden="true">·</span>
                            </>
                          )}
                          <span>{formatDateTime(entry.createdAt)}</span>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => void handleDeleteChangelog(entry.id)}
                        aria-label={`Usuń aktualizację ${entry.version}`}
                        className="inline-flex items-center justify-center w-8 h-8 rounded-lg text-zinc-500 hover:text-red-400 hover:bg-red-500/10 transition-colors cursor-pointer shrink-0"
                      >
                        <Trash2 className="w-4 h-4" aria-hidden="true" />
                      </button>
                    </div>

                    {entry.changes.length > 0 && (
                      <ul className="space-y-1.5 text-sm text-zinc-300 pl-4 list-disc marker:text-zinc-600">
                        {entry.changes.map((line, index) => (
                          <li key={index} className="leading-relaxed">
                            {line}
                          </li>
                        ))}
                      </ul>
                    )}

                    {entry.publishedSetSlugs.length > 0 && (
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-1 text-xs text-zinc-500">
                        <span>Powiązane API:</span>
                        {entry.publishedSetSlugs.map((slug) => (
                          <button
                            key={slug}
                            type="button"
                            onClick={() => {
                              const target = publishedSets.find((p) => p.slug === slug);
                              openJsonPreview(
                                slug,
                                `/api/public/sets/${slug}`,
                                target ?? { error: 'Set nie jest już opublikowany' },
                              );
                            }}
                            className="font-mono text-zinc-300 hover:text-white underline underline-offset-2 cursor-pointer"
                          >
                            /api/public/sets/{slug}
                          </button>
                        ))}
                      </div>
                    )}
                  </article>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Publish Set to API Modal */}
      {publishTarget && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="publish-set-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-[2px]"
          onClick={(event) => {
            if (event.target === event.currentTarget) {
              setPublishTarget(null);
            }
          }}
        >
          <div className="w-full max-w-sm rounded-xl bg-[#161A22] border border-white/[0.1] p-6 shadow-2xl">
            <div className="flex items-center justify-between gap-4 mb-5">
              <h2 id="publish-set-modal-title" className="text-base font-bold text-zinc-100">
                {publishTarget.existing ? 'Aktualizuj set w API' : 'Opublikuj set do API'}
              </h2>
              <button
                type="button"
                onClick={() => setPublishTarget(null)}
                aria-label="Zamknij"
                className="inline-flex items-center justify-center w-8 h-8 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.06] cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <form onSubmit={handleConfirmPublish} className="space-y-5">
              <div className="text-xs text-zinc-400 space-y-1">
                <div>
                  Serwer: <span className="text-zinc-100 font-medium">{publishTarget.server.name}</span>
                </div>
                <div>
                  Set: <span className="text-zinc-100 font-medium">{publishTarget.setItem.name}</span>
                </div>
              </div>

              <div>
                <label
                  htmlFor="publish-version-input"
                  className="block text-xs font-medium text-zinc-400 mb-2"
                >
                  Wersja publikacji
                </label>
                <input
                  id="publish-version-input"
                  type="text"
                  value={publishVersion}
                  onChange={(event) => setPublishVersion(event.target.value)}
                  placeholder="np. v1.0.0"
                  required
                  className="w-full min-h-[40px] px-3.5 py-2 rounded-lg bg-[#0E1014] border border-white/[0.1] text-sm font-mono text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-zinc-400"
                />
              </div>

              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setPublishTarget(null)}
                  className="min-h-[40px] px-4 py-2 rounded-lg text-sm font-medium text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.05] cursor-pointer"
                >
                  Anuluj
                </button>
                <button
                  type="submit"
                  disabled={isPublishing || !publishVersion.trim()}
                  className="min-h-[40px] px-4 py-2 rounded-lg text-sm font-medium bg-zinc-100 text-zinc-950 hover:bg-white disabled:opacity-40 cursor-pointer"
                >
                  {isPublishing
                    ? 'Publikowanie...'
                    : publishTarget.existing
                      ? 'Zaktualizuj'
                      : 'Opublikuj'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Add Changelog Release Modal */}
      {isChangelogModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="changelog-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-[2px]"
          onClick={(event) => {
            if (event.target === event.currentTarget) {
              setIsChangelogModalOpen(false);
            }
          }}
        >
          <div className="w-full max-w-lg rounded-xl bg-[#161A22] border border-white/[0.1] p-6 shadow-2xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between gap-4 mb-5">
              <h2 id="changelog-modal-title" className="text-base font-bold text-zinc-100">
                Nowa aktualizacja (Changelog)
              </h2>
              <button
                type="button"
                onClick={() => setIsChangelogModalOpen(false)}
                aria-label="Zamknij"
                className="inline-flex items-center justify-center w-8 h-8 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.06] cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <form onSubmit={handleSaveChangelog} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-[120px_1fr] gap-3">
                <div>
                  <label
                    htmlFor="release-version-input"
                    className="block text-xs font-medium text-zinc-400 mb-1.5"
                  >
                    Wersja
                  </label>
                  <input
                    id="release-version-input"
                    type="text"
                    value={releaseVersion}
                    onChange={(event) => setReleaseVersion(event.target.value)}
                    placeholder="v1.0.0"
                    required
                    className="w-full min-h-[40px] px-3 py-2 rounded-lg bg-[#0E1014] border border-white/[0.1] text-sm font-mono text-zinc-100 focus:outline-none focus:border-zinc-400"
                  />
                </div>

                <div>
                  <label
                    htmlFor="release-title-input"
                    className="block text-xs font-medium text-zinc-400 mb-1.5"
                  >
                    Tytuł aktualizacji
                  </label>
                  <input
                    id="release-title-input"
                    type="text"
                    value={releaseTitle}
                    onChange={(event) => setReleaseTitle(event.target.value)}
                    placeholder="np. Nowy Set PvP i balans"
                    required
                    className="w-full min-h-[40px] px-3 py-2 rounded-lg bg-[#0E1014] border border-white/[0.1] text-sm text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-zinc-400"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="release-server-select"
                  className="block text-xs font-medium text-zinc-400 mb-1.5"
                >
                  Serwer (opcjonalnie)
                </label>
                <select
                  id="release-server-select"
                  value={releaseServerName}
                  onChange={(event) => setReleaseServerName(event.target.value)}
                  className="w-full min-h-[40px] px-3 py-2 rounded-lg bg-[#0E1014] border border-white/[0.1] text-sm text-zinc-100 focus:outline-none focus:border-zinc-400"
                >
                  <option value="" className="bg-[#161A22]">
                    Wszystkie serwery
                  </option>
                  {creatorServers.map((server) => (
                    <option key={server.id} value={server.name} className="bg-[#161A22]">
                      {server.name}
                    </option>
                  ))}
                </select>
              </div>

              {/* List of changes */}
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-zinc-400">Lista zmian</span>
                  <button
                    type="button"
                    onClick={() => setReleaseChanges((prev) => [...prev, ''])}
                    className="inline-flex items-center gap-1 text-xs font-medium text-zinc-300 hover:text-zinc-100 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Dodaj punkt</span>
                  </button>
                </div>

                <div className="space-y-2">
                  {releaseChanges.map((change, index) => (
                    <div key={index} className="flex items-center gap-2">
                      <input
                        type="text"
                        value={change}
                        onChange={(event) =>
                          setReleaseChanges((prev) =>
                            prev.map((item, i) => (i === index ? event.target.value : item)),
                          )
                        }
                        placeholder={`Zmiana #${index + 1} (np. Dodano miecz Sharpness V)`}
                        className="flex-1 min-h-[38px] px-3 py-1.5 rounded-lg bg-[#0E1014] border border-white/[0.1] text-xs text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-zinc-400"
                      />
                      {releaseChanges.length > 1 && (
                        <button
                          type="button"
                          onClick={() =>
                            setReleaseChanges((prev) => prev.filter((_, i) => i !== index))
                          }
                          aria-label={`Usuń punkt ${index + 1}`}
                          className="inline-flex items-center justify-center w-8 h-8 rounded-lg text-zinc-500 hover:text-red-400 hover:bg-white/[0.05] cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>

              {/* Optional attach published API sets */}
              {publishedSets.length > 0 && (
                <div className="space-y-2 pt-1">
                  <span className="block text-xs font-medium text-zinc-400">
                    Powiąż opublikowane sety z API (opcjonalnie)
                  </span>
                  <div className="max-h-32 overflow-y-auto space-y-1.5 rounded-lg bg-[#0E1014] border border-white/[0.08] p-2.5">
                    {publishedSets.map((pub) => (
                      <label
                        key={pub.id}
                        className="flex items-center gap-2.5 px-2 py-1.5 rounded hover:bg-white/[0.04] text-xs text-zinc-300 cursor-pointer"
                      >
                        <input
                          type="checkbox"
                          checked={releaseSetSlugs.includes(pub.slug)}
                          onChange={() => toggleReleaseSlug(pub.slug)}
                          className="accent-zinc-200 cursor-pointer"
                        />
                        <span className="truncate font-medium text-zinc-100">
                          {pub.setName}
                        </span>
                        <span className="text-zinc-500 truncate">
                          ({pub.serverName} · {pub.version})
                        </span>
                      </label>
                    ))}
                  </div>
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setIsChangelogModalOpen(false)}
                  className="min-h-[40px] px-4 py-2 rounded-lg text-sm font-medium text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.05] cursor-pointer"
                >
                  Anuluj
                </button>
                <button
                  type="submit"
                  disabled={isSavingRelease || !releaseVersion.trim() || !releaseTitle.trim()}
                  className="min-h-[40px] px-4 py-2 rounded-lg text-sm font-medium bg-zinc-100 text-zinc-950 hover:bg-white disabled:opacity-40 cursor-pointer"
                >
                  {isSavingRelease ? 'Zapisywanie...' : 'Opublikuj wpis'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Live API JSON Preview Modal */}
      {jsonModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="json-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-[2px]"
          onClick={(event) => {
            if (event.target === event.currentTarget) {
              setJsonModal(null);
            }
          }}
        >
          <div className="w-full max-w-2xl rounded-xl bg-[#161A22] border border-white/[0.1] p-6 shadow-2xl flex flex-col max-h-[85vh]">
            <div className="flex items-center justify-between gap-4 mb-4">
              <div className="min-w-0">
                <h2 id="json-modal-title" className="text-base font-bold text-zinc-100 truncate">
                  {jsonModal.title}
                </h2>
                <div className="text-xs font-mono text-zinc-500 truncate">
                  GET {apiOrigin}
                  {jsonModal.endpoint}
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => void copyToClipboard('json-modal', jsonModal.content)}
                  className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-white/[0.07] hover:bg-white/[0.12] text-xs font-medium text-zinc-100 whitespace-nowrap cursor-pointer"
                >
                  {copiedKey === 'json-modal' ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                      <span>Skopiowano</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Kopiuj JSON</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setJsonModal(null)}
                  aria-label="Zamknij podgląd JSON"
                  className="inline-flex items-center justify-center w-8 h-8 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.06] cursor-pointer"
                >
                  <X className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
            </div>

            <pre className="flex-1 overflow-auto rounded-lg bg-[#0E1014] border border-white/[0.08] p-4 text-xs font-mono text-zinc-200 leading-relaxed">
              {jsonModal.loading ? 'Pobieranie danych z API...' : jsonModal.content}
            </pre>
          </div>
        </div>
      )}
    </section>
  );
}
