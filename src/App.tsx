/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useState } from 'react';
import {
  KeyRound,
  LayoutDashboard,
  LogOut,
  SquarePen,
  UploadCloud,
  type LucideIcon,
} from 'lucide-react';
import { CreatorLibrary } from './components/CreatorLibrary';
import { LicenceView } from './components/LicenceView';
import { PublishView } from './components/PublishView';
import { useAuth } from './contexts/AuthContext';

type CategoryId = 'dashboard' | 'creator' | 'publish' | 'licence';

interface Category {
  id: CategoryId;
  label: string;
  icon: LucideIcon;
}

const CATEGORIES: Category[] = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'creator', label: 'Creator', icon: SquarePen },
  { id: 'publish', label: 'Publish', icon: UploadCloud },
  { id: 'licence', label: 'Licence', icon: KeyRound },
];

export default function App() {
  const [activeCategory, setActiveCategory] = useState<CategoryId>('dashboard');
  const { user, signOut } = useAuth();

  return (
    <div className="min-h-screen w-full bg-[#0E1014] text-zinc-100 flex flex-col md:flex-row">
      {/* Mobile category bar */}
      <header className="md:hidden flex items-center gap-2 px-4 py-3 bg-[#12151B] border-b border-white/[0.06] overflow-x-auto">
        <nav aria-label="Kategorie" className="flex items-center gap-1.5">
          {CATEGORIES.map((category) => {
            const Icon = category.icon;
            const isActive = activeCategory === category.id;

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
      </header>

      {/* Desktop sidebar */}
      <aside className="hidden md:flex md:w-60 md:shrink-0 flex-col bg-[#12151B] border-r border-white/[0.06] px-4 py-6">
        <div className="px-3 mb-3 text-xs font-medium tracking-[0.01em] text-zinc-500">
          Kategorie
        </div>

        <nav aria-label="Kategorie" className="flex flex-col gap-1 flex-1">
          {CATEGORIES.map((category) => {
            const Icon = category.icon;
            const isActive = activeCategory === category.id;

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

        {user && (
          <div className="pt-4 mt-4 border-t border-white/[0.06] flex items-center justify-between gap-2 px-2">
            <span className="text-xs text-zinc-400 truncate" title={user.email ?? undefined}>
              {user.email ?? user.displayName ?? 'Konto'}
            </span>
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
        )}
      </aside>

      {/* Active category view */}
      <main
        aria-label={CATEGORIES.find((c) => c.id === activeCategory)?.label}
        data-category={activeCategory}
        className="flex-1 min-w-0 min-h-0 bg-[#0E1014]"
      >
        {activeCategory === 'dashboard' && <section aria-label="Dashboard" className="h-full w-full" />}
        {activeCategory === 'creator' && <CreatorLibrary />}
        {activeCategory === 'publish' && (
          <PublishView onOpenCreator={() => setActiveCategory('creator')} />
        )}
        {activeCategory === 'licence' && <LicenceView />}
      </main>
    </div>
  );
}
