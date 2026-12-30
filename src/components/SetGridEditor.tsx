/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowLeft } from 'lucide-react';
import {
  formatMaterialLabel,
  getMaterialIcon,
  getMaterialTexture,
  stripMinecraftCodes,
} from '../data/minecraftData';
import { getServerSymbolIcon } from '../data/serverSymbols';
import type { MinecraftServer, ServerSetItem, SlotItemData } from '../types/creator';
import { ItemCreatorPanel } from './ItemCreatorPanel';
import { MinecraftFormattedLine } from './MinecraftFormattedLine';
import { MinecraftHeadPreview } from './MinecraftHeadPreview';

interface SetGridEditorProps {
  server: MinecraftServer;
  setItem: ServerSetItem;
  onBackToServers: () => void;
  onBackToSets: () => void;
  onUpdateSlot: (slotIndex: number, item: SlotItemData | null) => void;
}

const TOTAL_SLOTS = 27; // 3 rows x 9 columns

function isSlotPopulated(item: SlotItemData | undefined): item is SlotItemData {
  if (!item) return false;
  return Boolean(
    item.material.trim() ||
      item.displayName.trim() ||
      item.customModelData.trim() ||
      item.enchantments.length > 0 ||
      item.lore.length > 0 ||
      item.customNbt.length > 0 ||
      Boolean(item.head?.value.trim()) ||
      item.unbreakable,
  );
}

