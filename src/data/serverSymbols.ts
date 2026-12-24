/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  Anchor,
  Apple,
  Axe,
  Bell,
  Bird,
  Bomb,
  BookOpen,
  Castle,
  Cat,
  Cherry,
  Cloud,
  Compass,
  Crown,
  Diamond,
  Dog,
  Feather,
  Fish,
  Flag,
  Flame,
  Flower2,
  Gem,
  Ghost,
  Globe,
  Hammer,
  Heart,
  Home,
  Key,
  Landmark,
  Layers,
  Leaf,
  Lock,
  Map,
  Medal,
  Moon,
  Mountain,
  Pickaxe,
  Rocket,
  Scroll,
  Shield,
  Ship,
  Skull,
  Snowflake,
  Star,
  Sun,
  Swords,
  Target,
  Tent,
  Trees,
  Trophy,
  Wand2,
  Zap,
  type LucideIcon,
} from 'lucide-react';

export const SERVER_SYMBOLS = {
  star: Star,
  moon: Moon,
  home: Home,
  crown: Crown,
  swords: Swords,
  shield: Shield,
  flame: Flame,
  compass: Compass,
  gem: Gem,
  castle: Castle,
  sun: Sun,
  cloud: Cloud,
  anchor: Anchor,
  mountain: Mountain,
  trees: Trees,
  axe: Axe,
  pickaxe: Pickaxe,
  hammer: Hammer,
  key: Key,
  lock: Lock,
  heart: Heart,
  zap: Zap,
  snowflake: Snowflake,
  feather: Feather,
  skull: Skull,
  ghost: Ghost,
  fish: Fish,
  bird: Bird,
  cat: Cat,
  dog: Dog,
  leaf: Leaf,
  flower: Flower2,
  apple: Apple,
  cherry: Cherry,
  bomb: Bomb,
  target: Target,
  trophy: Trophy,
  medal: Medal,
  flag: Flag,
  map: Map,
  globe: Globe,
  rocket: Rocket,
  ship: Ship,
  tent: Tent,
  landmark: Landmark,
  book: BookOpen,
  scroll: Scroll,
  wand: Wand2,
  diamond: Diamond,
  bell: Bell,
  layers: Layers,
} as const satisfies Record<string, LucideIcon>;

export type ServerSymbolId = keyof typeof SERVER_SYMBOLS;

export const SERVER_SYMBOL_LIST: Array<{ id: ServerSymbolId; Icon: LucideIcon }> = (
  Object.keys(SERVER_SYMBOLS) as ServerSymbolId[]
).map((id) => ({
  id,
  Icon: SERVER_SYMBOLS[id],
}));

const RANDOM_SERVER_POOL = (Object.keys(SERVER_SYMBOLS) as ServerSymbolId[]).filter(
  (id) => id !== 'layers',
);

export function getRandomServerSymbolId(excludeId?: ServerSymbolId): ServerSymbolId {
  const pool =
    excludeId && RANDOM_SERVER_POOL.length > 1
      ? RANDOM_SERVER_POOL.filter((id) => id !== excludeId)
      : RANDOM_SERVER_POOL;
  const randomIndex = Math.floor(Math.random() * pool.length);
  return pool[randomIndex];
}

export function isServerSymbolId(value: unknown): value is ServerSymbolId {
  return typeof value === 'string' && value in SERVER_SYMBOLS;
}

export function getServerSymbolIcon(symbolId: ServerSymbolId): LucideIcon {
  return SERVER_SYMBOLS[symbolId] ?? Star;
}
