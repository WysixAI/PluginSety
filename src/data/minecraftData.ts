/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  Apple,
  Axe,
  BookOpen,
  Box,
  Compass,
  Crosshair,
  Diamond,
  Feather,
  Flame,
  FlaskConical,
  Gem,
  Hammer,
  Package,
  Pickaxe,
  Scroll,
  Shield,
  Sparkle,
  Star,
  Sword,
  Swords,
  Zap,
  type LucideIcon,
} from 'lucide-react';

export interface MinecraftMaterialOption {
  id: string;
  label: string;
  category: 'weapon' | 'armor' | 'tool' | 'misc';
  texture: string;
}

export const MINECRAFT_MATERIALS: MinecraftMaterialOption[] = [
  {
    id: 'NETHERITE_SWORD',
    label: 'Netherite Sword',
    category: 'weapon',
    texture: '/assets/aistudio/netherite_sword_78e0508b.png',
  },
  {
    id: 'NETHERITE_PICKAXE',
    label: 'Netherite Pickaxe',
    category: 'tool',
    texture: '/assets/aistudio/netherite_pickaxe_41c9ad71.png',
  },
  {
    id: 'NETHERITE_SHOVEL',
    label: 'Netherite Shovel',
    category: 'tool',
    texture: '/assets/aistudio/netherite_shovel_53bdac62.png',
  },
  {
    id: 'NETHERITE_HELMET',
    label: 'Netherite Helmet',
    category: 'armor',
    texture: '/assets/aistudio/netherite_helmet_79117a06.png',
  },
  {
    id: 'NETHERITE_CHESTPLATE',
    label: 'Netherite Chestplate',
    category: 'armor',
    texture: '/assets/aistudio/netherite_chestplate_2a8be1d0.png',
  },
  {
    id: 'NETHERITE_LEGGINGS',
    label: 'Netherite Leggings',
    category: 'armor',
    texture: '/assets/aistudio/netherite_leggings_1f34156d.png',
  },
  {
    id: 'NETHERITE_BOOTS',
    label: 'Netherite Boots',
    category: 'armor',
    texture: '/assets/aistudio/netherite_boots_165f3580.png',
  },
  {
    id: 'DIAMOND_SWORD',
    label: 'Diamond Sword',
    category: 'weapon',
    texture: '/assets/aistudio/diamond_sword_5634a8cb.png',
  },
  {
    id: 'DIAMOND_PICKAXE',
    label: 'Diamond Pickaxe',
    category: 'tool',
    texture: '/assets/aistudio/diamond_pickaxe_7672c209.png',
  },
  {
    id: 'DIAMOND_SHOVEL',
    label: 'Diamond Shovel',
    category: 'tool',
    texture: '/assets/aistudio/diamond_shovel_810c7986.png',
  },
  {
    id: 'DIAMOND_HELMET',
    label: 'Diamond Helmet',
    category: 'armor',
    texture: '/assets/aistudio/diamond_helmet_d95286bd.png',
  },
  {
    id: 'DIAMOND_CHESTPLATE',
    label: 'Diamond Chestplate',
    category: 'armor',
    texture: '/assets/aistudio/diamond_chestplate_930e7f13.png',
  },
  {
    id: 'DIAMOND_LEGGINGS',
    label: 'Diamond Leggings',
    category: 'armor',
    texture: '/assets/aistudio/diamond_leggings_f9c9bbe6.png',
  },
  {
    id: 'DIAMOND_BOOTS',
    label: 'Diamond Boots',
    category: 'armor',
    texture: '/assets/aistudio/diamond_boots_8714f58c.png',
  },
  {
    id: 'BOW',
    label: 'Bow',
    category: 'weapon',
    texture: '/assets/aistudio/bow_6f62b5a5.png',
  },
  {
    id: 'CROSSBOW',
    label: 'Crossbow',
    category: 'weapon',
    texture: '/assets/aistudio/crossbow_pulling_0_3b445624.png',
  },
  {
    id: 'ARROW',
    label: 'Arrow',
    category: 'weapon',
    texture: '/assets/aistudio/arrow_9dfc345c.png',
  },
  {
    id: 'ELYTRA',
    label: 'Elytra',
    category: 'armor',
    texture: '/assets/aistudio/elytra_53e5a899.png',
  },
  {
    id: 'SHEARS',
    label: 'Shears',
    category: 'tool',
    texture: '/assets/aistudio/shears_63be8d88.png',
  },
  {
    id: 'TOTEM_OF_UNDYING',
    label: 'Totem of Undying',
    category: 'misc',
    texture: '/assets/aistudio/totem_of_undying__1__2ee3ccdd.png',
  },
  {
    id: 'PLAYER_HEAD',
    label: 'Player Head (Główka)',
    category: 'misc',
    texture: 'https://mc-heads.net/avatar/MHF_Steve/64',
  },
];

