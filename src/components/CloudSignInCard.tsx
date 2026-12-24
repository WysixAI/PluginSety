/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { Check, Copy, ExternalLink, LogIn } from 'lucide-react';
import { useState } from 'react';
import firebaseConfig from '../../firebase-applet-config.json';
import { useAuth } from '../contexts/AuthContext';

interface CloudSignInCardProps {
  title: string;
  description: string;
}

export function CloudSignInCard({ title, description }: CloudSignInCardProps) {
  const { signInWithGoogle, isSigningIn, authError, authErrorCode } = useAuth();
  const [copied, setCopied] = useState(false);

  const currentHost = typeof window !== 'undefined' ? window.location.hostname : '';
  const firebaseAuthSettingsUrl = `https://console.firebase.google.com/project/${firebaseConfig.projectId}/authentication/settings`;

  const handleCopyHost = async () => {
    if (!currentHost || !navigator.clipboard) return;
    await navigator.clipboard.writeText(currentHost);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="rounded-xl bg-[#13161D] border border-white/[0.08] px-6 py-10 max-w-lg space-y-5">
      <div className="space-y-1.5">
        <h2 className="text-base font-bold text-zinc-100">{title}</h2>
        <p className="text-xs text-zinc-400 leading-relaxed">{description}</p>
      </div>

      {authError && (
        <div className="rounded-lg bg-red-500/10 border border-red-500/25 px-3.5 py-3 space-y-2.5 text-xs text-red-300">
          <p>{authError}</p>
          {authErrorCode === 'auth/unauthorized-domain' && currentHost && (
            <div className="flex flex-wrap items-center gap-2 pt-0.5">
              <button
                type="button"
                onClick={() => void handleCopyHost()}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded bg-red-500/15 hover:bg-red-500/25 border border-red-500/30 text-[11px] font-mono text-red-100 transition-colors cursor-pointer"
              >
                {copied ? (
                  <Check className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                ) : (
                  <Copy className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                )}
                <span>{copied ? 'Skopiowano' : currentHost}</span>
              </button>
              <a
                href={firebaseAuthSettingsUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded bg-white/5 hover:bg-white/10 border border-white/10 text-[11px] text-zinc-200 transition-colors"
              >
                <span>Firebase Auth ({firebaseConfig.projectId})</span>
                <ExternalLink className="w-3 h-3 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              </a>
            </div>
          )}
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
