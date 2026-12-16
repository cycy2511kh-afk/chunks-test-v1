import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  CheckCircle2,
  FileAudio,
  Layers,
  Loader2,
  Play,
  Save,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Square,
  Upload,
  Volume2,
} from 'lucide-react';
import {
  NarrationAudioSourceMode,
  NarrationConfigRecord,
  NarrationTargetType,
  ObserveSession,
  TestItem,
  TestModuleKey,
  TestPackage,
  TestSetId,
} from '../types/scoring';
import { dataStore, UpdateTestItemContentInput } from '../lib/data-store';
import {
  DEFAULT_NARRATION_TEMPLATES,
  isNarrationStale,
  sha256Hex,
} from '../lib/narration-resolver';
import {
  audioPlaybackController,
  cancelBrowserSpeechSynthesis,
  stopAllAudio,
} from '../lib/audio-playback-controller';
import { TEST_LEVELS_24 } from '../lib/test-catalog-preview';
import { AdminTestContentTab } from './admin/AdminTestContentTab';
import { AdminTestRulesTab } from './admin/AdminTestRulesTab';
import { AdminTestPermissionsTab } from './admin/AdminTestPermissionsTab';

type AdminManagerTab = 'content' | 'audio' | 'rules' | 'permissions';

interface AdminNarrationViewProps {
  sessions: ObserveSession[];
}

const TEST_SETS: TestSetId[] = ['Set 1', 'Set 2', 'Set 3'];
const TEST_MODULES: Array<{ key: TestModuleKey; label: string; badge: string }> = [
  { key: 'green_test', label: 'Green Test', badge: 'Focus' },
  { key: 'red_test', label: 'Red Test', badge: 'Improv' },
  { key: 'blue_test', label: 'Blue Test', badge: 'Observe' },
];

const TARGET_TYPES: Array<{
  type: NarrationTargetType;
  label: string;
}> = [
  { type: 'test_intro', label: 'Test Intro' },
  { type: 'session_intro', label: 'Session Intro' },
  { type: 'test_endtro', label: 'Test Endtro' },
];

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error('Failed to read selected audio file.'));
    reader.readAsDataURL(file);
  });
}

function formatKeyLabel(
  targetType: NarrationTargetType,
  key: string | null
): string {
  if (targetType === 'test_intro') return 'Test Intro';
  if (targetType === 'test_endtro') return 'Test Endtro';
  if (!key) return 'Session Intro';
  if (key.startsWith('mode_')) {
    const m = Number(key.replace('mode_', ''));
    return `Session Intro · Mode ${m} (${m <= 4 ? 'EN' : 'VI'})`;
  }
  if (key.startsWith('level_')) {
    const lvl = Number(key.replace('level_', ''));
    const spec = TEST_LEVELS_24[lvl - 1];
    return spec
      ? `Session Intro · Level ${lvl} (M${spec.mode} · ${spec.language.toUpperCase()})`
      : `Session Intro · ${key}`;
  }
  return `Session Intro · ${key}`;
}

