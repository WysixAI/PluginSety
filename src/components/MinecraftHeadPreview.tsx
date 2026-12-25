/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useState } from 'react';
import { User } from 'lucide-react';
import { resolveHeadPreview } from '../lib/skullTexture';
import type { SlotHeadData } from '../types/creator';

interface MinecraftHeadPreviewProps {
  head?: SlotHeadData;
  alt?: string;
  className?: string;
}

export function MinecraftHeadPreview({
  head,
  alt = 'Główka gracza',
  className = 'w-6 h-6',
}: MinecraftHeadPreviewProps) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const resolved = resolveHeadPreview(head);
  const activeUrl = resolved?.url ?? null;

  useEffect(() => {
    setFailedUrl(null);
  }, [activeUrl]);

  if (!resolved || failedUrl === resolved.url) {
    return (
      <div
        className={`${className} rounded-[3px] bg-white/[0.06] border border-white/[0.12] flex items-center justify-center shrink-0`}
        aria-label={alt}
      >
        <User className="w-3/5 h-3/5 text-zinc-400" strokeWidth={1.75} aria-hidden="true" />
      </div>
    );
  }

  if (resolved.kind === 'skin') {
    // Crop exact 8x8 Minecraft face (x=8..16, y=8..16) and hat overlay (x=40..48, y=8..16)
    // Works for both 64x64 modern and 64x32 legacy skins without CORS canvas taint.
    return (
      <div
        role="img"
        aria-label={alt}
        className={`${className} relative overflow-hidden rounded-[2px] bg-[#0E1014] shrink-0 select-none pointer-events-none`}
      >
        <img
          src={resolved.url}
          alt=""
          draggable={false}
          referrerPolicy="no-referrer"
          onError={() => setFailedUrl(resolved.url)}
          className="absolute max-w-none h-auto w-[800%] -left-[100%] -top-[100%] pixelated"
        />
        <img
          src={resolved.url}
          alt=""
          draggable={false}
          referrerPolicy="no-referrer"
          className="absolute max-w-none h-auto w-[800%] -left-[500%] -top-[100%] pixelated"
        />
      </div>
    );
  }

  return (
    <img
      src={resolved.url}
      alt={alt}
      draggable={false}
      referrerPolicy="no-referrer"
      onError={() => setFailedUrl(resolved.url)}
      className={`${className} object-cover rounded-[2px] pixelated shrink-0 select-none pointer-events-none`}
    />
  );
}