export interface MinecraftEnchantOption {
  id: string;
  label: string;
  defaultMaxLevel: number;
}

export const MINECRAFT_ENCHANTMENTS: MinecraftEnchantOption[] = [
  { id: 'sharpness', label: 'Sharpness', defaultMaxLevel: 5 },
  { id: 'smite', label: 'Smite', defaultMaxLevel: 5 },
  { id: 'bane_of_arthropods', label: 'Bane of Arthropods', defaultMaxLevel: 5 },
  { id: 'knockback', label: 'Knockback', defaultMaxLevel: 2 },
  { id: 'fire_aspect', label: 'Fire Aspect', defaultMaxLevel: 2 },
  { id: 'looting', label: 'Looting', defaultMaxLevel: 3 },
  { id: 'sweeping_edge', label: 'Sweeping Edge', defaultMaxLevel: 3 },
  { id: 'protection', label: 'Protection', defaultMaxLevel: 4 },
  { id: 'fire_protection', label: 'Fire Protection', defaultMaxLevel: 4 },
  { id: 'blast_protection', label: 'Blast Protection', defaultMaxLevel: 4 },
  { id: 'projectile_protection', label: 'Projectile Protection', defaultMaxLevel: 4 },
  { id: 'thorns', label: 'Thorns', defaultMaxLevel: 3 },
  { id: 'feather_falling', label: 'Feather Falling', defaultMaxLevel: 4 },
  { id: 'depth_strider', label: 'Depth Strider', defaultMaxLevel: 3 },
  { id: 'frost_walker', label: 'Frost Walker', defaultMaxLevel: 2 },
  { id: 'soul_speed', label: 'Soul Speed', defaultMaxLevel: 3 },
  { id: 'swift_sneak', label: 'Swift Sneak', defaultMaxLevel: 3 },
  { id: 'respiration', label: 'Respiration', defaultMaxLevel: 3 },
  { id: 'aqua_affinity', label: 'Aqua Affinity', defaultMaxLevel: 1 },
  { id: 'unbreaking', label: 'Unbreaking', defaultMaxLevel: 3 },
  { id: 'mending', label: 'Mending', defaultMaxLevel: 1 },
  { id: 'efficiency', label: 'Efficiency', defaultMaxLevel: 5 },
  { id: 'fortune', label: 'Fortune', defaultMaxLevel: 3 },
  { id: 'silk_touch', label: 'Silk Touch', defaultMaxLevel: 1 },
  { id: 'power', label: 'Power', defaultMaxLevel: 5 },
  { id: 'punch', label: 'Punch', defaultMaxLevel: 2 },
  { id: 'flame', label: 'Flame', defaultMaxLevel: 1 },
  { id: 'infinity', label: 'Infinity', defaultMaxLevel: 1 },
  { id: 'quick_charge', label: 'Quick Charge', defaultMaxLevel: 3 },
  { id: 'multishot', label: 'Multishot', defaultMaxLevel: 1 },
  { id: 'piercing', label: 'Piercing', defaultMaxLevel: 4 },
  { id: 'loyalty', label: 'Loyalty', defaultMaxLevel: 3 },
  { id: 'riptide', label: 'Riptide', defaultMaxLevel: 3 },
  { id: 'channeling', label: 'Channeling', defaultMaxLevel: 1 },
  { id: 'impaling', label: 'Impaling', defaultMaxLevel: 5 },
  { id: 'density', label: 'Density', defaultMaxLevel: 5 },
  { id: 'breach', label: 'Breach', defaultMaxLevel: 4 },
  { id: 'wind_burst', label: 'Wind Burst', defaultMaxLevel: 3 },
  { id: 'vanishing_curse', label: 'Curse of Vanishing', defaultMaxLevel: 1 },
  { id: 'binding_curse', label: 'Curse of Binding', defaultMaxLevel: 1 },
];

export interface MinecraftColorSwatch {
  code: string;
  label: string;
  hex: string;
}

