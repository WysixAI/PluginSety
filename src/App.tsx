/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { Suspense, lazy, useCallback, useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowRight,
  Blocks,
  FolderOpen,
  KeyRound,
  LayoutDashboard,
  LogIn,
  LogOut,
  ShieldCheck,
  SquarePen,
  UploadCloud,
  type LucideIcon,
} from 'lucide-react';
import { CloudSignInCard } from './components/CloudSignInCard';
import { RankText } from './components/RankText';
import { useAuth } from './contexts/AuthContext';

const AdminPanelView = lazy(() =>
  import('./components/AdminPanelView').then((m) => ({ default: m.AdminPanelView })),
);
const CreatorLibrary = lazy(() =>
  import('./components/CreatorLibrary').then((m) => ({ default: m.CreatorLibrary })),
);
const LibraryView = lazy(() =>
  import('./components/LibraryView').then((m) => ({ default: m.LibraryView })),
);
const LicenceView = lazy(() =>
  import('./components/LicenceView').then((m) => ({ default: m.LicenceView })),
);
const PublishView = lazy(() =>
  import('./components/PublishView').then((m) => ({ default: m.PublishView })),
);
const SkillCreatorView = lazy(() =>
  import('./components/SkillCreatorView').then((m) => ({ default: m.SkillCreatorView })),
);

type CategoryId =
  | 'dashboard'
  | 'creator'
  | 'library'
  | 'skill-creator'
  | 'publish'
  | 'licence'
  | 'admin-panel';

interface Category {
  id: CategoryId;
  label: string;
  icon: LucideIcon;
  ownerOnly?: boolean;
  requiresAuth?: boolean;
}

const CATEGORIES: Category[] = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'creator', label: 'Creator', icon: SquarePen, ownerOnly: true },
  { id: 'library', label: 'Library', icon: FolderOpen, requiresAuth: true },
  { id: 'skill-creator', label: 'Skill Creator', icon: Blocks, ownerOnly: true },
  { id: 'publish', label: 'Publish', icon: UploadCloud, ownerOnly: true },
  { id: 'licence', label: 'Licence', icon: KeyRound, ownerOnly: true },
  { id: 'admin-panel', label: 'Admin Panel', icon: ShieldCheck, ownerOnly: true },
];

const CATEGORY_IDS = new Set<CategoryId>(CATEGORIES.map((c) => c.id));

function parseCategoryFromPath(pathname: string): CategoryId | null {
  const cleaned = pathname.replace(/\/+$/, '').toLowerCase();
  if (!cleaned || cleaned === '/') return null;
  const slug = cleaned.startsWith('/') ? cleaned.slice(1) : cleaned;
  if (CATEGORY_IDS.has(slug as CategoryId)) return slug as CategoryId;
  return null;
}

function getCategoryPath(category: CategoryId): string {
  return `/${category}`;
}

