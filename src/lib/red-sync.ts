import {
  RedHintPlacement,
  RedHintRevealMode,
  RedSecondaryScreenPayload,
  TestItem,
  TestSetId,
} from '../types/scoring';
import { getRedHintPlacements } from './red-placement-matrix';
import { supabase } from './supabase';

const RED_STORAGE_PREFIX = 'chunks_red_screen_state:';
const RED_CHANNEL_PREFIX = 'chunks_red_screen:';

function isValidPlacement(val: unknown): val is RedHintPlacement {
  return val === 'start' || val === 'middle' || val === 'end';
}

function isMissingColumnError(
  error: { message?: string; code?: string } | null | undefined
): boolean {
  if (!error) return false;
  const code = typeof error.code === 'string' ? error.code : '';
  if (code === '42703' || code === 'PGRST204') return true;
  const msg =
    typeof error.message === 'string' ? error.message.toLowerCase() : '';
  return (
    (msg.includes('column') && msg.includes('does not exist')) ||
    (msg.includes('could not find the') && msg.includes('schema cache'))
  );
}

export function generateRedShareToken(): string {
  if (typeof globalThis.crypto !== 'undefined' && globalThis.crypto.getRandomValues) {
    const bytes = new Uint8Array(24);
    globalThis.crypto.getRandomValues(bytes);
    return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  }
  return `${Date.now().toString(36)}_${Math.random().toString(36).slice(2)}_${Math.random().toString(36).slice(2)}`.padEnd(
    32,
    '0'
  );
}

function isValidRevealMode(val: unknown): val is RedHintRevealMode {
  return val === 'step' || val === 'all' || val === 'after_audio';
}

export function buildRedSecondaryPayload(args: {
  runId: string;
  studentName?: string;
  item: TestItem;
  currentItemIndex: number;
  status: 'active' | 'completed';
  revealedHintCount?: number;
  hintRevealMode?: RedHintRevealMode;
}): RedSecondaryScreenPayload {
  const {
    runId,
    studentName,
    item,
    currentItemIndex,
    status,
    revealedHintCount,
    hintRevealMode = 'step',
  } = args;
  const maxHints = Math.max(
    1,
    Math.min(4, item.hintCount ?? item.hints?.length ?? 1)
  ) as 1 | 2 | 3 | 4;
  const rawHints = (item.hints ?? []).slice(0, maxHints);
  const fallbackPlacements = getRedHintPlacements(
    item.level,
    maxHints,
    item.setId
  );

  const activeHints = rawHints.map((hint, idx) => {
    const clean: RedSecondaryScreenPayload['activeHints'][number] = {
      slot: hint.slot,
      category: hint.category,
      text: hint.text,
      placement: hint.placement ?? fallbackPlacements[idx],
    };
    if (hint.detail) {
      clean.detail = hint.detail;
    }
    return clean;
  });

  const promptLanguage: 'en' | 'vi' =
    item.promptLanguage === 'en' || item.promptLanguage === 'vi'
      ? item.promptLanguage
      : item.mode <= 4
        ? 'en'
        : 'vi';

  const totalVisible = activeHints.length || maxHints;
  const resolvedRevealMode: RedHintRevealMode =
    status === 'completed'
      ? 'all'
      : isValidRevealMode(hintRevealMode)
        ? hintRevealMode
        : 'step';
  const resolvedRevealedCount =
    resolvedRevealMode === 'all'
      ? totalVisible
      : resolvedRevealMode === 'after_audio'
        ? Math.max(0, Math.min(totalVisible, Math.round(revealedHintCount ?? 0)))
        : Math.max(1, Math.min(totalVisible, Math.round(revealedHintCount ?? 1)));

  const cleanStudentName =
    typeof studentName === 'string' && studentName.trim()
      ? studentName.trim()
      : undefined;

  return {
    runId,
    ...(cleanStudentName ? { studentName: cleanStudentName } : {}),
    level: item.level,
    mode: item.mode,
    promptLanguage,
    currentItemIndex,
    hintCount: maxHints,
    revealedHintCount: resolvedRevealedCount,
    hintRevealMode: resolvedRevealMode,
    activeHints,
    status,
    updatedAt: new Date().toISOString(),
  };
}

