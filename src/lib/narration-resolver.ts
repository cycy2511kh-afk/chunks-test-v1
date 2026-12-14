import {
  NarrationAudioSourceMode,
  NarrationConfigRecord,
  NarrationTargetType,
} from '../types/scoring';

export const DEFAULT_NARRATION_TEMPLATES: Record<
  NarrationTargetType,
  { en: string; vi: string }
> = {
  test_intro: {
    en: 'Welcome to the Chunks speaking test. Listen carefully to each prompt and respond naturally.',
    vi: 'Chào mừng bạn đến với bài kiểm tra phản xạ Chunks. Hãy lắng nghe kỹ từng câu và phản hồi tự nhiên.',
  },
  session_intro: {
    en: 'Starting the next test level. Focus on rhythm, clarity, and steady phrasing.',
    vi: 'Bắt đầu cấp độ tiếp theo. Hãy tập trung vào nhịp điệu, độ rõ và cách diễn đạt trôi chảy.',
  },
  test_endtro: {
    en: 'You have completed this Chunks test session. Great effort!',
    vi: 'Bạn đã hoàn thành phiên kiểm tra Chunks này. Làm tốt lắm!',
  },
};

export interface ResolvedNarrationCue {
  targetType: NarrationTargetType;
  shouldPlay: boolean;
  sourceScope: 'session' | 'package' | 'default';
  audioSourceMode: NarrationAudioSourceMode;
  language: 'en' | 'vi';
  text: string;
  audioUrl: string | null;
  isStale: boolean;
}

export async function sha256Hex(input: string): Promise<string> {
  const data = new TextEncoder().encode(input);
  if (typeof globalThis.crypto !== 'undefined' && globalThis.crypto.subtle) {
    const digest = await globalThis.crypto.subtle.digest('SHA-256', data);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  // Deterministic non-crypto fallback only when Web Crypto subtle is unavailable
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < data.length; i++) {
    h1 ^= data[i];
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= data[i] + i;
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return (
    (h1 >>> 0).toString(16).padStart(8, '0') +
    (h2 >>> 0).toString(16).padStart(8, '0')
  ).padEnd(64, '0');
}

export function isNarrationStale(
  config: Pick<
    NarrationConfigRecord,
    | 'audioSourceMode'
    | 'customTextEn'
    | 'customTextVi'
    | 'textSha256En'
    | 'textSha256Vi'
    | 'assetSha256En'
    | 'assetSha256Vi'
  >,
  lang: 'en' | 'vi'
): boolean {
  if (config.audioSourceMode === 'custom_upload') {
    return false;
  }

  const trimmedText = (
    lang === 'en' ? config.customTextEn : config.customTextVi
  )?.trim();
  if (!trimmedText) {
    return false;
  }

  const textSha = lang === 'en' ? config.textSha256En : config.textSha256Vi;
  const assetSha = lang === 'en' ? config.assetSha256En : config.assetSha256Vi;

  if (!assetSha) {
    return true;
  }
  return textSha !== assetSha;
}

function findMatchingConfig(
  records: NarrationConfigRecord[],
  targetType: NarrationTargetType,
  key: string | null
): NarrationConfigRecord | undefined {
  return records.find(
    (record) =>
      record.targetType === targetType &&
      (record.levelOrModeKey || null) === key
  );
}

export function resolveNarrationCue(args: {
  targetType: NarrationTargetType;
  mode: number;
  level: number;
  packageConfigs: NarrationConfigRecord[];
  sessionOverrides: NarrationConfigRecord[];
}): ResolvedNarrationCue {
  const { targetType, mode, level, packageConfigs, sessionOverrides } = args;
  const language: 'en' | 'vi' = mode <= 4 ? 'en' : 'vi';

  let matched: NarrationConfigRecord | undefined;
  let sourceScope: 'session' | 'package' | 'default' = 'default';

  if (targetType === 'session_intro') {
    const levelKey = `level_${level}`;
    const modeKey = `mode_${mode}`;

    matched =
      findMatchingConfig(sessionOverrides, 'session_intro', levelKey) ??
      findMatchingConfig(sessionOverrides, 'session_intro', modeKey);

    if (matched) {
      sourceScope = 'session';
    } else {
      matched =
        findMatchingConfig(packageConfigs, 'session_intro', levelKey) ??
        findMatchingConfig(packageConfigs, 'session_intro', modeKey);
      if (matched) {
        sourceScope = 'package';
      }
    }
  } else {
    matched = findMatchingConfig(sessionOverrides, targetType, null);
    if (matched) {
      sourceScope = 'session';
    } else {
      matched = findMatchingConfig(packageConfigs, targetType, null);
      if (matched) {
        sourceScope = 'package';
      }
    }
  }

  if (!matched) {
    return {
      targetType,
      shouldPlay: true,
      sourceScope: 'default',
      audioSourceMode: 'tts',
      language,
      text: DEFAULT_NARRATION_TEMPLATES[targetType][language],
      audioUrl: null,
      isStale: false,
    };
  }

  const rawText =
    language === 'en' ? matched.customTextEn : matched.customTextVi;
  const text =
    rawText?.trim() || DEFAULT_NARRATION_TEMPLATES[targetType][language];
  const audioUrl =
    language === 'en'
      ? (matched.audioUrlEn ?? null)
      : (matched.audioUrlVi ?? null);

  return {
    targetType,
    shouldPlay: matched.enabled,
    sourceScope,
    audioSourceMode: matched.audioSourceMode,
    language,
    text,
    audioUrl,
    isStale: isNarrationStale(matched, language),
  };
}
