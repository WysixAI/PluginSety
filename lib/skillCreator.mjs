/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import dns from 'node:dns/promises';
import net from 'node:net';

const PROVIDER_CONFIG = {
  xkiro: {
    baseUrl: 'https://api.xkiro.com/v1/chat/completions',
    envKey: 'XKIRO_API_KEY',
    label: 'Xkiro',
    models: [
      'qwen/qwen3.8-max:free',
      'qwen/qwen3.7-flash:free',
      'stealth/crux-alpha:free',
      'cohere/command-a-plus',
    ],
  },
  openrouter: {
    baseUrl: 'https://openrouter.ai/api/v1/chat/completions',
    envKey: 'OPENROUTER_API_KEY',
    label: 'OpenRouter',
    models: [
      'perplexity/pplx-decider-flash-v1.3:free',
      'nvidia/nemotron-3.5-super-vl:free',
      'nvidia/nemotron-3.5-lightning:free',
      'z-ai/glm-5.3:free',
      'google/gemma-4-26b-a4b-it:free',
      'liquid/lfm-3-1.7b:free',
    ],
  },
};

const MAX_URLS = 8;
const MAX_FILES_PER_REPO = 12;
const MAX_BYTES_PER_FILE = 300_000;
const MAX_CHARS_PER_SOURCE_BUDGET = 26_000;
const MAX_REDIRECTS = 3;
const FETCH_TIMEOUT_MS = 12_000;
const AI_TIMEOUT_MS = 55_000;

function cleanText(value, maxLen = 200) {
  if (typeof value !== 'string') return '';
  return value
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .trim()
    .slice(0, maxLen);
}

export function slugifySkillName(name) {
  const normalized = cleanText(name, 80)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return normalized || 'custom-skill';
}

function resolveModelEntry(entry) {
  if (!entry || typeof entry !== 'object') return null;
  const provider = cleanText(entry.provider, 24).toLowerCase();
  const model = cleanText(entry.model, 120);
  const cfg = PROVIDER_CONFIG[provider];
  if (!cfg || !cfg.models.includes(model)) return null;
  const apiKey = process.env[cfg.envKey]?.trim() || '';
  return {
    id: `${provider}:${model}`,
    provider,
    model,
    label: cfg.label,
    baseUrl: cfg.baseUrl,
    envKey: cfg.envKey,
    hasKey: Boolean(apiKey),
  };
}

function isBlockedIpv4(ip) {
  const parts = ip.split('.').map((n) => Number.parseInt(n, 10));
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a >= 224) return true; // Multicast & reserved
  return false;
}

function isBlockedIpv6(ip) {
  const lower = ip.toLowerCase();
  if (lower === '::' || lower === '::1') return true;
  if (lower.startsWith('fc') || lower.startsWith('fd')) return true; // Unique local
  if (lower.startsWith('fe80:')) return true; // Link-local
  if (lower.startsWith('::ffff:')) {
    const mapped = lower.slice(7);
    if (net.isIPv4(mapped)) return isBlockedIpv4(mapped);
  }
  return false;
}

function isBlockedIpAddress(ip) {
  if (net.isIPv4(ip)) return isBlockedIpv4(ip);
  if (net.isIPv6(ip)) return isBlockedIpv6(ip);
  return true;
}

async function assertSafePublicHttpsUrl(rawUrl) {
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('Nieprawidłowy format adresu URL.');
  }

  if (parsed.protocol !== 'https:') {
    throw new Error('Dozwolone są wyłącznie linki HTTPS.');
  }
  if (parsed.username || parsed.password) {
    throw new Error('Adres URL nie może zawierać danych logowania.');
  }
  if (parsed.port && parsed.port !== '443') {
    throw new Error('Niestandardowe porty URL nie są dozwolone.');
  }

  const host = parsed.hostname.toLowerCase();
  if (
    !host ||
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.home.arpa')
  ) {
    throw new Error('Lokalne lub wewnętrzne adresy nie są dozwolone.');
  }

  if (net.isIP(host)) {
    if (isBlockedIpAddress(host)) {
      throw new Error('Prywatne lub zastrzeżone adresy IP nie są dozwolone.');
    }
    return parsed;
  }

  let resolved;
  try {
    resolved = await dns.lookup(host, { all: true });
  } catch {
    throw new Error(`Nie udało się rozpoznać hosta: ${host}`);
  }

  if (!Array.isArray(resolved) || resolved.length === 0) {
    throw new Error(`Brak rekordów DNS dla hosta: ${host}`);
  }
  for (const record of resolved) {
    if (isBlockedIpAddress(record.address)) {
      throw new Error(`Host ${host} wskazuje na prywatny lub zastrzeżony adres.`);
    }
  }

  return parsed;
}