export const MINECRAFT_COLOR_SWATCHES: MinecraftColorSwatch[] = [
  { code: '&0', label: 'Czarny', hex: '#1F2329' },
  { code: '&1', label: 'Ciemnoniebieski', hex: '#2643B8' },
  { code: '&2', label: 'Ciemnozielony', hex: '#208A3C' },
  { code: '&3', label: 'Ciemny cyjan', hex: '#0E8A9E' },
  { code: '&4', label: 'Ciemnoczerwony', hex: '#B82525' },
  { code: '&5', label: 'Fioletowy', hex: '#9430B0' },
  { code: '&6', label: 'Złoty', hex: '#F59F00' },
  { code: '&7', label: 'Szary', hex: '#ADB5BD' },
  { code: '&8', label: 'Ciemnoszary', hex: '#636B74' },
  { code: '&9', label: 'Niebieski', hex: '#5C7CFA' },
  { code: '&a', label: 'Zielony', hex: '#51CF66' },
  { code: '&b', label: 'Błękitny', hex: '#3BC9DB' },
  { code: '&c', label: 'Czerwony', hex: '#FF6B6B' },
  { code: '&d', label: 'Różowy', hex: '#F06595' },
  { code: '&e', label: 'Żółty', hex: '#FFD43B' },
  { code: '&f', label: 'Biały', hex: '#FFFFFF' },
];

export const MINECRAFT_FORMAT_CODES = [
  { code: '&l', label: 'Bold', short: 'B' },
  { code: '&o', label: 'Kursywa', short: 'I' },
  { code: '&n', label: 'Podkreślenie', short: 'U' },
  { code: '&m', label: 'Przekreślenie', short: 'S' },
  { code: '&r', label: 'Reset', short: 'R' },
] as const;

const LEGACY_HEX_MAP: Record<string, string> = Object.fromEntries(
  MINECRAFT_COLOR_SWATCHES.map((swatch) => [swatch.code.slice(1).toLowerCase(), swatch.hex]),
);

export function formatRomanLevel(level: number): string {
  const romans: Record<number, string> = {
    1: 'I',
    2: 'II',
    3: 'III',
    4: 'IV',
    5: 'V',
    6: 'VI',
    7: 'VII',
    8: 'VIII',
    9: 'IX',
    10: 'X',
  };
  return romans[level] ?? String(level);
}

export function getEnchantLabel(enchantId: string): string {
  const found = MINECRAFT_ENCHANTMENTS.find((e) => e.id === enchantId);
  if (found) return found.label;
  return enchantId
    .split('_')
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

export function getMaterialOption(materialId: string): MinecraftMaterialOption | null {
  const normalized = materialId.trim().toUpperCase();
  if (!normalized) return null;
  return MINECRAFT_MATERIALS.find((m) => m.id === normalized) ?? null;
}

export function getMaterialTexture(materialId: string): string | null {
  return getMaterialOption(materialId)?.texture ?? null;
}

export function formatMaterialLabel(materialId: string): string {
  const normalized = materialId.trim().toUpperCase();
  const found = MINECRAFT_MATERIALS.find((m) => m.id === normalized);
  if (found) return found.label;
  return normalized
    .split('_')
    .filter(Boolean)
    .map((part) => part.charAt(0) + part.slice(1).toLowerCase())
    .join(' ');
}

export function getMaterialIcon(materialId: string): LucideIcon {
  const id = materialId.trim().toUpperCase();
  if (id.includes('SWORD')) return Sword;
  if (id.includes('AXE')) return Axe;
  if (id.includes('PICKAXE')) return Pickaxe;
  if (id.includes('MACE') || id.includes('HAMMER')) return Hammer;
  if (id.includes('BOW') || id.includes('ARROW') || id.includes('TRIDENT')) return Crosshair;
  if (
    id.includes('HELMET') ||
    id.includes('CHESTPLATE') ||
    id.includes('LEGGINGS') ||
    id.includes('BOOTS') ||
    id.includes('SHIELD')
  ) {
    return Shield;
  }
  if (id.includes('ELYTRA')) return Feather;
  if (id.includes('APPLE') || id.includes('CARROT') || id.includes('BEEF') || id.includes('FRUIT')) {
    return Apple;
  }
  if (id.includes('POTION') || id.includes('EXPERIENCE')) return FlaskConical;
  if (id.includes('CRYSTAL') || id.includes('DIAMOND') || id.includes('EMERALD')) return Diamond;
  if (id.includes('PEARL')) return Gem;
  if (id.includes('STAR') || id.includes('TOTEM')) return Star;
  if (id.includes('BOOK')) return BookOpen;
  if (id.includes('PAPER')) return Scroll;
  if (id.includes('COMPASS')) return Compass;
  if (id.includes('FIRE') || id.includes('LAVA') || id.includes('ANCHOR')) return Flame;
  if (id.includes('ROCKET')) return Zap;
  if (id.includes('CHEST')) return Package;
  if (id.includes('OBSIDIAN') || id.includes('GLOWSTONE') || id.includes('COBWEB')) return Box;
  if (id.includes('ENCHANT')) return Sparkle;
  return Swords;
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const r = Number.parseInt(clean.slice(0, 2), 16);
  const g = Number.parseInt(clean.slice(2, 4), 16);
  const b = Number.parseInt(clean.slice(4, 6), 16);
  return [
    Number.isNaN(r) ? 255 : r,
    Number.isNaN(g) ? 255 : g,
    Number.isNaN(b) ? 255 : b,
  ];
}

function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  return (
    '#' +
    [clamp(r), clamp(g), clamp(b)]
      .map((channel) => channel.toString(16).padStart(2, '0'))
      .join('')
      .toUpperCase()
  );
}