export function createRedScreenShareUrl(
  origin: string,
  runId: string,
  shareToken: string
): string {
  const cleanOrigin = origin.replace(/\/+$/, '');
  return `${cleanOrigin}/shared/red/${encodeURIComponent(runId)}?token=${encodeURIComponent(shareToken)}`;
}

interface RpcRedSyncRow {
  run_id: string;
  level: number;
  mode: number;
  set_id?: TestSetId | null;
  prompt_language?: 'en' | 'vi' | null;
  current_item_index: number;
  hint_count: number;
  active_hints_json: unknown;
  status: 'active' | 'completed';
  updated_at: string;
}

function sanitizeHintsArray(raw: unknown): RedSecondaryScreenPayload['activeHints'] {
  if (!Array.isArray(raw)) return [];
  const result: RedSecondaryScreenPayload['activeHints'] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue;
    const obj = entry as Record<string, unknown>;
    const slot = typeof obj.slot === 'number' ? obj.slot : result.length + 1;
    const category = typeof obj.category === 'string' ? obj.category : '';
    const text = typeof obj.text === 'string' ? obj.text : '';
    const detail =
      typeof obj.detail === 'string' && obj.detail.trim()
        ? obj.detail
        : undefined;
    const placement = isValidPlacement(obj.placement)
      ? obj.placement
      : undefined;
    result.push({
      slot,
      category,
      ...(detail ? { detail } : {}),
      text,
      ...(placement ? { placement } : {}),
    });
  }
  return result;
}

function extractRevealStateFromHintsJson(
  raw: unknown,
  fallbackCount: number
): {
  revealedHintCount: number;
  hintRevealMode: RedHintRevealMode;
  studentName?: string;
} {
  if (!Array.isArray(raw) || raw.length === 0) {
    return {
      revealedHintCount: Math.max(1, fallbackCount),
      hintRevealMode: 'all',
    };
  }
  let hasExplicitRevealFlags = false;
  let explicitRevealMode: RedHintRevealMode | undefined;
  let studentName: string | undefined;
  let revealedCount = 0;
  let sawHidden = false;
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue;
    const obj = entry as Record<string, unknown>;
    if (!explicitRevealMode && isValidRevealMode(obj.revealMode)) {
      explicitRevealMode = obj.revealMode;
    }
    if (
      !studentName &&
      typeof obj.studentName === 'string' &&
      obj.studentName.trim()
    ) {
      studentName = obj.studentName.trim();
    }
    if (typeof obj.revealed === 'boolean') {
      hasExplicitRevealFlags = true;
      if (obj.revealed && !sawHidden) {
        revealedCount += 1;
      } else {
        sawHidden = true;
      }
    }
  }

  if (explicitRevealMode === 'after_audio') {
    const count = hasExplicitRevealFlags
      ? Math.max(0, Math.min(raw.length, revealedCount))
      : 0;
    return {
      revealedHintCount: count,
      hintRevealMode: 'after_audio',
      ...(studentName ? { studentName } : {}),
    };
  }

  if (!hasExplicitRevealFlags) {
    return {
      revealedHintCount: Math.max(1, raw.length),
      hintRevealMode: explicitRevealMode ?? 'all',
      ...(studentName ? { studentName } : {}),
    };
  }
  if (!sawHidden) {
    return {
      revealedHintCount: Math.max(1, raw.length),
      hintRevealMode: explicitRevealMode ?? 'all',
      ...(studentName ? { studentName } : {}),
    };
  }
  return {
    revealedHintCount: Math.max(
      0,
      Math.min(raw.length, revealedCount)
    ),
    hintRevealMode: explicitRevealMode ?? 'step',
    ...(studentName ? { studentName } : {}),
  };
}

