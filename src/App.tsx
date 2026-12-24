/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useState } from 'react';
import {
  KeyRound,
  LayoutDashboard,
  LogIn,
  LogOut,
  SquarePen,
  UploadCloud,
  type LucideIcon,
} from 'lucide-react';
import { CloudSignInCard } from './components/CloudSignInCard';
import { CreatorLibrary } from './components/CreatorLibrary';
import { LicenceView } from './components/LicenceView';
import { PublishView } from './components/PublishView';
import { useAuth } from './contexts/AuthContext';

type CategoryId = 'dashboard' | 'creator' | 'publish' | 'licence';

interface Category {
  id: CategoryId;
  label: string;
  icon: LucideIcon;
  ownerOnly?: boolean;
}

const CATEGORIES: Category[] = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'creator', label: 'Creator', icon: SquarePen, ownerOnly: true },
  { id: 'publish', label: 'Publish', icon: UploadCloud, ownerOnly: true },
  { id: 'licence', label: 'Licence', icon: KeyRound, ownerOnly: true },
];

export default function App() {
  const [activeCategory, setActiveCategory] = useState<CategoryId>('dashboard');
  const { user, isOwner, authReady, isSigningIn, authError, signInWithGoogle, signOut } = useAuth();

  const visibleCategories = isOwner
    ? CATEGORIES
    : CATEGORIES.filter((category) => !category.ownerOnly);
  const currentCategory: CategoryId = isOwner ? activeCategory : 'dashboard';

  useEffect(() => {
    if (!isOwner && activeCategory !== 'dashboard') {
      setActiveCategory('dashboard');
    }
  }, [isOwner, activeCategory]);

  return (
    <div className="min-h-screen w-full bg-[#0E1014] text-zinc-100 flex flex-col md:flex-row">
      {/* Mobile category bar */}
      <header className="md:hidden flex items-center justify-between gap-2 px-4 py-3 bg-[#12151B] border-b border-white/[0.06] overflow-x-auto">
        <nav aria-label="Kategorie" className="flex items-center gap-1.5">
          {visibleCategories.map((category) => {
            const Icon = category.icon;
            const isActive = currentCategory === category.id;

            return (
              <button
                key={category.id}
                type="button"
                onClick={() => setActiveCategory(category.id)}
                aria-current={isActive ? 'page' : undefined}
                className={`inline-flex items-center gap-2 min-h-[44px] px-4 py-2 rounded-lg text-sm font-medium whitespace-nowrap shrink-0 transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-400 ${
                  isActive
                    ? 'bg-white/[0.08] text-zinc-50'
                    : 'text-zinc-400 hover:text-zinc-200 hover:bg-white/[0.04]'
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
              className="inline-flex items-center justify-center w-10 h-10 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.06] transition-colors cursor-pointer shrink-0"
            >
              <LogOut className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void signInWithGoogle()}
              disabled={isSigningIn}
              title="Zaloguj przez Google"
              className="inline-flex items-center gap-1.5 min-h-[40px] px-3 rounded-lg bg-white/[0.08] hover:bg-white/[0.14] text-zinc-100 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer disabled:opacity-50 shrink-0"
            >
              <LogIn className="w-4 h-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              <span>{isSigningIn ? 'Logowanie...' : 'Zaloguj'}</span>
            </button>
          ))}
      </header>

      {/* Desktop sidebar */}
      <aside className="hidden md:flex md:w-60 md:shrink-0 flex-col bg-[#12151B] border-r border-white/[0.06] px-4 py-6">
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
                onClick={() => setActiveCategory(category.id)}
                aria-current={isActive ? 'page' : undefined}
                className={`w-full flex items-center gap-3 min-h-[40px] px-3 py-2 rounded-lg text-sm font-medium tracking-[0.01em] whitespace-nowrap shrink-0 transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-400 ${
                  isActive
                    ? 'bg-white/[0.08] text-zinc-50'
                    : 'text-zinc-400 hover:text-zinc-200 hover:bg-white/[0.04]'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                <span>{category.label}</span>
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
                  <span className="block text-[11px] text-zinc-500">
                    {isOwner ? 'Owner' : 'Użytkownik'}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => void signOut()}
                  title="Wyloguj się"
                  aria-label="Wyloguj się"
                  className="inline-flex items-center justify-center w-8 h-8 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.06] transition-colors cursor-pointer shrink-0"
                >
                  <LogOut className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" />
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => void signInWithGoogle()}
                disabled={isSigningIn}
                className="w-full flex items-center justify-center gap-2 min-h-[38px] px-3 py-2 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.08] text-xs font-medium text-zinc-100 transition-colors cursor-pointer disabled:opacity-50"
              >
                <LogIn className="w-4 h-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                <span>{isSigningIn ? 'Logowanie...' : 'Zaloguj przez Google'}</span>
              </button>
            )}
          </div>
        )}
      </aside>

      {/* Active category view */}
      <main
        aria-label={CATEGORIES.find((c) => c.id === currentCategory)?.label}
        data-category={currentCategory}
        className="flex-1 min-w-0 min-h-0 bg-[#0E1014]"
      >
        {currentCategory === 'dashboard' && (
          <section aria-label="Dashboard" className="h-full w-full p-6 md:p-8">
            {!user && authError && (
              <CloudSignInCard
                title="Logowanie właściciela"
                description="Zaloguj się kontem właściciela, aby odblokować zakładki Creator, Publish i Licence."
              />
            )}
          </section>
        )}
        {isOwner && currentCategory === 'creator' && <CreatorLibrary />}
        {isOwner && currentCategory === 'publish' && (
          <PublishView onOpenCreator={() => setActiveCategory('creator')} />
        )}
        {isOwner && currentCategory === 'licence' && <LicenceView />}
      </main>
    </div>
  );
}
