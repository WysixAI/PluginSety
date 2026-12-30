/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowLeft, Copy, FolderInput, Pencil, Plus, Shuffle, Trash2, X } from 'lucide-react';
import { loadCreatorServers, saveCreatorServers } from '../data/creatorStorage';
import {
  SERVER_SYMBOL_LIST,
  getRandomServerSymbolId,
  getServerSymbolIcon,
  type ServerSymbolId,
} from '../data/serverSymbols';
import type { MinecraftServer, ServerSetItem, SlotItemData } from '../types/creator';
import { AiSetGeneratorPanel } from './AiSetGeneratorPanel';
import { SetGridEditor } from './SetGridEditor';

type ModalState =
  | { kind: 'create-server' }
  | { kind: 'edit-server'; server: MinecraftServer }
  | { kind: 'delete-server'; server: MinecraftServer }
  | { kind: 'create-set'; serverId: string }
  | { kind: 'edit-set'; serverId: string; setItem: ServerSetItem }
  | { kind: 'delete-set'; serverId: string; setItem: ServerSetItem }
  | { kind: 'move-set'; sourceServerId: string; setItem: ServerSetItem }
  | null;

function generateId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function formatPolishCount(
  count: number,
  singular: string,
  few: string,
  many: string,
): string {
  if (count === 1) return `1 ${singular}`;
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) {
    return `${count} ${few}`;
  }
  return `${count} ${many}`;
}