function normalizePayloadPlacements(
  payload: RedSecondaryScreenPayload,
  setId?: TestSetId
): RedSecondaryScreenPayload {
  const mode = Number(payload.mode);
  const level = Number(payload.level);
  const hintCount = Math.min(
    4,
    Math.max(1, Number(payload.hintCount) || payload.activeHints.length || 1)
  ) as 1 | 2 | 3 | 4;
  const promptLanguage: 'en' | 'vi' =
    payload.promptLanguage === 'en' || payload.promptLanguage === 'vi'
      ? payload.promptLanguage
      : mode <= 4
        ? 'en'
        : 'vi';
  const resolvedSetId =
    setId ?? (payload as RedSecondaryScreenPayload & { setId?: TestSetId }).setId;
  const fallbackPlacements = getRedHintPlacements(
    level,
    hintCount,
    resolvedSetId
  );
  const activeHints = payload.activeHints.map((h, idx) => ({
    slot: h.slot,
    category: h.category,
    ...(h.detail ? { detail: h.detail } : {}),
    text: h.text,
    placement: isValidPlacement(h.placement)
      ? h.placement
      : fallbackPlacements[idx],
  }));

  const totalVisible = Math.max(1, activeHints.length || hintCount);
  const hintRevealMode: RedHintRevealMode =
    payload.status === 'completed'
      ? 'all'
      : isValidRevealMode(payload.hintRevealMode)
        ? payload.hintRevealMode
        : 'all';
  const revealedHintCount =
    hintRevealMode === 'all'
      ? totalVisible
      : hintRevealMode === 'after_audio'
        ? Math.max(
            0,
            Math.min(totalVisible, Math.round(payload.revealedHintCount ?? 0))
          )
        : Math.max(
            1,
            Math.min(
              totalVisible,
              Math.round(payload.revealedHintCount ?? totalVisible)
            )
          );

  const cleanStudentName =
    typeof payload.studentName === 'string' && payload.studentName.trim()
      ? payload.studentName.trim()
      : undefined;

  return {
    ...payload,
    ...(cleanStudentName ? { studentName: cleanStudentName } : {}),
    level,
    mode,
    promptLanguage,
    hintCount,
    revealedHintCount,
    hintRevealMode,
    activeHints,
  };
}

function mapRpcRowToPayload(row: RpcRedSyncRow): RedSecondaryScreenPayload {
  const level = Number(row.level);
  const mode = Number(row.mode);
  const hintCount = Number(row.hint_count);
  const promptLanguage: 'en' | 'vi' =
    row.prompt_language === 'en' || row.prompt_language === 'vi'
      ? row.prompt_language
      : mode <= 4
        ? 'en'
        : 'vi';
  const activeHints = sanitizeHintsArray(row.active_hints_json);
  const revealState = extractRevealStateFromHintsJson(
    row.active_hints_json,
    activeHints.length || hintCount
  );
  return normalizePayloadPlacements(
    {
      runId: row.run_id,
      ...(revealState.studentName ? { studentName: revealState.studentName } : {}),
      level,
      mode,
      promptLanguage,
      currentItemIndex: Number(row.current_item_index),
      hintCount,
      revealedHintCount: revealState.revealedHintCount,
      hintRevealMode: revealState.hintRevealMode,
      activeHints,
      status: row.status === 'completed' ? 'completed' : 'active',
      updatedAt: row.updated_at,
    },
    row.set_id ?? undefined
  );
}

function getStorageKey(runId: string, shareToken: string): string {
  return `${RED_STORAGE_PREFIX}${runId}:${shareToken}`;
}

export class RedScreenSyncBridge {
  private publishChannels = new Map<string, ReturnType<typeof supabase.channel>>();
  private supportsPromptLanguageColumn = true;