export function sampleMultiStopGradient(stops: string[], ratio: number): string {
  if (stops.length === 0) return '#FFFFFF';
  if (stops.length === 1) return stops[0].toUpperCase();

  const clamped = Math.max(0, Math.min(1, ratio));
  const scaled = clamped * (stops.length - 1);
  const index = Math.min(Math.floor(scaled), stops.length - 2);
  const localT = scaled - index;

  const [r1, g1, b1] = hexToRgb(stops[index]);
  const [r2, g2, b2] = hexToRgb(stops[index + 1]);

  return rgbToHex(r1 + (r2 - r1) * localT, g1 + (g2 - g1) * localT, b1 + (b2 - b1) * localT);
}

export function generateMinecraftGradientCode(
  text: string,
  stops: string[],
  format: 'minimessage' | 'legacy',
  bold: boolean,
): string {
  const cleanStops = stops.map((s) => (s.startsWith('#') ? s.toUpperCase() : `#${s.toUpperCase()}`));
  if (!text) return '';

  if (format === 'minimessage') {
    const wrapped = `<gradient:${cleanStops.join(':')}>${text}</gradient>`;
    return bold ? `<b>${wrapped}</b>` : wrapped;
  }

  const chars = Array.from(text);
  const nonSpaceCount = chars.filter((c) => c !== ' ').length;
  let visibleIndex = 0;

  return chars
    .map((ch) => {
      if (ch === ' ') return ' ';
      const ratio = nonSpaceCount <= 1 ? 0 : visibleIndex / (nonSpaceCount - 1);
      visibleIndex += 1;
      const hex = sampleMultiStopGradient(cleanStops, ratio);
      return `&${hex}${bold ? '&l' : ''}${ch}`;
    })
    .join('');
}

export interface FormattedSegment {
  text: string;
  color: string;
  bold: boolean;
  italic: boolean;
  underline: boolean;
  strikethrough: boolean;
}

