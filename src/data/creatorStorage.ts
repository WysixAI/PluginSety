/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { getRandomServerSymbolId, isServerSymbolId } from './serverSymbols';
import {
  createEmptySlotItem,
  type MinecraftServer,
  type ServerSetItem,
  type SlotItemData,
} from '../types/creator';

export const CREATOR_STORAGE_KEY = 'workspace_creator_mc_servers_v1';

export function sanitizeSlotData(raw: unknown): SlotItemData {
  const base = createEmptySlotItem();
  if (typeof raw !== 'object' || raw === null) return base;
  const obj = raw as Record<string, unknown>;

  return {
    material: typeof obj.material === 'string' ? obj.material : '',
    displayName: typeof obj.displayName === 'string' ? obj.displayName : '',
    amount:
      typeof obj.amount === 'number' && Number.isFinite(obj.amount)
        ? Math.max(1, Math.min(64, Math.floor(obj.amount)))
        : 1,
    customModelData: typeof obj.customModelData === 'string' ? obj.customModelData : '',
    enchantments: Array.isArray(obj.enchantments)
      ? obj.enchantments.filter(
          (e): e is SlotItemData['enchantments'][number] =>
            typeof e === 'object' &&
            e !== null &&
            typeof (e as Record<string, unknown>).id === 'string' &&
            typeof (e as Record<string, unknown>).enchantId === 'string' &&
            typeof (e as Record<string, unknown>).level === 'number',
        )
      : [],
    lore: Array.isArray(obj.lore)
      ? obj.lore.filter((line): line is string => typeof line === 'string')
      : [],
    unbreakable: Boolean(obj.unbreakable),
    hideEnchants: Boolean(obj.hideEnchants),
    hideAttributes: Boolean(obj.hideAttributes),
    hideUnbreakable: Boolean(obj.hideUnbreakable),
    customNbt: Array.isArray(obj.customNbt)
      ? obj.customNbt.filter(
          (n): n is SlotItemData['customNbt'][number] =>
            typeof n === 'object' &&
            n !== null &&
            typeof (n as Record<string, unknown>).id === 'string' &&
            typeof (n as Record<string, unknown>).key === 'string' &&
            typeof (n as Record<string, unknown>).value === 'string',
        )
      : [],
    ...(typeof obj.head === 'object' &&
    obj.head !== null &&
    ((obj.head as Record<string, unknown>).mode === 'player' ||
      (obj.head as Record<string, unknown>).mode === 'texture' ||
      (obj.head as Record<string, unknown>).mode === 'base64' ||
      (obj.head as Record<string, unknown>).mode === 'url') &&
    typeof (obj.head as Record<string, unknown>).value === 'string'
      ? {
          head: {
            mode: (obj.head as Record<string, unknown>).mode as
              | 'player'
              | 'texture'
              | 'base64'
              | 'url',
            value: (obj.head as Record<string, unknown>).value as string,
          },
        }
      : {}),
  };
}

export function loadCreatorServers(): MinecraftServer[] {
  try {
    const raw = localStorage.getItem(CREATOR_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];

    return parsed
      .filter(
        (item): item is Record<string, unknown> =>
          typeof item === 'object' &&
          item !== null &&
          typeof (item as Record<string, unknown>).id === 'string' &&
          typeof (item as Record<string, unknown>).name === 'string',
      )
      .map((item) => {
        const rawSets = Array.isArray(item.sets) ? item.sets : [];
        const sets: ServerSetItem[] = rawSets
          .filter(
            (setItem): setItem is Record<string, unknown> =>
              typeof setItem === 'object' &&
              setItem !== null &&
              typeof (setItem as Record<string, unknown>).id === 'string' &&
              typeof (setItem as Record<string, unknown>).name === 'string',
          )
          .map((setItem) => {
            const slots: Record<number, SlotItemData> = {};
            if (typeof setItem.slots === 'object' && setItem.slots !== null) {
              for (const [key, value] of Object.entries(
                setItem.slots as Record<string, unknown>,
              )) {
                const idx = Number.parseInt(key, 10);
                if (!Number.isNaN(idx) && idx >= 0 && idx < 27) {
                  slots[idx] = sanitizeSlotData(value);
                }
              }
            }

            return {
              id: setItem.id as string,
              name: setItem.name as string,
              symbolId: isServerSymbolId(setItem.symbolId) ? setItem.symbolId : 'layers',
              createdAt:
                typeof setItem.createdAt === 'number' ? setItem.createdAt : Date.now(),
              slots,
            };
          });

        return {
          id: item.id as string,
          name: item.name as string,
          symbolId: isServerSymbolId(item.symbolId)
            ? item.symbolId
            : getRandomServerSymbolId(),
          createdAt: typeof item.createdAt === 'number' ? item.createdAt : Date.now(),
          sets,
        };
      });
  } catch {
    return [];
  }
}

export function saveCreatorServers(servers: MinecraftServer[]): void {
  try {
    localStorage.setItem(CREATOR_STORAGE_KEY, JSON.stringify(servers));
  } catch {
    // Ignore storage quota errors
  }
}

export function countPopulatedSlots(slots: Record<number, SlotItemData>): number {
  return Object.values(slots).filter((item) =>
    Boolean(
      item.material.trim() ||
        item.displayName.trim() ||
        item.customModelData.trim() ||
        item.enchantments.length > 0 ||
        item.lore.length > 0 ||
        item.customNbt.length > 0 ||
        item.head?.value?.trim() ||
        item.unbreakable,
    ),
  ).length;
}
