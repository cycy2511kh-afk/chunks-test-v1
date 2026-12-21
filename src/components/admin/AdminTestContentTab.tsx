import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  LayoutList,
  Loader2,
  Pencil,
  Play,
  Search,
  Sparkles,
  Square,
  Table2,
  Upload,
  X,
} from 'lucide-react';
import {
  RedHintItem,
  TestItem,
  TestModuleKey,
  TestSetId,
} from '../../types/scoring';
import {
  audioPlaybackController,
  cancelBrowserSpeechSynthesis,
  stopAllAudio,
} from '../../lib/audio-playback-controller';
import { UpdateTestItemContentInput } from '../../lib/data-store';
import {
  TEST_LEVELS_24,
  getTestLevelSpec,
  stripPosPrefix,
} from '../../lib/test-catalog-preview';

interface AdminTestContentTabProps {
  selectedSetId: TestSetId;
  onSelectSetId: (setId: TestSetId) => void;
  selectedModuleKey: TestModuleKey;
  onSelectModuleKey: (moduleKey: TestModuleKey) => void;
  items: TestItem[];
  loadingItems: boolean;
  isPreviewFallback: boolean;
  onGenerateItemAudio: (item: TestItem) => Promise<TestItem>;
  onUploadItemAudio: (item: TestItem, file: File) => Promise<TestItem>;
  onSaveItemContent: (
    item: TestItem,
    input: UpdateTestItemContentInput
  ) => Promise<TestItem>;
}

interface BatchFailure {
  itemUid: string;
  error: string;
}

interface BatchProgressState {
  running: boolean;
  done: number;
  total: number;
  succeeded: number;
  failures: BatchFailure[];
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

function speakFallbackText(
  text: string,
  language: 'en' | 'vi',
  onDone: () => void
): boolean {
  try {
    if (
      typeof window === 'undefined' ||
      typeof window.speechSynthesis === 'undefined' ||
      typeof SpeechSynthesisUtterance === 'undefined'
    ) {
      return false;
    }
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = language === 'vi' ? 'vi-VN' : 'en-US';
    utter.rate = 1.0;
    utter.onend = onDone;
    utter.onerror = onDone;
    window.speechSynthesis.speak(utter);
    return true;
  } catch {
    return false;
  }
}

export const AdminTestContentTab: React.FC<AdminTestContentTabProps> = ({
  selectedSetId,
  onSelectSetId,
  selectedModuleKey,
  onSelectModuleKey,
  items,
  loadingItems,
  isPreviewFallback,
  onGenerateItemAudio,
  onUploadItemAudio,
  onSaveItemContent,
}) => {
  const [selectedMode, setSelectedMode] = useState<number | 'all'>('all');
  const [selectedLevel, setSelectedLevel] = useState<number | 'all'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [viewMode, setViewMode] = useState<'grouped' | 'table'>('grouped');
  const [expandedLevels, setExpandedLevels] = useState<Record<number, boolean>>(
    () => ({ 1: true, 2: true, 3: true })
  );

  // Per-item action states
  const [generatingItemId, setGeneratingItemId] = useState<string | null>(null);
  const [uploadingItemId, setUploadingItemId] = useState<string | null>(null);
  const [itemActionError, setItemActionError] = useState<string | null>(null);
  const [itemActionSuccess, setItemActionSuccess] = useState<string | null>(
    null
  );

  // Inline edit state
  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const [draftSentenceEn, setDraftSentenceEn] = useState('');
  const [draftSentenceVi, setDraftSentenceVi] = useState('');
  const [draftHints, setDraftHints] = useState<RedHintItem[]>([]);
  const [savingItemId, setSavingItemId] = useState<string | null>(null);

  // Batch TTS generation state
  const [batchState, setBatchState] = useState<BatchProgressState | null>(null);
  const batchRunIdRef = useRef(0);
  const isMountedRef = useRef(true);

  // Inline item audio preview (Audio element or SpeechSynthesis fallback)
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playingItemId, setPlayingItemId] = useState<string | null>(null);

