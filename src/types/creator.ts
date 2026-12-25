/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { ServerSymbolId } from '../data/serverSymbols';

export interface ItemEnchantment {
  id: string;
  enchantId: string;
  level: number;
}

export interface CustomNbtEntry {
  id: string;
  key: string;
  value: string;
}

export interface SlotHeadData {
  mode: 'player' | 'texture' | 'base64' | 'url';
  value: string;
  textureValue?: string;
  textureUrl?: string;
  owner?: string;
}

export interface SlotItemData {
  material: string;
  displayName: string;
  amount: number;
  customModelData: string;
  enchantments: ItemEnchantment[];
  lore: string[];
  unbreakable: boolean;
  hideEnchants: boolean;
  hideAttributes: boolean;
  hideUnbreakable: boolean;
  customNbt: CustomNbtEntry[];
  head?: SlotHeadData;
}

export interface ServerSetItem {
  id: string;
  name: string;
  symbolId?: ServerSymbolId;
  createdAt: number;
  slots: Record<number, SlotItemData>;
}

export interface MinecraftServer {
  id: string;
  name: string;
  symbolId: ServerSymbolId;
  createdAt: number;
  sets: ServerSetItem[];
}

export function createEmptySlotItem(): SlotItemData {
  return {
    material: '',
    displayName: '',
    amount: 1,
    customModelData: '',
    enchantments: [],
    lore: [],
    unbreakable: false,
    hideEnchants: false,
    hideAttributes: false,
    hideUnbreakable: false,
    customNbt: [],
  };
}
