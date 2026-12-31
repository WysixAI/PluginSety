/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { UserRole } from '../lib/roles';

interface RankTextProps {
  role: UserRole;
  isOwner?: boolean;
  prefix?: string;
  size?: 'xs' | 'sm' | 'md';
  className?: string;
}

const SIZE_CLASS: Record<NonNullable<RankTextProps['size']>, string> = {
  xs: 'text-[10.5px]',
  sm: 'text-[12px]',
  md: 'text-[13.5px]',
};

const ROLE_CLASS: Record<UserRole, string> = {
  User: 'wyx-rank-user',
  Plus: 'wyx-rank-plus',
  Pro: 'wyx-rank-pro',
  Ultra: 'wyx-rank-ultra',
};

export function RankText({ role, isOwner = false, prefix, size = 'xs', className = '' }: RankTextProps) {
  const label = isOwner ? 'Owner' : role;
  const toneClass = isOwner ? 'wyx-rank-owner' : ROLE_CLASS[role];

  return (
    <span className={`inline-flex items-baseline gap-1.5 select-none ${className}`}>
      {prefix && <span className="text-[11px] font-medium text-zinc-500">{prefix}</span>}
      <span className={`wyx-rank-text ${toneClass} ${SIZE_CLASS[size]}`}>{label}</span>
    </span>
  );
}
