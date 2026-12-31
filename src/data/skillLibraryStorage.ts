/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export interface SavedSkillReference {
  filename: string;
  title: string;
  sourceUrl: string;
  modelUsed: string;
  content: string;
}

export interface SavedSkillRecord {
  id: string;
  skillName: string;
  slug: string;
  finalSkillMd: string;
  readmeTxt: string;
  sourcesJson: string;
  referenceFiles: SavedSkillReference[];
  stats: {
    totalSources: number;
    totalFilesRead: number;
    totalModelsUsed: number;
    durationMs: number;
    mergeModelUsed: string;
  };
  createdAt: string;
  updatedAt: string;
}

const STORAGE_KEY = 'wyx-skill-library-v1';

export function slugifyName(name: string): string {
  const normalized = name
    .trim()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return normalized || 'custom-skill';
}

function makeId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `skill-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export function loadSavedSkills(): SavedSkillRecord[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is SavedSkillRecord =>
        Boolean(item) &&
        typeof item === 'object' &&
        typeof item.id === 'string' &&
        typeof item.skillName === 'string' &&
        typeof item.finalSkillMd === 'string',
    );
  } catch {
    return [];
  }
}

export function persistSavedSkills(skills: SavedSkillRecord[]): boolean {
  if (typeof window === 'undefined') return false;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(skills));
    return true;
  } catch {
    return false;
  }
}

export function createSavedSkillRecord(
  input: Omit<SavedSkillRecord, 'id' | 'createdAt' | 'updatedAt'>,
): SavedSkillRecord {
  const now = new Date().toISOString();
  return {
    ...input,
    id: makeId(),
    createdAt: now,
    updatedAt: now,
  };
}

export function mergeSkillRecords(items: SavedSkillRecord[], mergedName: string): SavedSkillRecord {
  const cleanName = mergedName.trim() || `Połączony Skill (${items.length})`;
  const slug = slugifyName(cleanName);

  const stripFrontmatter = (md: string) =>
    md.replace(/^---\s*\r?\n[\s\S]*?\r?\n---\s*\r?\n?/, '').trim();

  const mergedBody = [
    '---',
    `name: "${slug}"`,
    `description: "Połączony skill utworzony z ${items.length} zapisanych pozycji z Biblioteki skilli."`,
    '---',
    '',
    `# ${cleanName}`,
    '',
    ...items.map((item, idx) => {
      const body = stripFrontmatter(item.finalSkillMd);
      return `## ${idx + 1}. ${item.skillName}\n\n${body}`;
    }),
  ].join('\n\n');

  const combinedRefs: SavedSkillReference[] = items.flatMap((item, i) =>
    item.referenceFiles.length > 0
      ? item.referenceFiles.map((ref, j) => ({
          ...ref,
          filename: `references/${String(i + 1).padStart(2, '0')}-${String(j + 1).padStart(2, '0')}-${slugifyName(item.slug).slice(0, 20)}-${ref.filename.split('/').pop() || 'ref.md'}`,
        }))
      : [
          {
            filename: `references/${String(i + 1).padStart(2, '0')}-${item.slug.slice(0, 32)}.md`,
            title: item.skillName,
            sourceUrl: 'local://skill-library',
            modelUsed: item.stats.mergeModelUsed || 'library',
            content: item.finalSkillMd,
          },
        ],
  );

  const totalSources = items.reduce((acc, it) => acc + (it.stats?.totalSources || 1), 0);
  const totalFilesRead = items.reduce((acc, it) => acc + (it.stats?.totalFilesRead || 1), 0);
  const totalModelsUsed = Math.max(
    1,
    items.reduce((acc, it) => acc + (it.stats?.totalModelsUsed || 0), 0),
  );

  const sourcesJson = JSON.stringify(
    {
      name: cleanName,
      slug,
      mergedFrom: items.map((it) => ({ id: it.id, name: it.skillName, slug: it.slug })),
      createdAt: new Date().toISOString(),
    },
    null,
    2,
  );

  const readmeTxt = [
    `SKILL: ${cleanName} (${slug})`,
    `Połączono z biblioteki: ${items.map((it) => it.skillName).join(', ')}`,
    `Data: ${new Date().toLocaleString('pl-PL')}`,
    '',
    'Zawartość paczki:',
    `- ${slug}/SKILL.md`,
    `- ${slug}/README.txt`,
    `- ${slug}/sources.json`,
    ...combinedRefs.map((r) => `- ${slug}/${r.filename}`),
  ].join('\n');

  return createSavedSkillRecord({
    skillName: cleanName,
    slug,
    finalSkillMd: mergedBody,
    readmeTxt,
    sourcesJson,
    referenceFiles: combinedRefs,
    stats: {
      totalSources,
      totalFilesRead,
      totalModelsUsed,
      durationMs: 0,
      mergeModelUsed: 'library-merge',
    },
  });
}

export function triggerDownloadTxt(slug: string, content: string): void {
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${slug}.txt`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1200);
}

export async function triggerDownloadZip(skill: Pick<SavedSkillRecord, 'slug' | 'finalSkillMd' | 'readmeTxt' | 'sourcesJson' | 'referenceFiles'>): Promise<void> {
  const { default: JSZip } = await import('jszip');
  const zip = new JSZip();
  const folder = zip.folder(skill.slug);
  if (folder) {
    folder.file('SKILL.md', skill.finalSkillMd);
    folder.file('README.txt', skill.readmeTxt);
    folder.file('sources.json', skill.sourcesJson);
    for (const ref of skill.referenceFiles) {
      folder.file(
        ref.filename,
        `# ${ref.title}\n\n> Źródło: ${ref.sourceUrl}\n> Model: ${ref.modelUsed}\n\n${ref.content}\n`,
      );
    }
  }
  const blob = await zip.generateAsync({ type: 'blob' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${skill.slug}.zip`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1200);
}
