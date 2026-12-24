/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { LogIn } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';

interface CloudSignInCardProps {
  title: string;
  description: string;
}

export function CloudSignInCard({ title, description }: CloudSignInCardProps) {
  const { signInWithGoogle, isSigningIn, authError } = useAuth();

  return (
    <div className="rounded-xl bg-[#13161D] border border-white/[0.08] px-6 py-10 max-w-lg space-y-5">
      <div className="space-y-1.5">
        <h2 className="text-base font-bold text-zinc-100">{title}</h2>
        <p className="text-xs text-zinc-400 leading-relaxed">{description}</p>
      </div>

      {authError && (
        <div className="rounded-lg bg-red-500/10 border border-red-500/25 px-3.5 py-2.5 text-xs text-red-300">
          {authError}
        </div>
      )}

      <button
        type="button"
        onClick={() => void signInWithGoogle()}
        disabled={isSigningIn}
        className="inline-flex items-center gap-2 min-h-[40px] px-4 py-2 rounded-lg bg-zinc-100 text-zinc-950 hover:bg-white disabled:opacity-50 text-xs font-medium whitespace-nowrap transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-400"
      >
        <LogIn className="w-4 h-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
        <span>{isSigningIn ? 'Logowanie...' : 'Zaloguj przez Google'}</span>
      </button>
    </div>
  );
}