async function safeFetchText(rawUrl, extraHeaders = {}, parentSignal) {
  let currentUrl = rawUrl;
  let hops = 0;

  while (hops <= MAX_REDIRECTS) {
    const validated = await assertSafePublicHttpsUrl(currentUrl);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    const onParentAbort = () => controller.abort();
    if (parentSignal) {
      if (parentSignal.aborted) {
        clearTimeout(timer);
        throw new Error('Operacja została przerwana.');
      }
      parentSignal.addEventListener('abort', onParentAbort, { once: true });
    }

    try {
      const response = await fetch(validated.toString(), {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'User-Agent': 'WYX-Skill-Creator/1.0',
          Accept: 'application/json, text/plain, text/markdown, text/html;q=0.8',
          ...extraHeaders,
        },
      });

      if ([301, 302, 303, 307, 308].includes(response.status)) {
        const loc = response.headers.get('location');
        if (!loc) {
          throw new Error('Otrzymano przekierowanie bez adresu docelowego.');
        }
        currentUrl = new URL(loc, validated.toString()).toString();
        hops += 1;
        continue;
      }

      if (!response.ok) {
        throw new Error(`HTTP ${response.status} dla ${validated.hostname}${validated.pathname}`);
      }

      const contentType = response.headers.get('content-type') || '';
      const reader = response.body?.getReader();
      if (!reader) {
        return { text: '', contentType, finalUrl: validated.toString() };
      }

      const chunks = [];
      let total = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          total += value.byteLength;
          if (total > MAX_BYTES_PER_FILE) {
            chunks.push(value.subarray(0, value.byteLength - (total - MAX_BYTES_PER_FILE)));
            await reader.cancel();
            break;
          }
          chunks.push(value);
        }
      }

      const merged = Buffer.concat(chunks.map((c) => Buffer.from(c)));
      return {
        text: merged.toString('utf-8'),
        contentType,
        finalUrl: validated.toString(),
      };
    } finally {
      clearTimeout(timer);
      if (parentSignal) {
        parentSignal.removeEventListener('abort', onParentAbort);
      }
    }
  }

  throw new Error('Zbyt wiele przekierowań HTTP.');
}

function stripHtmlToText(html) {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(br|\/p|\/div|\/li|\/h[1-6]|\/tr)\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function parseGitHubUrl(rawUrl) {
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return null;
  }
  const host = parsed.hostname.toLowerCase();
  if (host !== 'github.com' && host !== 'www.github.com') return null;

  const segments = parsed.pathname
    .split('/')
    .map((s) => s.trim())
    .filter(Boolean);
  if (segments.length < 2) return null;

  const owner = segments[0];
  const repo = segments[1].replace(/\.git$/i, '');
  if (!/^[a-zA-Z0-9._-]+$/.test(owner) || !/^[a-zA-Z0-9._-]+$/.test(repo)) {
    return null;
  }

  let ref = '';
  let subpath = '';
  let kind = 'repo';

  if (segments[2] === 'blob' && segments.length >= 5) {
    kind = 'blob';
    ref = segments[3];
    subpath = segments.slice(4).join('/');
  } else if (segments[2] === 'tree' && segments.length >= 4) {
    kind = 'tree';
    ref = segments[3];
    subpath = segments.slice(4).join('/');
  }

  return { owner, repo, ref, subpath, kind };
}

function scoreRepoPath(filePath) {
  const lower = filePath.toLowerCase();
  const base = lower.split('/').pop() || '';
  if (base === 'skill.md') return 100;
  if (lower.includes('/skills/') && lower.endsWith('.md')) return 85;
  if (base === 'readme.md') return 80;
  if (lower.endsWith('.md')) return 60;
  if (lower.endsWith('.mdx') || lower.endsWith('.txt')) return 45;
  if (base.includes('prompt') || base.includes('rule') || base.includes('guide')) return 40;
  if (lower.endsWith('.json') && lower.includes('skill')) return 35;
  return 0;
}