export function SetGridEditor({
  server,
  setItem,
  onBackToServers,
  onBackToSets,
  onUpdateSlot,
}: SetGridEditorProps) {
  const [selectedSlot, setSelectedSlot] = useState<number | null>(null);
  const ServerIcon = getServerSymbolIcon(server.symbolId);
  const SetIcon = getServerSymbolIcon(setItem.symbolId ?? 'layers');

  const filledCount = Object.values(setItem.slots).filter(isSlotPopulated).length;

  return (
    <div className="w-full">
      {/* Breadcrumb navigation */}
      <nav
        aria-label="Ścieżka nawigacji"
        className="flex items-center gap-1.5 sm:gap-2 text-xs sm:text-sm text-zinc-400 mb-5 sm:mb-6 min-w-0 whitespace-nowrap overflow-hidden"
      >
        <button
          type="button"
          onClick={onBackToServers}
          className="inline-flex items-center gap-1.5 h-9 px-2 sm:px-2.5 -ml-2 sm:-ml-2.5 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.05] whitespace-nowrap shrink-0 transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-400"
        >
          <ArrowLeft className="w-4 h-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
          <span className="hidden sm:inline">Biblioteka serwerów</span>
          <span className="sm:hidden">Serwery</span>
        </button>

        <span aria-hidden="true" className="text-zinc-600 shrink-0 select-none">
          /
        </span>

        <button
          type="button"
          onClick={onBackToSets}
          className="inline-flex items-center gap-1.5 sm:gap-2 h-9 px-2 sm:px-2.5 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.05] min-w-0 max-w-[140px] sm:max-w-[240px] transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-400"
        >
          <ServerIcon className="w-4 h-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
          <span className="truncate">{server.name}</span>
        </button>

        <span aria-hidden="true" className="text-zinc-600 shrink-0 select-none">
          /
        </span>

        <span className="inline-flex items-center gap-1.5 sm:gap-2 h-9 px-2 sm:px-2.5 font-bold text-zinc-100 min-w-0 max-w-[160px] sm:max-w-[260px]">
          <SetIcon className="w-4 h-4 text-zinc-300 shrink-0" strokeWidth={1.75} aria-hidden="true" />
          <span className="truncate">{setItem.name}</span>
        </span>
      </nav>

      {/* Main split: Left Item Creator (when slot selected) + Right Chest GUI */}
      <div className="flex flex-col xl:flex-row items-start gap-5 lg:gap-6 w-full">
        <AnimatePresence mode="wait">
          {selectedSlot !== null && (
            <motion.div
              key="item-creator-panel-wrap"
              initial={{ opacity: 0, x: -12 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -10 }}
              transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
              className="w-full xl:w-auto xl:shrink-0"
            >
              <ItemCreatorPanel
                slotNumber={selectedSlot + 1}
                item={setItem.slots[selectedSlot]}
                onChange={(nextItem) => onUpdateSlot(selectedSlot, nextItem)}
                onClear={() => onUpdateSlot(selectedSlot, null)}
                onClose={() => setSelectedSlot(null)}
              />
            </motion.div>
          )}
        </AnimatePresence>

        {/* Responsive Chest GUI: 3 cols on phone, 3x9 stretched across tablet & desktop */}
        <div className="flex-1 w-full min-w-0">
          <div className="flex items-baseline justify-between gap-4 mb-4">
            <div className="flex items-baseline gap-3 min-w-0">
              <h1 className="text-lg sm:text-xl font-bold tracking-[-0.01em] text-zinc-100 truncate">
                {setItem.name}
              </h1>
              <span className="text-xs text-zinc-500 tabular-nums whitespace-nowrap shrink-0">
                {filledCount} / {TOTAL_SLOTS} slotów
              </span>
            </div>
            <span className="text-xs text-zinc-500 hidden sm:inline shrink-0">
              Kliknij slot (1–27), aby edytować item
            </span>
          </div>

          <div className="ui-stroke-panel w-full rounded-xl bg-[#13161D]/95 border border-white/[0.08] p-3 sm:p-4 lg:p-5">
            <div className="grid grid-cols-3 sm:grid-cols-9 gap-2 sm:gap-2 lg:gap-2.5 2xl:gap-3 w-full">
              {Array.from({ length: TOTAL_SLOTS }, (_, index) => {
                const slotData = setItem.slots[index];
                const populated = isSlotPopulated(slotData);
                const isSelected = selectedSlot === index;
                const hasEnchants = populated && slotData.enchantments.length > 0;
                const texture = populated ? getMaterialTexture(slotData.material) : null;
                const MaterialIcon =
                  populated && !texture
                    ? getMaterialIcon(slotData.material || 'NETHERITE_SWORD')
                    : null;
                const rawTitle = populated
                  ? slotData.displayName.trim() ||
                    (slotData.material.trim()
                      ? formatMaterialLabel(slotData.material)
                      : `Slot ${index + 1}`)
                  : '';
                const cleanTitle = populated ? stripMinecraftCodes(rawTitle) : '';

                return (
                  <button
                    key={index}
                    type="button"
                    onClick={() => setSelectedSlot(index)}
                    title={populated ? cleanTitle : `Slot ${index + 1}: pusty`}
                    aria-label={
                      populated
                        ? `Slot ${index + 1}: ${cleanTitle}`
                        : `Slot ${index + 1}: pusty`
                    }
                    aria-pressed={isSelected}
                    className={`ui-stroke-slot group relative aspect-square w-full rounded-lg border p-1.5 sm:p-2 flex flex-col items-center justify-center text-center cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#668CFF] ${
                      isSelected
                        ? 'bg-[#668CFF]/[0.14] border-[#668CFF]/75 ring-1 ring-[#668CFF]/40'
                        : populated
                          ? hasEnchants
                            ? 'bg-indigo-500/[0.12] border-indigo-400/35 hover:border-[#668CFF]/70'
                            : 'bg-[#191D27] border-white/[0.12] hover:border-[#668CFF]/60'
                          : 'bg-[#0E1014]/90 border-white/[0.06] hover:border-[#668CFF]/45 hover:bg-white/[0.03]'
                    }`}
                  >
                    {/* Slot index number */}
                    <span className="absolute top-1.5 left-2 text-[10px] xl:text-xs font-mono tabular-nums text-zinc-600 group-hover:text-zinc-400 transition-colors leading-none">
                      {index + 1}
                    </span>

                    {populated && (slotData.material === 'PLAYER_HEAD' || texture || MaterialIcon) ? (
                      <div className="flex flex-col items-center justify-center gap-1 w-full px-0.5 pt-2 min-w-0">
                        {slotData.material === 'PLAYER_HEAD' ? (
                          <div className="transition-transform duration-150 group-hover:scale-110">
                            <MinecraftHeadPreview
                              head={slotData.head}
                              alt={cleanTitle}
                              className="w-8 h-8 sm:w-6 sm:h-6 lg:w-7 lg:h-7 xl:w-8 xl:h-8"
                            />
                          </div>
                        ) : texture ? (
                          <img
                            src={texture}
                            alt={cleanTitle}
                            draggable={false}
                            className="w-8 h-8 sm:w-6 sm:h-6 lg:w-7 lg:h-7 xl:w-8 xl:h-8 object-contain pixelated shrink-0 select-none pointer-events-none transition-transform duration-150 group-hover:scale-110"
                          />
                        ) : (
                          MaterialIcon && (
                            <MaterialIcon
                              className={`w-6 h-6 sm:w-5 sm:h-5 lg:w-6 lg:h-6 xl:w-7 xl:h-7 shrink-0 transition-transform duration-150 group-hover:scale-110 ${
                                hasEnchants ? 'text-indigo-300' : 'text-zinc-200'
                              }`}
                              strokeWidth={1.75}
                              aria-hidden="true"
                            />
                          )
                        )}
                        <span className="text-[11px] sm:text-[10px] lg:text-[11px] xl:text-xs font-medium leading-tight truncate w-full">
                          <MinecraftFormattedLine text={rawTitle} defaultColor="#E4E4E7" />
                        </span>
                      </div>
                    ) : null}

                    {/* Stack amount */}
                    {populated && slotData.amount > 1 && (
                      <span className="absolute bottom-1.5 right-2 text-[10px] xl:text-xs font-mono font-bold tabular-nums text-zinc-100 leading-none">
                        {slotData.amount}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
