import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  FileAudio,
  LayoutList,
  Play,
  Search,
  Square,
  Table2,
  Volume2,
} from 'lucide-react';
import {
  TestItem,
  TestModuleKey,
  TestSetId,
} from '../../types/scoring';
import {
  TEST_LEVELS_24,
  getTestLevelSpec,
} from '../../lib/test-catalog-preview';

interface AdminTestContentTabProps {
  selectedSetId: TestSetId;
  onSelectSetId: (setId: TestSetId) => void;
  selectedModuleKey: TestModuleKey;
  onSelectModuleKey: (moduleKey: TestModuleKey) => void;
  items: TestItem[];
  loadingItems: boolean;
  isPreviewFallback: boolean;
  onJumpToAudio?: () => void;
}

const TEST_SETS: TestSetId[] = ['Set 1', 'Set 2', 'Set 3'];
const TEST_MODULES: Array<{
  key: TestModuleKey;
  label: string;
  badge: string;
  accent: string;
}> = [
  {
    key: 'green_test',
    label: 'Green Test',
    badge: 'Focus',
    accent: 'border-emerald-300 bg-emerald-50 text-emerald-800',
  },
  {
    key: 'red_test',
    label: 'Red Test',
    badge: 'Improv',
    accent: 'border-red-300 bg-red-50 text-red-800',
  },
  {
    key: 'blue_test',
    label: 'Blue Test',
    badge: 'Observe',
    accent: 'border-sky-300 bg-sky-50 text-sky-800',
  },
];

const MODE_OPTIONS = [1, 2, 3, 4, 5, 6, 7, 8].map((mode) => {
  const firstLevel = TEST_LEVELS_24.find((l) => l.mode === mode);
  return {
    mode,
    dimension: firstLevel?.dimension ?? `${mode - 1}D`,
    language: firstLevel?.language ?? (mode <= 4 ? 'en' : 'vi'),
  };
});