function encodeRepoPath(repoPath) {
  return repoPath
    .split('/')
    .map((part) => encodeURIComponent(part))
    .join('/');
}

async function fetchGitHubSource(ghInfo, originalUrl, emitLog, signal) {
  const ghHeaders = { Accept: 'application/vnd.github+json' };
  const ghToken = process.env.GITHUB_TOKEN?.trim();
  if (ghToken) {
    ghHeaders.Authorization = `Bearer ${ghToken}`;
  }

  if (ghInfo.kind === 'blob' && ghInfo.ref && ghInfo.subpath) {
    const rawUrl = `https://raw.githubusercontent.com/${encodeURIComponent(ghInfo.owner)}/${encodeURIComponent(ghInfo.repo)}/${encodeURIComponent(ghInfo.ref)}/${encodeRepoPath(ghInfo.subpath)}`;
    emitLog('fetch', `Pobieranie pliku GitHub: ${ghInfo.owner}/${ghInfo.repo}/${ghInfo.subpath}`);
    const res = await safeFetchText(rawUrl, {}, signal);
    const content = res.text.slice(0, MAX_CHARS_PER_SOURCE_BUDGET);
    return {
      sourceUrl: originalUrl,
      title: `${ghInfo.owner}/${ghInfo.repo} (${ghInfo.subpath})`,
      filesCount: 1,
      files: [{ path: ghInfo.subpath, content }],
      combinedText: `### FILE: ${ghInfo.subpath}\n${content}`,
    };
  }

  emitLog('fetch', `Łączenie z GitHub API: ${ghInfo.owner}/${ghInfo.repo}`);
  const repoMetaRes = await safeFetchText(
    `https://api.github.com/repos/${encodeURIComponent(ghInfo.owner)}/${encodeURIComponent(ghInfo.repo)}`,
    ghHeaders,
    signal,
  );
  const repoMeta = JSON.parse(repoMetaRes.text);
  const branch = ghInfo.ref || repoMeta?.default_branch || 'main';
  const description = typeof repoMeta?.description === 'string' ? repoMeta.description.trim() : '';

  emitLog('info', `Repozytorium ${ghInfo.owner}/${ghInfo.repo} (gałąź: ${branch})${description ? ` — ${description.slice(0, 90)}` : ''}`);

  const treeRes = await safeFetchText(
    `https://api.github.com/repos/${encodeURIComponent(ghInfo.owner)}/${encodeURIComponent(ghInfo.repo)}/git/trees/${encodeURIComponent(branch)}?recursive=1`,
    ghHeaders,
    signal,
  );
  const treeJson = JSON.parse(treeRes.text);
  const allBlobs = Array.isArray(treeJson?.tree)
    ? treeJson.tree.filter((node) => node?.type === 'blob' && typeof node.path === 'string')
    : [];

  const subpathPrefix = ghInfo.subpath ? `${ghInfo.subpath.replace(/\/+$/, '')}/` : '';
  const candidates = allBlobs
    .filter((node) => {
      if (subpathPrefix && !node.path.startsWith(subpathPrefix) && node.path !== ghInfo.subpath) {
        return false;
      }
      if (node.path.toLowerCase().includes('node_modules/')) return false;
      if (node.path.toLowerCase().includes('.git/')) return false;
      if (typeof node.size === 'number' && node.size > 200_000) return false;
      return scoreRepoPath(node.path) > 0;
    })
    .sort((a, b) => scoreRepoPath(b.path) - scoreRepoPath(a.path) || a.path.length - b.path.length)
    .slice(0, MAX_FILES_PER_REPO);

  if (candidates.length === 0) {
    throw new Error(`Nie znaleziono plików .md/.txt ani SKILL.md w ${ghInfo.owner}/${ghInfo.repo}.`);
  }

  emitLog(
    'fetch',
    `Znaleziono ${candidates.length} plików do analizy w ${ghInfo.owner}/${ghInfo.repo}. Pobieranie...`,
  );

  const fetchedFiles = [];
  let charBudgetLeft = MAX_CHARS_PER_SOURCE_BUDGET;

  await Promise.all(
    candidates.map(async (node) => {
      try {
        const rawUrl = `https://raw.githubusercontent.com/${encodeURIComponent(ghInfo.owner)}/${encodeURIComponent(ghInfo.repo)}/${encodeURIComponent(branch)}/${encodeRepoPath(node.path)}`;
        const fileRes = await safeFetchText(rawUrl, {}, signal);
        const trimmed = fileRes.text.trim();
        if (!trimmed) return;
        fetchedFiles.push({ path: node.path, content: trimmed, score: scoreRepoPath(node.path) });
        emitLog('fetch', `Pobrano ${node.path} (${trimmed.length} zn.)`);
      } catch (err) {
        emitLog('warn', `Pominięto ${node.path}: ${err instanceof Error ? err.message : 'błąd odczytu'}`);
      }
    }),
  );

  if (fetchedFiles.length === 0) {
    throw new Error(`Nie udało się pobrać zawartości plików z ${ghInfo.owner}/${ghInfo.repo}.`);
  }

  fetchedFiles.sort((a, b) => b.score - a.score || a.path.localeCompare(b.path));

  const sections = [];
  const keptFiles = [];
  const perFileCap = Math.max(2200, Math.floor(MAX_CHARS_PER_SOURCE_BUDGET / Math.max(1, fetchedFiles.length)));

  for (const file of fetchedFiles) {
    if (charBudgetLeft <= 400) break;
    const take = Math.min(file.content.length, perFileCap, charBudgetLeft);
    const snippet =
      take < file.content.length ? `${file.content.slice(0, take)}\n...[skrócono]` : file.content;
    charBudgetLeft -= take;
    keptFiles.push({ path: file.path, content: snippet });
    sections.push(`### FILE: ${file.path}\n${snippet}`);
  }

  return {
    sourceUrl: originalUrl,
    title: `${ghInfo.owner}/${ghInfo.repo}${ghInfo.subpath ? `/${ghInfo.subpath}` : ''}`,
    filesCount: keptFiles.length,
    files: keptFiles,
    combinedText: sections.join('\n\n---\n\n'),
  };
}

