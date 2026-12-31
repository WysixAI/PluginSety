/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent } from 'react';
import { motion } from 'motion/react';
import {
  AlertCircle,
  Archive,
  Download,
  Eye,
  FileText,
  FolderOpen,
  Image as ImageIcon,
  Loader2,
  Lock,
  Package,
  Pause,
  Pencil,
  Play,
  Plus,
  Search,
  Trash2,
  Upload,
  Volume2,
  X,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { formatBytes, formatDuration, type AssetKind } from '../data/assetLibraryDb';
import {
  deleteCloudLibraryAsset,
  listLibraryCatalog,
  listUnlockedLibraryPayloads,
  payloadToBlob,
  updateCloudLibraryAsset,
  uploadCompressedLibraryAsset,
  type CloudLibraryCatalogItem,
} from '../data/cloudLibraryApi';
import { RankText } from './RankText';
import {
  USER_ROLES,
  hasRequiredRole,
  type UserRole,
} from '../lib/roles';

type FilterTab = 'all' | AssetKind;

const FILTER_TABS: ReadonlyArray<{ id: FilterTab; label: string }> = [
  { id: 'all', label: 'Wszystkie' },
  { id: 'image', label: 'Ikony / Obrazy' },
  { id: 'audio', label: 'Dźwięki' },
  { id: 'other', label: 'Inne' },
];

const KIND_LABELS: Record<AssetKind, string> = {
  image: 'Ikona / Obraz',
  audio: 'Dźwięk',
  other: 'Plik',
};

const TEXT_PREVIEW_EXTS = new Set(['txt', 'md', 'json', 'yml', 'yaml', 'mcmeta', 'cfg', 'ini', 'toml']);

function savedPercent(orig: number, stored: number): number | null {
  if (!orig || !stored || stored >= orig) return null;
  const pct = Math.round(((orig - stored) / orig) * 100);
  return pct >= 3 ? pct : null;
}

function triggerDownload(item: CloudLibraryCatalogItem, url: string): void {
  const a = document.createElement('a');
  a.href = url;
  const cleanName = item.name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9._-]+/g, '_')
    .replace(/^_+|_+$/g, '');
  a.download = cleanName ? `${cleanName}.${item.ext}` : item.filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