export const AdminTestContentTab: React.FC<AdminTestContentTabProps> = ({
  selectedSetId,
  onSelectSetId,
  selectedModuleKey,
  onSelectModuleKey,
  items,
  loadingItems,
  isPreviewFallback,
  onJumpToAudio,
}) => {
  const [selectedMode, setSelectedMode] = useState<number | 'all'>('all');
  const [selectedLevel, setSelectedLevel] = useState<number | 'all'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [viewMode, setViewMode] = useState<'grouped' | 'table'>('grouped');
  const [expandedLevels, setExpandedLevels] = useState<Record<number, boolean>>(
    () => ({ 1: true, 2: true, 3: true })
  );

  // Inline item audio preview
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playingItemId, setPlayingItemId] = useState<string | null>(null);

  const stopAudio = useCallback(() => {
    if (audioRef.current) {
      try {
        audioRef.current.pause();
        audioRef.current.currentTime = 0;
      } catch {
        // Ignore cleanup errors
      }
      audioRef.current = null;
    }
    setPlayingItemId(null);
  }, []);

  useEffect(() => {
    return () => {
      stopAudio();
    };
  }, [stopAudio]);

  useEffect(() => {
    stopAudio();
  }, [selectedModuleKey, selectedSetId, stopAudio]);

  const handleToggleItemAudio = (item: TestItem) => {
    if (!item.audioUrl) return;
    if (playingItemId === item.id) {
      stopAudio();
      return;
    }
    stopAudio();
    const audio = new Audio(item.audioUrl);
    audioRef.current = audio;
    setPlayingItemId(item.id);
    const cleanup = () => {
      if (audioRef.current === audio) {
        audioRef.current = null;
        setPlayingItemId(null);
      }
    };
    audio.addEventListener('ended', cleanup, { once: true });
    audio.addEventListener('error', cleanup, { once: true });
    audio.play().catch(cleanup);
  };

  // Available levels given selectedMode
  const levelOptions = useMemo(() => {
    if (selectedMode === 'all') return TEST_LEVELS_24;
    return TEST_LEVELS_24.filter((spec) => spec.mode === selectedMode);
  }, [selectedMode]);

  const handleModeChange = (nextMode: number | 'all') => {
    setSelectedMode(nextMode);
    if (nextMode !== 'all' && selectedLevel !== 'all') {
      const spec = getTestLevelSpec(selectedLevel);
      if (spec.mode !== nextMode) {
        setSelectedLevel('all');
      }
    }
  };

  // Filter items
  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return items.filter((item) => {
      if (selectedMode !== 'all' && item.mode !== selectedMode) return false;
      if (selectedLevel !== 'all' && item.level !== selectedLevel) return false;
      if (!q) return true;

      if (item.itemUid.toLowerCase().includes(q)) return true;
      if (item.sourceGreenItemUid?.toLowerCase().includes(q)) return true;
      if (item.sentenceEn?.toLowerCase().includes(q)) return true;
      if (item.sentenceVi?.toLowerCase().includes(q)) return true;
      if (item.promptTextForTts.toLowerCase().includes(q)) return true;
      if (
        item.hints?.some(
          (h) =>
            h.text.toLowerCase().includes(q) ||
            h.translation?.toLowerCase().includes(q) ||
            h.category.toLowerCase().includes(q) ||
            h.detail?.toLowerCase().includes(q)
        )
      ) {
        return true;
      }
      return false;
    });
  }, [items, searchQuery, selectedLevel, selectedMode]);

  // Group filtered items by level
  const groupedByLevel = useMemo(() => {
    const map = new Map<number, TestItem[]>();
    for (const item of filteredItems) {
      const list = map.get(item.level) ?? [];
      list.push(item);
      map.set(item.level, list);
    }
    return Array.from(map.entries()).sort((a, b) => a[0] - b[0]);
  }, [filteredItems]);

  const audioReadyCount = useMemo(
    () => items.filter((i) => Boolean(i.audioUrl)).length,
    [items]
  );

  const toggleLevelExpanded = (level: number) => {
    setExpandedLevels((prev) => ({
      ...prev,
      [level]: !prev[level],
    }));
  };

  const expandAllLevels = () => {
    const next: Record<number, boolean> = {};
    for (const [lvl] of groupedByLevel) {
      next[lvl] = true;
    }
    setExpandedLevels(next);
  };

  const collapseAllLevels = () => {
    setExpandedLevels({});
  };

  const isFiltering =
    selectedMode !== 'all' ||
    selectedLevel !== 'all' ||
    searchQuery.trim().length > 0;

  return (
    <div className="space-y-3" data-testid="admin-content-tab">
      {/* Scope & Filters Card */}
      <section className="rounded-xl border border-slate-200/80 bg-white shadow-sm overflow-hidden">
        <div className="min-h-10 px-4 py-2.5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-sm font-semibold text-slate-900">
              Test Content Catalog
            </h2>
            <p className="text-[11px] text-slate-500">
              Browse all test items across Sets 1–3, Green / Red / Blue modules,
              Modes 1–8, and Levels 1–24 (24 questions/set · 216 total items across 9 packages)
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <span
              className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-semibold ${
                isPreviewFallback
                  ? 'border-amber-200 bg-amber-50 text-amber-800'
                  : 'border-emerald-200 bg-emerald-50 text-emerald-800'
              }`}
            >
              {isPreviewFallback ? 'Preview Catalog' : 'Approved (DB)'}
            </span>
            <span className="inline-flex items-center rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono text-[11px] font-semibold text-slate-700 tabular-nums">
              {filteredItems.length} / {items.length} items
            </span>
          </div>
        </div>

        <div className="p-4 space-y-3">
          {/* Row 1: Set & Module */}
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="space-y-1">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Test Set
              </div>
              <div
                role="group"
                aria-label="Content filter test set"
                className="inline-flex flex-wrap items-center gap-1.5"
              >
                {TEST_SETS.map((setId) => (
                  <button
                    key={setId}
                    type="button"
                    aria-pressed={selectedSetId === setId}
                    onClick={() => onSelectSetId(setId)}
                    className={`px-3 py-1.5 rounded-lg border text-xs font-semibold transition-colors ${
                      selectedSetId === setId
                        ? 'border-red-300 bg-red-50 text-red-800'
                        : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-white hover:text-slate-900'
                    }`}
                  >
                    {setId}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Test Module
              </div>
              <div
                role="group"
                aria-label="Content filter test module"
                className="inline-flex flex-wrap items-center gap-1.5"
              >
                {TEST_MODULES.map((mod) => (
                  <button
                    key={mod.key}
                    type="button"
                    aria-pressed={selectedModuleKey === mod.key}
                    onClick={() => onSelectModuleKey(mod.key)}
                    className={`px-3 py-1.5 rounded-lg border text-xs font-semibold transition-colors ${
                      selectedModuleKey === mod.key
                        ? mod.accent
                        : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-white hover:text-slate-900'
                    }`}
                  >
                    {mod.label}{' '}
                    <span className="opacity-70 font-normal">({mod.badge})</span>
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Row 2: Mode, Level, Search, View Toggle */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-2.5 pt-2 border-t border-slate-100">
            <div className="lg:col-span-3 space-y-1">
              <label
                htmlFor="content-mode-filter"
                className="block text-[11px] font-semibold text-slate-600"
              >
                Mode / Dimension
              </label>
              <select
                id="content-mode-filter"
                value={selectedMode === 'all' ? 'all' : String(selectedMode)}
                onChange={(e) =>
                  handleModeChange(
                    e.target.value === 'all' ? 'all' : Number(e.target.value)
                  )
                }
                className="w-full px-2.5 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:bg-white focus:border-red-700"
              >
                <option value="all">All Modes (1–8)</option>
                {MODE_OPTIONS.map((m) => (
                  <option key={m.mode} value={m.mode}>
                    Mode {m.mode} · {m.dimension} ({m.language.toUpperCase()})
                  </option>
                ))}
              </select>
            </div>

            <div className="lg:col-span-3 space-y-1">
              <label
                htmlFor="content-level-filter"
                className="block text-[11px] font-semibold text-slate-600"
              >
                Level
              </label>
              <select
                id="content-level-filter"
                value={selectedLevel === 'all' ? 'all' : String(selectedLevel)}
                onChange={(e) =>
                  setSelectedLevel(
                    e.target.value === 'all' ? 'all' : Number(e.target.value)
                  )
                }
                className="w-full px-2.5 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:bg-white focus:border-red-700"
              >
                <option value="all">
                  All Levels ({levelOptions.length})
                </option>
                {levelOptions.map((spec) => (
                  <option key={spec.level} value={spec.level}>
                    L{spec.level} · M{spec.mode} ({spec.dimension}) ·{' '}
                    {spec.handFlowName}
                  </option>
                ))}
              </select>
            </div>

            <div className="lg:col-span-4 space-y-1">
              <label
                htmlFor="content-search-input"
                className="block text-[11px] font-semibold text-slate-600"
              >
                Search Items
              </label>
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="content-search-input"
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search UID, EN/VI sentence, or Red hints..."
                  className="w-full pl-8 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-red-700"
                />
              </div>
            </div>

            <div className="lg:col-span-2 space-y-1">
              <span className="block text-[11px] font-semibold text-slate-600">
                Layout
              </span>
              <div
                role="group"
                aria-label="Content layout view"
                className="inline-flex w-full items-center p-0.5 bg-slate-100 rounded-lg border border-slate-200"
              >
                <button
                  type="button"
                  aria-pressed={viewMode === 'grouped'}
                  onClick={() => setViewMode('grouped')}
                  className={`flex-1 inline-flex items-center justify-center gap-1 px-2 py-1 text-xs font-semibold rounded-md transition-colors ${
                    viewMode === 'grouped'
                      ? 'bg-white text-red-800 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <LayoutList className="w-3.5 h-3.5" />
                  <span>Grouped</span>
                </button>
                <button
                  type="button"
                  aria-pressed={viewMode === 'table'}
                  onClick={() => setViewMode('table')}
                  className={`flex-1 inline-flex items-center justify-center gap-1 px-2 py-1 text-xs font-semibold rounded-md transition-colors ${
                    viewMode === 'table'
                      ? 'bg-white text-red-800 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Table2 className="w-3.5 h-3.5" />
                  <span>Table</span>
                </button>
              </div>
            </div>
          </div>

          {/* Summary Bar */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 text-xs">
            <div className="flex flex-wrap items-center gap-3 text-slate-600">
              <span>
                Package:{' '}
                <strong className="text-slate-900">
                  {selectedSetId} ·{' '}
                  {TEST_MODULES.find((m) => m.key === selectedModuleKey)?.label}
                </strong>
              </span>
              <span className="text-slate-300">|</span>
              <span className="inline-flex items-center gap-1">
                <FileAudio className="w-3.5 h-3.5 text-emerald-600" />
                <span>
                  Audio Ready: <strong className="font-mono">{audioReadyCount}</strong>
                </span>
              </span>
              <span className="inline-flex items-center gap-1">
                <Volume2 className="w-3.5 h-3.5 text-amber-600" />
                <span>
                  Manual Read Direct:{' '}
                  <strong className="font-mono">
                    {Math.max(0, items.length - audioReadyCount)}
                  </strong>
                </span>
              </span>
            </div>

            <div className="flex items-center gap-2">
              {viewMode === 'grouped' && groupedByLevel.length > 0 && (
                <>
                  <button
                    type="button"
                    onClick={expandAllLevels}
                    className="text-[11px] font-semibold text-slate-600 hover:text-slate-900 underline-offset-2 hover:underline"
                  >
                    Expand all
                  </button>
                  <span className="text-slate-300">·</span>
                  <button
                    type="button"
                    onClick={collapseAllLevels}
                    className="text-[11px] font-semibold text-slate-600 hover:text-slate-900 underline-offset-2 hover:underline"
                  >
                    Collapse all
                  </button>
                </>
              )}
              {onJumpToAudio && (
                <button
                  type="button"
                  onClick={onJumpToAudio}
                  className="ml-1 px-2.5 py-1 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-[11px] font-semibold text-slate-700 transition-colors"
                >
                  Manage Narration Audio →
                </button>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Items List / Table */}
      {loadingItems ? (
        <div className="rounded-xl border border-slate-200/80 bg-white p-8 text-center text-xs text-slate-500">
          Loading {selectedSetId} test catalog across 24 levels...
        </div>
      ) : filteredItems.length === 0 ? (
        <div className="rounded-xl border border-slate-200/80 bg-white p-8 text-center space-y-2">
          <div className="text-xs font-semibold text-slate-700">
            No test items match your current filters.
          </div>
          {isFiltering && (
            <button
              type="button"
              onClick={() => {
                setSelectedMode('all');
                setSelectedLevel('all');
                setSearchQuery('');
              }}
              className="px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-slate-700"
            >
              Reset Filters
            </button>
          )}
        </div>
      ) : viewMode === 'grouped' ? (
        <div className="space-y-2">
          {groupedByLevel.map(([level, levelItems]) => {
            const spec = getTestLevelSpec(level);
            const isExpanded = isFiltering || Boolean(expandedLevels[level]);
            const levelAudioCount = levelItems.filter((i) =>
              Boolean(i.audioUrl)
            ).length;

            return (
              <section
                key={level}
                className="rounded-xl border border-slate-200/80 bg-white shadow-sm overflow-hidden"
              >
                <button
                  type="button"
                  onClick={() => toggleLevelExpanded(level)}
                  aria-expanded={isExpanded}
                  className="w-full px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-left hover:bg-slate-50/80 transition-colors"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    {isExpanded ? (
                      <ChevronDown className="w-4 h-4 text-slate-500 shrink-0" />
                    ) : (
                      <ChevronRight className="w-4 h-4 text-slate-500 shrink-0" />
                    )}
                    <span className="font-display text-xs font-bold text-slate-900">
                      Level {spec.level}
                    </span>
                    <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-700">
                      M{spec.mode} · {spec.dimension}
                    </span>
                    <span
                      className={`rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase ${
                        spec.language === 'en'
                          ? 'bg-sky-50 text-sky-800 border border-sky-200'
                          : 'bg-violet-50 text-violet-800 border border-violet-200'
                      }`}
                    >
                      {spec.language}
                    </span>
                    <span className="text-xs font-medium text-slate-700">
                      {spec.handFlowName}
                    </span>
                    <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">
                      {spec.flowType}
                    </span>
                    <span className="font-mono text-[10px] text-slate-500">
                      CVR {spec.cvrOhm}Ω · CCI {spec.cciA}A
                    </span>
                  </div>

                  <div className="flex items-center gap-2 text-[11px] font-mono text-slate-500">
                    <span>{levelItems.length} items</span>
                    <span className="text-slate-300">·</span>
                    <span
                      className={
                        levelAudioCount === levelItems.length
                          ? 'text-emerald-700 font-semibold'
                          : 'text-amber-700'
                      }
                    >
                      {levelAudioCount}/{levelItems.length} audio
                    </span>
                  </div>
                </button>

                {isExpanded && (
                  <div className="divide-y divide-slate-100 border-t border-slate-100">
                    {levelItems.map((item) => {
                      const isRed = item.moduleKey === 'red_test';
                      const isViFirst = item.promptLanguage === 'vi';
                      const isPlaying = playingItemId === item.id;

                      return (
                        <div
                          key={item.id}
                          className="px-4 py-3 space-y-2 bg-white hover:bg-slate-50/40"
                        >
                          {/* Top metadata row */}
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-mono text-[11px] font-bold text-slate-800">
                                {item.itemUid}
                              </span>
                              <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-slate-600">
                                #{item.orderInLevel}
                              </span>
                              <span
                                className={`rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase ${
                                  item.promptLanguage === 'en'
                                    ? 'bg-sky-50 text-sky-800'
                                    : 'bg-violet-50 text-violet-800'
                                }`}
                              >
                                {item.promptLanguage} prompt
                              </span>
                              <span className="font-mono text-[10px] text-slate-500">
                                CVR {item.cvrOhm}Ω · CCI {item.cciA}A
                              </span>
                              {item.sourceGreenItemUid && (
                                <span className="rounded border border-sky-200 bg-sky-50 px-1.5 py-0.5 font-mono text-[10px] text-sky-800">
                                  Mirror: {item.sourceGreenItemUid}
                                </span>
                              )}
                              <span
                                className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                                  isPreviewFallback
                                    ? 'bg-amber-50 text-amber-800'
                                    : 'bg-emerald-50 text-emerald-800'
                                }`}
                              >
                                {isPreviewFallback ? 'Preview' : 'Approved'}
                              </span>
                            </div>

                            <div className="flex items-center gap-1.5">
                              {item.audioUrl ? (
                                <button
                                  type="button"
                                  onClick={() => handleToggleItemAudio(item)}
                                  className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-[11px] font-semibold text-emerald-800 transition-colors"
                                >
                                  {isPlaying ? (
                                    <>
                                      <Square className="w-3 h-3 fill-current" />
                                      <span>Stop</span>
                                    </>
                                  ) : (
                                    <>
                                      <Play className="w-3 h-3 fill-current" />
                                      <span>Audio Ready</span>
                                    </>
                                  )}
                                </button>
                              ) : (
                                <span className="inline-flex items-center rounded-md border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
                                  Manual Read Direct
                                </span>
                              )}
                            </div>
                          </div>

                          {/* Content body */}
                          {isRed ? (
                            <div className="space-y-1.5">
                              <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                                <span className="rounded bg-red-50 border border-red-200 px-1.5 py-0.5 font-semibold text-red-800">
                                  {item.hintCount ?? item.hints?.length ?? 0}{' '}
                                  {(item.hintCount ?? item.hints?.length ?? 0) === 1
                                    ? 'hint'
                                    : 'hints'}
                                </span>
                                {(item.hintCount ?? item.hints?.length ?? 0) >= 2 && (
                                  <span className="rounded bg-slate-100 border border-slate-200 px-1.5 py-0.5 font-mono text-[10px] text-slate-600">
                                    {item.pauseBetweenHintsSec.toFixed(1)}s pause
                                  </span>
                                )}
                              </div>
                              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                                {(item.hints ?? []).map((hint) => (
                                  <div
                                    key={hint.slot}
                                    className="rounded-lg border border-slate-200/80 bg-slate-50/70 px-2.5 py-2 space-y-1"
                                  >
                                    <div className="flex items-center justify-between gap-1">
                                      <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                                        #{hint.slot} {hint.category}
                                      </span>
                                      {hint.detail && (
                                        <span className="rounded bg-red-100 px-1.5 py-0.5 text-[10px] font-semibold text-red-800">
                                          {hint.detail}
                                        </span>
                                      )}
                                    </div>
                                    <div className="text-xs font-semibold text-slate-900">
                                      {hint.text}
                                    </div>
                                    {hint.translation && (
                                      <div className="text-[11px] text-slate-500">
                                        {hint.translation}
                                      </div>
                                    )}
                                  </div>
                                ))}
                              </div>
                            </div>
                          ) : (
                            <div
                              className="space-y-1"
                              data-prompt-order={
                                isViFirst ? 'vi-first' : 'en-first'
                              }
                            >
                              {isViFirst ? (
                                <>
                                  <div className="flex items-baseline gap-2">
                                    <span className="rounded bg-violet-100 px-1 py-0.5 font-mono text-[10px] font-bold text-violet-800 shrink-0">
                                      VI
                                    </span>
                                    <p className="text-xs font-semibold text-slate-900">
                                      {item.sentenceVi || item.promptTextForTts}
                                    </p>
                                  </div>
                                  {item.sentenceEn && (
                                    <div className="flex items-baseline gap-2">
                                      <span className="rounded bg-slate-100 px-1 py-0.5 font-mono text-[10px] font-semibold text-slate-600 shrink-0">
                                        EN
                                      </span>
                                      <p className="text-xs text-slate-500">
                                        {item.sentenceEn}
                                      </p>
                                    </div>
                                  )}
                                </>
                              ) : (
                                <>
                                  <div className="flex items-baseline gap-2">
                                    <span className="rounded bg-sky-100 px-1 py-0.5 font-mono text-[10px] font-bold text-sky-800 shrink-0">
                                      EN
                                    </span>
                                    <p className="text-xs font-semibold text-slate-900">
                                      {item.sentenceEn || item.promptTextForTts}
                                    </p>
                                  </div>
                                  {item.sentenceVi && (
                                    <div className="flex items-baseline gap-2">
                                      <span className="rounded bg-slate-100 px-1 py-0.5 font-mono text-[10px] font-semibold text-slate-600 shrink-0">
                                        VI
                                      </span>
                                      <p className="text-xs text-slate-500">
                                        {item.sentenceVi}
                                      </p>
                                    </div>
                                  )}
                                </>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            );
          })}
        </div>
      ) : (
        /* Flat Table View */
        <section className="rounded-xl border border-slate-200/80 bg-white shadow-sm overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  <th className="px-3 py-2 whitespace-nowrap">UID</th>
                  <th className="px-3 py-2 whitespace-nowrap">Lvl / Mode</th>
                  <th className="px-3 py-2 whitespace-nowrap">CVR / CCI</th>
                  <th className="px-3 py-2 whitespace-nowrap">Lang</th>
                  <th className="px-3 py-2">
                    {selectedModuleKey === 'red_test'
                      ? 'Red Hints (1–4)'
                      : 'Prompt & Translation'}
                  </th>
                  <th className="px-3 py-2 whitespace-nowrap">Audio</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {filteredItems.map((item) => {
                  const spec = getTestLevelSpec(item.level);
                  const isRed = item.moduleKey === 'red_test';
                  const isViFirst = item.promptLanguage === 'vi';
                  const isPlaying = playingItemId === item.id;

                  return (
                    <tr key={item.id} className="hover:bg-slate-50/70 align-top">
                      <td className="px-3 py-2.5 font-mono text-[11px] font-semibold text-slate-800 whitespace-nowrap">
                        <div>{item.itemUid}</div>
                        {item.sourceGreenItemUid && (
                          <div className="text-[10px] font-normal text-sky-700">
                            ← {item.sourceGreenItemUid}
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        <div className="font-semibold text-slate-800">
                          L{item.level} · M{item.mode}
                        </div>
                        <div className="text-[10px] text-slate-500">
                          {spec.dimension} · {spec.handFlowName}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 font-mono text-[11px] text-slate-600 whitespace-nowrap">
                        {item.cvrOhm}Ω / {item.cciA}A
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase ${
                            item.promptLanguage === 'en'
                              ? 'bg-sky-50 text-sky-800'
                              : 'bg-violet-50 text-violet-800'
                          }`}
                        >
                          {item.promptLanguage}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 min-w-[260px]">
                        {isRed ? (
                          <div className="flex flex-wrap gap-1.5">
                            {(item.hints ?? []).map((h) => (
                              <span
                                key={h.slot}
                                className="inline-flex items-center gap-1 rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[11px] text-slate-800"
                              >
                                <span className="font-mono text-[10px] text-slate-400">
                                  #{h.slot}
                                </span>
                                <span className="font-semibold">{h.text}</span>
                                {h.detail && (
                                  <span className="rounded bg-red-100 px-1 text-[9px] font-semibold text-red-800">
                                    {h.detail}
                                  </span>
                                )}
                              </span>
                            ))}
                          </div>
                        ) : (
                          <div
                            className="space-y-0.5"
                            data-prompt-order={isViFirst ? 'vi-first' : 'en-first'}
                          >
                            <div className="font-semibold text-slate-900">
                              {isViFirst
                                ? item.sentenceVi || item.promptTextForTts
                                : item.sentenceEn || item.promptTextForTts}
                            </div>
                            <div className="text-[11px] text-slate-500">
                              {isViFirst ? item.sentenceEn : item.sentenceVi}
                            </div>
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        {item.audioUrl ? (
                          <button
                            type="button"
                            onClick={() => handleToggleItemAudio(item)}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-[11px] font-semibold text-emerald-800"
                          >
                            {isPlaying ? (
                              <>
                                <Square className="w-3 h-3 fill-current" />
                                <span>Stop</span>
                              </>
                            ) : (
                              <>
                                <Play className="w-3 h-3 fill-current" />
                                <span>Play</span>
                              </>
                            )}
                          </button>
                        ) : (
                          <span className="rounded border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">
                            Manual Read
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
};