async function fetchSingleSource(rawUrl, emitLog, signal) {
  const validated = await assertSafePublicHttpsUrl(rawUrl);
  const gh = parseGitHubUrl(validated.toString());
  if (gh) {
    return fetchGitHubSource(gh, validated.toString(), emitLog, signal);
  }

  emitLog('fetch', `Pobieranie strony: ${validated.hostname}${validated.pathname}`);
  const res = await safeFetchText(validated.toString(), {}, signal);
  const isHtml =
    res.contentType.toLowerCase().includes('text/html') ||
    /^\s*<!doctype html|^\s*<html/i.test(res.text);
  const cleaned = (isHtml ? stripHtmlToText(res.text) : res.text.trim()).slice(
    0,
    MAX_CHARS_PER_SOURCE_BUDGET,
  );
  if (cleaned.length < 40) {
    throw new Error(`Strona ${validated.hostname} nie zwróciła wystarczającej treści tekstowej.`);
  }
  emitLog('fetch', `Pobrano ${validated.hostname} (${cleaned.length} zn.)`);

  return {
    sourceUrl: validated.toString(),
    title: `${validated.hostname}${validated.pathname === '/' ? '' : validated.pathname}`.slice(0, 80),
    filesCount: 1,
    files: [{ path: 'source.txt', content: cleaned }],
    combinedText: cleaned,
  };
}