export function CreatorLibrary() {
  const [servers, setServers] = useState<MinecraftServer[]>(loadCreatorServers);
  const [selectedServerId, setSelectedServerId] = useState<string | null>(null);
  const [selectedSetId, setSelectedSetId] = useState<string | null>(null);
  const [modal, setModal] = useState<ModalState>(null);
  const [nameInput, setNameInput] = useState('');
  const [symbolInput, setSymbolInput] = useState<ServerSymbolId>('star');
  const [targetServerId, setTargetServerId] = useState<string>('');
  const inputRef = useRef<HTMLInputElement>(null);

  const selectedServer =
    selectedServerId !== null
      ? servers.find((server) => server.id === selectedServerId) ?? null
      : null;

  const selectedSet =
    selectedServer && selectedSetId !== null
      ? selectedServer.sets.find((setItem) => setItem.id === selectedSetId) ?? null
      : null;

  useEffect(() => {
    saveCreatorServers(servers);
  }, [servers]);

  useEffect(() => {
    if (!modal) return;

    const isTextModal =
      modal.kind === 'create-server' ||
      modal.kind === 'edit-server' ||
      modal.kind === 'create-set' ||
      modal.kind === 'edit-set';

    const timer = isTextModal
      ? window.setTimeout(() => {
          inputRef.current?.focus();
          inputRef.current?.select();
        }, 10)
      : undefined;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        closeModal();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      if (timer !== undefined) window.clearTimeout(timer);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [modal]);

  const openCreateServerModal = () => {
    const lastSymbol = servers[servers.length - 1]?.symbolId;
    setNameInput('');
    setSymbolInput(getRandomServerSymbolId(lastSymbol));
    setModal({ kind: 'create-server' });
  };

  const openEditServerModal = (server: MinecraftServer) => {
    setNameInput(server.name);
    setSymbolInput(server.symbolId);
    setModal({ kind: 'edit-server', server });
  };

  const openDeleteServerModal = (server: MinecraftServer) => {
    setModal({ kind: 'delete-server', server });
  };

  const openCreateSetModal = (serverId: string) => {
    setNameInput('');
    setSymbolInput('layers');
    setModal({ kind: 'create-set', serverId });
  };

  const openEditSetModal = (serverId: string, setItem: ServerSetItem) => {
    setNameInput(setItem.name);
    setSymbolInput(setItem.symbolId ?? 'layers');
    setModal({ kind: 'edit-set', serverId, setItem });
  };

  const openDeleteSetModal = (serverId: string, setItem: ServerSetItem) => {
    setModal({ kind: 'delete-set', serverId, setItem });
  };

  const openMoveSetModal = (sourceServerId: string, setItem: ServerSetItem) => {
    const firstTarget = servers.find((server) => server.id !== sourceServerId);
    setTargetServerId(firstTarget?.id ?? '');
    setModal({ kind: 'move-set', sourceServerId, setItem });
  };

  const cloneSetItem = (setItem: ServerSetItem): ServerSetItem => {
    const nextSlots: Record<number, SlotItemData> = {};
    for (const [key, slot] of Object.entries(setItem.slots)) {
      const idx = Number.parseInt(key, 10);
      if (Number.isNaN(idx)) continue;
      nextSlots[idx] = {
        ...slot,
        enchantments: slot.enchantments.map((ench) => ({ ...ench, id: generateId() })),
        lore: [...slot.lore],
        customNbt: slot.customNbt.map((entry) => ({ ...entry, id: generateId() })),
        ...(slot.head ? { head: { ...slot.head } } : {}),
      };
    }

    return {
      id: generateId(),
      name: `${setItem.name} (kopia)`.slice(0, 80),
      symbolId: setItem.symbolId ?? 'layers',
      createdAt: Date.now(),
      slots: nextSlots,
    };
  };

  const handleDuplicateSet = (serverId: string, setItem: ServerSetItem) => {
    const cloned = cloneSetItem(setItem);
    setServers((prev) =>
      prev.map((server) => {
        if (server.id !== serverId) return server;
        const originalIndex = server.sets.findIndex((item) => item.id === setItem.id);
        const nextSets = [...server.sets];
        if (originalIndex >= 0) {
          nextSets.splice(originalIndex + 1, 0, cloned);
        } else {
          nextSets.push(cloned);
        }
        return { ...server, sets: nextSets };
      }),
    );
  };

  const handleConfirmMoveSet = (event: FormEvent) => {
    event.preventDefault();
    if (modal?.kind !== 'move-set' || !targetServerId) return;
    const { sourceServerId, setItem } = modal;
    if (sourceServerId === targetServerId) return;

    setServers((prev) =>
      prev.map((server) => {
        if (server.id === sourceServerId) {
          return {
            ...server,
            sets: server.sets.filter((item) => item.id !== setItem.id),
          };
        }
        if (server.id === targetServerId) {
          return {
            ...server,
            sets: [...server.sets, setItem],
          };
        }
        return server;
      }),
    );

    if (selectedSetId === setItem.id) {
      setSelectedSetId(null);
    }
    closeModal();
  };

  const handleSetsGenerated = (serverId: string, generatedSets: ServerSetItem[]) => {
    setServers((prev) =>
      prev.map((server) =>
        server.id === serverId
          ? { ...server, sets: [...server.sets, ...generatedSets] }
          : server,
      ),
    );
  };

  const closeModal = () => {
    setModal(null);
    setNameInput('');
    setTargetServerId('');
  };

  const handleFormSubmit = (event: FormEvent) => {
    event.preventDefault();
    const trimmed = nameInput.trim();
    if (!trimmed || !modal) return;

    if (modal.kind === 'create-server') {
      const newServer: MinecraftServer = {
        id: generateId(),
        name: trimmed,
        symbolId: symbolInput,
        createdAt: Date.now(),
        sets: [],
      };
      setServers((prev) => [...prev, newServer]);
    } else if (modal.kind === 'edit-server') {
      setServers((prev) =>
        prev.map((server) =>
          server.id === modal.server.id
            ? { ...server, name: trimmed, symbolId: symbolInput }
            : server,
        ),
      );
    } else if (modal.kind === 'create-set') {
      const newSet: ServerSetItem = {
        id: generateId(),
        name: trimmed,
        symbolId: symbolInput,
        createdAt: Date.now(),
        slots: {},
      };
      setServers((prev) =>
        prev.map((server) =>
          server.id === modal.serverId
            ? { ...server, sets: [...server.sets, newSet] }
            : server,
        ),
      );
    } else if (modal.kind === 'edit-set') {
      setServers((prev) =>
        prev.map((server) =>
          server.id === modal.serverId
            ? {
                ...server,
                sets: server.sets.map((setItem) =>
                  setItem.id === modal.setItem.id
                    ? { ...setItem, name: trimmed, symbolId: symbolInput }
                    : setItem,
                ),
              }
            : server,
        ),
      );
    }

    closeModal();
  };

  const handleConfirmDelete = () => {
    if (!modal) return;

    if (modal.kind === 'delete-server') {
      setServers((prev) => prev.filter((server) => server.id !== modal.server.id));
      if (selectedServerId === modal.server.id) {
        setSelectedSetId(null);
        setSelectedServerId(null);
      }
    } else if (modal.kind === 'delete-set') {
      setServers((prev) =>
        prev.map((server) =>
          server.id === modal.serverId
            ? {
                ...server,
                sets: server.sets.filter((setItem) => setItem.id !== modal.setItem.id),
              }
            : server,
        ),
      );
      if (selectedSetId === modal.setItem.id) {
        setSelectedSetId(null);
      }
    }

    closeModal();
  };

  const handleUpdateSlot = (
    serverId: string,
    setId: string,
    slotIndex: number,
    nextItem: SlotItemData | null,
  ) => {
    setServers((prev) =>
      prev.map((server) => {
        if (server.id !== serverId) return server;
        return {
          ...server,
          sets: server.sets.map((setItem) => {
            if (setItem.id !== setId) return setItem;
            const nextSlots = { ...setItem.slots };
            if (nextItem === null) {
              delete nextSlots[slotIndex];
            } else {
              nextSlots[slotIndex] = nextItem;
            }
            return { ...setItem, slots: nextSlots };
          }),
        };
      }),
    );
  };

  const trimmedName = nameInput.trim();
  const isDeleteModal = modal?.kind === 'delete-server' || modal?.kind === 'delete-set';
  const isMoveSetModal = modal?.kind === 'move-set';

  const modalTitle =
    modal?.kind === 'create-server'
      ? 'Nowy serwer'
      : modal?.kind === 'edit-server'
        ? 'Edytuj serwer'
        : modal?.kind === 'delete-server'
          ? 'Usuń cały serwer'
          : modal?.kind === 'create-set'
            ? 'Nowy set'
            : modal?.kind === 'edit-set'
              ? 'Edytuj set'
              : modal?.kind === 'delete-set'
                ? 'Usuń set'
                : modal?.kind === 'move-set'
                  ? 'Przenieś set do innego serwera'
                  : '';

  const modalPlaceholder =
    modal?.kind === 'create-server' || modal?.kind === 'edit-server'
      ? 'np. Survival SMP'
      : 'np. Set 4/3';

  const modalSubmitLabel =
    modal?.kind === 'edit-server' || modal?.kind === 'edit-set' ? 'Zapisz' : 'Utwórz';

  return (
    <section
      aria-label={
        selectedSet
          ? `Edytor setu ${selectedSet.name}`
          : selectedServer
            ? `Sety serwera ${selectedServer.name}`
            : 'Biblioteka serwerów'
      }
      className="h-full w-full px-4 py-5 sm:px-6 sm:py-7 lg:px-10 lg:py-8"
    >
      <div className="w-full">
        {selectedServer && selectedSet ? (
          <SetGridEditor
            server={selectedServer}
            setItem={selectedSet}
            onBackToServers={() => {
              setSelectedSetId(null);
              setSelectedServerId(null);
            }}
            onBackToSets={() => setSelectedSetId(null)}
            onUpdateSlot={(slotIndex, item) =>
              handleUpdateSlot(selectedServer.id, selectedSet.id, slotIndex, item)
            }
          />
        ) : selectedServer ? (
          /* Sets list for the selected Minecraft server */
          <div>
            <nav
              aria-label="Ścieżka nawigacji"
              className="flex items-center gap-1.5 sm:gap-2 text-xs sm:text-sm text-zinc-400 mb-5 sm:mb-6 min-w-0 whitespace-nowrap overflow-hidden"
            >
              <button
                type="button"
                onClick={() => setSelectedServerId(null)}
                className="inline-flex items-center gap-1.5 h-9 px-2 sm:px-2.5 -ml-2 sm:-ml-2.5 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.05] whitespace-nowrap shrink-0 transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-400"
              >
                <ArrowLeft className="w-4 h-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                <span className="hidden sm:inline">Biblioteka serwerów</span>
                <span className="sm:hidden">Serwery</span>
              </button>

              <span aria-hidden="true" className="text-zinc-600 shrink-0 select-none">
                /
              </span>

              <span className="inline-flex items-center gap-1.5 sm:gap-2 h-9 px-2 sm:px-2.5 text-zinc-100 font-bold min-w-0 max-w-[220px] sm:max-w-[300px]">
                {(() => {
                  const ServerIcon = getServerSymbolIcon(selectedServer.symbolId);
                  return (
                    <ServerIcon
                      className="w-4 h-4 text-zinc-300 shrink-0"
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                  );
                })()}
                <span className="truncate">{selectedServer.name}</span>
              </span>
            </nav>

            <header className="flex items-baseline justify-between gap-4 mb-6 sm:mb-8">
              <div className="flex items-baseline gap-3">
                <h1 className="text-xl font-bold tracking-[-0.01em] text-zinc-100">
                  Sety
                </h1>
                {selectedServer.sets.length > 0 && (
                  <span className="text-xs text-zinc-500 tabular-nums">
                    {formatPolishCount(selectedServer.sets.length, 'set', 'sety', 'setów')}
                  </span>
                )}
              </div>
            </header>

            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 2xl:grid-cols-7 gap-3 sm:gap-4">
              {selectedServer.sets.map((setItem, index) => {
                const SetIcon = getServerSymbolIcon(setItem.symbolId ?? 'layers');

                return (
                  <motion.article
                    key={setItem.id}
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{
                      duration: 0.22,
                      delay: Math.min(index * 0.03, 0.24),
                      ease: [0.22, 1, 0.36, 1],
                    }}
                    className="ui-stroke-card group relative aspect-square rounded-xl bg-[#14171F]/90 border border-white/[0.07] hover:bg-[#171B24]"
                  >
                    <button
                      type="button"
                      onClick={() => setSelectedSetId(setItem.id)}
                      aria-label={`Otwórz set ${setItem.name}`}
                      className="w-full h-full rounded-xl p-4 sm:p-5 flex flex-col items-center justify-center text-center gap-3 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#668CFF]"
                    >
                      <span className="inline-flex items-center justify-center w-12 h-12 rounded-xl bg-white/[0.05] border border-white/[0.06] text-zinc-200 group-hover:bg-[#668CFF]/12 group-hover:border-[#668CFF]/35 group-hover:text-[#8BA8FF] group-hover:scale-105 transition-all duration-200 shrink-0">
                        <SetIcon className="w-6 h-6" strokeWidth={1.75} aria-hidden="true" />
                      </span>
                      <span className="w-full h-11 px-1 flex items-center justify-center">
                        <span className="text-sm sm:text-base font-bold text-zinc-50 leading-snug break-words line-clamp-2">
                          {setItem.name}
                        </span>
                      </span>
                    </button>

                    <div className="absolute top-2 right-2 z-10 flex items-center gap-0.5 opacity-100 md:opacity-0 md:group-hover:opacity-100 md:group-focus-within:opacity-100 transition-opacity duration-150">
                      <button
                        type="button"
                        onClick={(event) => {
                          event.stopPropagation();
                          handleDuplicateSet(selectedServer.id, setItem);
                        }}
                        title="Duplikuj set"
                        aria-label={`Duplikuj set: ${setItem.name}`}
                        className="ui-btn-icon inline-flex items-center justify-center w-8 h-8 rounded-lg text-zinc-400 hover:text-zinc-100 bg-[#14171F]/85 md:bg-transparent hover:bg-white/[0.08] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#668CFF]"
                      >
                        <Copy className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" />
                      </button>
                      {servers.length > 1 && (
                        <button
                          type="button"
                          onClick={(event) => {
                            event.stopPropagation();
                            openMoveSetModal(selectedServer.id, setItem);
                          }}
                          title="Przenieś do innego serwera"
                          aria-label={`Przenieś set ${setItem.name} do innego serwera`}
                          className="ui-btn-icon inline-flex items-center justify-center w-8 h-8 rounded-lg text-zinc-400 hover:text-zinc-100 bg-[#14171F]/85 md:bg-transparent hover:bg-white/[0.08] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#668CFF]"
                        >
                          <FolderInput className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={(event) => {
                          event.stopPropagation();
                          openEditSetModal(selectedServer.id, setItem);
                        }}
                        title="Edytuj nazwę i ikonę"
                        aria-label={`Edytuj nazwę i ikonę setu: ${setItem.name}`}
                        className="ui-btn-icon inline-flex items-center justify-center w-8 h-8 rounded-lg text-zinc-400 hover:text-zinc-100 bg-[#14171F]/85 md:bg-transparent hover:bg-white/[0.08] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#668CFF]"
                      >
                        <Pencil className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={(event) => {
                          event.stopPropagation();
                          openDeleteSetModal(selectedServer.id, setItem);
                        }}
                        title="Usuń set"
                        aria-label={`Usuń set: ${setItem.name}`}
                        className="ui-btn-icon inline-flex items-center justify-center w-8 h-8 rounded-lg text-zinc-400 hover:text-red-400 bg-[#14171F]/85 md:bg-transparent hover:bg-red-500/10 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-400"
                      >
                        <Trash2 className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" />
                      </button>
                    </div>
                  </motion.article>
                );
              })}

              {/* Create new set square */}
              <button
                type="button"
                onClick={() => openCreateSetModal(selectedServer.id)}
                className="ui-stroke-hover group aspect-square rounded-xl border border-dashed border-white/[0.14] hover:bg-[#668CFF]/[0.05] p-4 sm:p-5 flex flex-col items-center justify-center gap-3 text-zinc-400 hover:text-zinc-100 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#668CFF]"
              >
                <span className="inline-flex items-center justify-center w-12 h-12 rounded-xl bg-white/[0.05] group-hover:bg-[#668CFF]/15 group-hover:text-[#8BA8FF] group-hover:scale-105 transition-all duration-200 shrink-0">
                  <Plus className="w-5 h-5" strokeWidth={1.75} aria-hidden="true" />
                </span>
                <span className="w-full h-11 flex items-center justify-center text-sm font-medium whitespace-nowrap">
                  Nowy set
                </span>
              </button>
            </div>

            {/* AI Set Generator below sets */}
            <AiSetGeneratorPanel
              serverName={selectedServer.name}
              onSetsGenerated={(generatedSets) =>
                handleSetsGenerated(selectedServer.id, generatedSets)
              }
            />
          </div>
        ) : (
          /* Minecraft Server Library */
          <div>
            <header className="flex items-baseline justify-between gap-4 mb-6 sm:mb-8">
              <div className="flex items-baseline gap-3">
                <h1 className="text-xl font-bold tracking-[-0.01em] text-zinc-100">
                  Biblioteka serwerów
                </h1>
                {servers.length > 0 && (
                  <span className="text-xs text-zinc-500 tabular-nums">
                    {formatPolishCount(servers.length, 'serwer', 'serwery', 'serwerów')}
                  </span>
                )}
              </div>
            </header>

            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 2xl:grid-cols-7 gap-3 sm:gap-4">
              {servers.map((server, index) => {
                const SymbolIcon = getServerSymbolIcon(server.symbolId);

                return (
                  <motion.article
                    key={server.id}
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{
                      duration: 0.22,
                      delay: Math.min(index * 0.03, 0.24),
                      ease: [0.22, 1, 0.36, 1],
                    }}
                    className="ui-stroke-card group relative aspect-square rounded-xl bg-[#14171F]/90 border border-white/[0.07] hover:bg-[#171B24]"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedSetId(null);
                        setSelectedServerId(server.id);
                      }}
                      aria-label={`Otwórz sety serwera ${server.name}`}
                      className="w-full h-full rounded-xl p-4 sm:p-5 flex flex-col items-center justify-center text-center gap-3 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#668CFF]"
                    >
                      <span className="inline-flex items-center justify-center w-12 h-12 rounded-xl bg-white/[0.05] border border-white/[0.06] text-zinc-200 group-hover:bg-[#668CFF]/12 group-hover:border-[#668CFF]/35 group-hover:text-[#8BA8FF] group-hover:scale-105 transition-all duration-200 shrink-0">
                        <SymbolIcon className="w-6 h-6" strokeWidth={1.75} aria-hidden="true" />
                      </span>

                      <span className="w-full h-11 px-1 flex items-center justify-center">
                        <span className="text-sm sm:text-base font-bold text-zinc-50 leading-snug break-words line-clamp-2">
                          {server.name}
                        </span>
                      </span>
                    </button>

                    <div className="absolute top-2 right-2 z-10 flex items-center gap-1 opacity-100 md:opacity-0 md:group-hover:opacity-100 md:group-focus-within:opacity-100 transition-opacity duration-150">
                      <button
                        type="button"
                        onClick={(event) => {
                          event.stopPropagation();
                          openEditServerModal(server);
                        }}
                        title="Edytuj nazwę i ikonę"
                        aria-label={`Edytuj nazwę i ikonę serwera: ${server.name}`}
                        className="ui-btn-icon inline-flex items-center justify-center w-8 h-8 rounded-lg text-zinc-400 hover:text-zinc-100 bg-[#14171F]/85 md:bg-transparent hover:bg-white/[0.08] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#668CFF]"
                      >
                        <Pencil className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={(event) => {
                          event.stopPropagation();
                          openDeleteServerModal(server);
                        }}
                        title="Usuń serwer"
                        aria-label={`Usuń serwer: ${server.name}`}
                        className="ui-btn-icon inline-flex items-center justify-center w-8 h-8 rounded-lg text-zinc-400 hover:text-red-400 bg-[#14171F]/85 md:bg-transparent hover:bg-red-500/10 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-400"
                      >
                        <Trash2 className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" />
                      </button>
                    </div>
                  </motion.article>
                );
              })}

              {/* Create new server square */}
              <button
                type="button"
                onClick={openCreateServerModal}
                className="ui-stroke-hover group aspect-square rounded-xl border border-dashed border-white/[0.14] hover:bg-[#668CFF]/[0.05] p-4 sm:p-5 flex flex-col items-center justify-center gap-3 text-zinc-400 hover:text-zinc-100 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#668CFF]"
              >
                <span className="inline-flex items-center justify-center w-12 h-12 rounded-xl bg-white/[0.05] group-hover:bg-[#668CFF]/15 group-hover:text-[#8BA8FF] group-hover:scale-105 transition-all duration-200 shrink-0">
                  <Plus className="w-5 h-5" strokeWidth={1.75} aria-hidden="true" />
                </span>
                <span className="w-full h-11 flex items-center justify-center text-sm font-medium whitespace-nowrap">
                  Nowy serwer
                </span>
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Create / Edit / Delete Modal */}
      <AnimatePresence>
      {modal && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          role="dialog"
          aria-modal="true"
          aria-labelledby="creator-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-[2px]"
          onClick={(event) => {
            if (event.target === event.currentTarget) {
              closeModal();
            }
          }}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: 6 }}
            transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
            className={`w-full rounded-xl bg-[#161A22] border border-white/[0.1] p-5 sm:p-6 shadow-2xl max-h-[90vh] overflow-y-auto ${
              isDeleteModal ? 'max-w-sm' : 'max-w-md'
            }`}
          >
            <div className="flex items-center justify-between gap-4 mb-5">
              <h2
                id="creator-modal-title"
                className="text-base font-bold text-zinc-100"
              >
                {modalTitle}
              </h2>
              <button
                type="button"
                onClick={closeModal}
                aria-label="Zamknij"
                className="inline-flex items-center justify-center w-8 h-8 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.06] transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-400"
              >
                <X className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" />
              </button>
            </div>

            {isDeleteModal ? (
              <div className="space-y-5">
                <p className="text-sm text-zinc-300 leading-relaxed">
                  {modal.kind === 'delete-server' ? (
                    <>
                      Czy na pewno chcesz usunąć cały serwer{' '}
                      <span className="font-bold text-zinc-100">{modal.server.name}</span> wraz ze
                      wszystkimi jego setami? Tej operacji nie można cofnąć.
                    </>
                  ) : (
                    <>
                      Czy na pewno chcesz usunąć set{' '}
                      <span className="font-bold text-zinc-100">{modal.setItem.name}</span> wraz ze
                      wszystkimi itemami w slotach? Tej operacji nie można cofnąć.
                    </>
                  )}
                </p>

                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={closeModal}
                    className="min-h-[40px] px-4 py-2 rounded-lg text-sm font-medium text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.05] whitespace-nowrap shrink-0 transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-400"
                  >
                    Anuluj
                  </button>
                  <button
                    type="button"
                    onClick={handleConfirmDelete}
                    className="min-h-[40px] px-4 py-2 rounded-lg text-sm font-medium bg-red-600 text-white hover:bg-red-500 whitespace-nowrap shrink-0 transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-400"
                  >
                    {modal.kind === 'delete-server' ? 'Usuń serwer' : 'Usuń set'}
                  </button>
                </div>
              </div>
            ) : isMoveSetModal ? (
              <form onSubmit={handleConfirmMoveSet} className="space-y-5">
                <p className="text-sm text-zinc-300 leading-relaxed">
                  Wybierz serwer docelowy dla setu{' '}
                  <span className="font-bold text-zinc-100">{modal.setItem.name}</span>.
                </p>

                <div className="space-y-2 max-h-60 overflow-y-auto">
                  {servers
                    .filter((server) => server.id !== modal.sourceServerId)
                    .map((server) => {
                      const DestIcon = getServerSymbolIcon(server.symbolId);
                      const isSelected = targetServerId === server.id;
                      return (
                        <button
                          key={server.id}
                          type="button"
                          onClick={() => setTargetServerId(server.id)}
                          className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-lg border text-left transition-colors cursor-pointer ${
                            isSelected
                              ? 'bg-[#668CFF]/15 border-[#668CFF]/60 text-zinc-50'
                              : 'bg-[#0E1014] border-white/[0.08] text-zinc-300 hover:border-white/[0.2] hover:text-zinc-100'
                          }`}
                        >
                          <DestIcon className="w-4 h-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                          <span className="text-sm font-medium truncate flex-1">{server.name}</span>
                          <span className="text-xs text-zinc-500 tabular-nums shrink-0">
                            {formatPolishCount(server.sets.length, 'set', 'sety', 'setów')}
                          </span>
                        </button>
                      );
                    })}
                </div>

                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={closeModal}
                    className="min-h-[40px] px-4 py-2 rounded-lg text-sm font-medium text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.05] whitespace-nowrap shrink-0 transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-400"
                  >
                    Anuluj
                  </button>
                  <button
                    type="submit"
                    disabled={!targetServerId}
                    className="min-h-[40px] px-4 py-2 rounded-lg text-sm font-medium bg-zinc-100 text-zinc-950 hover:bg-white disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap shrink-0 transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-400"
                  >
                    Przenieś set
                  </button>
                </div>
              </form>
            ) : (
              <form onSubmit={handleFormSubmit} className="space-y-5">
                <div>
                  <label
                    htmlFor="creator-name-input"
                    className="block text-xs font-medium text-zinc-400 mb-2"
                  >
                    Podaj nazwę
                  </label>
                  <input
                    ref={inputRef}
                    id="creator-name-input"
                    type="text"
                    value={nameInput}
                    onChange={(event) => setNameInput(event.target.value)}
                    placeholder={modalPlaceholder}
                    maxLength={80}
                    autoComplete="off"
                    className="w-full min-h-[42px] px-3.5 py-2 rounded-lg bg-[#0E1014] border border-white/[0.1] text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-zinc-400 transition-colors duration-150"
                  />
                </div>

                {/* Icon Picker below name */}
                <div>
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <span className="text-xs font-medium text-zinc-400">
                      Wybierz ikonę
                    </span>
                    <button
                      type="button"
                      onClick={() => setSymbolInput(getRandomServerSymbolId(symbolInput))}
                      className="inline-flex items-center gap-1.5 px-2 py-1 rounded-md text-xs font-medium text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.06] transition-colors cursor-pointer"
                    >
                      <Shuffle className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                      <span>Losuj</span>
                    </button>
                  </div>

                  <div
                    role="radiogroup"
                    aria-label="Wybierz ikonę"
                    className="grid grid-cols-6 sm:grid-cols-8 gap-1.5 max-h-48 overflow-y-auto p-2 rounded-lg bg-[#0E1014] border border-white/[0.08]"
                  >
                    {SERVER_SYMBOL_LIST.map(({ id, Icon }) => {
                      const isSelected = symbolInput === id;
                      return (
                        <button
                          key={id}
                          type="button"
                          role="radio"
                          aria-checked={isSelected}
                          aria-label={`Ikona ${id}`}
                          onClick={() => setSymbolInput(id)}
                          className={`aspect-square rounded-lg flex items-center justify-center transition-colors duration-100 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-300 ${
                            isSelected
                              ? 'bg-zinc-100 text-zinc-950'
                              : 'text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.07]'
                          }`}
                        >
                          <Icon className="w-4 h-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={closeModal}
                    className="min-h-[40px] px-4 py-2 rounded-lg text-sm font-medium text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.05] whitespace-nowrap shrink-0 transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-400"
                  >
                    Anuluj
                  </button>
                  <button
                    type="submit"
                    disabled={!trimmedName}
                    className="ui-btn-shimmer min-h-[40px] px-4 py-2 rounded-lg text-sm font-medium bg-zinc-100 text-zinc-950 hover:bg-white disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-400"
                  >
                    {modalSubmitLabel}
                  </button>
                </div>
              </form>
            )}
          </motion.div>
        </motion.div>
      )}
      </AnimatePresence>
    </section>
  );
}