  async publishState(
    payload: RedSecondaryScreenPayload,
    shareToken: string
  ): Promise<void> {
    if (!payload.runId || !shareToken) return;

    const sanitizedPayload = normalizePayloadPlacements({
      runId: payload.runId,
      ...(payload.studentName ? { studentName: payload.studentName } : {}),
      level: payload.level,
      mode: payload.mode,
      promptLanguage: payload.promptLanguage,
      currentItemIndex: payload.currentItemIndex,
      hintCount: payload.hintCount,
      revealedHintCount: payload.revealedHintCount,
      hintRevealMode: payload.hintRevealMode,
      activeHints: payload.activeHints.map((h) => ({
        slot: h.slot,
        category: h.category,
        ...(h.detail ? { detail: h.detail } : {}),
        text: h.text,
        ...(h.placement ? { placement: h.placement } : {}),
      })),
      status: payload.status,
      updatedAt: payload.updatedAt,
    });

    // 1. Local same-browser fallback (localStorage + BroadcastChannel)
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(
          getStorageKey(sanitizedPayload.runId, shareToken),
          JSON.stringify({ shareToken, payload: sanitizedPayload })
        );
      }
    } catch {
      // Ignore storage quota / restricted context errors
    }

    try {
      if (typeof BroadcastChannel !== 'undefined') {
        const bc = new BroadcastChannel(
          `${RED_CHANNEL_PREFIX}${sanitizedPayload.runId}`
        );
        bc.postMessage({ shareToken, payload: sanitizedPayload });
        bc.close();
      }
    } catch {
      // Ignore BroadcastChannel errors
    }

    // 2. Supabase table upsert when authenticated (with missing prompt_language column fallback)
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const userId = sessionData.session?.user?.id;
      if (userId) {
        const serializedHints = sanitizedPayload.activeHints.map((h, idx) => ({
          ...h,
          ...(sanitizedPayload.hintRevealMode === 'step' ||
          sanitizedPayload.hintRevealMode === 'after_audio'
            ? {
                revealed:
                  idx <
                  (sanitizedPayload.revealedHintCount ??
                    (sanitizedPayload.hintRevealMode === 'after_audio' ? 0 : 1)),
              }
            : {}),
          ...(idx === 0
            ? {
                revealMode: sanitizedPayload.hintRevealMode,
                ...(sanitizedPayload.studentName
                  ? { studentName: sanitizedPayload.studentName }
                  : {}),
              }
            : {}),
        }));
        const baseRow = {
          run_id: sanitizedPayload.runId,
          teacher_id: userId,
          share_token: shareToken,
          module_key: 'red_test',
          level: sanitizedPayload.level,
          mode: sanitizedPayload.mode,
          current_item_index: sanitizedPayload.currentItemIndex,
          hint_count: sanitizedPayload.hintCount,
          active_hints_json: serializedHints,
          status: sanitizedPayload.status,
          updated_at: sanitizedPayload.updatedAt,
        };
        if (this.supportsPromptLanguageColumn) {
          const { error } = await supabase.from('test_run_sync_state').upsert(
            {
              ...baseRow,
              prompt_language: sanitizedPayload.promptLanguage ?? 'en',
            },
            { onConflict: 'run_id' }
          );
          if (error && isMissingColumnError(error)) {
            this.supportsPromptLanguageColumn = false;
            await supabase
              .from('test_run_sync_state')
              .upsert(baseRow, { onConflict: 'run_id' });
          }
        } else {
          await supabase
            .from('test_run_sync_state')
            .upsert(baseRow, { onConflict: 'run_id' });
        }
      }
    } catch {
      // Non-fatal in preview/offline mode
    }

    // 3. Content-free ping on scoped Realtime topic (never broadcast full hints on public runId)
    try {
      if (typeof supabase.channel === 'function') {
        const topic = `red-screen:${sanitizedPayload.runId}:${shareToken}`;
        let ch = this.publishChannels.get(topic);
        if (!ch) {
          if (this.publishChannels.size >= 8) {
            const oldest = this.publishChannels.entries().next();
            if (!oldest.done) {
              const [oldKey, oldCh] = oldest.value;
              this.publishChannels.delete(oldKey);
              if (typeof supabase.removeChannel === 'function') {
                void supabase.removeChannel(oldCh);
              }
            }
          }
          ch = supabase.channel(topic);
          this.publishChannels.set(topic, ch);
          ch.subscribe();
        }
        await ch.send({
          type: 'broadcast',
          event: 'sync_ping',
          payload: { updatedAt: sanitizedPayload.updatedAt },
        });
      }
    } catch {
      // Realtime optional; polling RPC guarantees sync
    }
  }

  subscribe(
    runId: string,
    shareToken: string,
    onState: (payload: RedSecondaryScreenPayload) => void,
    onError?: (error: Error) => void
  ): () => void {
    if (!runId || !shareToken || shareToken.length < 16) {
      onError?.(new Error('Invalid or missing Red screen share link token.'));
      return () => undefined;
    }

    let disposed = false;
    let lastSignature = '';

    const deliver = (rawPayload: RedSecondaryScreenPayload) => {
      if (disposed) return;
      const payload = normalizePayloadPlacements(rawPayload);
      const sig = `${payload.updatedAt}|${payload.studentName ?? ''}|${payload.currentItemIndex}|${payload.promptLanguage}|${payload.status}|${payload.hintRevealMode}|${payload.revealedHintCount}|${JSON.stringify(payload.activeHints)}`;
      if (sig === lastSignature) return;
      lastSignature = sig;
      onState(payload);
    };

    // Check immediate localStorage snapshot if same-origin
    try {
      if (typeof localStorage !== 'undefined') {
        const raw = localStorage.getItem(getStorageKey(runId, shareToken));
        if (raw) {
          const parsed = JSON.parse(raw) as {
            shareToken?: string;
            payload?: RedSecondaryScreenPayload;
          };
          if (parsed?.shareToken === shareToken && parsed.payload) {
            deliver(parsed.payload);
          }
        }
      }
    } catch {
      // Ignore parse/storage errors
    }

    const fetchFromRpc = async () => {
      if (disposed) return;
      try {
        const { data, error } = await supabase.rpc(
          'get_red_secondary_screen_state',
          {
            p_run_id: runId,
            p_share_token: shareToken,
          }
        );
        if (disposed) return;
        if (error) {
          onError?.(new Error(error.message));
          return;
        }
        const row = Array.isArray(data)
          ? (data[0] as RpcRedSyncRow | undefined)
          : (data as RpcRedSyncRow | null);
        if (row && row.run_id) {
          deliver(mapRpcRowToPayload(row));
        }
      } catch (err) {
        if (!disposed) {
          onError?.(
            err instanceof Error
              ? err
              : new Error('Failed to sync Red hint screen.')
          );
        }
      }
    };

    void fetchFromRpc();
    const intervalId = globalThis.setInterval(() => {
      void fetchFromRpc();
    }, 1000);

    // BroadcastChannel listener
    let bc: BroadcastChannel | null = null;
    try {
      if (typeof BroadcastChannel !== 'undefined') {
        bc = new BroadcastChannel(`${RED_CHANNEL_PREFIX}${runId}`);
        bc.onmessage = (event: MessageEvent) => {
          const msg = event.data as {
            shareToken?: string;
            payload?: RedSecondaryScreenPayload;
          } | null;
          if (msg?.shareToken === shareToken && msg.payload) {
            deliver(msg.payload);
          }
        };
      }
    } catch {
      bc = null;
    }

    // storage event listener
    const storageKey = getStorageKey(runId, shareToken);
    const onStorage = (event: StorageEvent) => {
      if (event.key !== storageKey || !event.newValue) return;
      try {
        const parsed = JSON.parse(event.newValue) as {
          shareToken?: string;
          payload?: RedSecondaryScreenPayload;
        };
        if (parsed?.shareToken === shareToken && parsed.payload) {
          deliver(parsed.payload);
        }
      } catch {
        // Ignore malformed storage payload
      }
    };
    if (typeof window !== 'undefined') {
      window.addEventListener('storage', onStorage);
    }

    // Supabase Realtime scoped ping listener
    let realtimeChannel: ReturnType<typeof supabase.channel> | null = null;
    try {
      if (typeof supabase.channel === 'function') {
        realtimeChannel = supabase
          .channel(`red-screen:${runId}:${shareToken}`)
          .on('broadcast', { event: 'sync_ping' }, () => {
            void fetchFromRpc();
          })
          .subscribe();
      }
    } catch {
      realtimeChannel = null;
    }

    return () => {
      disposed = true;
      globalThis.clearInterval(intervalId);
      if (typeof window !== 'undefined') {
        window.removeEventListener('storage', onStorage);
      }
      if (bc) {
        try {
          bc.close();
        } catch {
          // ignore
        }
      }
      if (realtimeChannel && typeof supabase.removeChannel === 'function') {
        try {
          void supabase.removeChannel(realtimeChannel);
        } catch {
          // ignore
        }
      }
    };
  }
}

export const redScreenSyncBridge = new RedScreenSyncBridge();