async function callModelChat(modelEntry, systemPrompt, userPrompt, maxTokens, signal) {
  const apiKey = process.env[modelEntry.envKey]?.trim() || '';
  if (!apiKey) {
    throw new Error(`Brak klucza ${modelEntry.envKey}`);
  }

  const headers = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${apiKey}`,
  };
  if (modelEntry.provider === 'openrouter') {
    headers['HTTP-Referer'] = 'https://pluginsety.vercel.app';
    headers['X-Title'] = 'WYX Skill Creator';
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), AI_TIMEOUT_MS);
  const onParentAbort = () => controller.abort();
  if (signal) {
    if (signal.aborted) {
      clearTimeout(timer);
      throw new Error('Operacja przerwana.');
    }
    signal.addEventListener('abort', onParentAbort, { once: true });
  }

  try {
    const response = await fetch(modelEntry.baseUrl, {
      method: 'POST',
      headers,
      signal: controller.signal,
      body: JSON.stringify({
        model: modelEntry.model,
        temperature: 0.35,
        max_tokens: maxTokens,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
      }),
    });

    const rawText = await response.text();
    if (!response.ok) {
      let detail = `HTTP ${response.status}`;
      try {
        const errJson = JSON.parse(rawText);
        const msg = errJson?.error?.message ?? errJson?.message;
        if (typeof msg === 'string' && msg.trim()) {
          detail = msg.trim().slice(0, 160);
        }
      } catch {
        // Keep status code
      }
      throw new Error(`${modelEntry.label}: ${detail}`);
    }

    const parsed = JSON.parse(rawText);
    const content = parsed?.choices?.[0]?.message?.content;
    if (typeof content !== 'string' || !content.trim()) {
      throw new Error(`${modelEntry.label}: pusta odpowiedź modelu.`);
    }
    return content.trim();
  } finally {
    clearTimeout(timer);
    if (signal) {
      signal.removeEventListener('abort', onParentAbort);
    }
  }
}

function buildWorkerTasks(sources, poolSize) {
  // If multiple sources, create 1 worker task per source (splitting big ones if needed)
  if (sources.length >= 2) {
    return sources.map((src, idx) => ({
      id: `task-${idx + 1}`,
      label: src.title,
      sourceUrl: src.sourceUrl,
      focus: 'Pełna ekstrakcja reguł, workflow, wzorców, przykładów i checklist.',
      content: src.combinedText,
    }));
  }

  // Single source with multiple models: split files or create parallel specialist lenses
  const single = sources[0];
  if (!single) return [];

  if (poolSize >= 2 && single.files.length >= 2) {
    const groups = [[], []];
    single.files.forEach((file, idx) => {
      groups[idx % 2].push(`### FILE: ${file.path}\n${file.content}`);
    });
    return groups.map((group, idx) => ({
      id: `task-part-${idx + 1}`,
      label: `${single.title} (część ${idx + 1}/${groups.length})`,
      sourceUrl: single.sourceUrl,
      focus:
        idx === 0
          ? 'Wyodrębnij architekturę, główne zasady, konwencje i checklisty.'
          : 'Wyodrębnij konkretne wzorce kodu, narzędzia, workflow i typowe pułapki.',
      content: group.join('\n\n---\n\n'),
    }));
  }

  if (poolSize >= 2) {
    return [
      {
        id: 'task-rules',
        label: `${single.title} — Zasady i architektura`,
        sourceUrl: single.sourceUrl,
        focus: 'Wyodrębnij wszystkie twarde zasady, wymagania, architekturę i anty-wzorce.',
        content: single.combinedText,
      },
      {
        id: 'task-workflows',
        label: `${single.title} — Workflow i praktyka`,
        sourceUrl: single.sourceUrl,
        focus: 'Wyodrębnij kroki działania, procedury, przykłady kodu i checklisty końcowe.',
        content: single.combinedText,
      },
    ];
  }

  return [
    {
      id: 'task-1',
      label: single.title,
      sourceUrl: single.sourceUrl,
      focus: 'Pełna ekstrakcja reguł, workflow, wzorców i checklist.',
      content: single.combinedText,
    },
  ];
}

