/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { parseMinecraftText } from '../data/minecraftData';

interface MinecraftFormattedLineProps {
  text: string;
  defaultColor?: string;
}

export function MinecraftFormattedLine({
  text,
  defaultColor = '#FFFFFF',
}: MinecraftFormattedLineProps) {
  const segments = parseMinecraftText(text, defaultColor);
  if (segments.length === 0) {
    return <span className="inline-block h-4" aria-hidden="true" />;
  }

  return (
    <>
      {segments.map((segment, index) => (
        <span
          key={index}
          style={{ color: segment.color }}
          className={[
            segment.bold ? 'font-bold' : '',
            segment.italic ? 'italic' : '',
            segment.underline ? 'underline' : '',
            segment.strikethrough ? 'line-through' : '',
          ]
            .filter(Boolean)
            .join(' ')}
        >
          {segment.text}
        </span>
      ))}
    </>
  );
}
