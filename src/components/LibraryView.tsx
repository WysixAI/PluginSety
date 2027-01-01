/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertCircle,
  ArrowUpDown,
  Check,
  ChevronDown,
  Download,
  FolderOpen,
  LayoutGrid,
  Loader2,
  Lock,
  Package,
  Pause,
  Pencil,
  Play,
  Plus,
  Search,
  SlidersHorizontal,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import {
  convertWebpBlobToPng,
  generateWatermarkedPreviewDataUrl,
} from '../data/assetCompression';
import { formatBytes, formatDuration, type AssetKind } from '../data/assetLibraryDb';
import {
  deleteCloudLibraryAsset,
  getCloudLibraryPayload,
  listLibraryCatalog,
  listUnlockedLibraryPayloads,
  payloadToBlob,
  saveLibraryCatalogPreview,
  updateCloudLibraryAsset,
  uploadCompressedLibraryAsset,
  type CloudLibraryCatalogItem,
} from '../data/cloudLibraryApi';
import { RankText } from './RankText';
import { ROLE_RANK, USER_ROLES, hasRequiredRole, type UserRole } from '../lib/roles';

type FilterTab = 'all' | AssetKind;
type AccessFilter = 'all' | 'unlocked' | 'locked';
type SortOption = 'access-desc' | 'newest' | 'oldest' | 'role-asc' | 'role-desc' | 'name-asc';
type ColumnCount = 8 | 10 | 15;

const COLUMNS_STORAGE_KEY = 'wyx-library-columns-v1';
const SORT_STORAGE_KEY = 'wyx-library-sort-v1';
const WM_REFRESHED_STORAGE_KEY = 'wyx-wm-refreshed-v2';
const COLUMN_OPTIONS: ReadonlyArray<ColumnCount> = [8, 10, 15];

const SORT_OPTIONS: ReadonlyArray<{ id: SortOption; label: string }> = [
  { id: 'access-desc', label: 'Dostępne na górze' },
  { id: 'newest', label: 'Najnowsze' },
  { id: 'oldest', label: 'Najstarsze' },
  { id: 'role-asc', label: 'Ranga: rosnąco' },
  { id: 'role-desc', label: 'Ranga: malejąco' },
  { id: 'name-asc', label: 'Nazwa: A–Z' },
];

function readStoredSort(): SortOption {
  try {
    const raw = window.localStorage.getItem(SORT_STORAGE_KEY);
    if (SORT_OPTIONS.some((opt) => opt.id === raw)) {
      return raw as SortOption;
    }
  } catch {
    // Ignore storage access errors
  }
  return 'access-desc';
}

function getCreatedTimestamp(createdAt: string): number {
  const ms = Date.parse(createdAt);
  return Number.isFinite(ms) ? ms : 0;
}

function readRefreshedWmIds(): Set<string> {
  try {
    const raw = window.localStorage.getItem(WM_REFRESHED_STORAGE_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return new Set(parsed.filter((v): v is string => typeof v === 'string'));
    }
  } catch {
    // Ignore storage errors
  }
  return new Set();
}

function saveRefreshedWmIds(ids: Set<string>): void {
  try {
    window.localStorage.setItem(WM_REFRESHED_STORAGE_KEY, JSON.stringify(Array.from(ids)));
  } catch {
    // Ignore storage errors
  }
}

const GRID_COLUMNS_CLASS: Record<ColumnCount, string> = {
  8: 'grid-cols-2 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-8 gap-2.5',
  10: 'grid-cols-3 sm:grid-cols-5 md:grid-cols-8 lg:grid-cols-10 gap-2',
  15: 'grid-cols-4 sm:grid-cols-6 md:grid-cols-10 lg:grid-cols-[repeat(15,minmax(0,1fr))] gap-1.5',
};

function readStoredColumns(): ColumnCount {
  try {
    const raw = window.localStorage.getItem(COLUMNS_STORAGE_KEY);
    if (raw === '10') return 10;
    if (raw === '15') return 15;
    if (raw === '8') return 8;
  } catch {
    // Ignore storage access errors
  }
  return 8;
}

const FILTER_TABS: ReadonlyArray<{ id: FilterTab; label: string }> = [
  { id: 'all', label: 'Wszystkie' },
  { id: 'image', label: 'Ikony / Obrazy' },
  { id: 'audio', label: 'Dźwięki' },
  { id: 'other', label: 'Inne' },
];

function isWebpAsset(item: CloudLibraryCatalogItem, blob?: Blob): boolean {
  if (item.kind !== 'image') return false;
  return (
    blob?.type === 'image/webp' ||
    item.mimeType === 'image/webp' ||
    item.ext.toLowerCase() === 'webp'
  );
}

function getDownloadExt(item: CloudLibraryCatalogItem, blob?: Blob): string {
  if (isWebpAsset(item, blob)) return 'png';
  return item.ext;
}

function isHeavilyShrunk(item: CloudLibraryCatalogItem): boolean {
  if (item.kind !== 'image' || !item.compressed) return false;
  if (item.width > 0 && item.height > 0 && Math.max(item.width, item.height) <= 512) {
    return true;
  }
  return item.originalSizeBytes >= 1_500_000 && item.sizeBytes > 0 && item.sizeBytes <= 180_000;
}