export async function runSkillCreatorStream({
  skillName,
  goal,
  urls,
  selectedModels,
  onEvent,
  signal,
}) {
  const startedAt = Date.now();
  const safeSkillName = cleanText(skillName, 80);
  if (safeSkillName.length < 2) {
    onEvent({ type: 'error', error: 'Podaj nazwę skilla (minimum 2 znaki).' });
    return;
  }
  const slug = slugifySkillName(safeSkillName);
  const safeGoal = cleanText(goal, 1000);

  const uniqueUrls = [];
  if (Array.isArray(urls)) {
    for (const raw of urls) {
      const cleaned = cleanText(raw, 500);
      if (!cleaned) continue;
      if (!uniqueUrls.includes(cleaned)) uniqueUrls.push(cleaned);
      if (uniqueUrls.length >= MAX_URLS) break;
    }
  }
  if (uniqueUrls.length === 0) {
    onEvent({ type: 'error', error: 'Dodaj przynajmniej jeden link źródłowy (HTTPS).' });
    return;
  }

  // Build available model pool (strictly allowlisted + server key present)
  const rawModels = Array.isArray(selectedModels) ? selectedModels : [];
  const dedupMap = new Map();
  for (const item of rawModels) {
    const resolved = resolveModelEntry(item);
    if (resolved && !dedupMap.has(resolved.id)) {
      dedupMap.set(resolved.id, resolved);
    }
  }

  // Fallback to all configured models if selection empty
  if (dedupMap.size === 0) {
    for (const [provider, cfg] of Object.entries(PROVIDER_CONFIG)) {
      for (const model of cfg.models) {
        const resolved = resolveModelEntry({ provider, model });
        if (resolved && resolved.hasKey) dedupMap.set(resolved.id, resolved);
      }
    }
  }

  const activePool = [...dedupMap.values()].filter((m) => m.hasKey);
  if (activePool.length === 0) {
    onEvent({
      type: 'error',
      error:
        'Brak skonfigurowanych kluczy API (XKIRO_API_KEY lub OPENROUTER_API_KEY) dla wybranych modeli na serwerze.',
    });
    return;
  }

  const emitLog = (level, message) => {
    onEvent({
      type: 'log',
      level,
      message,
      ts: new Date().toISOString(),
    });
  };

  const emitWorker = (modelId, status, detail = '') => {
    onEvent({ type: 'worker', modelId, status, detail });
  };

  onEvent({ type: 'phase', phase: 'fetching' });
  emitLog('info', `Start tworzenia skilla "${safeSkillName}" (${slug})`);
  emitLog('info', `Źródła: ${uniqueUrls.length} | Aktywne modele w puli: ${activePool.length}`);
  activePool.forEach((m) => emitWorker(m.id, 'idle', 'Gotowy'));

  // STAGE 1: Parallel fetch of all source links
  const fetchedSources = [];
  let fetchErrors = 0;

  await Promise.all(
    uniqueUrls.map(async (url) => {
      try {
        const src = await fetchSingleSource(url, emitLog, signal);
        fetchedSources.push(src);
        emitLog('ok', `Źródło gotowe: ${src.title} (${src.filesCount} plik.)`);
      } catch (err) {
        fetchErrors += 1;
        emitLog('err', `Błąd pobierania ${url}: ${err instanceof Error ? err.message : 'nieznany błąd'}`);
      }
    }),
  );

  if (fetchedSources.length === 0) {
    onEvent({
      type: 'error',
      error: 'Nie udało się pobrać treści z żadnego z podanych linków.',
    });
    return;
  }

  if (fetchErrors > 0) {
    emitLog('warn', `Kontynuuję z ${fetchedSources.length} poprawnymi źródłami.`);
  }

  const totalFilesRead = fetchedSources.reduce((acc, s) => acc + s.filesCount, 0);

  // STAGE 2: Parallel multi-model worker pool ("first free model picks up next task")
  onEvent({ type: 'phase', phase: 'analyzing' });
  const tasks = buildWorkerTasks(fetchedSources, activePool.length);
  emitLog(
    'info',
    `Uruchamiam równoległą analizę: ${tasks.length} ${tasks.length === 1 ? 'zadanie' : 'zadania'} na puli ${activePool.length} modeli.`,
  );

  const busyModels = new Set();
  const modelWaiters = [];
  const notifyModelFree = () => {
    while (modelWaiters.length > 0) {
      const wake = modelWaiters.shift();
      wake();
    }
  };
  const waitForModelSlot = () =>
    new Promise((resolve) => {
      modelWaiters.push(resolve);
    });

  const usedModelIds = new Set();
  const digests = [];

  async function runTaskWithFirstFreeModel(task) {
    const failedForTask = new Set();
    let lastError = null;

    while (failedForTask.size < activePool.length) {
      if (signal?.aborted) throw new Error('Operacja została przerwana.');

      // Pick first idle model not failed for this task
      const chosen = activePool.find((m) => !busyModels.has(m.id) && !failedForTask.has(m.id));
      if (!chosen) {
        if (activePool.some((m) => !failedForTask.has(m.id))) {
          await waitForModelSlot();
          continue;
        }
        break;
      }

      busyModels.add(chosen.id);
      emitWorker(chosen.id, 'busy', `Analiza: ${task.label}`);
      emitLog('model', `[${chosen.label}] ${chosen.model} -> analizuje "${task.label}"`);

      try {
        const systemPrompt = [
          'Jesteś ekspertem inżynierii promptów i tworzenia profesjonalnych plików SKILL.md.',
          'Wyodrębnij wyłącznie konkretne, praktyczne i gotowe do użycia instrukcje z dostarczonego źródła.',
          'Zwróć czysty Markdown z jasnymi sekcjami: Zasady kluczowe, Workflow / Kroki, Wzorce i przykłady, Anty-wzorce / czego unikać, Checklista.',
          'Nie zmyślaj API ani plików, których nie ma w materiale. Nie dodawaj zbędnego wstępu.',
        ].join('\n');

        const userPrompt = [
          `Docelowy skill: ${safeSkillName}`,
          safeGoal ? `Cel użytkownika: ${safeGoal}` : '',
          `Fokus zadania: ${task.focus}`,
          `Źródło: ${task.sourceUrl}`,
          '',
          'MATERIAŁ ŹRÓDŁOWY:',
          task.content,
        ]
          .filter(Boolean)
          .join('\n');

        const output = await callModelChat(chosen, systemPrompt, userPrompt, 2400, signal);
        busyModels.delete(chosen.id);
        notifyModelFree();
        usedModelIds.add(chosen.id);
        emitWorker(chosen.id, 'done', `Zakończono: ${task.label}`);
        emitLog('ok', `[${chosen.label}] ${chosen.model} ukończył "${task.label}" (${output.length} zn.)`);

        digests.push({
          taskLabel: task.label,
          sourceUrl: task.sourceUrl,
          modelUsed: `${chosen.label} / ${chosen.model}`,
          content: output,
        });
        return;
      } catch (err) {
        busyModels.delete(chosen.id);
        notifyModelFree();
        failedForTask.add(chosen.id);
        lastError = err;
        emitWorker(chosen.id, 'error', 'Błąd / fallback');
        emitLog(
          'warn',
          `[${chosen.label}] ${chosen.model} nie odpowiedział (${err instanceof Error ? err.message : 'błąd'}) — przełączam na kolejny wolny model.`,
        );
      }
    }

    throw lastError instanceof Error
      ? lastError
      : new Error(`Żaden model nie ukończył zadania "${task.label}".`);
  }

  // Launch tasks concurrently — internal busy-set schedules first free model dynamically
  await Promise.all(
    tasks.map((task) =>
      runTaskWithFirstFreeModel(task).catch((err) => {
        emitLog(
          'err',
          `Nie udało się przeanalizować "${task.label}": ${err instanceof Error ? err.message : 'błąd'}`,
        );
      }),
    ),
  );

  if (digests.length === 0) {
    onEvent({
      type: 'error',
      error: 'Wszystkie wybrane modele zwróciły błąd podczas analizy źródeł. Spróbuj wybrać inne modele.',
    });
    return;
  }

  // STAGE 3: Merge all digests into ONE cohesive SKILL.md using the first free model
  onEvent({ type: 'phase', phase: 'merging' });
  emitLog('merge', `Łączenie ${digests.length} opracowań w jeden spójny skill "${safeSkillName}"...`);

  let finalSkillMd = '';
  let mergeModelUsed = '';
  let mergeError = null;

  for (const candidate of activePool) {
    if (signal?.aborted) {
      onEvent({ type: 'error', error: 'Operacja została przerwana.' });
      return;
    }

    emitWorker(candidate.id, 'busy', 'Łączenie w finalny SKILL.md');
    emitLog('merge', `Synteza końcowa na modelu: [${candidate.label}] ${candidate.model}`);

    try {
      const mergeSystem = [
        'Jesteś głównym architektem łączącym wiele analiz technicznych w JEDEN spójny, perfekcyjnie ustrukturyzowany plik SKILL.md.',
        'Format odpowiedzi: WYŁĄCZNIE czysty Markdown zaczynający się od YAML frontmatter:',
        '---',
        `name: "${slug}"`,
        'description: "..."',
        '---',
        'Połącz wszystkie źródła bez duplikatów i sprzeczności. Zachowaj maksymalną konkretność techniczną, workflow, wzorce kodu, pułapki i końcową checklistę.',
        'Pisz w języku polskim (zachowując oryginalne nazwy API, funkcji, klas i komend).',
      ].join('\n');

      const mergeUser = [
        `Nazwa skilla: ${safeSkillName}`,
        safeGoal ? `Dodatkowe wytyczne użytkownika: ${safeGoal}` : '',
        `Połącz poniższe ${digests.length} części w jeden kompletny SKILL.md:`,
        '',
        digests
          .map(
            (d, i) =>
              `=== CZĘŚĆ ${i + 1}: ${d.taskLabel} (${d.sourceUrl}) [model: ${d.modelUsed}] ===\n${d.content}`,
          )
          .join('\n\n'),
      ]
        .filter(Boolean)
        .join('\n');

      finalSkillMd = await callModelChat(candidate, mergeSystem, mergeUser, 3800, signal);
      mergeModelUsed = `${candidate.label} / ${candidate.model}`;
      usedModelIds.add(candidate.id);
      emitWorker(candidate.id, 'done', 'Finalny SKILL.md gotowy');
      emitLog('ok', `Synteza ukończona przez [${candidate.label}] ${candidate.model} (${finalSkillMd.length} zn.)`);
      break;
    } catch (err) {
      mergeError = err;
      emitWorker(candidate.id, 'error', 'Fallback syntezy');
      emitLog(
        'warn',
        `Model syntezy ${candidate.model} zawiódł (${err instanceof Error ? err.message : 'błąd'}) — próbuję kolejny.`,
      );
    }
  }

  if (!finalSkillMd) {
    // Graceful fallback: combine digests cleanly without failing the whole run
    emitLog(
      'warn',
      `Nie udało się uruchomić końcowej syntezy (${mergeError instanceof Error ? mergeError.message : 'błąd'}). Zapisuję połączoną wersję surową.`,
    );
    finalSkillMd = [
      '---',
      `name: "${slug}"`,
      `description: "Połączony skill wygenerowany z ${fetchedSources.length} źródeł."`,
      '---',
      '',
      `# ${safeSkillName}`,
      '',
      ...digests.map((d) => `## ${d.taskLabel}\n\n> Źródło: ${d.sourceUrl}\n\n${d.content}`),
    ].join('\n\n');
    mergeModelUsed = 'auto-merge-fallback';
  }

  // Build package artifacts
  const referenceFiles = digests.map((d, idx) => ({
    filename: `references/${String(idx + 1).padStart(2, '0')}-${slugifySkillName(d.taskLabel).slice(0, 42)}.md`,
    title: d.taskLabel,
    sourceUrl: d.sourceUrl,
    modelUsed: d.modelUsed,
    content: d.content,
  }));

  const sourcesJson = JSON.stringify(
    {
      name: safeSkillName,
      slug,
      createdAt: new Date().toISOString(),
      goal: safeGoal || undefined,
      mergeModel: mergeModelUsed,
      modelsUsed: [...usedModelIds],
      sources: fetchedSources.map((s) => ({
        url: s.sourceUrl,
        title: s.title,
        filesRead: s.filesCount,
        files: s.files.map((f) => f.path),
      })),
    },
    null,
    2,
  );

  const readmeTxt = [
    `SKILL: ${safeSkillName} (${slug})`,
    `Wygenerowano: ${new Date().toLocaleString('pl-PL')}`,
    `Model syntezy: ${mergeModelUsed}`,
    `Źródła (${fetchedSources.length}):`,
    ...fetchedSources.map((s) => `- ${s.sourceUrl} (${s.filesCount} plik.)`),
    '',
    'Zawartość paczki:',
    `- ${slug}/SKILL.md`,
    `- ${slug}/README.txt`,
    `- ${slug}/sources.json`,
    ...referenceFiles.map((r) => `- ${slug}/${r.filename}`),
  ].join('\n');

  const durationMs = Date.now() - startedAt;
  onEvent({ type: 'phase', phase: 'done' });
  emitLog('ok', `Paczka skilla gotowa do pobrania (.txt / .zip) w ${(durationMs / 1000).toFixed(1)}s.`);

  onEvent({
    type: 'result',
    result: {
      skillName: safeSkillName,
      slug,
      finalSkillMd,
      readmeTxt,
      sourcesJson,
      referenceFiles,
      stats: {
        totalSources: fetchedSources.length,
        totalFilesRead,
        totalModelsUsed: usedModelIds.size,
        durationMs,
        mergeModelUsed,
      },
    },
  });
}
