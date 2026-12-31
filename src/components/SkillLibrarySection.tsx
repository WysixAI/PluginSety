/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useMemo, useRef, useState } from 'react';
import {
  Archive,
  Check,
  Copy,
  Eye,
  FileText,
  FolderArchive,
  GitMerge,
  Loader2,
  Pencil,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  createSavedSkillRecord,
  mergeSkillRecords,
  slugifyName,
  triggerDownloadTxt,
  triggerDownloadZip,
  type SavedSkillRecord,
} from '../data/skillLibraryStorage';

interface SkillLibrarySectionProps {
  skills: SavedSkillRecord[];
  onAddSkill: (skill: SavedSkillRecord) => void;
  onUpdateSkill: (id: string, patch: Partial<Pick<SavedSkillRecord, 'skillName' | 'slug' | 'finalSkillMd'>>) => void;
  onDeleteSkill: (id: string) => void;
}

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

export function SkillLibrarySection({
  skills,
  onAddSkill,
  onUpdateSkill,
  onDeleteSkill,
}: SkillLibrarySectionProps) {
  const [search, setSearch] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [zippingId, setZippingId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const [previewSkill, setPreviewSkill] = useState<SavedSkillRecord | null>(null);
  const [editingSkill, setEditingSkill] = useState<SavedSkillRecord | null>(null);
  const [editName, setEditName] = useState('');
  const [editBody, setEditBody] = useState('');

  const [mergeOpen, setMergeOpen] = useState(false);
  const [mergeName, setMergeName] = useState('');

  const importInputRef = useRef<HTMLInputElement | null>(null);

  const filteredSkills = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return skills;
    return skills.filter(
      (s) =>
        s.skillName.toLowerCase().includes(q) ||
        s.slug.toLowerCase().includes(q) ||
        s.finalSkillMd.toLowerCase().includes(q),
    );
  }, [search, skills]);

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  const handleOpenEdit = (skill: SavedSkillRecord) => {
    setEditingSkill(skill);
    setEditName(skill.skillName);
    setEditBody(skill.finalSkillMd);
  };

  const handleSaveEdit = () => {
    if (!editingSkill || !editName.trim()) return;
    onUpdateSkill(editingSkill.id, {
      skillName: editName.trim(),
      slug: slugifyName(editName.trim()),
      finalSkillMd: editBody,
    });
    setEditingSkill(null);
  };

  const handleConfirmMerge = () => {
    const chosen = skills.filter((s) => selectedIds.includes(s.id));
    if (chosen.length < 2) return;
    const merged = mergeSkillRecords(chosen, mergeName);
    onAddSkill(merged);
    setSelectedIds([]);
    setMergeName('');
    setMergeOpen(false);
    setPreviewSkill(merged);
  };

  const handleImportFile = async (file: File) => {
    const text = await file.text();
    if (!text.trim()) return;
    const baseName = file.name.replace(/\.[^/.]+$/, '');
    const slug = slugifyName(baseName);
    const created = createSavedSkillRecord({
      skillName: baseName,
      slug,
      finalSkillMd: text,
      readmeTxt: `Zaimportowano z pliku ${file.name}\nData: ${new Date().toLocaleString('pl-PL')}`,
      sourcesJson: JSON.stringify({ importedFrom: file.name, createdAt: new Date().toISOString() }, null, 2),
      referenceFiles: [],
      stats: {
        totalSources: 1,
        totalFilesRead: 1,
        totalModelsUsed: 0,
        durationMs: 0,
        mergeModelUsed: 'import',
      },
    });
    onAddSkill(created);
  };

  const handleCopy = async (skill: SavedSkillRecord) => {
    try {
      await navigator.clipboard.writeText(skill.finalSkillMd);
      setCopiedId(skill.id);
      window.setTimeout(() => setCopiedId((curr) => (curr === skill.id ? null : curr)), 1600);
    } catch {
      // Ignore clipboard failure
    }
  };

  const handleZip = async (skill: SavedSkillRecord) => {
    setZippingId(skill.id);
    try {
      await triggerDownloadZip(skill);
    } finally {
      setZippingId((curr) => (curr === skill.id ? null : curr));
    }
  };

  return (
    <section aria-label="Biblioteka skilli" className="pt-4 space-y-4">
      <input
        ref={importInputRef}
        type="file"
        accept=".md,.txt,text/plain,text/markdown"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void handleImportFile(file);
          e.target.value = '';
        }}
      />

      {/* Section header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <span className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-white/[0.05] border border-white/[0.08] text-[#8BA8FF] shrink-0">
            <FolderArchive className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <div className="flex items-baseline gap-2.5">
              <h2 className="text-base font-bold text-zinc-100">Biblioteka skilli</h2>
              <span className="text-xs text-zinc-500 tabular-nums">{skills.length} zapisanych</span>
            </div>
            <p className="text-xs text-zinc-500 truncate">
              Archiwum wygenerowanych skilli — podgląd, edycja, szybkie łączenie i pobieranie .txt / .zip
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0 flex-wrap">
          {selectedIds.length >= 2 && (
            <button
              type="button"
              onClick={() => {
                setMergeName(`Merged Skill (${selectedIds.length})`);
                setMergeOpen(true);
              }}
              className="wyx-btn-textured ui-btn-shimmer inline-flex items-center gap-1.5 h-9 px-3 rounded-lg bg-[#668CFF] text-zinc-950 hover:bg-[#7A9BFF] text-xs font-semibold cursor-pointer"
            >
              <GitMerge className="w-3.5 h-3.5 shrink-0" strokeWidth={2} aria-hidden="true" />
              <span>Połącz zaznaczone ({selectedIds.length})</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => importInputRef.current?.click()}
            className="wyx-btn-dark-textured ui-stroke-hover inline-flex items-center gap-1.5 h-9 px-3 rounded-lg bg-white/[0.06] hover:bg-white/[0.1] border border-white/[0.1] text-xs font-medium text-zinc-200 cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            <span>Importuj .md / .txt</span>
          </button>
        </div>
      </div>

      {/* Search bar */}
      {skills.length > 0 && (
        <div className="relative max-w-sm">
          <Search
            className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
            strokeWidth={1.75}
            aria-hidden="true"
          />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Szukaj w bibliotece skilli..."
            className="w-full min-h-[38px] pl-9 pr-3 py-1.5 rounded-lg bg-[#0E1014] border border-white/[0.08] text-xs text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-[#668CFF] transition-colors"
          />
        </div>
      )}

      {/* List */}
      {skills.length === 0 ? (
        <div className="ui-stroke-panel rounded-xl bg-[#13161D]/95 border border-white/[0.08] px-6 py-8 text-xs text-zinc-500">
          Biblioteka jest pusta. Każdy skill utworzony powyżej automatycznie trafi tutaj (możesz też
          zaimportować gotowy plik `.md` lub `.txt`).
        </div>
      ) : filteredSkills.length === 0 ? (
        <div className="ui-stroke-panel rounded-xl bg-[#13161D]/95 border border-white/[0.08] px-6 py-6 text-xs text-zinc-500">
          Brak skilli pasujących do wyszukiwania „{search}”.
        </div>
      ) : (
        <div className="ui-stroke-panel rounded-xl bg-[#13161D]/95 border border-white/[0.08] divide-y divide-white/[0.06]">
          {filteredSkills.map((skill) => {
            const checked = selectedIds.includes(skill.id);
            return (
              <div
                key={skill.id}
                className="px-5 py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3"
              >
                <div className="flex items-start gap-3 min-w-0">
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleSelect(skill.id)}
                    aria-label={`Zaznacz skill ${skill.skillName} do połączenia`}
                    className="mt-1 w-4 h-4 rounded accent-[#668CFF] cursor-pointer shrink-0"
                  />
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex items-baseline gap-2 flex-wrap">
                      <span className="text-sm font-bold text-zinc-100 truncate">
                        {skill.skillName}
                      </span>
                      <span className="text-xs font-mono text-zinc-500">{skill.slug}</span>
                    </div>
                    <div className="text-xs text-zinc-500 tabular-nums flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span>{skill.stats.totalSources} źródeł</span>
                      <span aria-hidden="true">·</span>
                      <span>{skill.finalSkillMd.length} zn.</span>
                      <span aria-hidden="true">·</span>
                      <span>{formatDate(skill.updatedAt)}</span>
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
                  <button
                    type="button"
                    onClick={() => setPreviewSkill(skill)}
                    className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.08] text-xs font-medium text-zinc-200 cursor-pointer transition-colors"
                  >
                    <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Podgląd</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleOpenEdit(skill)}
                    className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.08] text-xs font-medium text-zinc-200 cursor-pointer transition-colors"
                  >
                    <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Edytuj</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleCopy(skill)}
                    title="Kopiuj zawartość"
                    aria-label={`Kopiuj skill ${skill.skillName}`}
                    className="ui-btn-icon inline-flex items-center justify-center w-8 h-8 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.08] text-zinc-300 cursor-pointer"
                  >
                    {copiedId === skill.id ? (
                      <Check className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => triggerDownloadTxt(skill.slug, skill.finalSkillMd)}
                    className="wyx-btn-dark-textured ui-stroke-hover inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.1] border border-white/[0.1] text-xs font-medium text-zinc-100 cursor-pointer"
                  >
                    <FileText className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>.txt</span>
                  </button>
                  <button
                    type="button"
                    disabled={zippingId === skill.id}
                    onClick={() => void handleZip(skill)}
                    className="wyx-btn-textured ui-btn-shimmer inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg bg-zinc-100 text-zinc-950 hover:bg-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                  >
                    {zippingId === skill.id ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                    ) : (
                      <Archive className="w-3.5 h-3.5" aria-hidden="true" />
                    )}
                    <span>.zip</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedIds((prev) => prev.filter((id) => id !== skill.id));
                      onDeleteSkill(skill.id);
                    }}
                    title="Usuń z biblioteki"
                    aria-label={`Usuń skill ${skill.skillName}`}
                    className="ui-btn-icon inline-flex items-center justify-center w-8 h-8 rounded-lg text-zinc-500 hover:text-red-400 hover:bg-red-500/10 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Preview Modal */}
      {previewSkill && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-[2px]"
          onClick={(e) => {
            if (e.target === e.currentTarget) setPreviewSkill(null);
          }}
        >
          <div className="w-full max-w-3xl max-h-[85vh] rounded-xl bg-[#161A22] border border-white/[0.1] flex flex-col overflow-hidden shadow-2xl">
            <div className="px-5 py-4 border-b border-white/[0.06] flex items-center justify-between gap-3 shrink-0">
              <div className="min-w-0">
                <h3 className="text-sm font-bold text-zinc-100 truncate">
                  {previewSkill.skillName}
                </h3>
                <p className="text-xs font-mono text-zinc-500 truncate">{previewSkill.slug}.md</p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => triggerDownloadTxt(previewSkill.slug, previewSkill.finalSkillMd)}
                  className="wyx-btn-dark-textured inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg bg-white/[0.06] border border-white/[0.1] text-xs text-zinc-100 cursor-pointer"
                >
                  <FileText className="w-3.5 h-3.5" />
                  <span>.txt</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleZip(previewSkill)}
                  className="wyx-btn-textured inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-zinc-100 text-zinc-950 text-xs font-semibold cursor-pointer"
                >
                  <Archive className="w-3.5 h-3.5" />
                  <span>.zip</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewSkill(null)}
                  aria-label="Zamknij"
                  className="inline-flex items-center justify-center w-8 h-8 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.06] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <pre className="p-5 overflow-auto text-xs font-mono leading-relaxed text-zinc-200 whitespace-pre-wrap bg-[#0E1014] flex-1">
              {previewSkill.finalSkillMd}
            </pre>
          </div>
        </div>
      )}

      {/* Edit Modal */}
      {editingSkill && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-[2px]"
          onClick={(e) => {
            if (e.target === e.currentTarget) setEditingSkill(null);
          }}
        >
          <div className="w-full max-w-3xl max-h-[88vh] rounded-xl bg-[#161A22] border border-white/[0.1] flex flex-col overflow-hidden shadow-2xl">
            <div className="px-5 py-4 border-b border-white/[0.06] flex items-center justify-between gap-3 shrink-0">
              <h3 className="text-sm font-bold text-zinc-100">Edytuj skill</h3>
              <button
                type="button"
                onClick={() => setEditingSkill(null)}
                aria-label="Zamknij"
                className="inline-flex items-center justify-center w-8 h-8 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.06] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-4 overflow-y-auto flex-1">
              <div>
                <label className="block text-xs font-medium text-zinc-400 mb-1.5">Nazwa</label>
                <input
                  type="text"
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="w-full min-h-[38px] px-3 py-1.5 rounded-lg bg-[#0E1014] border border-white/[0.1] text-sm text-zinc-100 focus:outline-none focus:border-[#668CFF]"
                />
              </div>
              <div className="flex flex-col flex-1">
                <label className="block text-xs font-medium text-zinc-400 mb-1.5">
                  Treść SKILL.md
                </label>
                <textarea
                  rows={16}
                  value={editBody}
                  onChange={(e) => setEditBody(e.target.value)}
                  className="w-full p-3 rounded-lg bg-[#0E1014] border border-white/[0.1] text-xs font-mono leading-relaxed text-zinc-200 focus:outline-none focus:border-[#668CFF] resize-y"
                />
              </div>
            </div>
            <div className="px-5 py-3.5 border-t border-white/[0.06] flex items-center justify-end gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setEditingSkill(null)}
                className="h-9 px-3.5 rounded-lg text-xs font-medium text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.06] cursor-pointer"
              >
                Anuluj
              </button>
              <button
                type="button"
                onClick={handleSaveEdit}
                className="wyx-btn-textured ui-btn-shimmer h-9 px-4 rounded-lg bg-[#668CFF] text-zinc-950 hover:bg-[#7A9BFF] text-xs font-semibold cursor-pointer"
              >
                <span>Zapisz zmiany</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Merge Modal */}
      {mergeOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-[2px]"
          onClick={(e) => {
            if (e.target === e.currentTarget) setMergeOpen(false);
          }}
        >
          <div className="w-full max-w-md rounded-xl bg-[#161A22] border border-white/[0.1] p-5 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-zinc-100">
                Połącz {selectedIds.length} zapisane skille
              </h3>
              <button
                type="button"
                onClick={() => setMergeOpen(false)}
                aria-label="Zamknij"
                className="inline-flex items-center justify-center w-8 h-8 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.06] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-400 mb-1.5">
                Nazwa nowego połączonego skilla
              </label>
              <input
                type="text"
                value={mergeName}
                onChange={(e) => setMergeName(e.target.value)}
                placeholder="np. Roblox Mega Skill"
                className="w-full min-h-[38px] px-3 py-1.5 rounded-lg bg-[#0E1014] border border-white/[0.1] text-sm text-zinc-100 focus:outline-none focus:border-[#668CFF]"
              />
            </div>
            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setMergeOpen(false)}
                className="h-9 px-3.5 rounded-lg text-xs font-medium text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.06] cursor-pointer"
              >
                Anuluj
              </button>
              <button
                type="button"
                onClick={handleConfirmMerge}
                className="wyx-btn-textured ui-btn-shimmer h-9 px-4 rounded-lg bg-[#668CFF] text-zinc-950 hover:bg-[#7A9BFF] text-xs font-semibold cursor-pointer"
              >
                <span>Połącz i zapisz</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