function triggerDownload(item: CloudLibraryCatalogItem, url: string, blob?: Blob): void {
  const a = document.createElement('a');
  a.href = url;
  const ext = getDownloadExt(item, blob);
  const cleanName = item.name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9._-]+/g, '_')
    .replace(/^_+|_+$/g, '');
  const fallbackBase = item.filename.replace(/\.[^/.]+$/, '');
  a.download = cleanName ? `${cleanName}.${ext}` : `${fallbackBase || 'asset'}.${ext}`;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

export function LibraryView() {
  const { user, isOwner, userRole, roleReady } = useAuth();

  const [catalog, setCatalog] = useState<CloudLibraryCatalogItem[]>([]);
  const [blobsMap, setBlobsMap] = useState<Map<string, Blob>>(() => new Map());
  const [loading, setLoading] = useState(true);
  const [payloadsLoading, setPayloadsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ type: 'error' | 'ok'; text: string } | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [isDragging, setIsDragging] = useState(false);

  const [uploadMinRole, setUploadMinRole] = useState<UserRole>('User');
  const [filter, setFilter] = useState<FilterTab>('all');
  const [accessFilter, setAccessFilter] = useState<AccessFilter>('all');
  const [selectedRoles, setSelectedRoles] = useState<UserRole[]>([]);
  const [sortBy, setSortBy] = useState<SortOption>(() => readStoredSort());
  const [filterMenuOpen, setFilterMenuOpen] = useState(false);
  const [sortMenuOpen, setSortMenuOpen] = useState(false);
  const filterMenuRef = useRef<HTMLDivElement | null>(null);
  const sortMenuRef = useRef<HTMLDivElement | null>(null);
  const [search, setSearch] = useState('');
  const [columns, setColumns] = useState<ColumnCount>(() => readStoredColumns());

  const toggleRoleFilter = useCallback((role: UserRole) => {
    setSelectedRoles((prev) =>
      prev.includes(role) ? prev.filter((r) => r !== role) : [...prev, role],
    );
  }, []);

  useEffect(() => {
    if (!filterMenuOpen && !sortMenuOpen) return;
    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (filterMenuOpen && filterMenuRef.current && !filterMenuRef.current.contains(target)) {
        setFilterMenuOpen(false);
      }
      if (sortMenuOpen && sortMenuRef.current && !sortMenuRef.current.contains(target)) {
        setSortMenuOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setFilterMenuOpen(false);
        setSortMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [filterMenuOpen, sortMenuOpen]);

  const handleSetSort = useCallback((next: SortOption) => {
    setSortBy(next);
    try {
      window.localStorage.setItem(SORT_STORAGE_KEY, next);
    } catch {
      // Ignore storage access errors
    }
  }, []);

  const handleSetColumns = useCallback((next: ColumnCount) => {
    setColumns(next);
    try {
      window.localStorage.setItem(COLUMNS_STORAGE_KEY, String(next));
    } catch {
      // Ignore storage access errors
    }
  }, []);
  const isCompact = columns >= 8;
  const isDense = columns >= 10;
  const isUltraDense = columns === 15;

  const [playingId, setPlayingId] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const [editingItem, setEditingItem] = useState<CloudLibraryCatalogItem | null>(null);
  const [editName, setEditName] = useState('');
  const [editKind, setEditKind] = useState<AssetKind>('image');
  const [editTag, setEditTag] = useState('');
  const [editMinRole, setEditMinRole] = useState<UserRole>('User');

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const blobUrlsRef = useRef<Map<string, string>>(new Map());
  const blobsMapRef = useRef<Map<string, Blob>>(new Map());
  const loadSeqRef = useRef(0);
  const userId = user?.uid ?? null;
  const [, setUrlRevision] = useState(0);

  useEffect(() => {
    blobsMapRef.current = blobsMap;
  }, [blobsMap]);

  const getObjectUrl = useCallback((id: string): string | null => {
    const existing = blobUrlsRef.current.get(id);
    if (existing) return existing;
    const blob = blobsMapRef.current.get(id);
    if (!blob) return null;
    const url = URL.createObjectURL(blob);
    blobUrlsRef.current.set(id, url);
    return url;
  }, []);

  useEffect(() => {
    const urls = blobUrlsRef.current;
    return () => {
      audioRef.current?.pause();
      urls.forEach((url) => URL.revokeObjectURL(url));
      urls.clear();
    };
  }, []);

  const loadLibrary = useCallback(async () => {
    if (!userId || !roleReady) return;
    const seq = ++loadSeqRef.current;
    setLoading(true);
    setPayloadsLoading(true);
    setLoadError(null);

    try {
      const items = await listLibraryCatalog();
      if (seq !== loadSeqRef.current) return;
      setCatalog(items);
      setLoading(false);

      // Fetch unlocked payloads in the background without blocking or breaking catalog rendering
      let loadedBlobs = new Map<string, Blob>();
      try {
        const payloads = await listUnlockedLibraryPayloads(userRole, isOwner);
        if (seq !== loadSeqRef.current) return;
        const itemsById = new Map(items.map((item) => [item.id, item]));
        const nextBlobs = new Map<string, Blob>();
        const entries = Array.from(payloads.entries());
        await Promise.all(
          entries.map(async ([id, payload]) => {
            try {
              let blob = await payloadToBlob(payload);
              const meta = itemsById.get(id);
              if (meta && isWebpAsset(meta, blob)) {
                blob = await convertWebpBlobToPng(blob);
              }
              nextBlobs.set(id, blob);
            } catch {
              // Skip malformed single item without crashing view
            }
          }),
        );
        if (seq !== loadSeqRef.current) return;

        // Rebuild object URLs cleanly
        blobUrlsRef.current.forEach((url) => URL.revokeObjectURL(url));
        blobUrlsRef.current.clear();
        nextBlobs.forEach((blob, id) => {
          blobUrlsRef.current.set(id, URL.createObjectURL(blob));
        });

        loadedBlobs = nextBlobs;
        blobsMapRef.current = nextBlobs;
        setBlobsMap(nextBlobs);
      } catch (payloadErr) {
        console.warn('Hurtowe wczytywanie payloadów pominięte (katalog działa):', payloadErr);
      } finally {
        if (seq === loadSeqRef.current) {
          setPayloadsLoading(false);
          setUrlRevision((r) => r + 1);
        }
      }

      // Owner-only one-time backfill/upgrade: generate irregular anti-AI watermarked previews
      if (isOwner && seq === loadSeqRef.current) {
        const refreshedIds = readRefreshedWmIds();
        const needsPreview = items.filter(
          (item) => item.kind === 'image' && (!item.previewDataUrl || !refreshedIds.has(item.id)),
        );
        if (needsPreview.length > 0) {
          void (async () => {
            for (const item of needsPreview) {
              if (seq !== loadSeqRef.current) return;
              let sourceBlob = loadedBlobs.get(item.id) ?? blobsMapRef.current.get(item.id);
              if (!sourceBlob) {
                try {
                  const payload = await getCloudLibraryPayload(item.id);
                  if (payload) {
                    sourceBlob = await payloadToBlob(payload);
                  }
                } catch {
                  continue;
                }
              }
              if (!sourceBlob || seq !== loadSeqRef.current) continue;
              const previewUrl = await generateWatermarkedPreviewDataUrl(sourceBlob, item.id);
              if (!previewUrl || seq !== loadSeqRef.current) continue;
              try {
                await saveLibraryCatalogPreview(item.id, previewUrl);
                refreshedIds.add(item.id);
                saveRefreshedWmIds(refreshedIds);
                setCatalog((prev) =>
                  prev.map((it) => (it.id === item.id ? { ...it, previewDataUrl: previewUrl } : it)),
                );
              } catch {
                // Non-fatal: continue remaining items
              }
            }
          })();
        }
      }
    } catch (catalogErr) {
      if (seq !== loadSeqRef.current) return;
      console.error('Błąd wczytywania katalogu:', catalogErr);
      setLoadError('Nie udało się wczytać biblioteki assetów z bazy danych.');
      setLoading(false);
      setPayloadsLoading(false);
    }
  }, [isOwner, roleReady, userId, userRole]);

  useEffect(() => {
    void loadLibrary();
    return () => {
      loadSeqRef.current += 1;
    };
  }, [loadLibrary]);

  const stopAudio = useCallback(() => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
    }
    setPlayingId(null);
  }, []);

  const handleTogglePlay = useCallback(
    async (item: CloudLibraryCatalogItem) => {
      let url = getObjectUrl(item.id);
      if (!url) {
        try {
          const payload = await getCloudLibraryPayload(item.id);
          if (payload) {
            let blob = await payloadToBlob(payload);
            if (isWebpAsset(item, blob)) {
              blob = await convertWebpBlobToPng(blob);
            }
            setBlobsMap((prev) => {
              const next = new Map(prev);
              next.set(item.id, blob);
              return next;
            });
            url = URL.createObjectURL(blob);
            blobUrlsRef.current.set(item.id, url);
            setUrlRevision((r) => r + 1);
          }
        } catch {
          // Handled below
        }
      }

      const audio = audioRef.current;
      if (!audio || !url) {
        setNotice({ type: 'error', text: `Nie udało się wczytać dźwięku „${item.name}”.` });
        return;
      }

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

  const handleDownload = useCallback(
    async (item: CloudLibraryCatalogItem) => {
      let blob = blobsMap.get(item.id);
      let url = getObjectUrl(item.id);

      if (!blob || !url) {
        try {
          const payload = await getCloudLibraryPayload(item.id);
          if (payload) {
            let downloadedBlob = await payloadToBlob(payload);
            if (isWebpAsset(item, downloadedBlob)) {
              downloadedBlob = await convertWebpBlobToPng(downloadedBlob);
            }
            blob = downloadedBlob;
            setBlobsMap((prev) => {
              const next = new Map(prev);
              next.set(item.id, downloadedBlob);
              return next;
            });
            url = URL.createObjectURL(downloadedBlob);
            blobUrlsRef.current.set(item.id, url);
            setUrlRevision((r) => r + 1);
          }
        } catch {
          setNotice({ type: 'error', text: 'Brak uprawnień lub błąd podczas pobierania pliku.' });
          return;
        }
      }

      if (url && blob) {
        triggerDownload(item, url, blob);
      }
    },
    [blobsMap, getObjectUrl],
  );

  const handleFilesAdded = useCallback(
    async (fileList: FileList | File[]) => {
      if (!user || !isOwner) return;
      const files = Array.from(fileList);
      if (files.length === 0) return;

      setIsUploading(true);
      setNotice(null);

      const addedResults: Array<{ item: CloudLibraryCatalogItem; blob: Blob }> = [];
      const errors: string[] = [];

      for (const file of files) {
        try {
          const result = await uploadCompressedLibraryAsset({
            ownerId: user.uid,
            file,
            minRole: uploadMinRole,
          });
          addedResults.push(result);
          setBlobsMap((prev) => {
            const next = new Map(prev);
            next.set(result.item.id, result.blob);
            return next;
          });
          blobUrlsRef.current.set(result.item.id, URL.createObjectURL(result.blob));
        } catch (err) {
          errors.push(err instanceof Error ? err.message : `Błąd: ${file.name}`);
        }
      }

      if (addedResults.length > 0) {
        const refreshedIds = readRefreshedWmIds();
        for (const r of addedResults) {
          if (r.item.kind === 'image' && r.item.previewDataUrl) {
            refreshedIds.add(r.item.id);
          }
        }
        saveRefreshedWmIds(refreshedIds);
        const addedItems = addedResults.map((r) => r.item);
        setCatalog((prev) => [...addedItems.reverse(), ...prev]);
        setUrlRevision((r) => r + 1);
      }

      if (errors.length > 0) {
        setNotice({ type: 'error', text: errors[0] });
      } else if (addedResults.length === 1) {
        const { item: it, blob } = addedResults[0];
        const shrunkNote = isHeavilyShrunk(it)
          ? ' · Ikona jest zmniejszona — po pobraniu wygląda lepiej'
          : '';
        setNotice({
          type: 'ok',
          text: `Dodano „${it.name}” (${formatBytes(blob.size)}) · min. ranga: ${it.minRole}${shrunkNote}`,
        });
      } else if (addedResults.length > 1) {
        setNotice({
          type: 'ok',
          text: `Dodano ${addedResults.length} assetów (min. ranga: ${uploadMinRole}).`,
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
  };

  const handleSaveEdit = async () => {
    if (!editingItem || !editName.trim()) return;
    await updateCloudLibraryAsset(editingItem.id, {
      name: editName.trim(),
      kind: editKind,
      tag: editTag.trim(),
      pixelated: editingItem.pixelated,
      minRole: editMinRole,
    });
    const updated: CloudLibraryCatalogItem = {
      ...editingItem,
      name: editName.trim(),
      kind: editKind,
      tag: editTag.trim(),
      minRole: editMinRole,
      updatedAt: new Date().toISOString(),
    };
    setCatalog((prev) => prev.map((it) => (it.id === updated.id ? updated : it)));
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
  };

  const stats = useMemo(() => {
    let images = 0;
    let audio = 0;
    for (const item of catalog) {
      if (item.kind === 'image') images += 1;
      else if (item.kind === 'audio') audio += 1;
    }
    return { total: catalog.length, images, audio };
  }, [catalog]);

  const roleCounts = useMemo(() => {
    const counts: Record<UserRole, number> = {
      User: 0,
      Plus: 0,
      Pro: 0,
      Ultra: 0,
    };
    for (const item of catalog) {
      if (filter !== 'all' && item.kind !== filter) continue;
      if (item.minRole in counts) {
        counts[item.minRole] += 1;
      }
    }
    return counts;
  }, [catalog, filter]);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    const hasRoleSubset = selectedRoles.length > 0;
    const filtered = catalog.filter((item) => {
      if (filter !== 'all' && item.kind !== filter) return false;
      const unlocked = hasRequiredRole(userRole, item.minRole, isOwner);
      if (accessFilter === 'unlocked' && !unlocked) return false;
      if (accessFilter === 'locked' && unlocked) return false;
      if (hasRoleSubset && !selectedRoles.includes(item.minRole)) return false;
      if (!q) return true;
      const displayExt = getDownloadExt(item, blobsMap.get(item.id));
      return (
        item.name.toLowerCase().includes(q) ||
        item.filename.toLowerCase().includes(q) ||
        item.tag.toLowerCase().includes(q) ||
        displayExt.toLowerCase().includes(q) ||
        item.ext.toLowerCase().includes(q) ||
        item.minRole.toLowerCase().includes(q)
      );
    });

    const sorted = [...filtered];
    sorted.sort((a, b) => {
      const aTime = getCreatedTimestamp(a.createdAt);
      const bTime = getCreatedTimestamp(b.createdAt);

      switch (sortBy) {
        case 'access-desc': {
          const aUnlocked = hasRequiredRole(userRole, a.minRole, isOwner) ? 1 : 0;
          const bUnlocked = hasRequiredRole(userRole, b.minRole, isOwner) ? 1 : 0;
          if (aUnlocked !== bUnlocked) return bUnlocked - aUnlocked;
          return bTime - aTime;
        }
        case 'newest':
          return bTime - aTime;
        case 'oldest':
          return aTime - bTime;
        case 'role-asc': {
          const diff = (ROLE_RANK[a.minRole] ?? 1) - (ROLE_RANK[b.minRole] ?? 1);
          return diff !== 0 ? diff : bTime - aTime;
        }
        case 'role-desc': {
          const diff = (ROLE_RANK[b.minRole] ?? 1) - (ROLE_RANK[a.minRole] ?? 1);
          return diff !== 0 ? diff : bTime - aTime;
        }
        case 'name-asc':
          return a.name.localeCompare(b.name, 'pl', { sensitivity: 'base' });
        default:
          return bTime - aTime;
      }
    });
    return sorted;
  }, [accessFilter, blobsMap, catalog, filter, isOwner, search, selectedRoles, sortBy, userRole]);

  const filterButtonLabel = useMemo(() => {
    const accessPart =
      accessFilter === 'unlocked' ? 'Dostępne' : accessFilter === 'locked' ? 'Zablokowane' : '';
    const rolePart =
      selectedRoles.length === 0
        ? ''
        : selectedRoles.length === 1
          ? selectedRoles[0]
          : `${selectedRoles.length} rangi`;
    if (accessPart && rolePart) return `${accessPart} · ${rolePart}`;
    if (accessPart) return accessPart;
    if (rolePart) return `Ranga: ${rolePart}`;
    return 'Wszystkie rangi';
  }, [accessFilter, selectedRoles]);

  const hasActiveFilterPopover = accessFilter !== 'all' || selectedRoles.length > 0;
  const activeSortLabel = SORT_OPTIONS.find((opt) => opt.id === sortBy)?.label ?? 'Sortuj';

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
      className="relative min-h-full w-full px-4 py-5 sm:px-6 sm:py-7 lg:px-10 lg:py-8"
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
            Upuść assety (min. ranga: {uploadMinRole})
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
                <span className="text-xs text-zinc-500 tabular-nums">
                  {stats.total} assetów · {stats.images} ikon · {stats.audio} dźwięków
                </span>
              </div>
              <p className="text-xs text-zinc-500 mt-0.5 truncate">
                {isOwner
                  ? 'Najedź na kafelek, aby zobaczyć rozmiar pliku i przyciski pobierania lub edycji'
                  : 'Najedź na kafelek, aby zobaczyć rozmiar i pobrać assety dostępne dla Twojej rangi'}
              </p>
            </div>
          </div>

          {isOwner && (
            <div className="flex items-center gap-2 shrink-0 flex-wrap">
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
            </div>
          )}
        </header>

        {/* Notices */}
        {loadError && (
          <div className="rounded-lg bg-red-500/10 border border-red-500/25 px-3.5 py-2.5 text-xs text-red-300 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{loadError}</span>
            </div>
            <button
              type="button"
              onClick={() => void loadLibrary()}
              className="px-2.5 py-1 rounded bg-red-500/20 hover:bg-red-500/30 text-red-200 text-xs font-medium cursor-pointer shrink-0 transition-colors"
            >
              Spróbuj ponownie
            </button>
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

        {/* Filter bar + Search directly next to it */}
        <div className="flex flex-wrap items-center gap-2.5">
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

          <div className="relative w-full sm:w-56">
            <Search
              className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Szukaj po nazwie, tagu..."
              className="w-full min-h-[38px] pl-9 pr-3 py-1.5 rounded-lg bg-[#0E1014] border border-white/[0.08] text-xs text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-[#668CFF] transition-colors"
            />
          </div>

          {/* Custom dark multi-select Rank & Access filter popover */}
          <div ref={filterMenuRef} className="relative">
            <button
              type="button"
              onClick={() => {
                setFilterMenuOpen((open) => !open);
                setSortMenuOpen(false);
              }}
              aria-expanded={filterMenuOpen}
              aria-haspopup="menu"
              title="Filtruj po dostępie lub rangach"
              className={`inline-flex items-center gap-2 h-[38px] px-3 rounded-lg bg-[#0E1014] border text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                filterMenuOpen || hasActiveFilterPopover
                  ? 'border-[#668CFF]/55 text-zinc-100 bg-[#141926]'
                  : 'border-white/[0.08] text-zinc-200 hover:border-white/[0.16] hover:bg-[#14171F]'
              }`}
            >
              <SlidersHorizontal
                className={`w-3.5 h-3.5 shrink-0 ${
                  hasActiveFilterPopover ? 'text-[#8BA8FF]' : 'text-zinc-500'
                }`}
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <span>{filterButtonLabel}</span>
              <ChevronDown
                className={`w-3.5 h-3.5 text-zinc-500 transition-transform duration-150 ${
                  filterMenuOpen ? 'rotate-180 text-zinc-300' : ''
                }`}
                strokeWidth={1.75}
                aria-hidden="true"
              />
            </button>

            <AnimatePresence>
              {filterMenuOpen && (
                <motion.div
                  role="menu"
                  initial={{ opacity: 0, y: 6, scale: 0.98 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: 4, scale: 0.98 }}
                  transition={{ duration: 0.14, ease: [0.22, 1, 0.36, 1] }}
                  className="absolute left-0 top-full mt-1.5 z-40 w-60 rounded-xl bg-[#161A22] border border-white/[0.1] shadow-[0_18px_40px_-10px_rgba(0,0,0,0.85)] p-2 space-y-2"
                >
                  <div>
                    <div className="px-2 pb-1 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                      Dostęp
                    </div>
                    <div className="grid grid-cols-3 gap-1 p-0.5 rounded-lg bg-[#0E1014] border border-white/[0.06]">
                      {(
                        [
                          { id: 'all', label: 'Wszystkie' },
                          { id: 'unlocked', label: 'Dostępne' },
                          { id: 'locked', label: 'Blokada' },
                        ] as const
                      ).map((opt) => {
                        const active = accessFilter === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => setAccessFilter(opt.id)}
                            className={`px-1.5 py-1 rounded-md text-[11px] font-medium transition-colors cursor-pointer ${
                              active
                                ? 'bg-white/[0.12] text-zinc-100'
                                : 'text-zinc-500 hover:text-zinc-300'
                            }`}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="border-t border-white/[0.06] pt-2">
                    <div className="flex items-center justify-between px-2 pb-1">
                      <span className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                        Rangi
                      </span>
                      {selectedRoles.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setSelectedRoles([])}
                          className="text-[10px] font-medium text-[#8BA8FF] hover:text-[#A9BEFF] cursor-pointer"
                        >
                          Wszystkie
                        </button>
                      )}
                    </div>

                    <div className="space-y-0.5">
                      {USER_ROLES.map((roleOpt) => {
                        const checked = selectedRoles.includes(roleOpt);
                        return (
                          <button
                            key={roleOpt}
                            type="button"
                            role="menuitemcheckbox"
                            aria-checked={checked}
                            onClick={() => toggleRoleFilter(roleOpt)}
                            className={`w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg text-xs transition-colors cursor-pointer ${
                              checked
                                ? 'bg-[#668CFF]/12 text-zinc-100'
                                : 'text-zinc-300 hover:bg-white/[0.05]'
                            }`}
                          >
                            <span className="flex items-center gap-2.5">
                              <span
                                aria-hidden="true"
                                className={`inline-flex items-center justify-center w-4 h-4 rounded-[4px] border transition-colors ${
                                  checked
                                    ? 'bg-[#668CFF] border-[#668CFF] text-zinc-950'
                                    : 'bg-[#0E1014] border-white/[0.16]'
                                }`}
                              >
                                {checked && <Check className="w-3 h-3" strokeWidth={2.5} />}
                              </span>
                              <RankText role={roleOpt} size="xs" />
                            </span>
                            <span className="text-[11px] text-zinc-500 tabular-nums">
                              {roleCounts[roleOpt]}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {hasActiveFilterPopover && (
                    <div className="border-t border-white/[0.06] pt-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setAccessFilter('all');
                          setSelectedRoles([]);
                        }}
                        className="w-full py-1.5 rounded-lg text-[11px] font-medium text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.05] transition-colors cursor-pointer"
                      >
                        Wyczyść filtry
                      </button>
                    </div>
                  )}
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {/* Custom dark Sort popover */}
          <div ref={sortMenuRef} className="relative">
            <button
              type="button"
              onClick={() => {
                setSortMenuOpen((open) => !open);
                setFilterMenuOpen(false);
              }}
              aria-expanded={sortMenuOpen}
              aria-haspopup="menu"
              title="Sortowanie biblioteki"
              className={`inline-flex items-center gap-2 h-[38px] px-3 rounded-lg bg-[#0E1014] border text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                sortMenuOpen
                  ? 'border-[#668CFF]/55 text-zinc-100 bg-[#141926]'
                  : 'border-white/[0.08] text-zinc-200 hover:border-white/[0.16] hover:bg-[#14171F]'
              }`}
            >
              <ArrowUpDown
                className="w-3.5 h-3.5 text-zinc-500 shrink-0"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <span>{activeSortLabel}</span>
              <ChevronDown
                className={`w-3.5 h-3.5 text-zinc-500 transition-transform duration-150 ${
                  sortMenuOpen ? 'rotate-180 text-zinc-300' : ''
                }`}
                strokeWidth={1.75}
                aria-hidden="true"
              />
            </button>

            <AnimatePresence>
              {sortMenuOpen && (
                <motion.div
                  role="menu"
                  initial={{ opacity: 0, y: 6, scale: 0.98 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: 4, scale: 0.98 }}
                  transition={{ duration: 0.14, ease: [0.22, 1, 0.36, 1] }}
                  className="absolute left-0 top-full mt-1.5 z-40 w-52 rounded-xl bg-[#161A22] border border-white/[0.1] shadow-[0_18px_40px_-10px_rgba(0,0,0,0.85)] p-1.5 space-y-0.5"
                >
                  {SORT_OPTIONS.map((opt) => {
                    const active = sortBy === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        role="menuitemradio"
                        aria-checked={active}
                        onClick={() => {
                          handleSetSort(opt.id);
                          setSortMenuOpen(false);
                        }}
                        className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-xs transition-colors cursor-pointer ${
                          active
                            ? 'bg-[#668CFF]/15 text-zinc-100 font-medium'
                            : 'text-zinc-300 hover:bg-white/[0.05]'
                        }`}
                      >
                        <span>{opt.label}</span>
                        {active && (
                          <Check className="w-3.5 h-3.5 text-[#8BA8FF] shrink-0" strokeWidth={2.2} />
                        )}
                      </button>
                    );
                  })}
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          <div
            role="group"
            aria-label="Liczba kafelków w rzędzie"
            title="Liczba kafelków w jednym rzędzie"
            className="inline-flex items-center p-0.5 rounded-lg bg-[#0E1014] border border-white/[0.08]"
          >
            <span className="inline-flex items-center justify-center pl-2 pr-1 text-zinc-500">
              <LayoutGrid className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" />
            </span>
            {COLUMN_OPTIONS.map((count) => {
              const active = columns === count;
              return (
                <button
                  key={count}
                  type="button"
                  onClick={() => handleSetColumns(count)}
                  aria-pressed={active}
                  title={`Pokaż ${count} w rzędzie`}
                  className={`relative min-w-[30px] px-2 py-1.5 rounded-md text-xs font-semibold tabular-nums transition-colors cursor-pointer ${
                    active ? 'text-zinc-100' : 'text-zinc-500 hover:text-zinc-300'
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="library-columns-pill"
                      transition={{ type: 'spring', stiffness: 450, damping: 34 }}
                      aria-hidden="true"
                      className="absolute inset-0 rounded-md bg-white/[0.1] border border-[#668CFF]/35"
                    />
                  )}
                  <span className="relative z-10">{count}</span>
                </button>
              );
            })}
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
                  Dodaj ikony, obrazy lub krótkie dźwięki — pliki PNG i WebP pobierają się jako PNG
                  (min. ranga: {uploadMinRole}).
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
          <div className={`grid ${GRID_COLUMNS_CLASS[columns]}`}>
            {filteredItems.map((item) => {
              const unlocked = hasRequiredRole(userRole, item.minRole, isOwner);
              const blob = unlocked ? blobsMap.get(item.id) : undefined;
              const url = unlocked ? getObjectUrl(item.id) : null;
              const isPlaying = playingId === item.id;
              const displayExt = getDownloadExt(item, blob);
              const displayBytes = blob ? blob.size : item.sizeBytes;

              return (
                <div
                  key={item.id}
                  onContextMenu={!unlocked ? (e) => e.preventDefault() : undefined}
                  className={`relative aspect-square rounded-xl border overflow-hidden flex flex-col justify-between ${
                    unlocked
                      ? 'group bg-[#14171F]/35 border-white/[0.07] transition-all duration-200 hover:bg-[#151A26]/95 hover:border-[#668CFF]/55 hover:shadow-[0_0_24px_-6px_rgba(102,140,255,0.45)]'
                      : 'bg-[#0F1219]/65 border-white/[0.06] cursor-default select-none'
                  }`}
                >
                  {/* Single combined watermarked preview image (icon + WYX-STUDIO baked into one image) */}
                  {!unlocked && item.kind === 'image' && item.previewDataUrl && (
                    <div className="absolute inset-0 flex items-center justify-center pointer-events-none select-none z-0">
                      <img
                        src={item.previewDataUrl}
                        alt=""
                        draggable={false}
                        className="w-full h-full object-contain select-none pointer-events-none"
                      />
                    </div>
                  )}

                  {/* Fallback CSS watermark only for locked non-image files or items missing a generated preview */}
                  {!unlocked && !(item.kind === 'image' && item.previewDataUrl) && (
                    <div aria-hidden="true" className="wyx-watermark-layer z-[1]">
                      {Array.from({ length: 16 }).map((_, row) => (
                        <div
                          key={row}
                          className={`wyx-watermark-row ${row % 2 === 1 ? 'translate-x-7' : ''}`}
                        >
                          <span>WYX-STUDIO</span>
                          <span>WYX-STUDIO</span>
                          <span>WYX-STUDIO</span>
                          <span>WYX-STUDIO</span>
                          <span>WYX-STUDIO</span>
                          <span>WYX-STUDIO</span>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Top row: readable rank wordmark + compact lock icon for locked tiles */}
                  <div
                    className={`relative z-10 flex items-center justify-between gap-1 ${
                      isUltraDense ? 'p-1' : isDense ? 'p-1.5' : isCompact ? 'p-2' : 'p-2.5'
                    }`}
                  >
                    <RankText
                      role={item.minRole}
                      size={isCompact ? 'xs' : 'md'}
                      className={`transition-opacity duration-200 ${
                        isUltraDense ? '!text-[7.5px] !tracking-wide' : ''
                      } ${unlocked ? 'opacity-80 group-hover:opacity-100' : 'opacity-100'}`}
                    />
                    {!unlocked && (
                      <span
                        title={`Wymaga rangi ${item.minRole}`}
                        className={`inline-flex items-center justify-center rounded-md bg-[#0D1017]/80 border border-white/[0.12] text-zinc-300 shrink-0 ${
                          isUltraDense
                            ? 'w-3.5 h-3.5'
                            : isDense
                              ? 'w-4 h-4'
                              : isCompact
                                ? 'w-5 h-5'
                                : 'w-6 h-6'
                        }`}
                      >
                        <Lock
                          className={
                            isUltraDense ? 'w-2 h-2' : isDense ? 'w-2.5 h-2.5' : 'w-3 h-3'
                          }
                          strokeWidth={2}
                          aria-hidden="true"
                        />
                      </span>
                    )}
                  </div>

                  {/* Center Appearance */}
                  <div
                    className={`absolute inset-0 flex items-center justify-center pointer-events-none z-[1] ${
                      isUltraDense ? 'p-1.5' : isDense ? 'p-3' : isCompact ? 'p-4' : 'p-6'
                    }`}
                  >
                    {!unlocked ? null : !url && payloadsLoading ? (
                      <Loader2 className="w-5 h-5 animate-spin text-zinc-500" aria-hidden="true" />
                    ) : item.kind === 'image' && url ? (
                      <img
                        src={url}
                        alt={item.name}
                        className={`${
                          isUltraDense ? 'max-h-[68%] max-w-[74%]' : 'max-h-[56%] max-w-[62%]'
                        } object-contain opacity-75 group-hover:opacity-100 group-hover:scale-110 transition-all duration-200 ${
                          item.pixelated ? '[image-rendering:pixelated]' : ''
                        }`}
                      />
                    ) : item.kind === 'audio' && url ? (
                      <button
                        type="button"
                        onClick={() => handleTogglePlay(item)}
                        aria-label={isPlaying ? `Pauza ${item.name}` : `Odtwórz ${item.name}`}
                        className={`pointer-events-auto wyx-btn-textured inline-flex items-center justify-center rounded-full border transition-all duration-200 cursor-pointer ${
                          isUltraDense
                            ? 'w-6 h-6'
                            : isDense
                              ? 'w-8 h-8'
                              : isCompact
                                ? 'w-9 h-9'
                                : 'w-11 h-11'
                        } ${
                          isPlaying
                            ? 'bg-[#668CFF] border-[#668CFF] text-zinc-950 scale-105 opacity-100 shadow-[0_0_20px_-4px_rgba(102,140,255,0.7)]'
                            : 'bg-white/[0.06] border-white/[0.12] text-zinc-200 opacity-75 group-hover:opacity-100 group-hover:bg-[#668CFF] group-hover:border-[#668CFF] group-hover:text-zinc-950'
                        }`}
                      >
                        {isPlaying ? (
                          <Pause
                            className={
                              isUltraDense ? 'w-2.5 h-2.5' : isCompact ? 'w-3.5 h-3.5' : 'w-4 h-4'
                            }
                            strokeWidth={2}
                            aria-hidden="true"
                          />
                        ) : (
                          <Play
                            className={`${
                              isUltraDense ? 'w-2.5 h-2.5' : isCompact ? 'w-3.5 h-3.5' : 'w-4 h-4'
                            } ml-0.5`}
                            strokeWidth={2}
                            aria-hidden="true"
                          />
                        )}
                      </button>
                    ) : (
                      <div className="flex flex-col items-center gap-1 opacity-65 group-hover:opacity-100 transition-opacity duration-200">
                        <Package
                          className={`${
                            isUltraDense ? 'w-5 h-5' : isDense ? 'w-6 h-6' : 'w-8 h-8'
                          } text-[#8BA8FF]`}
                          strokeWidth={1.5}
                          aria-hidden="true"
                        />
                        {!isUltraDense && (
                          <span className="text-[10px] font-mono uppercase text-zinc-400">
                            .{displayExt}
                          </span>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Bottom Info & Hover Actions Overlay */}
                  <div
                    className={`relative z-10 bg-gradient-to-t from-[#0D1017]/95 via-[#0D1017]/70 to-transparent transition-all duration-200 ${
                      isUltraDense ? 'p-1' : isDense ? 'p-1.5' : isCompact ? 'p-2' : 'p-2.5'
                    }`}
                  >
                    <div
                      className={`font-semibold truncate transition-colors duration-200 ${
                        isUltraDense
                          ? 'text-[9px]'
                          : isDense
                            ? 'text-[10px]'
                            : isCompact
                              ? 'text-[11px]'
                              : 'text-xs'
                      } ${unlocked ? 'text-zinc-300/80 group-hover:text-zinc-50' : 'text-zinc-500'}`}
                      title={item.name}
                    >
                      {item.name}
                    </div>

                    {unlocked && (
                      <div className="max-h-0 opacity-0 group-hover:max-h-28 group-hover:opacity-100 overflow-hidden transition-all duration-200">
                        {!isUltraDense && (
                          <div className="pt-0.5 text-[10px] text-zinc-400 tabular-nums truncate">
                            <span className="font-mono uppercase">{displayExt}</span> ·{' '}
                            {formatBytes(displayBytes)}
                            {item.width > 0 && item.height > 0 ? ` · ${item.width}×${item.height}` : ''}
                            {item.durationSec > 0 ? ` · ${formatDuration(item.durationSec)}` : ''}
                          </div>
                        )}
                        {!isUltraDense && isHeavilyShrunk(item) && (
                          <div className="pt-0.5 text-[9.5px] leading-tight text-amber-300/90">
                            Ikona jest zmniejszona — po pobraniu wygląda lepiej.
                          </div>
                        )}

                        <div className={`${isUltraDense ? 'pt-1' : 'pt-2'} flex items-center justify-between gap-0.5`}>
                          <div className="flex items-center gap-0.5">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.currentTarget.blur();
                                void handleDownload(item);
                              }}
                              title="Pobierz"
                              aria-label={`Pobierz ${item.name}`}
                              className={`inline-flex items-center justify-center rounded bg-white/[0.08] hover:bg-[#668CFF] hover:text-zinc-950 text-zinc-200 cursor-pointer transition-colors ${
                                isUltraDense ? 'w-5 h-5' : 'w-6 h-6'
                              }`}
                            >
                              <Download className={isUltraDense ? 'w-2.5 h-2.5' : 'w-3 h-3'} aria-hidden="true" />
                            </button>
                            {isOwner && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  handleOpenEdit(item);
                                  e.currentTarget.blur();
                                }}
                                title="Edytuj i ranga"
                                aria-label={`Edytuj ${item.name}`}
                                className={`inline-flex items-center justify-center rounded bg-white/[0.08] hover:bg-white/[0.16] text-zinc-200 cursor-pointer ${
                                  isUltraDense ? 'w-5 h-5' : 'w-6 h-6'
                                }`}
                              >
                                <Pencil className={isUltraDense ? 'w-2.5 h-2.5' : 'w-3 h-3'} aria-hidden="true" />
                              </button>
                            )}
                          </div>

                          {isOwner && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.currentTarget.blur();
                                void handleDelete(item);
                              }}
                              title="Usuń"
                              aria-label={`Usuń ${item.name}`}
                              className={`inline-flex items-center justify-center rounded bg-white/[0.06] hover:bg-red-500/25 text-zinc-400 hover:text-red-300 cursor-pointer transition-colors ${
                                isUltraDense ? 'w-5 h-5' : 'w-6 h-6'
                              }`}
                            >
                              <Trash2 className={isUltraDense ? 'w-2.5 h-2.5' : 'w-3 h-3'} aria-hidden="true" />
                            </button>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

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
