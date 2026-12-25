/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useState } from 'react';
import { Palette, Plus, Trash2, X } from 'lucide-react';
import {
  MINECRAFT_COLOR_SWATCHES,
  MINECRAFT_ENCHANTMENTS,
  MINECRAFT_FORMAT_CODES,
  MINECRAFT_MATERIALS,
  formatMaterialLabel,
  formatRomanLevel,
  generateMinecraftGradientCode,
  getEnchantLabel,
  getMaterialOption,
  getMaterialTexture,
} from '../data/minecraftData';
import { createEmptySlotItem, type SlotHeadData, type SlotItemData } from '../types/creator';
import {
  HEAD_PRESETS,
  extractCleanTextureValue,
  getHeadFormatHint,
  resolveHeadPreview,
} from '../lib/skullTexture';
import { MinecraftFormattedLine } from './MinecraftFormattedLine';
import { MinecraftHeadPreview } from './MinecraftHeadPreview';

interface ItemCreatorPanelProps {
  slotNumber: number;
  item: SlotItemData | undefined;
  onChange: (nextItem: SlotItemData) => void;
  onClear: () => void;
  onClose: () => void;
}

type ColorTarget = { kind: 'name' } | { kind: 'lore'; index: number };

function makeLocalId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export function ItemCreatorPanel({
  slotNumber,
  item,
  onChange,
  onClear,
  onClose,
}: ItemCreatorPanelProps) {
  const current = item ?? createEmptySlotItem();
  const hasItemData = Boolean(
    current.material.trim() ||
      current.displayName.trim() ||
      current.customModelData.trim() ||
      current.enchantments.length > 0 ||
      current.lore.length > 0 ||
      current.customNbt.length > 0 ||
      Boolean(current.head?.value.trim()) ||
      current.unbreakable,
  );

  const [materialSearch, setMaterialSearch] = useState('');
  const [selectedEnchantId, setSelectedEnchantId] = useState(MINECRAFT_ENCHANTMENTS[0].id);
  const [enchantLevel, setEnchantLevel] = useState('5');
  const [nbtKey, setNbtKey] = useState('');
  const [nbtValue, setNbtValue] = useState('');

  // Color palette & HEX / Gradient state
  const [colorTarget, setColorTarget] = useState<ColorTarget>({ kind: 'name' });
  const [singleHex, setSingleHex] = useState('#FFAA00');
  const [singleHexFormat, setSingleHexFormat] = useState<'legacy' | 'minimessage'>('legacy');
  const [showGradientBuilder, setShowGradientBuilder] = useState(false);
  const [gradientText, setGradientText] = useState('');
  const [gradientStart, setGradientStart] = useState('#FF5500');
  const [gradientMid, setGradientMid] = useState('#FFAA00');
  const [useMidColor, setUseMidColor] = useState(false);
  const [gradientEnd, setGradientEnd] = useState('#FFE066');
  const [gradientBold, setGradientBold] = useState(true);
  const [gradientFormat, setGradientFormat] = useState<'minimessage' | 'legacy'>('minimessage');

  const updateItem = (patch: Partial<SlotItemData>) => {
    onChange({ ...current, ...patch });
  };

  const activeColorTarget: ColorTarget =
    colorTarget.kind === 'lore' && colorTarget.index < current.lore.length
      ? colorTarget
      : { kind: 'name' };

  const insertCodeIntoTarget = (code: string) => {
    if (activeColorTarget.kind === 'name') {
      updateItem({ displayName: `${current.displayName}${code}` });
    } else {
      const idx = activeColorTarget.index;
      updateItem({
        lore: current.lore.map((line, i) => (i === idx ? `${line}${code}` : line)),
      });
    }
  };

  const handleInsertSingleHex = () => {
    const clean = singleHex.toUpperCase();
    const code = singleHexFormat === 'minimessage' ? `<${clean}>` : `&${clean}`;
    insertCodeIntoTarget(code);
  };

  const gradientStops = useMidColor
    ? [gradientStart, gradientMid, gradientEnd]
    : [gradientStart, gradientEnd];

  const generatedGradient = generateMinecraftGradientCode(
    gradientText.trim(),
    gradientStops,
    gradientFormat,
    gradientBold,
  );

  const handleApplyGradientToName = () => {
    if (!generatedGradient) return;
    updateItem({ displayName: generatedGradient });
  };

  const handleApplyGradientToLore = () => {
    if (!generatedGradient) return;
    if (activeColorTarget.kind === 'lore' && !current.lore[activeColorTarget.index]?.trim()) {
      updateItem({
        lore: current.lore.map((line, i) =>
          i === activeColorTarget.index ? generatedGradient : line,
        ),
      });
    } else {
      updateItem({ lore: [...current.lore, generatedGradient] });
    }
  };

  const filteredMaterials = materialSearch.trim()
    ? MINECRAFT_MATERIALS.filter((mat) => {
        const q = materialSearch.trim().toLowerCase();
        return mat.id.toLowerCase().includes(q) || mat.label.toLowerCase().includes(q);
      })
    : MINECRAFT_MATERIALS;

  const handleAddEnchant = () => {
    const parsedLevel = Math.max(1, Math.min(255, Number.parseInt(enchantLevel, 10) || 1));
    const existingIndex = current.enchantments.findIndex(
      (e) => e.enchantId === selectedEnchantId,
    );

    if (existingIndex >= 0) {
      const next = current.enchantments.map((e, idx) =>
        idx === existingIndex ? { ...e, level: parsedLevel } : e,
      );
      updateItem({ enchantments: next });
      return;
    }

    updateItem({
      enchantments: [
        ...current.enchantments,
        { id: makeLocalId(), enchantId: selectedEnchantId, level: parsedLevel },
      ],
    });
  };

  const handleRemoveEnchant = (id: string) => {
    updateItem({
      enchantments: current.enchantments.filter((e) => e.id !== id),
    });
  };

  const handleAddLoreLine = () => {
    const nextIndex = current.lore.length;
    updateItem({ lore: [...current.lore, ''] });
    setColorTarget({ kind: 'lore', index: nextIndex });
  };

  const handleUpdateLoreLine = (index: number, value: string) => {
    updateItem({
      lore: current.lore.map((line, i) => (i === index ? value : line)),
    });
  };

  const handleRemoveLoreLine = (index: number) => {
    updateItem({
      lore: current.lore.filter((_, i) => i !== index),
    });
    if (colorTarget.kind === 'lore' && colorTarget.index >= index) {
      setColorTarget({ kind: 'name' });
    }
  };

  const handleAddNbt = () => {
    const key = nbtKey.trim();
    const value = nbtValue.trim();
    if (!key) return;

    updateItem({
      customNbt: [...current.customNbt, { id: makeLocalId(), key, value }],
    });
    setNbtKey('');
    setNbtValue('');
  };

  const handleRemoveNbt = (id: string) => {
    updateItem({
      customNbt: current.customNbt.filter((entry) => entry.id !== id),
    });
  };

  const selectedMaterial = getMaterialOption(current.material);
  const selectedTexture = getMaterialTexture(current.material);

  const previewTitle =
    current.displayName.trim() ||
    (current.material.trim() ? formatMaterialLabel(current.material) : 'Pusty slot');

  return (
    <aside
      aria-label={`Creator dla slotu ${slotNumber}`}
      className="w-full xl:w-[410px] xl:shrink-0 rounded-xl bg-[#13161D] border border-white/[0.08] flex flex-col max-h-[calc(100vh-9rem)]"
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-white/[0.07]">
        <div className="flex items-baseline gap-2.5 min-w-0">
          <h2 className="text-sm font-bold text-zinc-100 whitespace-nowrap">
            Creator itemu
          </h2>
          <span className="text-xs text-zinc-500 tabular-nums whitespace-nowrap">
            Slot {slotNumber}
          </span>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {hasItemData && (
            <button
              type="button"
              onClick={onClear}
              className="inline-flex items-center gap-1.5 min-h-[34px] px-2.5 rounded-lg text-xs font-medium text-zinc-400 hover:text-red-400 hover:bg-white/[0.05] whitespace-nowrap transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-400"
            >
              <Trash2 className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              <span>Wyczyść</span>
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Zamknij kreator"
            className="inline-flex items-center justify-center w-8 h-8 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.06] transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-400"
          >
            <X className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Scrollable form body */}
      <div className="flex-1 overflow-y-auto px-5 py-5 space-y-6">
        {/* 1. Item / Material & Amount */}
        <div className="space-y-3">
          <div className="grid grid-cols-[1fr_84px] gap-3">
            <div className="min-w-0">
              <div className="block text-xs font-medium text-zinc-400 mb-1.5">
                Wybrany item
              </div>
              <div className="w-full min-h-[42px] px-2.5 py-1.5 rounded-lg bg-[#0E1014] border border-white/[0.1] flex items-center gap-2.5 min-w-0">
                {current.material === 'PLAYER_HEAD' ? (
                  <MinecraftHeadPreview
                    head={current.head}
                    alt={selectedMaterial?.label ?? 'Główka'}
                    className="w-6 h-6"
                  />
                ) : selectedTexture ? (
                  <img
                    src={selectedTexture}
                    alt={selectedMaterial?.label ?? current.material}
                    draggable={false}
                    className="w-6 h-6 object-contain pixelated shrink-0 select-none pointer-events-none"
                  />
                ) : (
                  <div className="w-6 h-6 rounded bg-white/[0.04] border border-dashed border-white/[0.12] shrink-0" />
                )}
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-medium text-zinc-100 truncate leading-tight">
                    {selectedMaterial
                      ? selectedMaterial.label
                      : current.material.trim()
                        ? formatMaterialLabel(current.material)
                        : 'Nie wybrano itemu'}
                  </div>
                  <div className="text-[10px] font-mono text-zinc-500 truncate leading-tight">
                    {selectedMaterial
                      ? selectedMaterial.id
                      : current.material.trim()
                        ? 'spoza listy — wybierz poniżej'
                        : 'wybierz z listy poniżej'}
                  </div>
                </div>
              </div>
            </div>

            <div>
              <label
                htmlFor="item-amount-input"
                className="block text-xs font-medium text-zinc-400 mb-1.5"
              >
                Ilość
              </label>
              <input
                id="item-amount-input"
                type="number"
                min={1}
                max={64}
                value={current.amount}
                onChange={(event) => {
                  const num = Number.parseInt(event.target.value, 10);
                  updateItem({ amount: Number.isNaN(num) ? 1 : Math.max(1, Math.min(64, num)) });
                }}
                className="w-full min-h-[42px] px-3 py-1.5 rounded-lg bg-[#0E1014] border border-white/[0.1] text-xs font-mono tabular-nums text-zinc-100 focus:outline-none focus:border-zinc-400 transition-colors duration-150"
              />
            </div>
          </div>

          {/* Strict 14-item visual texture picker */}
          <div className="space-y-2">
            <input
              type="text"
              value={materialSearch}
              onChange={(event) => setMaterialSearch(event.target.value)}
              placeholder="Szukaj itemu..."
              aria-label="Szukaj itemu Minecraft"
              className="w-full min-h-[34px] px-3 py-1.5 rounded-lg bg-[#0E1014] border border-white/[0.08] text-xs text-zinc-200 placeholder:text-zinc-600 focus:outline-none focus:border-zinc-500 transition-colors duration-150"
            />
            <div className="max-h-56 overflow-y-auto rounded-lg bg-[#0E1014] border border-white/[0.07] p-1.5">
              {filteredMaterials.length > 0 ? (
                <div className="grid grid-cols-2 gap-1.5">
                  {filteredMaterials.map((mat) => {
                    const isSelected = current.material === mat.id;
                    return (
                      <button
                        key={mat.id}
                        type="button"
                        onClick={() => {
                          if (mat.id === 'PLAYER_HEAD' && !current.head?.value.trim()) {
                            updateItem({
                              material: mat.id,
                              head: { mode: 'player', value: 'MHF_Steve' },
                            });
                          } else {
                            updateItem({ material: mat.id });
                          }
                        }}
                        title={mat.id}
                        aria-pressed={isSelected}
                        className={`flex items-center gap-2 px-2 py-1.5 rounded-md border text-left transition-colors duration-100 cursor-pointer min-w-0 ${
                          isSelected
                            ? 'bg-white/[0.1] border-zinc-300/70 text-zinc-50'
                            : 'bg-[#13161D]/70 border-white/[0.05] text-zinc-300 hover:bg-white/[0.06] hover:border-white/[0.14] hover:text-zinc-100'
                        }`}
                      >
                        <img
                          src={mat.texture}
                          alt={mat.label}
                          draggable={false}
                          className="w-6 h-6 object-contain pixelated shrink-0 select-none pointer-events-none"
                        />
                        <span className="text-[11px] font-medium truncate leading-tight">
                          {mat.label}
                        </span>
                      </button>
                    );
                  })}
                </div>
              ) : (
                <div className="px-2.5 py-3 text-xs text-zinc-500 text-center">
                  Brak pasujących itemów na liście.
                </div>
              )}
            </div>
          </div>

          {/* Custom Player Head / Skin Texture Section */}
          {current.material === 'PLAYER_HEAD' && (() => {
            const activeHead: SlotHeadData = current.head ?? {
              mode: 'player',
              value: 'MHF_Steve',
            };
            const isCustomTextureMode = activeHead.mode !== 'player';
            const headHint = getHeadFormatHint(activeHead);
            const headResolved = resolveHeadPreview(activeHead);

            return (
              <div className="rounded-lg bg-[#0E1014] border border-white/[0.08] p-3 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-zinc-300">Wygląd główki</span>
                  <div className="inline-flex items-center p-0.5 rounded-md bg-[#13161D] border border-white/[0.08]">
                    <button
                      type="button"
                      onClick={() =>
                        updateItem({
                          head: {
                            mode: 'player',
                            value: !isCustomTextureMode ? activeHead.value : 'MHF_Steve',
                          },
                        })
                      }
                      className={`px-2 py-1 rounded text-[11px] font-medium transition-colors cursor-pointer ${
                        !isCustomTextureMode
                          ? 'bg-white/[0.1] text-zinc-100'
                          : 'text-zinc-500 hover:text-zinc-300'
                      }`}
                    >
                      Nick gracza
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        updateItem({
                          head: {
                            mode: 'base64',
                            value: isCustomTextureMode ? activeHead.value : '',
                          },
                        })
                      }
                      className={`px-2 py-1 rounded text-[11px] font-medium transition-colors cursor-pointer ${
                        isCustomTextureMode
                          ? 'bg-white/[0.1] text-zinc-100'
                          : 'text-zinc-500 hover:text-zinc-300'
                      }`}
                    >
                      Custom tekstura
                    </button>
                  </div>
                </div>

                {/* Live head preview + input */}
                <div className="flex items-start gap-3">
                  <MinecraftHeadPreview
                    head={activeHead}
                    alt="Podgląd główki"
                    className="w-12 h-12 rounded-md border border-white/[0.12]"
                  />

                  <div className="flex-1 min-w-0 space-y-1.5">
                    {!isCustomTextureMode ? (
                      <input
                        type="text"
                        value={activeHead.value}
                        onChange={(event) =>
                          updateItem({ head: { mode: 'player', value: event.target.value } })
                        }
                        onPaste={(event) => {
                          const pasted = event.clipboardData.getData('text').trim();
                          if (
                            pasted.length > 16 ||
                            pasted.startsWith('http') ||
                            pasted.startsWith('eyJ') ||
                            pasted.startsWith('/give')
                          ) {
                            event.preventDefault();
                            const extracted = extractCleanTextureValue(pasted);
                            updateItem({
                              head: {
                                mode:
                                  pasted.startsWith('http') &&
                                  !pasted.includes('textures.minecraft.net/texture/')
                                    ? 'url'
                                    : 'base64',
                                value: extracted ?? pasted,
                              },
                            });
                          }
                        }}
                        placeholder="np. MHF_Steve, Notch, Herobrine"
                        aria-label="Nick gracza Minecraft dla główki"
                        maxLength={16}
                        spellCheck={false}
                        className="w-full min-h-[36px] px-2.5 py-1.5 rounded-lg bg-[#13161D] border border-white/[0.1] text-xs font-mono text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-zinc-400"
                      />
                    ) : (
                      <textarea
                        rows={2}
                        value={activeHead.value}
                        onChange={(event) => {
                          const raw = event.target.value;
                          const extracted = extractCleanTextureValue(raw);
                          const finalValue = extracted ?? raw;
                          const trimmed = finalValue.trim();
                          const nextMode =
                            trimmed.startsWith('http') &&
                            !trimmed.includes('textures.minecraft.net/texture/')
                              ? 'url'
                              : 'base64';
                          updateItem({ head: { mode: nextMode, value: finalValue } });
                        }}
                        placeholder="Wklej Value (Base64), Minecraft-URL albo całą komendę /give z minecraft-heads.com"
                        aria-label="Custom tekstura główki Base64, URL lub komenda /give"
                        spellCheck={false}
                        className="w-full px-2.5 py-1.5 rounded-lg bg-[#13161D] border border-white/[0.1] text-[11px] font-mono text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-zinc-400 resize-none"
                      />
                    )}
                    {headHint && (
                      <p
                        className={`text-[11px] leading-snug ${
                          headResolved ? 'text-emerald-400' : 'text-amber-400'
                        }`}
                      >
                        {headHint}
                      </p>
                    )}
                  </div>
                </div>

                {/* Quick Presets */}
                <div className="space-y-1.5">
                  <span className="block text-[10px] uppercase tracking-wider text-zinc-500">
                    Szybkie presety
                  </span>
                  <div className="grid grid-cols-4 gap-1.5">
                    {HEAD_PRESETS.map((preset) => {
                      const isPresetActive =
                        activeHead.mode === 'player' &&
                        activeHead.value.toLowerCase() === preset.value.toLowerCase();
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() =>
                            updateItem({ head: { mode: 'player', value: preset.value } })
                          }
                          className={`flex items-center gap-1.5 px-1.5 py-1 rounded-md border text-[11px] transition-colors cursor-pointer min-w-0 ${
                            isPresetActive
                              ? 'bg-white/[0.1] border-zinc-400/70 text-zinc-100'
                              : 'bg-[#13161D] border-white/[0.06] text-zinc-400 hover:text-zinc-100 hover:border-white/[0.16]'
                          }`}
                        >
                          <MinecraftHeadPreview
                            head={{ mode: 'player', value: preset.value }}
                            alt={preset.label}
                            className="w-4 h-4"
                          />
                          <span className="truncate">{preset.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {isCustomTextureMode && (
                  <p className="text-[11px] text-zinc-500 leading-relaxed">
                    Nie wklejaj linku do strony (np.{' '}
                    <span className="font-mono text-zinc-400">minecraft-heads.com/custom-heads/...</span>
                    ). Na stronie główki zjedź do sekcji{' '}
                    <span className="text-zinc-300">For Developers</span> i skopiuj{' '}
                    <span className="font-mono text-zinc-300">Value</span> (Base64),{' '}
                    <span className="font-mono text-zinc-300">Minecraft-URL</span> albo wklej całą
                    komendę <span className="font-mono text-zinc-300">/give</span> (wyciągnę teksturę
                    automatycznie).
                  </p>
                )}
              </div>
            );
          })()}
        </div>

        {/* 2. Display Name, Color Palette, HEX & Gradient + CustomModelData */}
        <div className="pt-5 border-t border-white/[0.07] space-y-4">
          <div className="space-y-2">
            <div className="flex items-baseline justify-between gap-2">
              <label
                htmlFor="item-display-name"
                className="text-xs font-medium text-zinc-400"
              >
                Nazwa itemu
              </label>
              <span className="text-[11px] text-zinc-500 font-mono">
                &amp; / &amp;#HEX / &lt;gradient&gt;
              </span>
            </div>
            <input
              id="item-display-name"
              type="text"
              value={current.displayName}
              onFocus={() => setColorTarget({ kind: 'name' })}
              onChange={(event) => updateItem({ displayName: event.target.value })}
              placeholder="np. &4Miecz lub <gradient:#FF5500:#FFE066>Miecz</gradient>"
              autoComplete="off"
              className="w-full min-h-[38px] px-3 py-1.5 rounded-lg bg-[#0E1014] border border-white/[0.1] text-xs text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-zinc-400 transition-colors duration-150"
            />
            {current.displayName.trim() && (
              <div className="flex items-center gap-2 rounded-lg bg-[#0B0914] border border-white/[0.08] px-3 py-2 text-xs min-h-[34px]">
                <span className="text-[10px] uppercase tracking-wider text-zinc-500 shrink-0 select-none">
                  Podgląd
                </span>
                <span className="truncate font-medium">
                  <MinecraftFormattedLine text={current.displayName} defaultColor="#FFFFFF" />
                </span>
              </div>
            )}
          </div>

          {/* Clickable Minecraft Color Palette + HEX + Gradient toggle */}
          <div className="space-y-3 rounded-lg bg-[#0E1014] border border-white/[0.07] p-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] text-zinc-400">
                Paleta kolorów ·{' '}
                <span className="text-zinc-200 font-medium">
                  {activeColorTarget.kind === 'name'
                    ? 'Nazwa'
                    : `Lore #${activeColorTarget.index + 1}`}
                </span>
              </span>
              <button
                type="button"
                onClick={() => setShowGradientBuilder((prev) => !prev)}
                className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-md text-[11px] font-medium whitespace-nowrap transition-colors duration-150 cursor-pointer ${
                  showGradientBuilder
                    ? 'bg-white/[0.12] text-zinc-100'
                    : 'text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.06]'
                }`}
              >
                <Palette className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                <span>Generator gradientu</span>
              </button>
            </div>

            {/* 16 legacy swatches */}
            <div className="grid grid-cols-8 gap-1.5">
              {MINECRAFT_COLOR_SWATCHES.map((swatch) => (
                <button
                  key={swatch.code}
                  type="button"
                  onClick={() => insertCodeIntoTarget(swatch.code)}
                  title={`${swatch.label} (${swatch.code})`}
                  aria-label={`Wstaw kolor ${swatch.label} (${swatch.code})`}
                  style={{ backgroundColor: swatch.hex }}
                  className="h-6 rounded border border-white/15 hover:scale-105 hover:border-white/60 transition-transform duration-100 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-300"
                />
              ))}
            </div>

            {/* Format buttons & single HEX picker */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <div className="flex items-center gap-1">
                {MINECRAFT_FORMAT_CODES.map((fmt) => (
                  <button
                    key={fmt.code}
                    type="button"
                    onClick={() => insertCodeIntoTarget(fmt.code)}
                    title={`${fmt.label} (${fmt.code})`}
                    aria-label={`Wstaw format ${fmt.label} (${fmt.code})`}
                    className={`min-w-[28px] h-7 px-1.5 rounded bg-white/[0.05] hover:bg-white/[0.12] text-[11px] text-zinc-200 transition-colors cursor-pointer ${
                      fmt.code === '&l'
                        ? 'font-bold'
                        : fmt.code === '&o'
                          ? 'italic'
                          : fmt.code === '&n'
                            ? 'underline'
                            : fmt.code === '&m'
                              ? 'line-through'
                              : 'font-mono text-zinc-400'
                    }`}
                  >
                    {fmt.short}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-1.5">
                <input
                  type="color"
                  value={singleHex}
                  onChange={(event) => setSingleHex(event.target.value)}
                  aria-label="Wybierz kolor HEX"
                  className="w-7 h-7 rounded bg-transparent border border-white/15 cursor-pointer p-0.5"
                />
                <button
                  type="button"
                  onClick={() =>
                    setSingleHexFormat((prev) =>
                      prev === 'legacy' ? 'minimessage' : 'legacy',
                    )
                  }
                  title="Przełącz format HEX"
                  className="h-7 px-2 rounded bg-white/[0.04] hover:bg-white/[0.09] text-[11px] font-mono text-zinc-400 hover:text-zinc-200 transition-colors cursor-pointer"
                >
                  {singleHexFormat === 'legacy' ? '&#' : '<#>'}
                </button>
                <button
                  type="button"
                  onClick={handleInsertSingleHex}
                  className="h-7 px-2.5 rounded bg-white/[0.08] hover:bg-white/[0.14] text-[11px] font-medium text-zinc-100 whitespace-nowrap transition-colors cursor-pointer"
                >
                  Wstaw HEX
                </button>
              </div>
            </div>

            {/* Collapsible Gradient Builder */}
            {showGradientBuilder && (
              <div className="pt-3 mt-2 border-t border-white/[0.07] space-y-3">
                <div>
                  <label
                    htmlFor="gradient-text-input"
                    className="block text-[11px] text-zinc-400 mb-1"
                  >
                    Tekst do pokolorowania
                  </label>
                  <input
                    id="gradient-text-input"
                    type="text"
                    value={gradientText}
                    onChange={(event) => setGradientText(event.target.value)}
                    placeholder="np. Legendarny Miecz"
                    className="w-full min-h-[34px] px-2.5 py-1 rounded-lg bg-[#13161D] border border-white/[0.1] text-xs text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-zinc-400"
                  />
                </div>

                {/* Color stops */}
                <div className="flex flex-wrap items-center gap-3">
                  <label className="flex items-center gap-1.5 text-[11px] text-zinc-400">
                    <span>Start</span>
                    <input
                      type="color"
                      value={gradientStart}
                      onChange={(event) => setGradientStart(event.target.value)}
                      className="w-7 h-7 rounded bg-transparent border border-white/15 cursor-pointer p-0.5"
                    />
                  </label>

                  {useMidColor && (
                    <label className="flex items-center gap-1.5 text-[11px] text-zinc-400">
                      <span>Środek</span>
                      <input
                        type="color"
                        value={gradientMid}
                        onChange={(event) => setGradientMid(event.target.value)}
                        className="w-7 h-7 rounded bg-transparent border border-white/15 cursor-pointer p-0.5"
                      />
                    </label>
                  )}

                  <label className="flex items-center gap-1.5 text-[11px] text-zinc-400">
                    <span>Koniec</span>
                    <input
                      type="color"
                      value={gradientEnd}
                      onChange={(event) => setGradientEnd(event.target.value)}
                      className="w-7 h-7 rounded bg-transparent border border-white/15 cursor-pointer p-0.5"
                    />
                  </label>

                  <button
                    type="button"
                    onClick={() => setUseMidColor((prev) => !prev)}
                    className="ml-auto text-[11px] text-zinc-400 hover:text-zinc-200 underline underline-offset-2 cursor-pointer"
                  >
                    {useMidColor ? 'Usuń środek' : '+ 3. kolor'}
                  </button>
                </div>

                {/* Format + Bold */}
                <div className="flex items-center justify-between gap-2">
                  <div className="inline-flex items-center p-0.5 rounded-lg bg-[#13161D] border border-white/[0.08]">
                    <button
                      type="button"
                      onClick={() => setGradientFormat('minimessage')}
                      className={`px-2 py-1 rounded-md text-[11px] font-mono transition-colors cursor-pointer ${
                        gradientFormat === 'minimessage'
                          ? 'bg-white/[0.1] text-zinc-100'
                          : 'text-zinc-500 hover:text-zinc-300'
                      }`}
                    >
                      &lt;gradient&gt;
                    </button>
                    <button
                      type="button"
                      onClick={() => setGradientFormat('legacy')}
                      className={`px-2 py-1 rounded-md text-[11px] font-mono transition-colors cursor-pointer ${
                        gradientFormat === 'legacy'
                          ? 'bg-white/[0.1] text-zinc-100'
                          : 'text-zinc-500 hover:text-zinc-300'
                      }`}
                    >
                      &amp;#HEX
                    </button>
                  </div>

                  <label className="flex items-center gap-1.5 text-[11px] text-zinc-300 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={gradientBold}
                      onChange={(event) => setGradientBold(event.target.checked)}
                      className="accent-zinc-200 cursor-pointer"
                    />
                    <span>Bold</span>
                  </label>
                </div>

                {/* Live gradient preview */}
                <div className="rounded-lg bg-[#0B0914] border border-white/[0.08] px-3 py-2 text-xs min-h-[34px] flex items-center">
                  {gradientText.trim() ? (
                    <MinecraftFormattedLine text={generatedGradient} />
                  ) : (
                    <span className="text-zinc-600">Podgląd gradientu...</span>
                  )}
                </div>

                {/* Insert buttons */}
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={handleApplyGradientToName}
                    disabled={!generatedGradient}
                    className="min-h-[34px] px-3 rounded-lg bg-zinc-100 text-zinc-950 hover:bg-white disabled:opacity-40 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer"
                  >
                    Ustaw jako nazwę
                  </button>
                  <button
                    type="button"
                    onClick={handleApplyGradientToLore}
                    disabled={!generatedGradient}
                    className="min-h-[34px] px-3 rounded-lg bg-white/[0.08] text-zinc-100 hover:bg-white/[0.14] disabled:opacity-40 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer"
                  >
                    Dodaj do Lore
                  </button>
                </div>
              </div>
            )}
          </div>

          <div>
            <label
              htmlFor="item-cmd-input"
              className="block text-xs font-medium text-zinc-400 mb-1.5"
            >
              Custom Model Data
            </label>
            <input
              id="item-cmd-input"
              type="number"
              inputMode="numeric"
              value={current.customModelData}
              onChange={(event) => updateItem({ customModelData: event.target.value })}
              placeholder="np. 1001"
              className="w-full min-h-[38px] px-3 py-1.5 rounded-lg bg-[#0E1014] border border-white/[0.1] text-xs font-mono tabular-nums text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-zinc-400 transition-colors duration-150"
            />
          </div>
        </div>

        {/* 3. Enchantments */}
        <div className="pt-5 border-t border-white/[0.07] space-y-3">
          <div className="text-xs font-medium text-zinc-400">Enchanty</div>

          <div className="grid grid-cols-[1fr_64px_auto] gap-2">
            <select
              aria-label="Wybierz enchant"
              value={selectedEnchantId}
              onChange={(event) => {
                const nextId = event.target.value;
                setSelectedEnchantId(nextId);
                const found = MINECRAFT_ENCHANTMENTS.find((e) => e.id === nextId);
                if (found) {
                  setEnchantLevel(String(found.defaultMaxLevel));
                }
              }}
              className="min-h-[38px] px-2.5 py-1.5 rounded-lg bg-[#0E1014] border border-white/[0.1] text-xs text-zinc-100 focus:outline-none focus:border-zinc-400"
            >
              {MINECRAFT_ENCHANTMENTS.map((enchant) => (
                <option key={enchant.id} value={enchant.id} className="bg-[#13161D]">
                  {enchant.label}
                </option>
              ))}
            </select>

            <input
              type="number"
              min={1}
              max={255}
              aria-label="Poziom enchantu"
              value={enchantLevel}
              onChange={(event) => setEnchantLevel(event.target.value)}
              className="min-h-[38px] px-2.5 py-1.5 rounded-lg bg-[#0E1014] border border-white/[0.1] text-xs font-mono tabular-nums text-zinc-100 focus:outline-none focus:border-zinc-400"
            />

            <button
              type="button"
              onClick={handleAddEnchant}
              className="inline-flex items-center justify-center min-h-[38px] px-3 rounded-lg bg-white/[0.08] hover:bg-white/[0.14] text-xs font-medium text-zinc-100 whitespace-nowrap transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-400"
            >
              Dodaj
            </button>
          </div>

          {current.enchantments.length > 0 && (
            <ul className="space-y-1.5">
              {current.enchantments.map((enchant) => (
                <li
                  key={enchant.id}
                  className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-[#0E1014] border border-white/[0.06] text-xs"
                >
                  <span className="text-zinc-200 truncate">
                    {getEnchantLabel(enchant.enchantId)}{' '}
                    <span className="font-mono text-zinc-400 tabular-nums">
                      {formatRomanLevel(enchant.level)}
                    </span>
                  </span>
                  <button
                    type="button"
                    onClick={() => handleRemoveEnchant(enchant.id)}
                    aria-label={`Usuń enchant ${getEnchantLabel(enchant.enchantId)}`}
                    className="inline-flex items-center justify-center w-6 h-6 rounded text-zinc-500 hover:text-red-400 hover:bg-white/[0.05] transition-colors cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* 4. Lore */}
        <div className="pt-5 border-t border-white/[0.07] space-y-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-zinc-400">Lore</span>
            <button
              type="button"
              onClick={handleAddLoreLine}
              className="inline-flex items-center gap-1 text-xs font-medium text-zinc-300 hover:text-zinc-100 transition-colors cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" />
              <span>Dodaj linię</span>
            </button>
          </div>

          {current.lore.length > 0 ? (
            <div className="space-y-2">
              {current.lore.map((line, index) => (
                <div key={index} className="space-y-1">
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={line}
                      onFocus={() => setColorTarget({ kind: 'lore', index })}
                      onChange={(event) => handleUpdateLoreLine(index, event.target.value)}
                      placeholder={`Linia ${index + 1} (obsługuje &, &#HEX, <gradient>)`}
                      aria-label={`Linia lore ${index + 1}`}
                      className={`flex-1 min-h-[36px] px-3 py-1.5 rounded-lg bg-[#0E1014] border text-xs text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-zinc-400 ${
                        activeColorTarget.kind === 'lore' && activeColorTarget.index === index
                          ? 'border-zinc-500'
                          : 'border-white/[0.1]'
                      }`}
                    />
                    <button
                      type="button"
                      onClick={() => handleRemoveLoreLine(index)}
                      aria-label={`Usuń linię lore ${index + 1}`}
                      className="inline-flex items-center justify-center w-8 h-8 rounded-lg text-zinc-500 hover:text-red-400 hover:bg-white/[0.05] transition-colors cursor-pointer shrink-0"
                    >
                      <X className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </div>
                  {line.trim() && (
                    <div className="px-2.5 py-1 rounded bg-[#0B0914] border border-white/[0.06] text-[11px] truncate">
                      <MinecraftFormattedLine text={line} defaultColor="#D0BFFF" />
                    </div>
                  )}
                </div>
              ))}
            </div>
          ) : (
            <p className="text-xs text-zinc-600">Brak linii opisu.</p>
          )}
        </div>

        {/* 5. NBT & Flags */}
        <div className="pt-5 border-t border-white/[0.07] space-y-4">
          <div className="text-xs font-medium text-zinc-400">NBT i flagi</div>

          <div className="grid grid-cols-2 gap-2.5">
            {(
              [
                ['unbreakable', 'Unbreakable'],
                ['hideEnchants', 'Hide Enchants'],
                ['hideAttributes', 'Hide Attributes'],
                ['hideUnbreakable', 'Hide Unbreakable'],
              ] as const
            ).map(([field, label]) => (
              <label
                key={field}
                className="flex items-center gap-2 px-2.5 py-2 rounded-lg bg-[#0E1014] border border-white/[0.07] text-xs text-zinc-300 cursor-pointer select-none hover:border-white/[0.14] transition-colors"
              >
                <input
                  type="checkbox"
                  checked={current[field]}
                  onChange={(event) => updateItem({ [field]: event.target.checked })}
                  className="rounded border-zinc-600 bg-transparent accent-zinc-200 cursor-pointer"
                />
                <span className="truncate">{label}</span>
              </label>
            ))}
          </div>

          <div className="space-y-2">
            <div className="grid grid-cols-[1fr_1fr_auto] gap-2">
              <input
                type="text"
                value={nbtKey}
                onChange={(event) => setNbtKey(event.target.value)}
                placeholder="Klucz NBT"
                aria-label="Klucz NBT"
                className="min-h-[36px] px-2.5 py-1.5 rounded-lg bg-[#0E1014] border border-white/[0.1] text-xs font-mono text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-zinc-400"
              />
              <input
                type="text"
                value={nbtValue}
                onChange={(event) => setNbtValue(event.target.value)}
                placeholder="Wartość"
                aria-label="Wartość NBT"
                className="min-h-[36px] px-2.5 py-1.5 rounded-lg bg-[#0E1014] border border-white/[0.1] text-xs font-mono text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-zinc-400"
              />
              <button
                type="button"
                onClick={handleAddNbt}
                disabled={!nbtKey.trim()}
                className="inline-flex items-center justify-center min-h-[36px] px-3 rounded-lg bg-white/[0.08] hover:bg-white/[0.14] disabled:opacity-40 text-xs font-medium text-zinc-100 whitespace-nowrap transition-colors cursor-pointer"
              >
                Dodaj
              </button>
            </div>

            {current.customNbt.length > 0 && (
              <ul className="space-y-1.5">
                {current.customNbt.map((entry) => (
                  <li
                    key={entry.id}
                    className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-lg bg-[#0E1014] border border-white/[0.06] text-xs font-mono"
                  >
                    <span className="text-zinc-300 truncate">
                      {entry.key}
                      {entry.value ? `: ${entry.value}` : ''}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleRemoveNbt(entry.id)}
                      aria-label={`Usuń NBT ${entry.key}`}
                      className="inline-flex items-center justify-center w-6 h-6 rounded text-zinc-500 hover:text-red-400 hover:bg-white/[0.05] transition-colors cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>

        {/* 6. Live Minecraft Tooltip Preview */}
        {hasItemData && (
          <div className="pt-5 border-t border-white/[0.07] space-y-2">
            <div className="text-xs font-medium text-zinc-400">Podgląd itemu</div>
            <div className="rounded-lg bg-[#0B0914] border border-indigo-500/35 px-3.5 py-3 text-xs leading-relaxed space-y-1">
              <div className="flex items-center gap-2 font-medium min-w-0">
                {current.material === 'PLAYER_HEAD' ? (
                  <MinecraftHeadPreview
                    head={current.head}
                    alt={selectedMaterial?.label ?? 'Główka'}
                    className="w-5 h-5"
                  />
                ) : selectedTexture ? (
                  <img
                    src={selectedTexture}
                    alt={selectedMaterial?.label ?? current.material}
                    draggable={false}
                    className="w-5 h-5 object-contain pixelated shrink-0 select-none pointer-events-none"
                  />
                ) : null}
                <span className="truncate">
                  <MinecraftFormattedLine text={previewTitle} defaultColor="#FFFFFF" />
                </span>
              </div>

              {!current.hideEnchants && current.enchantments.length > 0 && (
                <div className="space-y-0.5 pt-0.5">
                  {current.enchantments.map((enchant) => (
                    <div key={enchant.id} className="text-zinc-400">
                      {getEnchantLabel(enchant.enchantId)} {formatRomanLevel(enchant.level)}
                    </div>
                  ))}
                </div>
              )}

              {current.lore.length > 0 && (
                <div className="space-y-0.5 pt-1">
                  {current.lore.map((line, idx) => (
                    <div key={idx}>
                      <MinecraftFormattedLine text={line} defaultColor="#D0BFFF" />
                    </div>
                  ))}
                </div>
              )}

              {current.unbreakable && !current.hideUnbreakable && (
                <div className="text-blue-400 pt-1">Niezniszczalny</div>
              )}

              {(current.customModelData.trim() || current.customNbt.length > 0) && (
                <div className="pt-1.5 text-[11px] font-mono text-zinc-500 space-y-0.5">
                  {current.customModelData.trim() && (
                    <div>CustomModelData: {current.customModelData.trim()}</div>
                  )}
                  {current.customNbt.length > 0 && (
                    <div>NBT: {current.customNbt.length} tag(i)</div>
                  )}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}