  const stopAudio = useCallback(() => {
    stopAllAudio();
    audioRef.current = null;
    setPlayingItemId(null);
  }, []);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      batchRunIdRef.current += 1;
      stopAudio();
    };
  }, [stopAudio]);

  useEffect(() => {
    batchRunIdRef.current += 1;
    setBatchState(null);
    setEditingItemId(null);
    setItemActionError(null);
    setItemActionSuccess(null);
    stopAudio();
  }, [selectedModuleKey, selectedSetId, stopAudio]);

  const handleToggleItemAudio = (item: TestItem) => {
    if (playingItemId === item.id) {
      stopAudio();
      return;
    }
    stopAudio();
    setItemActionError(null);

    if (item.audioUrl) {
      const lease = audioPlaybackController.claimChannel('admin_preview');
      if (!lease.isCurrent()) {
        lease.release();
        return;
      }
      const audio = new Audio(item.audioUrl);
      audioRef.current = audio;
      lease.registerAudioElement(audio);
      setPlayingItemId(item.id);
      const cleanup = () => {
        lease.release();
        if (audioRef.current === audio) {
          audioRef.current = null;
          setPlayingItemId(null);
        }
      };
      lease.registerStopHandler(() => {
        if (audioRef.current === audio) {
          audioRef.current = null;
          setPlayingItemId(null);
        }
      });
      audio.addEventListener('ended', cleanup, { once: true });
      audio.addEventListener('error', cleanup, { once: true });
      audio.play().catch(cleanup);
      return;
    }

    const fallbackText =
      item.promptTextForTts ||
      (item.promptLanguage === 'vi' ? item.sentenceVi : item.sentenceEn) ||
      '';
    if (!fallbackText.trim()) return;
    const lease = audioPlaybackController.claimChannel('admin_preview');
    if (!lease.isCurrent()) {
      lease.release();
      return;
    }
    setPlayingItemId(item.id);
    lease.registerStopHandler(() => {
      cancelBrowserSpeechSynthesis();
      setPlayingItemId((prev) => (prev === item.id ? null : prev));
    });
    const started = speakFallbackText(
      fallbackText,
      item.promptLanguage,
      () => {
        lease.release();
        setPlayingItemId((prev) => (prev === item.id ? null : prev));
      }
    );
    if (!started) {
      lease.release();
      setPlayingItemId(null);
    }
  };

  const handleStartEdit = (item: TestItem) => {
    setItemActionError(null);
    setItemActionSuccess(null);
    setEditingItemId(item.id);
    setDraftSentenceEn(item.sentenceEn ?? '');
    setDraftSentenceVi(item.sentenceVi ?? '');
    setDraftHints(
      (item.hints ?? []).map((h) => ({
        slot: h.slot,
        category: h.category,
        ...(h.detail ? { detail: h.detail } : {}),
        text: h.text,
        ...(h.translation ? { translation: h.translation } : {}),
        ...(h.placement ? { placement: h.placement } : {}),
      }))
    );
  };

  const handleCancelEdit = () => {
    setEditingItemId(null);
  };

  const getInlineEditValidationError = (item: TestItem): string | null => {
    if (item.moduleKey === 'red_test') {
      const hasValidHint = draftHints.some((h) => {
        const cleaned =
          h.slot === 2
            ? stripPosPrefix(String(h.text ?? '').trim())
            : String(h.text ?? '').trim();
        return cleaned.length > 0;
      });
      if (!hasValidHint) {
        return 'Red test items require at least one non-empty hint.';
      }
      return null;
    }

    if (!draftSentenceEn.trim() && !draftSentenceVi.trim()) {
      return 'Enter an English or Vietnamese sentence before saving.';
    }
    return null;
  };

  const handleSaveEdit = async (item: TestItem) => {
    if (savingItemId) return;
    const validationError = getInlineEditValidationError(item);
    if (validationError) {
      setItemActionError(validationError);
      return;
    }
    setItemActionError(null);
    setItemActionSuccess(null);
    setSavingItemId(item.id);
    try {
      if (item.moduleKey === 'red_test') {
        await onSaveItemContent(item, {
          itemId: item.id,
          hints: draftHints,
        });
      } else {
        await onSaveItemContent(item, {
          itemId: item.id,
          sentenceEn: draftSentenceEn,
          sentenceVi: draftSentenceVi,
        });
      }
      if (!isMountedRef.current) return;
      setEditingItemId(null);
      setItemActionSuccess(`Saved changes for ${item.itemUid}.`);
    } catch (err) {
      if (!isMountedRef.current) return;
      setItemActionError(
        err instanceof Error
          ? err.message
          : `Failed to save ${item.itemUid}.`
      );
    } finally {
      if (isMountedRef.current) {
        setSavingItemId(null);
      }
    }
  };

  const handleSingleGenerateTts = async (item: TestItem) => {
    if (
      item.moduleKey === 'blue_test' ||
      generatingItemId ||
      batchState?.running
    ) {
      return;
    }
    setItemActionError(null);
    setItemActionSuccess(null);
    setGeneratingItemId(item.id);
    try {
      await onGenerateItemAudio(item);
      if (!isMountedRef.current) return;
      setItemActionSuccess(`Generated TTS audio for ${item.itemUid}.`);
    } catch (err) {
      if (!isMountedRef.current) return;
      setItemActionError(
        err instanceof Error
          ? err.message
          : `TTS generation failed for ${item.itemUid}.`
      );
    } finally {
      if (isMountedRef.current) {
        setGeneratingItemId(null);
      }
    }
  };

  const handleSingleUploadAudio = async (
    item: TestItem,
    file: File | undefined
  ) => {
    if (
      !file ||
      item.moduleKey === 'blue_test' ||
      uploadingItemId ||
      batchState?.running
    ) {
      return;
    }
    setItemActionError(null);
    setItemActionSuccess(null);
    setUploadingItemId(item.id);
    try {
      await onUploadItemAudio(item, file);
      if (!isMountedRef.current) return;
      setItemActionSuccess(`Uploaded audio (${file.name}) for ${item.itemUid}.`);
    } catch (err) {
      if (!isMountedRef.current) return;
      setItemActionError(
        err instanceof Error
          ? err.message
          : `Audio upload failed for ${item.itemUid}.`
      );
    } finally {
      if (isMountedRef.current) {
        setUploadingItemId(null);
      }
    }
  };

  const missingAudioItems = useMemo(
    () =>
      selectedModuleKey === 'blue_test'
        ? []
        : items.filter((it) => !it.audioUrl),
    [items, selectedModuleKey]
  );

  const handleGenerateMissingBatch = async () => {
    if (
      selectedModuleKey === 'blue_test' ||
      batchState?.running ||
      missingAudioItems.length === 0
    ) {
      return;
    }

    const queue = [...missingAudioItems];
    const runId = ++batchRunIdRef.current;
    let nextIdx = 0;
    let done = 0;
    let succeeded = 0;
    const failures: BatchFailure[] = [];

    setItemActionError(null);
    setItemActionSuccess(null);
    setBatchState({
      running: true,
      done: 0,
      total: queue.length,
      succeeded: 0,
      failures: [],
    });

    const workerCount = Math.min(2, queue.length);
    const runWorker = async () => {
      while (true) {
        if (!isMountedRef.current || batchRunIdRef.current !== runId) {
          return;
        }
        const currentIndex = nextIdx;
        nextIdx += 1;
        if (currentIndex >= queue.length) return;

        const targetItem = queue[currentIndex];
        try {
          await onGenerateItemAudio(targetItem);
          succeeded += 1;
        } catch (err) {
          failures.push({
            itemUid: targetItem.itemUid,
            error:
              err instanceof Error ? err.message : 'TTS generation failed',
          });
        } finally {
          done += 1;
          if (isMountedRef.current && batchRunIdRef.current === runId) {
            setBatchState({
              running: done < queue.length,
              done,
              total: queue.length,
              succeeded,
              failures: [...failures],
            });
          }
        }
      }
    };

    await Promise.all(Array.from({ length: workerCount }, () => runWorker()));
    if (isMountedRef.current && batchRunIdRef.current === runId) {
      setBatchState({
        running: false,
        done: queue.length,
        total: queue.length,
        succeeded,
        failures: [...failures],
      });
    }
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

  const renderItemActions = (item: TestItem) => {
    const isBlue = item.moduleKey === 'blue_test';
    const isPlaying = playingItemId === item.id;
    const isGenerating = generatingItemId === item.id;
    const isUploading = uploadingItemId === item.id;
    const isEditing = editingItemId === item.id;
    const busy =
      Boolean(batchState?.running) ||
      Boolean(generatingItemId) ||
      Boolean(uploadingItemId);

    return (
      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          data-testid={`play-item-${item.itemUid}`}
          onClick={() => handleToggleItemAudio(item)}
          className={`inline-flex items-center gap-1 px-2 py-1 rounded-md border text-[11px] font-semibold transition-colors whitespace-nowrap ${
            item.audioUrl
              ? 'border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-800'
              : 'border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700'
          }`}
          title={
            item.audioUrl
              ? 'Play attached audio'
              : 'Speak prompt preview via browser TTS'
          }
        >
          {isPlaying ? (
            <>
              <Square className="w-3 h-3 fill-current" />
              <span>Stop</span>
            </>
          ) : (
            <>
              <Play className="w-3 h-3 fill-current" />
              <span>{item.audioUrl ? 'Play' : 'Speak'}</span>
            </>
          )}
        </button>

        {isBlue ? (
          <button
            type="button"
            data-testid={`generate-item-tts-${item.itemUid}`}
            disabled
            className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-sky-200 bg-sky-50 text-[11px] font-medium text-sky-700 opacity-80 cursor-not-allowed whitespace-nowrap"
            title="Blue Test mirrors Green Test audio 1:1"
          >
            <span>Mirrors {item.sourceGreenItemUid ?? 'Green'}</span>
          </button>
        ) : (
          <>
            <button
              type="button"
              data-testid={`generate-item-tts-${item.itemUid}`}
              disabled={busy}
              onClick={() => void handleSingleGenerateTts(item)}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-red-200 bg-red-50 hover:bg-red-100 disabled:opacity-50 disabled:cursor-not-allowed text-[11px] font-semibold text-red-800 transition-colors whitespace-nowrap"
            >
              {isGenerating ? (
                <Loader2 className="w-3 h-3 animate-spin" />
              ) : (
                <Sparkles className="w-3 h-3" />
              )}
              <span>{isGenerating ? 'Generating...' : 'Generate TTS'}</span>
            </button>

            <label
              className={`inline-flex items-center gap-1 px-2 py-1 rounded-md border border-slate-200 bg-slate-50 hover:bg-slate-100 text-[11px] font-semibold text-slate-700 transition-colors whitespace-nowrap ${
                busy ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'
              }`}
            >
              <Upload className="w-3 h-3 text-slate-500" />
              <span>{isUploading ? 'Uploading...' : 'Upload'}</span>
              <input
                type="file"
                accept="audio/*"
                aria-label={`Upload audio for ${item.itemUid}`}
                disabled={busy}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  void handleSingleUploadAudio(item, file);
                }}
                className="sr-only"
              />
            </label>
          </>
        )}

        <button
          type="button"
          data-testid={`edit-item-${item.itemUid}`}
          onClick={() =>
            isEditing ? handleCancelEdit() : handleStartEdit(item)
          }
          className={`inline-flex items-center gap-1 px-2 py-1 rounded-md border text-[11px] font-semibold transition-colors whitespace-nowrap ${
            isEditing
              ? 'border-slate-300 bg-slate-200 text-slate-800'
              : 'border-slate-200 bg-white hover:bg-slate-50 text-slate-700'
          }`}
        >
          <Pencil className="w-3 h-3" />
          <span>{isEditing ? 'Close' : 'Edit'}</span>
        </button>
      </div>
    );
  };

  const renderInlineEditForm = (item: TestItem) => {
    const isRed = item.moduleKey === 'red_test';
    const isSaving = savingItemId === item.id;
    const editValidationError = getInlineEditValidationError(item);

    return (
      <div
        data-testid={`edit-form-${item.itemUid}`}
        className="mt-2 rounded-lg border border-slate-200 bg-slate-50/90 p-3 space-y-2.5"
      >
        {isRed ? (
          <div className="space-y-2">
            <div className="text-[11px] font-semibold text-slate-700">
              Edit Red Hints ({draftHints.length})
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {draftHints.map((hint, idx) => (
                <div
                  key={hint.slot}
                  className="rounded-md border border-slate-200 bg-white p-2 space-y-1.5"
                >
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                    #{hint.slot} {hint.category}
                  </div>
                  <input
                    type="text"
                    aria-label={`Hint ${hint.slot} text`}
                    value={hint.text}
                    onChange={(e) => {
                      const val = e.target.value;
                      setDraftHints((prev) =>
                        prev.map((h, i) => (i === idx ? { ...h, text: val } : h))
                      );
                    }}
                    placeholder="Hint text..."
                    className="w-full px-2 py-1 text-xs bg-slate-50 border border-slate-200 rounded text-slate-900 focus:outline-none focus:bg-white focus:border-red-700"
                  />
                  {hint.slot === 2 && (
                    <input
                      type="text"
                      aria-label="Hint 2 POS detail"
                      value={hint.detail ?? ''}
                      onChange={(e) => {
                        const val = e.target.value;
                        setDraftHints((prev) =>
                          prev.map((h, i) =>
                            i === idx ? { ...h, detail: val } : h
                          )
                        );
                      }}
                      placeholder="POS detail (e.g. Verb)"
                      className="w-full px-2 py-1 text-[11px] bg-slate-50 border border-slate-200 rounded text-slate-700 focus:outline-none focus:bg-white focus:border-red-700"
                    />
                  )}
                  <input
                    type="text"
                    aria-label={`Hint ${hint.slot} translation`}
                    value={hint.translation ?? ''}
                    onChange={(e) => {
                      const val = e.target.value;
                      setDraftHints((prev) =>
                        prev.map((h, i) =>
                          i === idx ? { ...h, translation: val } : h
                        )
                      );
                    }}
                    placeholder="Translation (teacher only)"
                    className="w-full px-2 py-1 text-[11px] bg-slate-50 border border-slate-200 rounded text-slate-600 focus:outline-none focus:bg-white focus:border-red-700"
                  />
                </div>
              ))}
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            <div className="space-y-1">
              <label
                htmlFor={`edit-en-${item.id}`}
                className="block text-[11px] font-semibold text-slate-700"
              >
                English Sentence (EN)
              </label>
              <textarea
                id={`edit-en-${item.id}`}
                rows={2}
                value={draftSentenceEn}
                onChange={(e) => setDraftSentenceEn(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-md text-slate-900 focus:outline-none focus:border-red-700"
              />
            </div>
            <div className="space-y-1">
              <label
                htmlFor={`edit-vi-${item.id}`}
                className="block text-[11px] font-semibold text-slate-700"
              >
                Vietnamese Sentence (VI)
              </label>
              <textarea
                id={`edit-vi-${item.id}`}
                rows={2}
                value={draftSentenceVi}
                onChange={(e) => setDraftSentenceVi(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-md text-slate-900 focus:outline-none focus:border-red-700"
              />
            </div>
          </div>
        )}

        {editValidationError && (
          <p
            role="alert"
            data-testid={`edit-error-${item.itemUid}`}
            className="text-[11px] font-medium text-red-700"
          >
            {editValidationError}
          </p>
        )}

        <div className="flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={handleCancelEdit}
            disabled={isSaving}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-200 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-700"
          >
            <X className="w-3 h-3" />
            <span>Cancel</span>
          </button>
          <button
            type="button"
            data-testid={`save-item-${item.itemUid}`}
            onClick={() => void handleSaveEdit(item)}
            disabled={isSaving || Boolean(editValidationError)}
            className="inline-flex items-center gap-1 px-3 py-1 rounded-md bg-red-700 hover:bg-red-800 disabled:opacity-50 disabled:cursor-not-allowed text-xs font-semibold text-white"
          >
            {isSaving ? (
              <Loader2 className="w-3 h-3 animate-spin" />
            ) : (
              <Check className="w-3 h-3" />
            )}
            <span>{isSaving ? 'Saving...' : 'Save'}</span>
          </button>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-3" data-testid="admin-content-tab">
      {/* Scope & Filters Card */}
      <section className="rounded-xl border border-slate-200/80 bg-white shadow-sm overflow-hidden">
        <div className="min-h-10 px-4 py-2.5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-display text-sm font-semibold text-slate-900">
              Test Content Catalog
            </h2>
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
              {filteredItems.length}/{items.length}
            </span>
            <span className="inline-flex items-center rounded-md border border-emerald-200 bg-emerald-50 px-2 py-0.5 font-mono text-[11px] font-semibold text-emerald-800 tabular-nums">
              {audioReadyCount}/{items.length} audio
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {viewMode === 'grouped' && groupedByLevel.length > 0 && (
              <div className="inline-flex items-center gap-1.5 text-[11px]">
                <button
                  type="button"
                  onClick={expandAllLevels}
                  className="font-semibold text-slate-600 hover:text-slate-900 underline-offset-2 hover:underline"
                >
                  Expand all
                </button>
                <span className="text-slate-300">·</span>
                <button
                  type="button"
                  onClick={collapseAllLevels}
                  className="font-semibold text-slate-600 hover:text-slate-900 underline-offset-2 hover:underline"
                >
                  Collapse all
                </button>
              </div>
            )}

            {selectedModuleKey === 'blue_test' ? (
              <span className="inline-flex items-center rounded-md border border-sky-200 bg-sky-50 px-2 py-1 text-[11px] font-medium text-sky-800">
                Mirrors Green 1:1
              </span>
            ) : (
              <button
                type="button"
                data-testid="generate-missing-tts"
                disabled={
                  loadingItems ||
                  Boolean(batchState?.running) ||
                  missingAudioItems.length === 0
                }
                onClick={() => void handleGenerateMissingBatch()}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-red-700 hover:bg-red-800 disabled:opacity-50 disabled:cursor-not-allowed text-[11px] font-semibold text-white transition-colors whitespace-nowrap"
              >
                {batchState?.running ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Sparkles className="w-3.5 h-3.5" />
                )}
                <span>
                  {batchState?.running
                    ? `Generating ${batchState.done}/${batchState.total}...`
                    : `Generate Missing TTS (${missingAudioItems.length})`}
                </span>
              </button>
            )}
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
                <option value="all">All Levels ({levelOptions.length})</option>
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
        </div>
      </section>

      {/* Action Feedback & Batch Progress */}
      {itemActionError && (
        <div
          role="alert"
          className="flex items-center justify-between gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2 text-xs text-red-800"
        >
          <div className="flex items-center gap-2 min-w-0">
            <AlertCircle className="w-3.5 h-3.5 text-red-700 shrink-0" />
            <span>{itemActionError}</span>
          </div>
          <button
            type="button"
            onClick={() => setItemActionError(null)}
            className="text-red-700 hover:text-red-900 shrink-0"
            aria-label="Dismiss error"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {itemActionSuccess && (
        <div className="flex items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs text-emerald-800">
          <div className="flex items-center gap-2 min-w-0">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
            <span>{itemActionSuccess}</span>
          </div>
          <button
            type="button"
            onClick={() => setItemActionSuccess(null)}
            className="text-emerald-700 hover:text-emerald-900 shrink-0"
            aria-label="Dismiss notice"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {batchState && (
        <div
          data-testid="batch-tts-status"
          className={`rounded-xl border px-3.5 py-2 text-xs flex items-start justify-between gap-2 ${
            batchState.failures.length > 0 && !batchState.running
              ? 'border-amber-200 bg-amber-50 text-amber-900'
              : 'border-sky-200 bg-sky-50 text-sky-900'
          }`}
        >
          <div className="space-y-1 min-w-0">
            <div className="font-semibold">
              {batchState.running
                ? `Generating TTS audio: ${batchState.done}/${batchState.total} completed (${batchState.succeeded} saved)...`
                : `Batch TTS complete: ${batchState.succeeded}/${batchState.total} succeeded${
                    batchState.failures.length > 0
                      ? `, ${batchState.failures.length} failed`
                      : ''
                  }.`}
            </div>
            {batchState.failures.length > 0 && (
              <ul className="list-disc pl-4 space-y-0.5 text-[11px]">
                {batchState.failures.map((f) => (
                  <li key={f.itemUid}>
                    <span className="font-mono font-semibold">{f.itemUid}</span>
                    : {f.error}
                  </li>
                ))}
              </ul>
            )}
          </div>
          {!batchState.running && (
            <button
              type="button"
              onClick={() => setBatchState(null)}
              className="shrink-0 opacity-70 hover:opacity-100"
              aria-label="Dismiss batch summary"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      )}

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
                      const isEditing = editingItemId === item.id;

                      return (
                        <div
                          key={item.id}
                          className="px-4 py-3 space-y-2 bg-white hover:bg-slate-50/40"
                        >
                          {/* Top metadata + audio/edit actions */}
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-mono text-[11px] font-bold text-slate-800">
                                {item.itemUid}
                              </span>
                              {item.sourceGreenItemUid && (
                                <span className="rounded border border-sky-200 bg-sky-50 px-1.5 py-0.5 font-mono text-[10px] text-sky-800">
                                  Mirror: {item.sourceGreenItemUid}
                                </span>
                              )}
                              <span
                                className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                                  item.audioUrl
                                    ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                    : 'bg-amber-50 text-amber-800 border border-amber-200'
                                }`}
                              >
                                {item.audioUrl ? 'Audio Ready' : 'No Audio'}
                              </span>
                            </div>

                            {renderItemActions(item)}
                          </div>

                          {/* Content body */}
                          {isRed ? (
                            <div className="space-y-1.5">
                              <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                                <span className="rounded bg-red-50 border border-red-200 px-1.5 py-0.5 font-semibold text-red-800">
                                  {item.hintCount ?? item.hints?.length ?? 0}{' '}
                                  {(item.hintCount ?? item.hints?.length ?? 0) ===
                                  1
                                    ? 'hint'
                                    : 'hints'}
                                </span>
                                {(item.hintCount ?? item.hints?.length ?? 0) >=
                                  2 && (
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

                          {isEditing && renderInlineEditForm(item)}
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
                  <th className="px-3 py-2 whitespace-nowrap">Lang</th>
                  <th className="px-3 py-2">
                    {selectedModuleKey === 'red_test'
                      ? 'Red Hints (1–4)'
                      : 'Prompt & Translation'}
                  </th>
                  <th className="px-3 py-2 whitespace-nowrap">
                    Audio &amp; Actions
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {filteredItems.map((item) => {
                  const spec = getTestLevelSpec(item.level);
                  const isRed = item.moduleKey === 'red_test';
                  const isViFirst = item.promptLanguage === 'vi';
                  const isEditing = editingItemId === item.id;

                  return (
                    <React.Fragment key={item.id}>
                      <tr className="hover:bg-slate-50/70 align-top">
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
                        <td className="px-3 py-2.5 min-w-[240px]">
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
                                  <span className="font-semibold">
                                    {h.text}
                                  </span>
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
                              data-prompt-order={
                                isViFirst ? 'vi-first' : 'en-first'
                              }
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
                          {renderItemActions(item)}
                        </td>
                      </tr>
                      {isEditing && (
                        <tr className="bg-slate-50/70">
                          <td colSpan={5} className="px-3 pb-3">
                            {renderInlineEditForm(item)}
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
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