export function LibraryView() {
  const { user, isOwner, userRole, roleReady } = useAuth();

  const [catalog, setCatalog] = useState<CloudLibraryCatalogItem[]>([]);
  const [blobsMap, setBlobsMap] = useState<Map<string, Blob>>(() => new Map());
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ type: 'error' | 'ok'; text: string } | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [isExporting, setIsExporting] = useState(false);

  const [uploadMinRole, setUploadMinRole] = useState<UserRole>('User');
  const [filter, setFilter] = useState<FilterTab>('all');
  const [search, setSearch] = useState('');

  const [playingId, setPlayingId] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const [previewItem, setPreviewItem] = useState<CloudLibraryCatalogItem | null>(null);
  const [previewText, setPreviewText] = useState<string | null>(null);
  const [previewPixelated, setPreviewPixelated] = useState(false);

  const [editingItem, setEditingItem] = useState<CloudLibraryCatalogItem | null>(null);
  const [editName, setEditName] = useState('');
  const [editKind, setEditKind] = useState<AssetKind>('image');
  const [editTag, setEditTag] = useState('');
  const [editMinRole, setEditMinRole] = useState<UserRole>('User');
  const [editPixelated, setEditPixelated] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const blobUrlsRef = useRef<Map<string, string>>(new Map());
  const [, setUrlRevision] = useState(0);

  const getObjectUrl = useCallback(
    (id: string): string | null => {
      const existing = blobUrlsRef.current.get(id);
      if (existing) return existing;
      const blob = blobsMap.get(id);
      if (!blob) return null;
      const url = URL.createObjectURL(blob);
      blobUrlsRef.current.set(id, url);
      return url;
    },
    [blobsMap],
  );

  useEffect(() => {
    const urls = blobUrlsRef.current;
    return () => {
      audioRef.current?.pause();
      urls.forEach((url) => URL.revokeObjectURL(url));
      urls.clear();
    };
  }, []);

  const loadLibrary = useCallback(async () => {
    if (!user || !roleReady) return;
    setLoading(true);
    setLoadError(null);

    try {
      const [items, payloads] = await Promise.all([
        listLibraryCatalog(),
        listUnlockedLibraryPayloads(userRole, isOwner),
      ]);

      const nextBlobs = new Map<string, Blob>();
      const entries = Array.from(payloads.entries());
      await Promise.all(
        entries.map(async ([id, payload]) => {
          try {
            const blob = await payloadToBlob(payload);
            nextBlobs.set(id, blob);
          } catch {
            // Skip malformed single item without crashing view
          }
        }),
      );

      // Rebuild object URLs cleanly
      blobUrlsRef.current.forEach((url) => URL.revokeObjectURL(url));
      blobUrlsRef.current.clear();
      nextBlobs.forEach((blob, id) => {
        blobUrlsRef.current.set(id, URL.createObjectURL(blob));
      });

      setCatalog(items);
      setBlobsMap(nextBlobs);
      setUrlRevision((r) => r + 1);
    } catch {
      setLoadError('Nie udało się wczytać biblioteki assetów z bazy danych.');
    } finally {
      setLoading(false);
    }
  }, [isOwner, roleReady, user, userRole]);

  useEffect(() => {
    void loadLibrary();
  }, [loadLibrary]);

  useEffect(() => {
    if (!previewItem) {
      setPreviewText(null);
      return;
    }
    setPreviewPixelated(Boolean(previewItem.pixelated));

    const blob = blobsMap.get(previewItem.id);
    if (
      blob &&
      previewItem.kind === 'other' &&
      TEXT_PREVIEW_EXTS.has(previewItem.ext.toLowerCase())
    ) {
      let active = true;
      void blob
        .slice(0, 100 * 1024)
        .text()
        .then((txt) => {
          if (active) setPreviewText(txt);
        });
      return () => {
        active = false;
      };
    }
    setPreviewText(null);
  }, [blobsMap, previewItem]);

  const stopAudio = useCallback(() => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
    }
    setPlayingId(null);
  }, []);

  const handleTogglePlay = useCallback(
    (item: CloudLibraryCatalogItem) => {
      const audio = audioRef.current;
      const url = getObjectUrl(item.id);
      if (!audio || !url) return;

      if (playingId === item.id) {
        audio.pause();
        setPlayingId(null);
        return;
      }

      audio.src = url;
      audio.currentTime = 0;
      setPlayingId(item.id);
      void audio.play().catch(() => {
        setPlayingId(null);
        setNotice({ type: 'error', text: `Nie udało się odtworzyć „${item.name}”.` });
      });
    },
    [getObjectUrl, playingId],
  );

  const handleFilesAdded = useCallback(
    async (fileList: FileList | File[]) => {
      if (!user || !isOwner) return;
      const files = Array.from(fileList);
      if (files.length === 0) return;

      setIsUploading(true);
      setNotice(null);

      const addedItems: CloudLibraryCatalogItem[] = [];
      const errors: string[] = [];

      for (const file of files) {
        try {
          const { item, blob } = await uploadCompressedLibraryAsset({
            ownerId: user.uid,
            file,
            minRole: uploadMinRole,
          });
          addedItems.push(item);
          setBlobsMap((prev) => {
            const next = new Map(prev);
            next.set(item.id, blob);
            return next;
          });
          blobUrlsRef.current.set(item.id, URL.createObjectURL(blob));
        } catch (err) {
          errors.push(err instanceof Error ? err.message : `Błąd: ${file.name}`);
        }
      }

      if (addedItems.length > 0) {
        setCatalog((prev) => [...addedItems.reverse(), ...prev]);
        setUrlRevision((r) => r + 1);
      }

      if (errors.length > 0) {
        setNotice({ type: 'error', text: errors[0] });
      } else if (addedItems.length === 1) {
        const it = addedItems[0];
        const pct = savedPercent(it.originalSizeBytes, it.sizeBytes);
        setNotice({
          type: 'ok',
          text: pct
            ? `Dodano „${it.name}” (${formatBytes(it.originalSizeBytes)} → ${formatBytes(it.sizeBytes)}, -${pct}%) · min. ranga: ${it.minRole}`
            : `Dodano „${it.name}” (${formatBytes(it.sizeBytes)}) · min. ranga: ${it.minRole}`,
        });
      } else if (addedItems.length > 1) {
        setNotice({
          type: 'ok',
          text: `Dodano i skompresowano ${addedItems.length} assetów (min. ranga: ${uploadMinRole}).`,
        });
      }

      setIsUploading(false);
    },
    [isOwner, uploadMinRole, user],
  );

  const handleDrop = useCallback(
    (event: DragEvent<HTMLElement>) => {
      event.preventDefault();
      event.stopPropagation();
      setIsDragging(false);
      if (!isOwner) return;
      if (event.dataTransfer?.files && event.dataTransfer.files.length > 0) {
        void handleFilesAdded(event.dataTransfer.files);
      }
    },
    [handleFilesAdded, isOwner],
  );

  const handleOpenEdit = (item: CloudLibraryCatalogItem) => {
    setEditingItem(item);
    setEditName(item.name);
    setEditKind(item.kind);
    setEditTag(item.tag);
    setEditMinRole(item.minRole);
    setEditPixelated(Boolean(item.pixelated));
  };

  const handleSaveEdit = async () => {
    if (!editingItem || !editName.trim()) return;
    await updateCloudLibraryAsset(editingItem.id, {
      name: editName.trim(),
      kind: editKind,
      tag: editTag.trim(),
      pixelated: editPixelated,
      minRole: editMinRole,
    });
    const updated: CloudLibraryCatalogItem = {
      ...editingItem,
      name: editName.trim(),
      kind: editKind,
      tag: editTag.trim(),
      pixelated: editPixelated,
      minRole: editMinRole,
      updatedAt: new Date().toISOString(),
    };
    setCatalog((prev) => prev.map((it) => (it.id === updated.id ? updated : it)));
    if (previewItem?.id === updated.id) setPreviewItem(updated);
    setEditingItem(null);
  };

  const handleDelete = async (item: CloudLibraryCatalogItem) => {
    if (playingId === item.id) stopAudio();
    await deleteCloudLibraryAsset(item.id);
    const url = blobUrlsRef.current.get(item.id);
    if (url) {
      URL.revokeObjectURL(url);
      blobUrlsRef.current.delete(item.id);
    }
    setBlobsMap((prev) => {
      const next = new Map(prev);
      next.delete(item.id);
      return next;
    });
    setCatalog((prev) => prev.filter((it) => it.id !== item.id));
    if (previewItem?.id === item.id) setPreviewItem(null);
  };

  const handleExportZip = async () => {
    const unlocked = catalog.filter((item) => blobsMap.has(item.id));
    if (unlocked.length === 0) return;
    setIsExporting(true);
    try {
      const { default: JSZip } = await import('jszip');
      const zip = new JSZip();
      const used = new Set<string>();
      for (const item of unlocked) {
        const blob = blobsMap.get(item.id);
        if (!blob) continue;
        const folder = item.kind === 'image' ? 'ikony' : item.kind === 'audio' ? 'dzwieki' : 'inne';
        const base =
          item.name
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .replace(/[^a-zA-Z0-9_-]+/g, '_')
            .replace(/^_+|_+$/g, '') || 'asset';
        let entryName = `${folder}/${base}.${item.ext}`;
        let c = 2;
        while (used.has(entryName.toLowerCase())) {
          entryName = `${folder}/${base}_${c}.${item.ext}`;
          c += 1;
        }
        used.add(entryName.toLowerCase());
        zip.file(entryName, blob);
      }
      const out = await zip.generateAsync({ type: 'blob' });
      const url = URL.createObjectURL(out);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'wyx-library-assets.zip';
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1200);
    } finally {
      setIsExporting(false);
    }
  };

  const stats = useMemo(() => {
    let images = 0;
    let audio = 0;
    let storedBytes = 0;
    let origBytes = 0;
    for (const item of catalog) {
      if (item.kind === 'image') images += 1;
      else if (item.kind === 'audio') audio += 1;
      storedBytes += item.sizeBytes;
      origBytes += item.originalSizeBytes || item.sizeBytes;
    }
    return { total: catalog.length, images, audio, storedBytes, origBytes };
  }, [catalog]);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return catalog.filter((item) => {
      if (filter !== 'all' && item.kind !== filter) return false;
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        item.filename.toLowerCase().includes(q) ||
        item.tag.toLowerCase().includes(q) ||
        item.ext.toLowerCase().includes(q) ||
        item.minRole.toLowerCase().includes(q)
      );
    });
  }, [catalog, filter, search]);

  const totalSavedPct = savedPercent(stats.origBytes, stats.storedBytes);

  return (
    <section
      aria-label="Library"
      onDragOver={(e) => {
        if (!isOwner) return;
        e.preventDefault();
        if (!isDragging) setIsDragging(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setIsDragging(false);
      }}
      onDrop={handleDrop}
      className="relative h-full w-full px-4 py-5 sm:px-6 sm:py-7 lg:px-10 lg:py-8 overflow-y-auto"
    >
      <audio ref={audioRef} onEnded={() => setPlayingId(null)} className="hidden" />

      {isOwner && (
        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept="image/*,audio/*,.png,.jpg,.jpeg,.webp,.gif,.svg,.mp3,.ogg,.wav,.flac,.m4a,.json,.yml,.yaml,.txt,.md,.mcmeta"
          className="hidden"
          onChange={(e) => {
            if (e.target.files && e.target.files.length > 0) {
              void handleFilesAdded(e.target.files);
            }
            e.target.value = '';
          }}
        />
      )}

      {isDragging && isOwner && (
        <div className="pointer-events-none fixed inset-4 z-40 rounded-2xl border-2 border-dashed border-[#668CFF] bg-[#0E1014]/85 backdrop-blur-xs flex flex-col items-center justify-center gap-3">
          <Upload className="w-8 h-8 text-[#8BA8FF]" strokeWidth={1.75} aria-hidden="true" />
          <p className="text-sm font-semibold text-zinc-100">
            Upuść assety — zostaną automatycznie skompresowane (min. ranga: {uploadMinRole})
          </p>
        </div>
      )}

      <div className="w-full space-y-5">
        {/* Header */}
        <header className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <span className="inline-flex items-center justify-center w-9 h-9 rounded-lg bg-[#668CFF]/15 text-[#8BA8FF] border border-[#668CFF]/30 shrink-0">
              <FolderOpen className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <div className="flex items-center gap-2.5 flex-wrap">
                <h1 className="text-xl font-bold tracking-[-0.01em] text-zinc-100">Library</h1>
                <RankText role={userRole} isOwner={isOwner} size="sm" />
                <span className="text-xs text-zinc-500 tabular-nums">
                  {stats.total} assetów · {stats.images} ikon · {stats.audio} dźwięków
                  {isOwner && stats.storedBytes > 0
                    ? ` · ${formatBytes(stats.storedBytes)}${totalSavedPct ? ` (-${totalSavedPct}%)` : ''}`
                    : ''}
                </span>
              </div>
              <p className="text-xs text-zinc-500 mt-0.5 truncate">
                {isOwner
                  ? 'Najedź na kafelek, aby zobaczyć przyciski i dane — ikony oraz audio kompresują się przed zapisem w bazie'
                  : 'Najedź na kafelek, aby podejrzeć dane i pobrać assety dostępne dla Twojej rangi'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0 flex-wrap">
            {isOwner && (
              <div
                className="inline-flex items-center gap-1.5 h-9 pl-2.5 pr-1 rounded-lg bg-[#0E1014] border border-white/[0.08]"
                title="Minimalna ranga wymagana dla nowo dodawanych assetów"
              >
                <span className="text-[11px] text-zinc-500 whitespace-nowrap">Min. ranga:</span>
                <select
                  value={uploadMinRole}
                  onChange={(e) => setUploadMinRole(e.target.value as UserRole)}
                  aria-label="Minimalna ranga dla nowych assetów"
                  className="bg-transparent text-xs font-semibold text-zinc-100 focus:outline-none cursor-pointer pr-1"
                >
                  {USER_ROLES.map((r) => (
                    <option key={r} value={r} className="bg-[#161A22] text-zinc-100">
                      {r}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {catalog.some((i) => blobsMap.has(i.id)) && (
              <button
                type="button"
                disabled={isExporting}
                onClick={() => void handleExportZip()}
                className="wyx-btn-dark-textured ui-stroke-hover inline-flex items-center gap-1.5 h-9 px-3 rounded-lg bg-white/[0.06] hover:bg-white/[0.1] border border-white/[0.1] text-xs font-medium text-zinc-200 cursor-pointer disabled:opacity-50"
              >
                {isExporting ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Archive className="w-3.5 h-3.5" aria-hidden="true" />
                )}
                <span>.zip</span>
              </button>
            )}

            {isOwner && (
              <button
                type="button"
                disabled={isUploading}
                onClick={() => fileInputRef.current?.click()}
                className="wyx-btn-textured ui-btn-shimmer inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-[#668CFF] text-zinc-950 hover:bg-[#7A9BFF] text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                {isUploading ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Plus className="w-4 h-4" strokeWidth={2} aria-hidden="true" />
                )}
                <span>Dodaj asset</span>
              </button>
            )}
          </div>
        </header>

        {/* Notices */}
        {loadError && (
          <div className="rounded-lg bg-red-500/10 border border-red-500/25 px-3.5 py-2.5 text-xs text-red-300 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{loadError}</span>
          </div>
        )}

        {notice && (
          <div
            className={`rounded-lg px-3.5 py-2.5 text-xs flex items-center justify-between gap-2 border ${
              notice.type === 'error'
                ? 'bg-red-500/10 border-red-500/25 text-red-300'
                : 'bg-emerald-500/10 border-emerald-500/25 text-emerald-300'
            }`}
          >
            <span>{notice.text}</span>
            <button
              type="button"
              onClick={() => setNotice(null)}
              aria-label="Zamknij komunikat"
              className="opacity-70 hover:opacity-100 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
        )}

        {/* Filter bar & Search */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div
            role="tablist"
            aria-label="Filtr kategorii assetów"
            className="inline-flex items-center p-0.5 rounded-lg bg-[#0E1014] border border-white/[0.08] overflow-x-auto max-w-full"
          >
            {FILTER_TABS.map((tab) => {
              const isActive = filter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  onClick={() => setFilter(tab.id)}
                  className={`relative px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                    isActive ? 'text-zinc-100' : 'text-zinc-500 hover:text-zinc-300'
                  }`}
                >
                  {isActive && (
                    <motion.span
                      layoutId="library-filter-pill"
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
              placeholder="Szukaj po nazwie, tagu lub randze..."
              className="w-full min-h-[38px] pl-9 pr-3 py-1.5 rounded-lg bg-[#0E1014] border border-white/[0.08] text-xs text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-[#668CFF] transition-colors"
            />
          </div>
        </div>

        {/* Frosted Square Tiles Grid */}
        {loading ? (
          <div className="ui-stroke-panel rounded-xl bg-[#13161D]/95 border border-white/[0.08] px-6 py-12 flex items-center justify-center gap-2 text-xs text-zinc-500">
            <Loader2 className="w-4 h-4 animate-spin text-[#8BA8FF]" aria-hidden="true" />
            <span>Wczytywanie biblioteki...</span>
          </div>
        ) : catalog.length === 0 ? (
          isOwner ? (
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="ui-stroke-panel w-full rounded-xl bg-[#13161D]/60 border border-dashed border-white/[0.14] hover:border-[#668CFF]/50 px-6 py-16 flex flex-col items-center justify-center gap-3 text-center transition-colors cursor-pointer"
            >
              <span className="inline-flex items-center justify-center w-12 h-12 rounded-xl bg-white/[0.05] border border-white/[0.08] text-[#8BA8FF]">
                <Upload className="w-5 h-5" strokeWidth={1.75} aria-hidden="true" />
              </span>
              <div className="space-y-1">
                <div className="text-sm font-semibold text-zinc-100">Biblioteka jest pusta</div>
                <p className="text-xs text-zinc-500 max-w-md">
                  Dodaj ikony, obrazy lub krótkie dźwięki — aplikacja automatycznie je skompresuje
                  (WebP / gzip) i przypisze wybraną rangę minimalną ({uploadMinRole}).
                </p>
              </div>
            </button>
          ) : (
            <div className="ui-stroke-panel rounded-xl bg-[#13161D]/60 border border-white/[0.08] px-6 py-12 text-center text-xs text-zinc-500">
              Właściciel nie dodał jeszcze żadnych assetów do biblioteki.
            </div>
          )
        ) : filteredItems.length === 0 ? (
          <div className="ui-stroke-panel rounded-xl bg-[#13161D]/60 border border-white/[0.08] px-6 py-10 text-xs text-zinc-500">
            Brak assetów pasujących do filtra lub wyszukiwania.
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-3.5">
            {filteredItems.map((item) => {
              const unlocked = hasRequiredRole(userRole, item.minRole, isOwner);
              const url = unlocked ? getObjectUrl(item.id) : null;
              const isPlaying = playingId === item.id;
              const pct = savedPercent(item.originalSizeBytes, item.sizeBytes);

              return (
                <div
                  key={item.id}
                  tabIndex={0}
                  onClick={() => {
                    if (unlocked && url) setPreviewItem(item);
                  }}
                  onKeyDown={(e) => {
                    if ((e.key === 'Enter' || e.key === ' ') && unlocked && url) {
                      e.preventDefault();
                      setPreviewItem(item);
                    }
                  }}
                  className={`group relative aspect-square rounded-xl border transition-all duration-200 overflow-hidden flex flex-col justify-between focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#668CFF] ${
                    unlocked
                      ? 'bg-[#14171F]/35 border-white/[0.07] hover:bg-[#151A26]/95 hover:border-[#668CFF]/55 hover:shadow-[0_0_24px_-6px_rgba(102,140,255,0.45)] cursor-pointer'
                      : 'bg-[#111319]/30 border-white/[0.05] cursor-default'
                  }`}
                >
                  {/* Top row: subtle rank badge at rest, compression & type revealed on hover */}
                  <div className="relative z-10 flex items-center justify-between gap-1 p-2.5">
                    <RankText
                      role={item.minRole}
                      size="xs"
                      className={`transition-opacity duration-200 ${
                        unlocked ? 'opacity-65 group-hover:opacity-100' : 'opacity-90'
                      }`}
                    />

                    <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity duration-200">
                      {pct !== null && (
                        <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 border border-emerald-400/30 text-[10px] font-mono text-emerald-300 tabular-nums">
                          -{pct}%
                        </span>
                      )}
                      <span className="inline-flex items-center justify-center w-5 h-5 rounded bg-white/[0.06] border border-white/[0.08] text-zinc-300">
                        {item.kind === 'image' ? (
                          <ImageIcon className="w-3 h-3" aria-hidden="true" />
                        ) : item.kind === 'audio' ? (
                          <Volume2 className="w-3 h-3" aria-hidden="true" />
                        ) : (
                          <FileText className="w-3 h-3" aria-hidden="true" />
                        )}
                      </span>
                    </div>
                  </div>

                  {/* Center Appearance */}
                  <div className="absolute inset-0 flex items-center justify-center p-6 pointer-events-none">
                    {!unlocked ? (
                      <div className="flex flex-col items-center gap-2 text-zinc-500">
                        <span className="inline-flex items-center justify-center w-10 h-10 rounded-xl bg-white/[0.04] border border-white/[0.08]">
                          <Lock className="w-4 h-4 text-zinc-400" strokeWidth={1.75} aria-hidden="true" />
                        </span>
                        <span className="text-[10px] font-medium text-zinc-500">
                          Wymaga {item.minRole}
                        </span>
                      </div>
                    ) : item.kind === 'image' && url ? (
                      <img
                        src={url}
                        alt={item.name}
                        className={`max-h-[56%] max-w-[62%] object-contain opacity-75 group-hover:opacity-100 group-hover:scale-110 transition-all duration-200 ${
                          item.pixelated ? '[image-rendering:pixelated]' : ''
                        }`}
                      />
                    ) : item.kind === 'audio' && url ? (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleTogglePlay(item);
                        }}
                        aria-label={isPlaying ? `Pauza ${item.name}` : `Odtwórz ${item.name}`}
                        className={`pointer-events-auto wyx-btn-textured inline-flex items-center justify-center w-11 h-11 rounded-full border transition-all duration-200 cursor-pointer ${
                          isPlaying
                            ? 'bg-[#668CFF] border-[#668CFF] text-zinc-950 scale-105 opacity-100 shadow-[0_0_20px_-4px_rgba(102,140,255,0.7)]'
                            : 'bg-white/[0.06] border-white/[0.12] text-zinc-200 opacity-75 group-hover:opacity-100 group-hover:bg-[#668CFF] group-hover:border-[#668CFF] group-hover:text-zinc-950'
                        }`}
                      >
                        {isPlaying ? (
                          <Pause className="w-4 h-4" strokeWidth={2} aria-hidden="true" />
                        ) : (
                          <Play className="w-4 h-4 ml-0.5" strokeWidth={2} aria-hidden="true" />
                        )}
                      </button>
                    ) : (
                      <div className="flex flex-col items-center gap-1.5 opacity-65 group-hover:opacity-100 transition-opacity duration-200">
                        <Package
                          className="w-8 h-8 text-[#8BA8FF]"
                          strokeWidth={1.5}
                          aria-hidden="true"
                        />
                        <span className="text-[10px] font-mono uppercase text-zinc-400">
                          .{item.ext}
                        </span>
                      </div>
                    )}
                  </div>

                  {/* Bottom Info & Hover Actions Overlay */}
                  <div className="relative z-10 p-2.5 bg-gradient-to-t from-[#0D1017]/95 via-[#0D1017]/70 to-transparent transition-all duration-200">
                    {/* Name stays softly visible at rest, sharp on hover */}
                    <div
                      className={`text-xs font-semibold truncate transition-colors duration-200 ${
                        unlocked
                          ? 'text-zinc-300/80 group-hover:text-zinc-50'
                          : 'text-zinc-500'
                      }`}
                      title={item.name}
                    >
                      {item.name}
                    </div>

                    {/* Extra details + action buttons revealed smoothly on hover */}
                    <div className="max-h-0 opacity-0 group-hover:max-h-20 group-hover:opacity-100 group-focus-within:max-h-20 group-focus-within:opacity-100 overflow-hidden transition-all duration-200">
                      <div className="pt-0.5 text-[10px] text-zinc-400 tabular-nums truncate">
                        <span className="font-mono uppercase">{item.ext}</span> ·{' '}
                        {formatBytes(item.sizeBytes)}
                        {item.width > 0 && item.height > 0 ? ` · ${item.width}×${item.height}` : ''}
                        {item.durationSec > 0 ? ` · ${formatDuration(item.durationSec)}` : ''}
                      </div>

                      {unlocked && url && (
                        <div className="pt-2 flex items-center justify-between gap-1">
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setPreviewItem(item);
                              }}
                              title="Podgląd"
                              aria-label={`Podgląd ${item.name}`}
                              className="inline-flex items-center justify-center w-6 h-6 rounded bg-white/[0.08] hover:bg-white/[0.16] text-zinc-200 cursor-pointer"
                            >
                              <Eye className="w-3 h-3" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                triggerDownload(item, url);
                              }}
                              title="Pobierz"
                              aria-label={`Pobierz ${item.name}`}
                              className="inline-flex items-center justify-center w-6 h-6 rounded bg-white/[0.08] hover:bg-[#668CFF] hover:text-zinc-950 text-zinc-200 cursor-pointer transition-colors"
                            >
                              <Download className="w-3 h-3" aria-hidden="true" />
                            </button>
                            {isOwner && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleOpenEdit(item);
                                }}
                                title="Edytuj i ranga"
                                aria-label={`Edytuj ${item.name}`}
                                className="inline-flex items-center justify-center w-6 h-6 rounded bg-white/[0.08] hover:bg-white/[0.16] text-zinc-200 cursor-pointer"
                              >
                                <Pencil className="w-3 h-3" aria-hidden="true" />
                              </button>
                            )}
                          </div>

                          {isOwner && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                void handleDelete(item);
                              }}
                              title="Usuń"
                              aria-label={`Usuń ${item.name}`}
                              className="inline-flex items-center justify-center w-6 h-6 rounded bg-white/[0.06] hover:bg-red-500/25 text-zinc-400 hover:text-red-300 cursor-pointer transition-colors"
                            >
                              <Trash2 className="w-3 h-3" aria-hidden="true" />
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Preview Modal */}
      {previewItem && getObjectUrl(previewItem.id) && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-[2px]"
          onClick={(e) => {
            if (e.target === e.currentTarget) setPreviewItem(null);
          }}
        >
          <div className="w-full max-w-2xl max-h-[88vh] rounded-xl bg-[#161A22] border border-white/[0.1] flex flex-col overflow-hidden shadow-2xl">
            <div className="px-5 py-4 border-b border-white/[0.06] flex items-center justify-between gap-3 shrink-0">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <h2 className="text-sm font-bold text-zinc-100 truncate">{previewItem.name}</h2>
                  <RankText role={previewItem.minRole} size="xs" />
                </div>
                <p className="text-xs text-zinc-500 tabular-nums truncate mt-0.5">
                  {KIND_LABELS[previewItem.kind]} · {previewItem.ext.toUpperCase()} ·{' '}
                  {formatBytes(previewItem.sizeBytes)}
                  {previewItem.originalSizeBytes > previewItem.sizeBytes
                    ? ` (z ${formatBytes(previewItem.originalSizeBytes)})`
                    : ''}
                  {previewItem.width > 0 && previewItem.height > 0
                    ? ` · ${previewItem.width}×${previewItem.height}px`
                    : ''}
                  {previewItem.durationSec > 0
                    ? ` · ${formatDuration(previewItem.durationSec)}`
                    : ''}
                  {previewItem.tag ? ` · #${previewItem.tag}` : ''}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {previewItem.kind === 'image' && (
                  <button
                    type="button"
                    onClick={() => setPreviewPixelated((p) => !p)}
                    className={`h-8 px-2.5 rounded-lg border text-xs font-medium cursor-pointer transition-colors ${
                      previewPixelated
                        ? 'bg-[#668CFF]/20 border-[#668CFF]/45 text-zinc-100'
                        : 'bg-white/[0.05] border-white/[0.1] text-zinc-300 hover:bg-white/[0.1]'
                    }`}
                  >
                    Pixel art
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    const url = getObjectUrl(previewItem.id);
                    if (url) triggerDownload(previewItem, url);
                  }}
                  className="wyx-btn-textured inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-zinc-100 text-zinc-950 hover:bg-white text-xs font-semibold cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Pobierz</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewItem(null)}
                  aria-label="Zamknij podgląd"
                  className="inline-flex items-center justify-center w-8 h-8 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.06] cursor-pointer"
                >
                  <X className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
            </div>

            <div className="p-6 bg-[#0E1014] overflow-auto flex-1 flex items-center justify-center">
              {previewItem.kind === 'image' ? (
                <img
                  src={getObjectUrl(previewItem.id) ?? undefined}
                  alt={previewItem.name}
                  className={`max-h-[60vh] w-auto object-contain rounded-lg ${
                    previewPixelated ? 'min-w-[160px] [image-rendering:pixelated]' : ''
                  }`}
                />
              ) : previewItem.kind === 'audio' ? (
                <div className="w-full max-w-md space-y-4 text-center">
                  <div className="inline-flex items-center justify-center w-14 h-14 rounded-2xl bg-[#668CFF]/15 border border-[#668CFF]/30 text-[#8BA8FF]">
                    <Volume2 className="w-6 h-6" strokeWidth={1.75} aria-hidden="true" />
                  </div>
                  <div className="text-sm font-semibold text-zinc-100 truncate">
                    {previewItem.filename}
                  </div>
                  <audio
                    controls
                    src={getObjectUrl(previewItem.id) ?? undefined}
                    className="w-full h-10"
                  />
                </div>
              ) : previewText !== null ? (
                <pre className="w-full max-h-[55vh] overflow-auto text-xs font-mono leading-relaxed text-zinc-200 whitespace-pre-wrap">
                  {previewText}
                </pre>
              ) : (
                <div className="text-center space-y-2 text-xs text-zinc-400">
                  <Package
                    className="w-10 h-10 mx-auto text-[#8BA8FF]/80"
                    strokeWidth={1.5}
                    aria-hidden="true"
                  />
                  <div className="font-mono text-zinc-200">{previewItem.filename}</div>
                  <div>Ten typ pliku nie ma podglądu — możesz go pobrać powyżej.</div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Owner Edit Modal */}
      {isOwner && editingItem && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-[2px]"
          onClick={(e) => {
            if (e.target === e.currentTarget) setEditingItem(null);
          }}
        >
          <div className="w-full max-w-md rounded-xl bg-[#161A22] border border-white/[0.1] p-5 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-zinc-100">Edytuj asset</h2>
              <button
                type="button"
                onClick={() => setEditingItem(null)}
                aria-label="Zamknij"
                className="inline-flex items-center justify-center w-8 h-8 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.06] cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-zinc-400 mb-1.5">Nazwa</label>
                <input
                  type="text"
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="w-full min-h-[38px] px-3 py-1.5 rounded-lg bg-[#0E1014] border border-white/[0.1] text-sm text-zinc-100 focus:outline-none focus:border-[#668CFF]"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-zinc-400 mb-1.5">
                  Minimalna ranga do dostępu
                </label>
                <div className="grid grid-cols-4 gap-1.5">
                  {USER_ROLES.map((roleOpt) => {
                    const selected = editMinRole === roleOpt;
                    return (
                      <button
                        key={roleOpt}
                        type="button"
                        onClick={() => setEditMinRole(roleOpt)}
                        className={`h-8 rounded-lg text-xs transition-all cursor-pointer ${
                          selected
                            ? 'bg-white/[0.08]'
                            : 'bg-[#0E1014]/60 opacity-50 hover:opacity-100'
                        }`}
                      >
                        <RankText role={roleOpt} size="xs" />
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-zinc-400 mb-1.5">Kategoria</label>
                <select
                  value={editKind}
                  onChange={(e) => setEditKind(e.target.value as AssetKind)}
                  className="w-full min-h-[38px] px-3 py-1.5 rounded-lg bg-[#0E1014] border border-white/[0.1] text-xs text-zinc-100 focus:outline-none focus:border-[#668CFF]"
                >
                  <option value="image">Ikony / Obrazy</option>
                  <option value="audio">Dźwięki</option>
                  <option value="other">Inne</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-zinc-400 mb-1.5">
                  Tag / opis (opcjonalnie)
                </label>
                <input
                  type="text"
                  value={editTag}
                  onChange={(e) => setEditTag(e.target.value)}
                  placeholder="np. ui, klik, miecz"
                  className="w-full min-h-[38px] px-3 py-1.5 rounded-lg bg-[#0E1014] border border-white/[0.1] text-xs text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-[#668CFF]"
                />
              </div>

              {editKind === 'image' && (
                <label className="flex items-center gap-2 text-xs text-zinc-300 cursor-pointer pt-1">
                  <input
                    type="checkbox"
                    checked={editPixelated}
                    onChange={(e) => setEditPixelated(e.target.checked)}
                    className="w-4 h-4 rounded accent-[#668CFF] cursor-pointer"
                  />
                  <span>Ostre piksele (do ikon 16×16 / pixel art)</span>
                </label>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setEditingItem(null)}
                className="h-9 px-3.5 rounded-lg text-xs font-medium text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.06] cursor-pointer"
              >
                Anuluj
              </button>
              <button
                type="button"
                onClick={() => void handleSaveEdit()}
                className="wyx-btn-textured ui-btn-shimmer h-9 px-4 rounded-lg bg-[#668CFF] text-zinc-950 hover:bg-[#7A9BFF] text-xs font-semibold cursor-pointer"
              >
                <span>Zapisz zmiany</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