export const AdminNarrationView: React.FC<AdminNarrationViewProps> = ({
  sessions,
}) => {
  const [activeTab, setActiveTab] = useState<AdminManagerTab>('audio');
  const [scopeTab, setScopeTab] = useState<'package' | 'session'>('package');

  // Packages state
  const [packages, setPackages] = useState<TestPackage[]>([]);
  const [loadingPackages, setLoadingPackages] = useState(true);
  const [selectedSetId, setSelectedSetId] = useState<TestSetId>('Set 1');
  const [selectedModuleKey, setSelectedModuleKey] =
    useState<TestModuleKey>('green_test');

  // Package items cache (shared between Content tab and Audio tab readiness strip)
  const itemsCacheRef = useRef<
    Map<string, { items: TestItem[]; isPreviewFallback: boolean }>
  >(new Map());
  const [packageItems, setPackageItems] = useState<TestItem[]>([]);
  const [packageItemsPreviewFallback, setPackageItemsPreviewFallback] =
    useState<boolean>(true);
  const [loadingPackageItems, setLoadingPackageItems] = useState<boolean>(false);

  // Session overrides state
  const testSessions = useMemo(
    () => sessions.filter((s) => Boolean(s.moduleKey)),
    [sessions]
  );
  const [targetSessionId, setTargetSessionId] = useState<string>(() => {
    return (
      sessions.find((s) => Boolean(s.moduleKey))?.id ?? sessions[0]?.id ?? ''
    );
  });

  // Loaded records for active scope
  const [savedRecords, setSavedRecords] = useState<NarrationConfigRecord[]>([]);
  const [loadingRecords, setLoadingRecords] = useState(false);

  // Target selector
  const [targetType, setTargetType] =
    useState<NarrationTargetType>('test_intro');
  const [sessionIntroGranularity, setSessionIntroGranularity] = useState<
    'mode' | 'level'
  >('mode');
  const [selectedModeNum, setSelectedModeNum] = useState<number>(1);
  const [selectedLevelNum, setSelectedLevelNum] = useState<number>(1);

  const activeLevelOrModeKey: string | null = useMemo(() => {
    if (targetType !== 'session_intro') return null;
    return sessionIntroGranularity === 'mode'
      ? `mode_${selectedModeNum}`
      : `level_${selectedLevelNum}`;
  }, [
    selectedLevelNum,
    selectedModeNum,
    sessionIntroGranularity,
    targetType,
  ]);

  // Draft editor state
  const [enabled, setEnabled] = useState<boolean>(true);
  const [audioSourceMode, setAudioSourceMode] =
    useState<NarrationAudioSourceMode>('tts');
  const [customTextEn, setCustomTextEn] = useState<string>(
    DEFAULT_NARRATION_TEMPLATES.test_intro.en
  );
  const [customTextVi, setCustomTextVi] = useState<string>(
    DEFAULT_NARRATION_TEMPLATES.test_intro.vi
  );
  const [audioAssetIdEn, setAudioAssetIdEn] = useState<string | null>(null);
  const [audioUrlEn, setAudioUrlEn] = useState<string | null>(null);
  const [assetSha256En, setAssetSha256En] = useState<string | null>(null);
  const [audioAssetIdVi, setAudioAssetIdVi] = useState<string | null>(null);
  const [audioUrlVi, setAudioUrlVi] = useState<string | null>(null);
  const [assetSha256Vi, setAssetSha256Vi] = useState<string | null>(null);
  const [computedHashEn, setComputedHashEn] = useState<string | null>(null);
  const [computedHashVi, setComputedHashVi] = useState<string | null>(null);

  // Action state
  const [isSaving, setIsSaving] = useState(false);
  const [uploadingLang, setUploadingLang] = useState<'en' | 'vi' | null>(null);
  const [generatingLang, setGeneratingLang] = useState<'en' | 'vi' | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Audio preview state
  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const [playingLang, setPlayingLang] = useState<'en' | 'vi' | null>(null);
  const [speakingLang, setSpeakingLang] = useState<'en' | 'vi' | null>(null);
  const [playingRuleKey, setPlayingRuleKey] = useState<string | null>(null);

  const stopPreviewAudio = useCallback(() => {
    stopAllAudio();
    audioElRef.current = null;
    setPlayingLang(null);
    setSpeakingLang(null);
    setPlayingRuleKey(null);
  }, []);

  useEffect(() => {
    return () => {
      stopPreviewAudio();
    };
  }, [stopPreviewAudio]);

  // Load test packages on mount
  useEffect(() => {
    let active = true;
    setLoadingPackages(true);
    dataStore
      .listTestPackages()
      .then((list) => {
        if (!active) return;
        setPackages(list);
      })
      .catch((err) => {
        if (!active) return;
        setErrorMsg(
          err instanceof Error ? err.message : 'Failed to load test packages.'
        );
      })
      .finally(() => {
        if (active) setLoadingPackages(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const isPackagesPreviewFallback = useMemo(
    () => packages.length > 0 && packages.every((p) => p.isPreviewFallback === true),
    [packages]
  );

  // Load all 24 levels of items for active Set × Module (cached per package key)
  useEffect(() => {
    const cacheKey = `${selectedSetId}:${selectedModuleKey}`;
    const cached = itemsCacheRef.current.get(cacheKey);
    if (cached) {
      setPackageItems(cached.items);
      setPackageItemsPreviewFallback(cached.isPreviewFallback);
      setLoadingPackageItems(false);
      return;
    }

    let active = true;
    setLoadingPackageItems(true);
    Promise.all(
      TEST_LEVELS_24.map((spec) =>
        dataStore.listTestItems(selectedModuleKey, selectedSetId, spec.level)
      )
    )
      .then((results) => {
        if (!active) return;
        const merged = results.flatMap((r) => r.items);
        const allPreview = results.every((r) => r.isPreviewFallback);
        itemsCacheRef.current.set(cacheKey, {
          items: merged,
          isPreviewFallback: allPreview,
        });
        setPackageItems(merged);
        setPackageItemsPreviewFallback(allPreview);
      })
      .catch(() => {
        if (!active) return;
        setPackageItems([]);
      })
      .finally(() => {
        if (active) setLoadingPackageItems(false);
      });

    return () => {
      active = false;
    };
  }, [selectedModuleKey, selectedSetId]);

  const itemAudioReadyCount = useMemo(
    () => packageItems.filter((item) => Boolean(item.audioUrl)).length,
    [packageItems]
  );

  const selectedPackage: TestPackage | undefined = useMemo(
    () =>
      packages.find(
        (p) => p.setId === selectedSetId && p.moduleKey === selectedModuleKey
      ),
    [packages, selectedModuleKey, selectedSetId]
  );

  const selectedSession: ObserveSession | undefined = useMemo(
    () => sessions.find((s) => s.id === targetSessionId),
    [sessions, targetSessionId]
  );

  // Load narration configs or session overrides when target scope changes
  const reloadRecords = useCallback(async () => {
    setErrorMsg(null);
    if (scopeTab === 'package') {
      if (!selectedPackage) {
        setSavedRecords([]);
        return;
      }
      setLoadingRecords(true);
      try {
        const list = await dataStore.listNarrationConfigs(selectedPackage.id);
        setSavedRecords(list);
      } catch (err) {
        setErrorMsg(
          err instanceof Error
            ? err.message
            : 'Failed to load package narration configs.'
        );
      } finally {
        setLoadingRecords(false);
      }
    } else {
      const trimmedId = targetSessionId.trim();
      if (!trimmedId) {
        setSavedRecords([]);
        return;
      }
      setLoadingRecords(true);
      try {
        const list = await dataStore.listSessionNarrationOverrides(trimmedId);
        setSavedRecords(list);
      } catch (err) {
        setErrorMsg(
          err instanceof Error
            ? err.message
            : 'Failed to load session narration overrides.'
        );
      } finally {
        setLoadingRecords(false);
      }
    }
  }, [scopeTab, selectedPackage, targetSessionId]);

  useEffect(() => {
    void reloadRecords();
  }, [reloadRecords]);

  // Sync draft state when matching saved record or selected target changes
  const matchedSavedRecord = useMemo(
    () =>
      savedRecords.find(
        (r) =>
          r.targetType === targetType &&
          (r.levelOrModeKey || null) === activeLevelOrModeKey
      ),
    [activeLevelOrModeKey, savedRecords, targetType]
  );

  const selectedPackageId = selectedPackage?.id ?? null;

  useEffect(() => {
    stopPreviewAudio();
    setSuccessMsg(null);
    setErrorMsg(null);
  }, [
    activeLevelOrModeKey,
    scopeTab,
    selectedPackageId,
    stopPreviewAudio,
    targetSessionId,
    targetType,
  ]);

  useEffect(() => {
    if (matchedSavedRecord) {
      setEnabled(matchedSavedRecord.enabled);
      setAudioSourceMode(matchedSavedRecord.audioSourceMode);
      setCustomTextEn(matchedSavedRecord.customTextEn);
      setCustomTextVi(matchedSavedRecord.customTextVi);
      setAudioAssetIdEn(matchedSavedRecord.audioAssetIdEn ?? null);
      setAudioUrlEn(matchedSavedRecord.audioUrlEn ?? null);
      setAssetSha256En(matchedSavedRecord.assetSha256En ?? null);
      setAudioAssetIdVi(matchedSavedRecord.audioAssetIdVi ?? null);
      setAudioUrlVi(matchedSavedRecord.audioUrlVi ?? null);
      setAssetSha256Vi(matchedSavedRecord.assetSha256Vi ?? null);
    } else {
      setEnabled(true);
      setAudioSourceMode('tts');
      setCustomTextEn(DEFAULT_NARRATION_TEMPLATES[targetType].en);
      setCustomTextVi(DEFAULT_NARRATION_TEMPLATES[targetType].vi);
      setAudioAssetIdEn(null);
      setAudioUrlEn(null);
      setAssetSha256En(null);
      setAudioAssetIdVi(null);
      setAudioUrlVi(null);
      setAssetSha256Vi(null);
    }
  }, [matchedSavedRecord, targetType]);

  // Keep SHA-256 hashes updated for accurate stale status preview
  useEffect(() => {
    let active = true;
    const trimmedEn = customTextEn.trim();
    const trimmedVi = customTextVi.trim();
    Promise.all([
      trimmedEn ? sha256Hex(trimmedEn) : Promise.resolve(null),
      trimmedVi ? sha256Hex(trimmedVi) : Promise.resolve(null),
    ]).then(([hEn, hVi]) => {
      if (!active) return;
      setComputedHashEn(hEn);
      setComputedHashVi(hVi);
    });
    return () => {
      active = false;
    };
  }, [customTextEn, customTextVi]);

  const draftStaleEn = useMemo(
    () =>
      isNarrationStale(
        {
          audioSourceMode,
          customTextEn,
          customTextVi,
          textSha256En: computedHashEn,
          textSha256Vi: computedHashVi,
          assetSha256En,
          assetSha256Vi,
        },
        'en'
      ),
    [
      assetSha256En,
      assetSha256Vi,
      audioSourceMode,
      computedHashEn,
      computedHashVi,
      customTextEn,
      customTextVi,
    ]
  );

  const draftStaleVi = useMemo(
    () =>
      isNarrationStale(
        {
          audioSourceMode,
          customTextEn,
          customTextVi,
          textSha256En: computedHashEn,
          textSha256Vi: computedHashVi,
          assetSha256En,
          assetSha256Vi,
        },
        'vi'
      ),
    [
      assetSha256En,
      assetSha256Vi,
      audioSourceMode,
      computedHashEn,
      computedHashVi,
      customTextEn,
      customTextVi,
    ]
  );

  const isDraftStale = audioSourceMode === 'tts' && (draftStaleEn || draftStaleVi);

  const persistCurrentDraft = useCallback(
    async (overrides?: {
      audioSourceMode?: NarrationAudioSourceMode;
      audioAssetIdEn?: string | null;
      audioUrlEn?: string | null;
      assetSha256En?: string | null;
      audioAssetIdVi?: string | null;
      audioUrlVi?: string | null;
      assetSha256Vi?: string | null;
    }) => {
      const nextMode = overrides?.audioSourceMode ?? audioSourceMode;
      const nextAssetIdEn =
        overrides && 'audioAssetIdEn' in overrides
          ? overrides.audioAssetIdEn
          : audioAssetIdEn;
      const nextUrlEn =
        overrides && 'audioUrlEn' in overrides ? overrides.audioUrlEn : audioUrlEn;
      const nextAssetShaEn =
        overrides && 'assetSha256En' in overrides
          ? overrides.assetSha256En
          : assetSha256En;
      const nextAssetIdVi =
        overrides && 'audioAssetIdVi' in overrides
          ? overrides.audioAssetIdVi
          : audioAssetIdVi;
      const nextUrlVi =
        overrides && 'audioUrlVi' in overrides ? overrides.audioUrlVi : audioUrlVi;
      const nextAssetShaVi =
        overrides && 'assetSha256Vi' in overrides
          ? overrides.assetSha256Vi
          : assetSha256Vi;

      if (scopeTab === 'package') {
        if (!selectedPackage) {
          throw new Error('Select a test package first.');
        }
        const saved = await dataStore.upsertNarrationConfig({
          packageId: selectedPackage.id,
          targetType,
          levelOrModeKey: activeLevelOrModeKey,
          enabled,
          audioSourceMode: nextMode,
          customTextEn,
          customTextVi,
          audioAssetIdEn: nextAssetIdEn ?? null,
          audioUrlEn: nextUrlEn ?? null,
          assetSha256En: nextAssetShaEn ?? null,
          audioAssetIdVi: nextAssetIdVi ?? null,
          audioUrlVi: nextUrlVi ?? null,
          assetSha256Vi: nextAssetShaVi ?? null,
        });
        setSavedRecords((prev) => {
          const idx = prev.findIndex(
            (r) =>
              r.targetType === saved.targetType &&
              (r.levelOrModeKey || null) === (saved.levelOrModeKey || null)
          );
          if (idx >= 0) {
            const copy = [...prev];
            copy[idx] = saved;
            return copy;
          }
          return [...prev, saved];
        });
        return saved;
      } else {
        const trimmedSessionId = targetSessionId.trim();
        if (!trimmedSessionId) {
          throw new Error('Select or enter a target session ID first.');
        }
        const usePreviewSession =
          isPackagesPreviewFallback ||
          selectedSession?.isPreviewFallback === true ||
          trimmedSessionId.startsWith('preview-') ||
          !UUID_REGEX.test(trimmedSessionId);

        const saved = await dataStore.upsertSessionNarrationOverride({
          sessionId: trimmedSessionId,
          targetType,
          levelOrModeKey: activeLevelOrModeKey,
          enabled,
          audioSourceMode: nextMode,
          customTextEn,
          customTextVi,
          audioAssetIdEn: nextAssetIdEn ?? null,
          audioUrlEn: nextUrlEn ?? null,
          assetSha256En: nextAssetShaEn ?? null,
          audioAssetIdVi: nextAssetIdVi ?? null,
          audioUrlVi: nextUrlVi ?? null,
          assetSha256Vi: nextAssetShaVi ?? null,
          isPreviewFallback: usePreviewSession,
        });
        setSavedRecords((prev) => {
          const idx = prev.findIndex(
            (r) =>
              r.targetType === saved.targetType &&
              (r.levelOrModeKey || null) === (saved.levelOrModeKey || null)
          );
          if (idx >= 0) {
            const copy = [...prev];
            copy[idx] = saved;
            return copy;
          }
          return [...prev, saved];
        });
        return saved;
      }
    },
    [
      activeLevelOrModeKey,
      assetSha256En,
      assetSha256Vi,
      audioAssetIdEn,
      audioAssetIdVi,
      audioSourceMode,
      audioUrlEn,
      audioUrlVi,
      customTextEn,
      customTextVi,
      enabled,
      isPackagesPreviewFallback,
      scopeTab,
      selectedPackage,
      selectedSession?.isPreviewFallback,
      targetSessionId,
      targetType,
    ]
  );

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSaving) return;
    setErrorMsg(null);
    setSuccessMsg(null);
    setIsSaving(true);
    try {
      await persistCurrentDraft();
      setSuccessMsg(
        `Saved ${formatKeyLabel(targetType, activeLevelOrModeKey)} (${
          scopeTab === 'package' ? 'Package' : 'Session Override'
        }).`
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Failed to save narration config.'
      );
    } finally {
      setIsSaving(false);
    }
  };

  const handleAudioFileUpload = async (
    lang: 'en' | 'vi',
    file: File | undefined
  ) => {
    if (!file || uploadingLang) return;
    setErrorMsg(null);
    setSuccessMsg(null);
    setUploadingLang(lang);
    try {
      const base64Data = await readFileAsBase64(file);
      const scopeSlug =
        scopeTab === 'package'
          ? selectedPackage?.id ?? `${selectedSetId}-${selectedModuleKey}`
          : targetSessionId.trim() || 'session';
      const keySlug = activeLevelOrModeKey ?? 'root';
      const assetKey = `narration-${scopeTab}-${scopeSlug}-${targetType}-${keySlug}-${lang}`
        .toLowerCase()
        .replace(/[^a-z0-9._-]/g, '-');

      const usePreviewUpload =
        scopeTab === 'package'
          ? selectedPackage?.isPreviewFallback === true
          : isPackagesPreviewFallback ||
            selectedSession?.isPreviewFallback === true ||
            targetSessionId.trim().startsWith('preview-') ||
            !UUID_REGEX.test(targetSessionId.trim());

      const uploaded = await dataStore.uploadCustomNarrationAudio({
        fileName: file.name,
        mimeType: file.type || 'audio/mpeg',
        base64Data,
        language: lang,
        assetKey,
        isPreviewFallback: usePreviewUpload,
      });

      setAudioSourceMode('custom_upload');
      if (lang === 'en') {
        setAudioAssetIdEn(uploaded.id);
        setAudioUrlEn(uploaded.publicUrl);
        await persistCurrentDraft({
          audioSourceMode: 'custom_upload',
          audioAssetIdEn: uploaded.id,
          audioUrlEn: uploaded.publicUrl,
        });
      } else {
        setAudioAssetIdVi(uploaded.id);
        setAudioUrlVi(uploaded.publicUrl);
        await persistCurrentDraft({
          audioSourceMode: 'custom_upload',
          audioAssetIdVi: uploaded.id,
          audioUrlVi: uploaded.publicUrl,
        });
      }

      setSuccessMsg(
        `Uploaded custom ${lang.toUpperCase()} audio (${file.name}) and saved config.`
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : `Failed to upload ${lang.toUpperCase()} audio.`
      );
    } finally {
      setUploadingLang(null);
    }
  };

  const handleGenerateCueTts = async (lang: 'en' | 'vi') => {
    if (generatingLang || uploadingLang) return;
    const rawText = (lang === 'en' ? customTextEn : customTextVi).trim();
    if (!rawText) {
      setErrorMsg(`Enter ${lang.toUpperCase()} script text before generating TTS.`);
      return;
    }

    setErrorMsg(null);
    setSuccessMsg(null);
    setGeneratingLang(lang);
    try {
      const scopeSlug =
        scopeTab === 'package'
          ? selectedPackage?.id ?? `${selectedSetId}-${selectedModuleKey}`
          : targetSessionId.trim() || 'session';
      const keySlug = activeLevelOrModeKey ?? 'root';
      const assetKey = `narration-${scopeTab}-${scopeSlug}-${targetType}-${keySlug}-${lang}`
        .toLowerCase()
        .replace(/[^a-z0-9._-]/g, '-');

      const usePreviewTts =
        scopeTab === 'package'
          ? selectedPackage?.isPreviewFallback === true
          : isPackagesPreviewFallback ||
            selectedSession?.isPreviewFallback === true ||
            targetSessionId.trim().startsWith('preview-') ||
            !UUID_REGEX.test(targetSessionId.trim());

      const generated = await dataStore.generateNarrationTtsAudio({
        text: rawText,
        language: lang,
        assetKey,
        isPreviewFallback: usePreviewTts,
      });

      setAudioSourceMode('tts');
      if (lang === 'en') {
        setAudioAssetIdEn(generated.id);
        setAudioUrlEn(generated.publicUrl);
        setAssetSha256En(generated.textSha256);
        await persistCurrentDraft({
          audioSourceMode: 'tts',
          audioAssetIdEn: generated.id,
          audioUrlEn: generated.publicUrl,
          assetSha256En: generated.textSha256,
        });
      } else {
        setAudioAssetIdVi(generated.id);
        setAudioUrlVi(generated.publicUrl);
        setAssetSha256Vi(generated.textSha256);
        await persistCurrentDraft({
          audioSourceMode: 'tts',
          audioAssetIdVi: generated.id,
          audioUrlVi: generated.publicUrl,
          assetSha256Vi: generated.textSha256,
        });
      }

      setSuccessMsg(
        `Generated ${lang.toUpperCase()} TTS audio (${generated.ttsVoice}) and saved config.`
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : `Failed to generate ${lang.toUpperCase()} TTS audio.`
      );
    } finally {
      setGeneratingLang(null);
    }
  };

  const handleTogglePreviewAudio = (lang: 'en' | 'vi', url: string | null) => {
    if (!url) return;
    if (playingLang === lang) {
      stopPreviewAudio();
      return;
    }
    stopPreviewAudio();
    const lease = audioPlaybackController.claimChannel('admin_preview');
    if (!lease.isCurrent()) {
      lease.release();
      return;
    }
    const audio = new Audio(url);
    audioElRef.current = audio;
    lease.registerAudioElement(audio);
    setPlayingLang(lang);
    const onDone = () => {
      lease.release();
      if (audioElRef.current === audio) {
        audioElRef.current = null;
        setPlayingLang(null);
      }
    };
    lease.registerStopHandler(() => {
      if (audioElRef.current === audio) {
        audioElRef.current = null;
        setPlayingLang(null);
      }
    });
    audio.addEventListener('ended', onDone, { once: true });
    audio.addEventListener('error', onDone, { once: true });
    audio.play().catch(() => {
      const wasAborted = lease.signal.aborted;
      onDone();
      if (!wasAborted) {
        setErrorMsg(`Unable to play ${lang.toUpperCase()} preview audio.`);
      }
    });
  };

  const handleToggleSpeakPreview = (lang: 'en' | 'vi', text: string) => {
    if (speakingLang === lang) {
      stopPreviewAudio();
      return;
    }
    const trimmed = text.trim();
    if (!trimmed) return;
    stopPreviewAudio();
    const lease = audioPlaybackController.claimChannel('admin_preview');
    if (!lease.isCurrent()) {
      lease.release();
      return;
    }
    try {
      if (
        typeof window === 'undefined' ||
        typeof window.speechSynthesis === 'undefined' ||
        typeof SpeechSynthesisUtterance === 'undefined'
      ) {
        lease.release();
        setErrorMsg('Browser speech synthesis is unavailable.');
        return;
      }
      cancelBrowserSpeechSynthesis();
      const utter = new SpeechSynthesisUtterance(trimmed);
      utter.lang = lang === 'vi' ? 'vi-VN' : 'en-US';
      utter.rate = 1.0;
      const done = () => {
        lease.release();
        setSpeakingLang((prev) => (prev === lang ? null : prev));
      };
      lease.registerStopHandler(() => {
        utter.onend = null;
        utter.onerror = null;
        setSpeakingLang((prev) => (prev === lang ? null : prev));
      });
      utter.onend = done;
      utter.onerror = done;
      setSpeakingLang(lang);
      window.speechSynthesis.speak(utter);
    } catch {
      lease.release();
      setSpeakingLang(null);
    }
  };

  const handleToggleRulePreviewAudio = (
    ruleKey: string,
    url: string | null | undefined
  ) => {
    if (!url) return;
    if (playingRuleKey === ruleKey) {
      stopPreviewAudio();
      return;
    }
    stopPreviewAudio();
    const lease = audioPlaybackController.claimChannel('admin_preview');
    if (!lease.isCurrent()) {
      lease.release();
      return;
    }
    const audio = new Audio(url);
    audioElRef.current = audio;
    lease.registerAudioElement(audio);
    setPlayingRuleKey(ruleKey);
    const onDone = () => {
      lease.release();
      if (audioElRef.current === audio) {
        audioElRef.current = null;
        setPlayingRuleKey(null);
      }
    };
    lease.registerStopHandler(() => {
      if (audioElRef.current === audio) {
        audioElRef.current = null;
        setPlayingRuleKey(null);
      }
    });
    audio.addEventListener('ended', onDone, { once: true });
    audio.addEventListener('error', onDone, { once: true });
    audio.play().catch(() => {
      const wasAborted = lease.signal.aborted;
      onDone();
      if (!wasAborted) {
        setErrorMsg('Unable to play saved rule audio.');
      }
    });
  };

  const updateCachedItem = useCallback(
    (updated: TestItem) => {
      const cacheKey = `${updated.setId}:${updated.moduleKey}`;
      const existingEntry = itemsCacheRef.current.get(cacheKey);
      if (existingEntry) {
        const nextItems = existingEntry.items.map((it) =>
          it.id === updated.id || it.itemUid === updated.itemUid ? updated : it
        );
        itemsCacheRef.current.set(cacheKey, {
          ...existingEntry,
          items: nextItems,
        });
      }

      if (updated.moduleKey === 'green_test') {
        itemsCacheRef.current.delete(`${updated.setId}:blue_test`);
      }

      if (
        updated.setId === selectedSetId &&
        updated.moduleKey === selectedModuleKey
      ) {
        setPackageItems((prev) =>
          prev.map((it) =>
            it.id === updated.id || it.itemUid === updated.itemUid
              ? updated
              : it
          )
        );
      }
    },
    [selectedModuleKey, selectedSetId]
  );

  const handleGenerateItemAudio = useCallback(
    async (item: TestItem): Promise<TestItem> => {
      const setSlug = item.setId.toLowerCase().replace(/\s+/g, '_');
      const assetKey = `item_${setSlug}_${item.itemUid}`
        .toLowerCase()
        .replace(/[^a-z0-9._-]/g, '-');
      const generated = await dataStore.generateNarrationTtsAudio({
        text: item.promptTextForTts,
        language: item.promptLanguage,
        assetKey,
        isRedHints: item.moduleKey === 'red_test',
        hints: item.hints,
        testItemId: item.id,
        itemUid: item.itemUid,
        moduleKey: item.moduleKey,
        setId: item.setId,
        level: item.level,
        isPreviewFallback:
          packageItemsPreviewFallback || item.id.startsWith('preview-'),
      });
      const updated: TestItem = {
        ...item,
        audioAssetId: generated.id,
        audioUrl: generated.publicUrl,
      };
      updateCachedItem(updated);
      return updated;
    },
    [packageItemsPreviewFallback, updateCachedItem]
  );

  const handleUploadItemAudio = useCallback(
    async (item: TestItem, file: File): Promise<TestItem> => {
      const base64Data = await readFileAsBase64(file);
      const assetKey = `item_custom_${item.itemUid}`
        .toLowerCase()
        .replace(/[^a-z0-9._-]/g, '-');
      const uploaded = await dataStore.uploadTestItemAudio({
        testItemId: item.id,
        itemUid: item.itemUid,
        moduleKey: item.moduleKey,
        setId: item.setId,
        level: item.level,
        fileName: file.name,
        mimeType: file.type || 'audio/mpeg',
        base64Data,
        language: item.promptLanguage,
        assetKey,
        isPreviewFallback:
          packageItemsPreviewFallback || item.id.startsWith('preview-'),
      });
      const updated: TestItem = {
        ...item,
        audioAssetId: uploaded.id,
        audioUrl: uploaded.publicUrl,
      };
      updateCachedItem(updated);
      return updated;
    },
    [packageItemsPreviewFallback, updateCachedItem]
  );

  const handleSaveItemContent = useCallback(
    async (
      item: TestItem,
      input: UpdateTestItemContentInput
    ): Promise<TestItem> => {
      const updated = await dataStore.updateTestItemContent({
        ...input,
        itemId: item.id,
        itemUid: item.itemUid,
        moduleKey: item.moduleKey,
        setId: item.setId,
        level: item.level,
        isPreviewFallback:
          packageItemsPreviewFallback || item.id.startsWith('preview-'),
      });
      updateCachedItem(updated);
      return updated;
    },
    [packageItemsPreviewFallback, updateCachedItem]
  );

  const handleSelectSavedRecord = (rec: NarrationConfigRecord) => {
    setTargetType(rec.targetType);
    if (rec.targetType === 'session_intro' && rec.levelOrModeKey) {
      if (rec.levelOrModeKey.startsWith('mode_')) {
        setSessionIntroGranularity('mode');
        setSelectedModeNum(
          Math.min(8, Math.max(1, Number(rec.levelOrModeKey.replace('mode_', '')) || 1))
        );
      } else if (rec.levelOrModeKey.startsWith('level_')) {
        setSessionIntroGranularity('level');
        setSelectedLevelNum(
          Math.min(24, Math.max(1, Number(rec.levelOrModeKey.replace('level_', '')) || 1))
        );
      }
    }
  };

  return (
    <div className="flex-1 overflow-y-auto bg-slate-50">
      <div className="max-w-6xl mx-auto space-y-3 px-4 py-4">
        {/* Top Workspace Header + 3-Section Tabs (Content | Audio | Rules) */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-1">
          <div>
            <h1 className="font-display text-lg font-bold tracking-tight text-slate-900">
              Tests &amp; Narration Manager
            </h1>
            <p className="text-xs text-slate-500">
              Manage all Green, Red, and Blue test items, narration audio cues,
              and 24-level scoring rules
            </p>
          </div>
          <div
            role="tablist"
            aria-label="Test management sections"
            className="inline-flex items-center p-0.5 bg-slate-200/70 rounded-xl border border-slate-200"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'content'}
              onClick={() => {
                stopPreviewAudio();
                setActiveTab('content');
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                activeTab === 'content'
                  ? 'bg-white text-red-800 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <BookOpen className="w-3.5 h-3.5" />
              <span>Content</span>
              {packageItems.length > 0 && (
                <span className="rounded bg-slate-100 px-1.5 py-0.2 font-mono text-[10px] text-slate-600">
                  {packageItems.length}
                </span>
              )}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'audio'}
              onClick={() => setActiveTab('audio')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                activeTab === 'audio'
                  ? 'bg-white text-red-800 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Volume2 className="w-3.5 h-3.5" />
              <span>Audio</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'rules'}
              onClick={() => {
                stopPreviewAudio();
                setActiveTab('rules');
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                activeTab === 'rules'
                  ? 'bg-white text-red-800 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>Rules</span>
              <span className="rounded bg-slate-100 px-1.5 py-0.2 font-mono text-[10px] text-slate-600">
                24L
              </span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'permissions'}
              onClick={() => {
                stopPreviewAudio();
                setActiveTab('permissions');
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                activeTab === 'permissions'
                  ? 'bg-white text-red-800 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>Permissions</span>
            </button>
          </div>
        </div>

        {/* Preview Fallback Notice */}
        {!loadingPackages && isPackagesPreviewFallback && (
          <div
            role="status"
            className="flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900"
          >
            <Layers className="w-4 h-4 text-amber-700 shrink-0" />
            <span>
              <strong>Preview Mode (local draft configs — DB packages not ingested yet)</strong>
              {' '}— Changes save locally in your browser until test packages are ingested.
            </span>
          </div>
        )}

        {/* TAB 1: CONTENT */}
        {activeTab === 'content' && (
          <AdminTestContentTab
            selectedSetId={selectedSetId}
            onSelectSetId={setSelectedSetId}
            selectedModuleKey={selectedModuleKey}
            onSelectModuleKey={setSelectedModuleKey}
            items={packageItems}
            loadingItems={loadingPackageItems}
            isPreviewFallback={packageItemsPreviewFallback}
            onGenerateItemAudio={handleGenerateItemAudio}
            onUploadItemAudio={handleUploadItemAudio}
            onSaveItemContent={handleSaveItemContent}
          />
        )}

        {/* TAB 3: RULES */}
        {activeTab === 'rules' && <AdminTestRulesTab />}

        {/* TAB 4: PERMISSIONS */}
        {activeTab === 'permissions' && <AdminTestPermissionsTab />}

        {/* TAB 2: AUDIO (Narration Cues + Item Audio Readiness) */}
        {activeTab === 'audio' && (
          <div className="space-y-3" data-testid="admin-audio-tab">
            {/* Audio Subheader + Scope Switcher */}
            <div className="flex flex-wrap items-center justify-between gap-2 px-1">
              <div>
                <h2 className="font-display text-sm font-bold tracking-tight text-slate-900">
                  Narration &amp; Test Cues
                </h2>
                <p className="text-xs text-slate-500">
                  Configure two-tier Intro, Session Intro, and Endtro audio cues per
                  package or per session
                </p>
              </div>
              <div
                role="tablist"
                aria-label="Narration scope"
                className="inline-flex items-center p-0.5 bg-slate-200/70 rounded-xl border border-slate-200"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={scopeTab === 'package'}
                  onClick={() => setScopeTab('package')}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                    scopeTab === 'package'
                      ? 'bg-white text-red-800 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Package Configs
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={scopeTab === 'session'}
                  onClick={() => setScopeTab('session')}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                    scopeTab === 'session'
                      ? 'bg-white text-red-800 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Session Overrides
                </button>
              </div>
            </div>

            {/* Scope Selector Panel */}
        <section className="rounded-xl border border-slate-200/80 bg-white shadow-sm overflow-hidden">
          <div className="min-h-10 px-4 py-2.5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-display text-sm font-semibold text-slate-900">
              {scopeTab === 'package'
                ? 'Select Test Package (Set × Module)'
                : 'Select Target Session'}
            </h2>
          </div>

          <div className="p-4">
            {scopeTab === 'package' ? (
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                <div className="space-y-1">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                    Test Set
                  </div>
                  <div
                    role="group"
                    aria-label="Test Set"
                    className="inline-flex flex-wrap items-center gap-1.5"
                  >
                    {TEST_SETS.map((setId) => (
                      <button
                        key={setId}
                        type="button"
                        aria-pressed={selectedSetId === setId}
                        onClick={() => setSelectedSetId(setId)}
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
                    aria-label="Test Module"
                    className="inline-flex flex-wrap items-center gap-1.5"
                  >
                    {TEST_MODULES.map((mod) => (
                      <button
                        key={mod.key}
                        type="button"
                        aria-pressed={selectedModuleKey === mod.key}
                        onClick={() => setSelectedModuleKey(mod.key)}
                        className={`px-3 py-1.5 rounded-lg border text-xs font-semibold transition-colors ${
                          selectedModuleKey === mod.key
                            ? 'border-red-300 bg-red-50 text-red-800'
                            : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-white hover:text-slate-900'
                        }`}
                      >
                        {mod.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="space-y-1">
                  <label
                    htmlFor="narration-session-select"
                    className="block text-xs font-medium text-slate-700"
                  >
                    Pick Existing Session
                  </label>
                  <select
                    id="narration-session-select"
                    value={
                      sessions.some((s) => s.id === targetSessionId)
                        ? targetSessionId
                        : ''
                    }
                    onChange={(e) => setTargetSessionId(e.target.value)}
                    className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:bg-white focus:border-red-700"
                  >
                    <option value="">
                      {sessions.length === 0
                        ? 'No saved sessions yet — enter ID below'
                        : 'Select a session...'}
                    </option>
                    {testSessions.length > 0 && (
                      <optgroup label="Test Sessions">
                        {testSessions.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.title} ({s.moduleKey} · {s.setId ?? 'Set'} · L
                            {s.testLevel ?? '?'})
                          </option>
                        ))}
                      </optgroup>
                    )}
                    {sessions.some((s) => !s.moduleKey) && (
                      <optgroup label="Other Sessions">
                        {sessions
                          .filter((s) => !s.moduleKey)
                          .map((s) => (
                            <option key={s.id} value={s.id}>
                              {s.title}
                            </option>
                          ))}
                      </optgroup>
                    )}
                  </select>
                </div>

                {sessions.length === 0 && (
                  <div className="space-y-1">
                    <label
                      htmlFor="narration-session-id-input"
                      className="block text-xs font-medium text-slate-700"
                    >
                      Target Session ID
                    </label>
                    <input
                      id="narration-session-id-input"
                      type="text"
                      value={targetSessionId}
                      onChange={(e) => setTargetSessionId(e.target.value)}
                      placeholder="Enter session UUID or preview session ID"
                      className="w-full px-3 py-2 text-xs font-mono bg-slate-50 border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-red-700"
                    />
                  </div>
                )}
              </div>
            )}
          </div>
        </section>

            {/* Package Item Audio Coverage Strip */}
            {scopeTab === 'package' && (
              <div
                data-testid="package-audio-coverage"
                className="rounded-xl border border-slate-200/80 bg-white px-4 py-2.5 shadow-sm flex flex-wrap items-center justify-between gap-2 text-xs"
              >
                <div className="flex flex-wrap items-center gap-2.5">
                  <FileAudio className="w-4 h-4 text-slate-600 shrink-0" />
                  <span className="font-semibold text-slate-800">
                    Item Audio Readiness ({selectedSetId} ·{' '}
                    {TEST_MODULES.find((m) => m.key === selectedModuleKey)?.label}):
                  </span>
                  {loadingPackageItems ? (
                    <span className="text-slate-400">Checking items...</span>
                  ) : (
                    <>
                      <span className="inline-flex items-center rounded-md border border-emerald-200 bg-emerald-50 px-2 py-0.5 font-mono text-[11px] font-semibold text-emerald-800">
                        {itemAudioReadyCount} / {packageItems.length} items with audio
                      </span>
                      <span className="inline-flex items-center rounded-md border border-amber-200 bg-amber-50 px-2 py-0.5 font-mono text-[11px] font-semibold text-amber-800">
                        {Math.max(0, packageItems.length - itemAudioReadyCount)} manual-read-direct
                      </span>
                    </>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    stopPreviewAudio();
                    setActiveTab('content');
                  }}
                  className="px-2.5 py-1 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-[11px] font-semibold text-slate-700 transition-colors"
                >
                  Inspect Items in Content →
                </button>
              </div>
            )}

            {/* Main Editor Card */}
        <section className="rounded-xl border border-slate-200/80 bg-white shadow-sm overflow-hidden">
          <div className="min-h-10 px-4 py-2.5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Volume2 className="w-4 h-4 text-red-700" />
              <h2 className="font-display text-sm font-semibold text-slate-900">
                {formatKeyLabel(targetType, activeLevelOrModeKey)}
              </h2>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {!enabled && (
                <span className="inline-flex items-center rounded-md border border-slate-200 bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600">
                  OFF
                </span>
              )}
              {audioSourceMode === 'custom_upload' ? (
                <span className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-800">
                  <FileAudio className="w-3 h-3" />
                  <span>Custom Audio</span>
                </span>
              ) : isDraftStale ? (
                <span className="inline-flex items-center rounded-md border border-amber-300 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
                  STALE
                </span>
              ) : (
                <span className="inline-flex items-center rounded-md border border-sky-200 bg-sky-50 px-2 py-0.5 text-[11px] font-semibold text-sky-800">
                  TTS Ready
                </span>
              )}
            </div>
          </div>

          <form onSubmit={handleSave} className="p-4 space-y-4">
            {errorMsg && (
              <div
                role="alert"
                className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800"
              >
                <AlertCircle className="w-3.5 h-3.5 text-red-700 shrink-0" />
                <span>{errorMsg}</span>
              </div>
            )}
            {successMsg && (
              <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                <span>{successMsg}</span>
              </div>
            )}

            {/* Cue Target Type + Session Intro Level/Mode Picker */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
              <div className="lg:col-span-6 space-y-1.5">
                <span className="block text-xs font-semibold text-slate-700">
                  Cue Target
                </span>
                <div className="grid grid-cols-3 gap-2">
                  {TARGET_TYPES.map((item) => (
                    <button
                      key={item.type}
                      type="button"
                      aria-pressed={targetType === item.type}
                      onClick={() => setTargetType(item.type)}
                      className={`px-2.5 py-2 rounded-lg border text-center transition-colors ${
                        targetType === item.type
                          ? 'border-red-300 bg-red-50 text-red-900'
                          : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-white hover:text-slate-900'
                      }`}
                    >
                      <div className="text-xs font-semibold">{item.label}</div>
                    </button>
                  ))}
                </div>
              </div>

              {targetType === 'session_intro' && (
                <div className="lg:col-span-6 space-y-1.5">
                  <span className="block text-xs font-semibold text-slate-700">
                    Session Intro Scope (Mode or Level)
                  </span>
                  <div className="flex flex-wrap items-center gap-2">
                    <div
                      role="group"
                      aria-label="Session intro granularity"
                      className="inline-flex items-center p-0.5 bg-slate-100 rounded-lg border border-slate-200"
                    >
                      <button
                        type="button"
                        aria-pressed={sessionIntroGranularity === 'mode'}
                        onClick={() => setSessionIntroGranularity('mode')}
                        className={`px-2.5 py-1 text-xs font-semibold rounded-md ${
                          sessionIntroGranularity === 'mode'
                            ? 'bg-white text-red-800 shadow-xs'
                            : 'text-slate-600'
                        }`}
                      >
                        Mode (1–8)
                      </button>
                      <button
                        type="button"
                        aria-pressed={sessionIntroGranularity === 'level'}
                        onClick={() => setSessionIntroGranularity('level')}
                        className={`px-2.5 py-1 text-xs font-semibold rounded-md ${
                          sessionIntroGranularity === 'level'
                            ? 'bg-white text-red-800 shadow-xs'
                            : 'text-slate-600'
                        }`}
                      >
                        Level (1–24)
                      </button>
                    </div>

                    {sessionIntroGranularity === 'mode' ? (
                      <select
                        aria-label="Session Intro Mode"
                        value={selectedModeNum}
                        onChange={(e) =>
                          setSelectedModeNum(Number(e.target.value))
                        }
                        className="flex-1 min-w-[160px] px-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:bg-white focus:border-red-700"
                      >
                        {[1, 2, 3, 4, 5, 6, 7, 8].map((m) => (
                          <option key={m} value={m}>
                            Mode {m} ({m <= 4 ? 'EN' : 'VI'})
                          </option>
                        ))}
                      </select>
                    ) : (
                      <select
                        aria-label="Session Intro Level"
                        value={selectedLevelNum}
                        onChange={(e) =>
                          setSelectedLevelNum(Number(e.target.value))
                        }
                        className="flex-1 min-w-[180px] px-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:bg-white focus:border-red-700"
                      >
                        {TEST_LEVELS_24.map((spec) => (
                          <option key={spec.level} value={spec.level}>
                            Level {spec.level} · Mode {spec.mode} ·{' '}
                            {spec.language.toUpperCase()} · {spec.handFlowName}
                          </option>
                        ))}
                      </select>
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Independent ON/OFF Switch + Audio Source Mode */}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200/80 bg-slate-50/70 px-3.5 py-3">
              <button
                type="button"
                role="switch"
                aria-checked={enabled}
                aria-label="Enable narration cue"
                onClick={() => setEnabled((prev) => !prev)}
                className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border text-xs font-semibold transition-colors ${
                  enabled
                    ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                    : 'border-slate-300 bg-white text-slate-600'
                }`}
              >
                <span
                  className={`w-2.5 h-2.5 rounded-full ${
                    enabled ? 'bg-emerald-600' : 'bg-slate-400'
                  }`}
                />
                <span>{enabled ? 'Cue ON' : 'Cue OFF'}</span>
              </button>

              <div
                role="group"
                aria-label="Audio source mode"
                className="inline-flex items-center p-0.5 bg-white rounded-lg border border-slate-200"
              >
                <button
                  type="button"
                  aria-pressed={audioSourceMode === 'tts'}
                  onClick={() => setAudioSourceMode('tts')}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors ${
                    audioSourceMode === 'tts'
                      ? 'bg-red-50 text-red-800'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  TTS Script
                </button>
                <button
                  type="button"
                  aria-pressed={audioSourceMode === 'custom_upload'}
                  onClick={() => setAudioSourceMode('custom_upload')}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors ${
                    audioSourceMode === 'custom_upload'
                      ? 'bg-red-50 text-red-800'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Custom Audio Upload
                </button>
              </div>
            </div>

            {/* EN & VI Script Textareas + Custom Audio Upload / Preview */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* English */}
              <div className="rounded-xl border border-slate-200/80 p-3.5 space-y-3 bg-white">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="narration-text-en"
                    className="text-xs font-semibold text-slate-800"
                  >
                    English (EN) · Modes 1–4
                  </label>
                  {audioSourceMode === 'custom_upload' ? (
                    <span className="rounded border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-800">
                      Custom Audio
                    </span>
                  ) : draftStaleEn ? (
                    <span className="rounded border border-amber-300 bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">
                      STALE
                    </span>
                  ) : (
                    <span className="rounded border border-sky-200 bg-sky-50 px-1.5 py-0.5 text-[10px] font-semibold text-sky-800">
                      TTS Ready
                    </span>
                  )}
                </div>

                <textarea
                  id="narration-text-en"
                  rows={3}
                  value={customTextEn}
                  onChange={(e) => setCustomTextEn(e.target.value)}
                  placeholder="English narration script..."
                  className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-red-700"
                />

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-100">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      data-testid="generate-tts-en"
                      disabled={
                        generatingLang !== null ||
                        uploadingLang !== null ||
                        !customTextEn.trim() ||
                        (scopeTab === 'package' && !selectedPackage) ||
                        (scopeTab === 'session' && !targetSessionId.trim())
                      }
                      onClick={() => void handleGenerateCueTts('en')}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-red-200 bg-red-50 hover:bg-red-100 disabled:opacity-50 disabled:cursor-not-allowed text-xs font-semibold text-red-800 transition-colors"
                    >
                      {generatingLang === 'en' ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Sparkles className="w-3.5 h-3.5" />
                      )}
                      <span>
                        {generatingLang === 'en'
                          ? 'Generating EN...'
                          : 'Generate EN Audio'}
                      </span>
                    </button>

                    <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-slate-700 cursor-pointer transition-colors">
                      <Upload className="w-3.5 h-3.5 text-slate-500" />
                      <span>
                        {uploadingLang === 'en'
                          ? 'Uploading EN...'
                          : 'Upload EN Audio'}
                      </span>
                      <input
                        type="file"
                        accept="audio/*"
                        aria-label="Upload EN custom audio"
                        disabled={
                          uploadingLang !== null || generatingLang !== null
                        }
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          e.target.value = '';
                          void handleAudioFileUpload('en', file);
                        }}
                        className="sr-only"
                      />
                    </label>
                  </div>

                  {audioUrlEn ? (
                    <button
                      type="button"
                      onClick={() => handleTogglePreviewAudio('en', audioUrlEn)}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-red-200 bg-red-50 hover:bg-red-100 text-xs font-semibold text-red-800 transition-colors"
                    >
                      {playingLang === 'en' ? (
                        <>
                          <Square className="w-3 h-3 fill-current" />
                          <span>Stop EN</span>
                        </>
                      ) : (
                        <>
                          <Play className="w-3 h-3 fill-current" />
                          <span>Preview Audio (EN)</span>
                        </>
                      )}
                    </button>
                  ) : (
                    <button
                      type="button"
                      aria-label="Speak Preview (EN)"
                      disabled={!customTextEn.trim()}
                      onClick={() =>
                        handleToggleSpeakPreview('en', customTextEn)
                      }
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 disabled:opacity-50 text-xs font-semibold text-slate-700 transition-colors"
                    >
                      {speakingLang === 'en' ? (
                        <>
                          <Square className="w-3 h-3 fill-current" />
                          <span>Stop Speak</span>
                        </>
                      ) : (
                        <>
                          <Play className="w-3 h-3 fill-current" />
                          <span>Speak Preview</span>
                        </>
                      )}
                    </button>
                  )}
                </div>
              </div>

              {/* Vietnamese */}
              <div className="rounded-xl border border-slate-200/80 p-3.5 space-y-3 bg-white">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="narration-text-vi"
                    className="text-xs font-semibold text-slate-800"
                  >
                    Vietnamese (VI) · Modes 5–8
                  </label>
                  {audioSourceMode === 'custom_upload' ? (
                    <span className="rounded border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-800">
                      Custom Audio
                    </span>
                  ) : draftStaleVi ? (
                    <span className="rounded border border-amber-300 bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">
                      STALE
                    </span>
                  ) : (
                    <span className="rounded border border-sky-200 bg-sky-50 px-1.5 py-0.5 text-[10px] font-semibold text-sky-800">
                      TTS Ready
                    </span>
                  )}
                </div>

                <textarea
                  id="narration-text-vi"
                  rows={3}
                  value={customTextVi}
                  onChange={(e) => setCustomTextVi(e.target.value)}
                  placeholder="Vietnamese narration script..."
                  className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-red-700"
                />

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-100">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      data-testid="generate-tts-vi"
                      disabled={
                        generatingLang !== null ||
                        uploadingLang !== null ||
                        !customTextVi.trim() ||
                        (scopeTab === 'package' && !selectedPackage) ||
                        (scopeTab === 'session' && !targetSessionId.trim())
                      }
                      onClick={() => void handleGenerateCueTts('vi')}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-red-200 bg-red-50 hover:bg-red-100 disabled:opacity-50 disabled:cursor-not-allowed text-xs font-semibold text-red-800 transition-colors"
                    >
                      {generatingLang === 'vi' ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Sparkles className="w-3.5 h-3.5" />
                      )}
                      <span>
                        {generatingLang === 'vi'
                          ? 'Generating VI...'
                          : 'Generate VI Audio'}
                      </span>
                    </button>

                    <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-slate-700 cursor-pointer transition-colors">
                      <Upload className="w-3.5 h-3.5 text-slate-500" />
                      <span>
                        {uploadingLang === 'vi'
                          ? 'Uploading VI...'
                          : 'Upload VI Audio'}
                      </span>
                      <input
                        type="file"
                        accept="audio/*"
                        aria-label="Upload VI custom audio"
                        disabled={
                          uploadingLang !== null || generatingLang !== null
                        }
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          e.target.value = '';
                          void handleAudioFileUpload('vi', file);
                        }}
                        className="sr-only"
                      />
                    </label>
                  </div>

                  {audioUrlVi ? (
                    <button
                      type="button"
                      onClick={() => handleTogglePreviewAudio('vi', audioUrlVi)}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-red-200 bg-red-50 hover:bg-red-100 text-xs font-semibold text-red-800 transition-colors"
                    >
                      {playingLang === 'vi' ? (
                        <>
                          <Square className="w-3 h-3 fill-current" />
                          <span>Stop VI</span>
                        </>
                      ) : (
                        <>
                          <Play className="w-3 h-3 fill-current" />
                          <span>Preview Audio (VI)</span>
                        </>
                      )}
                    </button>
                  ) : (
                    <button
                      type="button"
                      aria-label="Speak Preview (VI)"
                      disabled={!customTextVi.trim()}
                      onClick={() =>
                        handleToggleSpeakPreview('vi', customTextVi)
                      }
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 disabled:opacity-50 text-xs font-semibold text-slate-700 transition-colors"
                    >
                      {speakingLang === 'vi' ? (
                        <>
                          <Square className="w-3 h-3 fill-current" />
                          <span>Stop Speak</span>
                        </>
                      ) : (
                        <>
                          <Play className="w-3 h-3 fill-current" />
                          <span>Speak Preview</span>
                        </>
                      )}
                    </button>
                  )}
                </div>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="submit"
                disabled={
                  isSaving ||
                  uploadingLang !== null ||
                  generatingLang !== null ||
                  (scopeTab === 'package' && !selectedPackage) ||
                  (scopeTab === 'session' && !targetSessionId.trim())
                }
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-red-700 hover:bg-red-800 disabled:opacity-50 disabled:cursor-not-allowed text-xs font-semibold text-white transition-colors"
              >
                <Save className="w-3.5 h-3.5" />
                <span>{isSaving ? 'Saving...' : 'Save Narration Config'}</span>
              </button>
            </div>
          </form>
        </section>

        {/* Saved Configs Overview */}
        <section className="rounded-xl border border-slate-200/80 bg-white shadow-sm overflow-hidden">
          <div className="min-h-10 px-4 py-2.5 border-b border-slate-100 flex items-center justify-between gap-2">
            <h2 className="font-display text-sm font-semibold text-slate-900">
              {scopeTab === 'package'
                ? 'Configured Package Rules'
                : 'Configured Session Overrides'}
            </h2>
            <span className="font-mono text-xs text-slate-400 tabular-nums">
              {loadingRecords ? 'Loading...' : `${savedRecords.length} saved`}
            </span>
          </div>

          {savedRecords.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-400">
              No custom rules saved for this{' '}
              {scopeTab === 'package' ? 'package' : 'session'} yet. Default
              templates apply automatically.
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {savedRecords.map((rec) => {
                const stale =
                  rec.audioSourceMode === 'tts' &&
                  (isNarrationStale(rec, 'en') || isNarrationStale(rec, 'vi'));
                const ruleLabel = formatKeyLabel(
                  rec.targetType,
                  rec.levelOrModeKey
                );
                const enRuleKey = `${rec.id}:en`;
                const viRuleKey = `${rec.id}:vi`;
                return (
                  <div
                    key={rec.id}
                    className="w-full px-4 py-2.5 hover:bg-slate-50 flex flex-wrap items-center justify-between gap-2 transition-colors"
                  >
                    <button
                      type="button"
                      onClick={() => handleSelectSavedRecord(rec)}
                      className="flex items-center gap-2 min-w-0 text-left flex-1"
                    >
                      <span className="text-xs font-semibold text-slate-800 truncate">
                        {ruleLabel}
                      </span>
                      <span
                        className={`rounded px-1.5 py-0.5 text-[10px] font-semibold shrink-0 ${
                          rec.enabled
                            ? 'bg-emerald-50 text-emerald-800'
                            : 'bg-slate-100 text-slate-500'
                        }`}
                      >
                        {rec.enabled ? 'ON' : 'OFF'}
                      </span>
                    </button>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {rec.audioUrlEn && (
                        <button
                          type="button"
                          aria-label={`Play EN audio for ${ruleLabel}`}
                          onClick={() =>
                            handleToggleRulePreviewAudio(
                              enRuleKey,
                              rec.audioUrlEn
                            )
                          }
                          className="inline-flex items-center gap-1 rounded border border-red-200 bg-red-50 hover:bg-red-100 px-1.5 py-0.5 text-[10px] font-semibold text-red-800 transition-colors"
                        >
                          {playingRuleKey === enRuleKey ? (
                            <Square className="w-2.5 h-2.5 fill-current" />
                          ) : (
                            <Play className="w-2.5 h-2.5 fill-current" />
                          )}
                          <span>EN</span>
                        </button>
                      )}
                      {rec.audioUrlVi && (
                        <button
                          type="button"
                          aria-label={`Play VI audio for ${ruleLabel}`}
                          onClick={() =>
                            handleToggleRulePreviewAudio(
                              viRuleKey,
                              rec.audioUrlVi
                            )
                          }
                          className="inline-flex items-center gap-1 rounded border border-red-200 bg-red-50 hover:bg-red-100 px-1.5 py-0.5 text-[10px] font-semibold text-red-800 transition-colors"
                        >
                          {playingRuleKey === viRuleKey ? (
                            <Square className="w-2.5 h-2.5 fill-current" />
                          ) : (
                            <Play className="w-2.5 h-2.5 fill-current" />
                          )}
                          <span>VI</span>
                        </button>
                      )}
                      {rec.audioSourceMode === 'custom_upload' ? (
                        <span className="rounded border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-800">
                          Custom Audio
                        </span>
                      ) : stale ? (
                        <span className="rounded border border-amber-300 bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">
                          STALE
                        </span>
                      ) : (
                        <span className="rounded border border-sky-200 bg-sky-50 px-1.5 py-0.5 text-[10px] font-semibold text-sky-800">
                          TTS Ready
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
          </div>
        )}
      </div>
    </div>
  );
};