export function parseMinecraftText(input: string, defaultColor = '#FFFFFF'): FormattedSegment[] {
  if (!input) return [];

  const segments: FormattedSegment[] = [];
  let currentColor = defaultColor;
  let bold = false;
  let italic = false;
  let underline = false;
  let strikethrough = false;
  let buffer = '';

  const flush = () => {
    if (!buffer) return;
    segments.push({
      text: buffer,
      color: currentColor,
      bold,
      italic,
      underline,
      strikethrough,
    });
    buffer = '';
  };

  let i = 0;
  while (i < input.length) {
    // MiniMessage <gradient:#RRGGBB:#RRGGBB...>...</gradient>
    if (input[i] === '<') {
      const rest = input.slice(i);

      const gradientMatch = rest.match(
        /^<gradient:((?:#[0-9a-fA-F]{6})(?::#[0-9a-fA-F]{6})+)>/i,
      );
      if (gradientMatch) {
        const openLen = gradientMatch[0].length;
        const closeIdx = rest.toLowerCase().indexOf('</gradient>', openLen);
        const rawInner =
          closeIdx >= 0 ? rest.slice(openLen, closeIdx) : rest.slice(openLen);
        const stops = gradientMatch[1].split(':');

        flush();

        // Parse inner text so nested bold/italic flags inside gradient still work
        const innerPlain = stripMinecraftCodes(rawInner);
        const innerHasBold = bold || /(&l|§l|<b>|<bold>)/i.test(rawInner);
        const innerHasItalic = italic || /(&o|§o|<i>|<italic>)/i.test(rawInner);
        const chars = Array.from(innerPlain);
        const visibleCount = chars.filter((c) => c !== ' ').length;
        let visibleIdx = 0;

        for (const ch of chars) {
          if (ch === ' ') {
            segments.push({
              text: ' ',
              color: currentColor,
              bold: innerHasBold,
              italic: innerHasItalic,
              underline,
              strikethrough,
            });
          } else {
            const ratio = visibleCount <= 1 ? 0 : visibleIdx / (visibleCount - 1);
            visibleIdx += 1;
            segments.push({
              text: ch,
              color: sampleMultiStopGradient(stops, ratio),
              bold: innerHasBold,
              italic: innerHasItalic,
              underline,
              strikethrough,
            });
          }
        }

        i += closeIdx >= 0 ? closeIdx + '</gradient>'.length : rest.length;
        continue;
      }

      // MiniMessage <#RRGGBB>
      const hexTagMatch = rest.match(/^<(#[0-9a-fA-F]{6})>/);
      if (hexTagMatch) {
        flush();
        currentColor = hexTagMatch[1].toUpperCase();
        i += hexTagMatch[0].length;
        continue;
      }

      // MiniMessage formatting tags <b>, </b>, <i>, </i>, <u>, </u>, <st>, </st>, <reset>
      const tagMatch = rest.match(/^<(\/?(?:b|bold|i|italic|u|underlined|st|strikethrough|reset|r))>/i);
      if (tagMatch) {
        const tag = tagMatch[1].toLowerCase();
        flush();
        if (tag === 'b' || tag === 'bold') bold = true;
        else if (tag === '/b' || tag === '/bold') bold = false;
        else if (tag === 'i' || tag === 'italic') italic = true;
        else if (tag === '/i' || tag === '/italic') italic = false;
        else if (tag === 'u' || tag === 'underlined') underline = true;
        else if (tag === '/u' || tag === '/underlined') underline = false;
        else if (tag === 'st' || tag === 'strikethrough') strikethrough = true;
        else if (tag === '/st' || tag === '/strikethrough') strikethrough = false;
        else if (tag === 'reset' || tag === 'r') {
          currentColor = defaultColor;
          bold = false;
          italic = false;
          underline = false;
          strikethrough = false;
        }
        i += tagMatch[0].length;
        continue;
      }
    }

    const ch = input[i];
    if ((ch === '&' || ch === '§') && i + 1 < input.length) {
      // Legacy HEX &#RRGGBB
      if (input[i + 1] === '#' && i + 7 < input.length) {
        const hex = input.slice(i + 2, i + 8);
        if (/^[0-9a-fA-F]{6}$/.test(hex)) {
          flush();
          currentColor = `#${hex.toUpperCase()}`;
          bold = false;
          italic = false;
          underline = false;
          strikethrough = false;
          i += 8;
          continue;
        }
      }

      const code = input[i + 1].toLowerCase();
      if (code in LEGACY_HEX_MAP) {
        flush();
        currentColor = LEGACY_HEX_MAP[code];
        bold = false;
        italic = false;
        underline = false;
        strikethrough = false;
        i += 2;
        continue;
      }
      if (code === 'l') {
        flush();
        bold = true;
        i += 2;
        continue;
      }
      if (code === 'o') {
        flush();
        italic = true;
        i += 2;
        continue;
      }
      if (code === 'n') {
        flush();
        underline = true;
        i += 2;
        continue;
      }
      if (code === 'm') {
        flush();
        strikethrough = true;
        i += 2;
        continue;
      }
      if (code === 'r') {
        flush();
        currentColor = defaultColor;
        bold = false;
        italic = false;
        underline = false;
        strikethrough = false;
        i += 2;
        continue;
      }
    }

    buffer += ch;
    i += 1;
  }

  flush();
  return segments;
}

export function stripMinecraftCodes(input: string): string {
  return input
    .replace(/<gradient:[^>]+>/gi, '')
    .replace(/<\/gradient>/gi, '')
    .replace(/<#[0-9a-fA-F]{6}>/g, '')
    .replace(/<\/?(?:b|bold|i|italic|u|underlined|st|strikethrough|reset|r)>/gi, '')
    .replace(/[&§]#[0-9a-fA-F]{6}/g, '')
    .replace(/[&§][0-9a-fk-orA-FK-OR]/g, '');
}