export default function App() {
  const [activeCategory, setActiveCategory] = useState<CategoryId>(
    () => parseCategoryFromPath(window.location.pathname) ?? 'dashboard',
  );
  const { user, isOwner, userRole, authReady, isSigningIn, authError, signInWithGoogle, signOut } =
    useAuth();

  const navigateTo = useCallback((category: CategoryId, replace = false) => {
    setActiveCategory(category);
    const targetPath = getCategoryPath(category);
    if (window.location.pathname !== targetPath) {
      const nextUrl = `${targetPath}${window.location.search}${window.location.hash}`;
      if (replace) {
        window.history.replaceState(null, '', nextUrl);
      } else {
        window.history.pushState(null, '', nextUrl);
      }
    }
  }, []);

  // Immediately redirect root "/" or unknown paths to "/dashboard" and keep browser back/forward in sync
  useEffect(() => {
    const parsed = parseCategoryFromPath(window.location.pathname);
    if (!parsed) {
      window.history.replaceState(
        null,
        '',
        `/dashboard${window.location.search}${window.location.hash}`,
      );
      setActiveCategory('dashboard');
    }

    const handlePopState = () => {
      const next = parseCategoryFromPath(window.location.pathname);
      if (next) {
        setActiveCategory(next);
      } else {
        window.history.replaceState(
          null,
          '',
          `/dashboard${window.location.search}${window.location.hash}`,
        );
        setActiveCategory('dashboard');
      }
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const visibleCategories = useMemo(
    () =>
      CATEGORIES.filter((category) => {
        if (category.ownerOnly) return isOwner;
        if (category.requiresAuth) return Boolean(user);
        return true;
      }),
    [isOwner, user],
  );
  const canAccessActive = visibleCategories.some((c) => c.id === activeCategory);
  const currentCategory: CategoryId = canAccessActive ? activeCategory : 'dashboard';

  useEffect(() => {
    if (!authReady) return;
    if (!canAccessActive && activeCategory !== 'dashboard') {
      navigateTo('dashboard', true);
    }
  }, [authReady, canAccessActive, activeCategory, navigateTo]);

  return (
    <div className="h-screen w-full bg-[#0E1014] text-zinc-100 flex flex-col md:flex-row overflow-hidden">
      {/* Mobile category bar */}
      <header className="md:hidden shrink-0 relative z-20 flex items-center justify-between gap-2 px-4 py-3 bg-[#12151B]/95 backdrop-blur-sm border-b border-white/[0.06] overflow-x-auto">
        <nav aria-label="Kategorie" className="flex items-center gap-1.5">
          {visibleCategories.map((category) => {
            const Icon = category.icon;
            const isActive = currentCategory === category.id;

            return (
              <button
                key={category.id}
                type="button"
                onClick={() => navigateTo(category.id)}
                aria-current={isActive ? 'page' : undefined}
                className={`relative inline-flex items-center gap-2 min-h-[44px] px-4 py-2 rounded-lg text-sm font-medium whitespace-nowrap shrink-0 border transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#668CFF] ${
                  isActive
                    ? 'bg-white/[0.08] border-[#668CFF]/35 text-zinc-50'
                    : 'border-transparent text-zinc-400 hover:text-zinc-200 hover:bg-white/[0.04] hover:border-white/[0.08]'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                <span>{category.label}</span>
              </button>
            );
          })}
        </nav>

        {authReady &&
          (user ? (
            <button
              type="button"
              onClick={() => void signOut()}
              title="Wyloguj się"
              aria-label="Wyloguj się"
              className="ui-stroke-hover inline-flex items-center justify-center w-10 h-10 rounded-lg border border-transparent text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.06] cursor-pointer shrink-0"
            >
              <LogOut className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void signInWithGoogle()}
              disabled={isSigningIn}
              title="Zaloguj przez Google"
              className="wyx-btn-dark-textured ui-btn-shimmer inline-flex items-center gap-1.5 min-h-[40px] px-3 rounded-lg bg-white/[0.08] border border-white/[0.08] hover:bg-white/[0.14] text-zinc-100 text-xs font-medium whitespace-nowrap cursor-pointer disabled:opacity-50 shrink-0"
            >
              <LogIn className="w-4 h-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              <span>{isSigningIn ? 'Logowanie...' : 'Zaloguj'}</span>
            </button>
          ))}
      </header>

      {/* Desktop sidebar */}
      <aside className="hidden md:flex md:w-60 md:h-full md:shrink-0 relative z-20 flex-col bg-[#12151B]/95 border-r border-white/[0.06] px-4 py-6 overflow-y-auto">
        <div className="px-3 mb-3 text-xs font-medium tracking-[0.01em] text-zinc-500">
          Kategorie
        </div>

        <nav aria-label="Kategorie" className="flex flex-col gap-1 flex-1">
          {visibleCategories.map((category) => {
            const Icon = category.icon;
            const isActive = currentCategory === category.id;

            return (
              <button
                key={category.id}
                type="button"
                onClick={() => navigateTo(category.id)}
                aria-current={isActive ? 'page' : undefined}
                className={`group relative w-full flex items-center gap-3 min-h-[40px] px-3 py-2 rounded-lg text-sm font-medium tracking-[0.01em] whitespace-nowrap shrink-0 border transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#668CFF] ${
                  isActive
                    ? 'text-zinc-50 border-transparent'
                    : 'text-zinc-400 border-transparent hover:text-zinc-100 hover:bg-white/[0.04] hover:border-white/[0.08]'
                }`}
              >
                {isActive && (
                  <motion.span
                    layoutId="active-sidebar-pill"
                    transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                    aria-hidden="true"
                    className="wyx-surface-stripes absolute inset-0 rounded-lg bg-white/[0.08] border border-[#668CFF]/35"
                  />
                )}
                <Icon
                  className={`relative z-10 w-4 h-4 shrink-0 transition-transform duration-150 group-hover:translate-x-0.5 ${
                    isActive ? 'text-[#8BA8FF]' : ''
                  }`}
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                <span className="relative z-10 transition-transform duration-150 group-hover:translate-x-0.5">
                  {category.label}
                </span>
              </button>
            );
          })}
        </nav>

        {authReady && (
          <div className="pt-4 mt-4 border-t border-white/[0.06]">
            {user ? (
              <div className="flex items-center justify-between gap-2 px-2">
                <div className="min-w-0">
                  <span
                    className="block text-xs text-zinc-300 truncate"
                    title={user.email ?? undefined}
                  >
                    {user.email ?? user.displayName ?? 'Konto'}
                  </span>
                  <RankText
                    role={userRole}
                    isOwner={isOwner}
                    size="xs"
                    className="mt-0.5"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => void signOut()}
                  title="Wyloguj się"
                  aria-label="Wyloguj się"
                  className="ui-stroke-hover inline-flex items-center justify-center w-8 h-8 rounded-lg border border-transparent text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.06] cursor-pointer shrink-0"
                >
                  <LogOut className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" />
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => void signInWithGoogle()}
                disabled={isSigningIn}
                className="wyx-btn-dark-textured ui-btn-shimmer w-full flex items-center justify-center gap-2 min-h-[38px] px-3 py-2 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.08] text-xs font-medium text-zinc-100 cursor-pointer disabled:opacity-50"
              >
                <LogIn className="w-4 h-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                <span>{isSigningIn ? 'Logowanie...' : 'Zaloguj przez Google'}</span>
              </button>
            )}
          </div>
        )}
      </aside>

      {/* Active category view with animated drafting-grid background */}
      <main
        aria-label={CATEGORIES.find((c) => c.id === currentCategory)?.label}
        data-category={currentCategory}
        className="relative flex-1 min-w-0 min-h-0 h-full bg-[#0E1014] overflow-hidden"
      >
        {/* Subtle animated square grid background stays pinned while workspace scrolls */}
        <div
          aria-hidden="true"
          className="app-grid-bg pointer-events-none absolute inset-0 z-0"
        />

        <div className="relative z-10 h-full w-full overflow-y-auto overflow-x-hidden">
          <AnimatePresence mode="wait">
            <motion.div
              key={currentCategory}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
              className="h-full w-full"
            >
              {!authReady && !canAccessActive ? (
                <div className="p-6 md:p-8 text-xs text-zinc-500">Ładowanie widoku...</div>
              ) : currentCategory === 'dashboard' && (
                <section aria-label="Dashboard" className="h-full w-full p-6 md:p-8 lg:p-10">
                  <div className="w-full space-y-6">
                    {!user && (
                      <CloudSignInCard
                        title={authError ? 'Logowanie przez Google' : 'Zaloguj się przez Google'}
                        description="Zaloguj się kontem Google, aby uzyskać dostęp do biblioteki assetów (Library)."
                      />
                    )}

                    <div className="space-y-2.5 pt-2">
                      <h1 className="text-2xl sm:text-3xl font-bold tracking-[-0.02em] text-zinc-100">
                        WYX Studio
                      </h1>
                      <p className="text-sm text-zinc-400 leading-relaxed max-w-xl">
                        {isOwner
                          ? 'Edytor setów GUI do Minecrafta z podglądem slotów, biblioteką assetów, publikacją API i panelem rang.'
                          : 'Twoja biblioteka ikon, obrazów i dźwięków — dostęp odblokowuje się automatycznie zgodnie z Twoją rangą.'}
                      </p>
                    </div>

                    {user && (
                      <div
                        className={`grid gap-3.5 pt-2 ${
                          isOwner
                            ? 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6'
                            : 'grid-cols-1 max-w-md'
                        }`}
                      >
                        {(isOwner
                          ? ([
                              {
                                id: 'creator' as const,
                                title: 'Creator',
                                desc: 'Serwery, sety 27-slotowe, główki i AI Generator.',
                                Icon: SquarePen,
                              },
                              {
                                id: 'library' as const,
                                title: 'Library',
                                desc: 'Ikony, dźwięki i progi rang.',
                                Icon: FolderOpen,
                              },
                              {
                                id: 'skill-creator' as const,
                                title: 'Skill Creator',
                                desc: 'Łączenie linków przez wiele modeli oraz biblioteka skilli.',
                                Icon: Blocks,
                              },
                              {
                                id: 'publish' as const,
                                title: 'Publish',
                                desc: 'Publikacja setów do API oraz historia zmian.',
                                Icon: UploadCloud,
                              },
                              {
                                id: 'licence' as const,
                                title: 'Licence',
                                desc: 'Zarządzanie kluczami i przypisaniem do serwera.',
                                Icon: KeyRound,
                              },
                              {
                                id: 'admin-panel' as const,
                                title: 'Admin Panel',
                                desc: 'Konta Google i nadawanie rang User / Plus / Pro / Ultra.',
                                Icon: ShieldCheck,
                              },
                            ] as const)
                          : ([
                              {
                                id: 'library' as const,
                                title: 'Library',
                                desc: 'Przeglądaj i pobieraj ikony oraz dźwięki dla swojej rangi.',
                                Icon: FolderOpen,
                              },
                            ] as const)
                        ).map(({ id, title, desc, Icon }) => (
                          <button
                            key={id}
                            type="button"
                            onClick={() => navigateTo(id)}
                            className="ui-stroke-card wyx-surface-rays group w-full h-full rounded-xl bg-[#14171F]/90 border border-white/[0.08] p-4 text-left flex flex-col gap-3 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#668CFF]"
                          >
                            <div className="flex items-center justify-between gap-2 w-full">
                              <span className="inline-flex items-center justify-center w-9 h-9 rounded-lg bg-white/[0.05] border border-white/[0.06] text-zinc-200 group-hover:text-[#8BA8FF] group-hover:border-[#668CFF]/35 group-hover:bg-[#668CFF]/10 transition-colors">
                                <Icon className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" />
                              </span>
                              <ArrowRight
                                className="w-4 h-4 text-zinc-600 group-hover:text-[#8BA8FF] group-hover:translate-x-0.5 transition-all"
                                strokeWidth={1.75}
                                aria-hidden="true"
                              />
                            </div>
                            <div className="space-y-1">
                              <div className="text-sm font-bold text-zinc-100">{title}</div>
                              <p className="text-xs text-zinc-400 leading-relaxed">{desc}</p>
                            </div>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </section>
              )}
              {user && currentCategory !== 'dashboard' && (
                <Suspense
                  fallback={
                    <div className="p-6 md:p-8 text-xs text-zinc-500">Ładowanie widoku...</div>
                  }
                >
                  {isOwner && currentCategory === 'creator' && <CreatorLibrary />}
                  {currentCategory === 'library' && <LibraryView />}
                  {isOwner && currentCategory === 'skill-creator' && <SkillCreatorView />}
                  {isOwner && currentCategory === 'publish' && (
                    <PublishView onOpenCreator={() => navigateTo('creator')} />
                  )}
                  {isOwner && currentCategory === 'licence' && <LicenceView />}
                  {isOwner && currentCategory === 'admin-panel' && <AdminPanelView />}
                </Suspense>
              )}
            </motion.div>
          </AnimatePresence>
        </div>
      </main>
    </div>
  );
}
