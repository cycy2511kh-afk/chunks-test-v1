import {
  RedSecondaryScreenPayload,
  TestItem,
} from '../types/scoring';
import { supabase } from './supabase';

const RED_STORAGE_PREFIX = 'chunks_red_screen_state:';
const RED_CHANNEL_PREFIX = 'chunks_red_screen:';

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

export function buildRedSecondaryPayload(args: {
  runId: string;
  item: TestItem;
  currentItemIndex: number;
  status: 'active' | 'completed';
}): RedSecondaryScreenPayload {
  const { runId, item, currentItemIndex, status } = args;
  const maxHints = Math.max(
    1,
    Math.min(4, item.hintCount ?? item.hints?.length ?? 1)
  );
  const rawHints = (item.hints ?? []).slice(0, maxHints);

  const activeHints = rawHints.map((hint) => {
    const clean: RedSecondaryScreenPayload['activeHints'][number] = {
      slot: hint.slot,
      category: hint.category,
      text: hint.text,
    };
    if (hint.detail) {
      clean.detail = hint.detail;
    }
    return clean;
  });

  return {
    runId,
    level: item.level,
    mode: item.mode,
    currentItemIndex,
    hintCount: maxHints,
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
    result.push({
      slot,
      category,
      ...(detail ? { detail } : {}),
      text,
    });
  }
  return result;
}

function mapRpcRowToPayload(row: RpcRedSyncRow): RedSecondaryScreenPayload {
  return {
    runId: row.run_id,
    level: Number(row.level),
    mode: Number(row.mode),
    currentItemIndex: Number(row.current_item_index),
    hintCount: Number(row.hint_count),
    activeHints: sanitizeHintsArray(row.active_hints_json),
    status: row.status === 'completed' ? 'completed' : 'active',
    updatedAt: row.updated_at,
  };
}

function getStorageKey(runId: string, shareToken: string): string {
  return `${RED_STORAGE_PREFIX}${runId}:${shareToken}`;
}

export class RedScreenSyncBridge {
  private publishChannels = new Map<string, ReturnType<typeof supabase.channel>>();

  async publishState(
    payload: RedSecondaryScreenPayload,
    shareToken: string
  ): Promise<void> {
    if (!payload.runId || !shareToken) return;

    const sanitizedPayload: RedSecondaryScreenPayload = {
      runId: payload.runId,
      level: payload.level,
      mode: payload.mode,
      currentItemIndex: payload.currentItemIndex,
      hintCount: payload.hintCount,
      activeHints: payload.activeHints.map((h) => ({
        slot: h.slot,
        category: h.category,
        ...(h.detail ? { detail: h.detail } : {}),
        text: h.text,
      })),
      status: payload.status,
      updatedAt: payload.updatedAt,
    };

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

    // 2. Supabase table upsert when authenticated
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const userId = sessionData.session?.user?.id;
      if (userId) {
        await supabase.from('test_run_sync_state').upsert(
          {
            run_id: sanitizedPayload.runId,
            teacher_id: userId,
            share_token: shareToken,
            module_key: 'red_test',
            level: sanitizedPayload.level,
            mode: sanitizedPayload.mode,
            current_item_index: sanitizedPayload.currentItemIndex,
            hint_count: sanitizedPayload.hintCount,
            active_hints_json: sanitizedPayload.activeHints,
            status: sanitizedPayload.status,
            updated_at: sanitizedPayload.updatedAt,
          },
          { onConflict: 'run_id' }
        );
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

    const deliver = (payload: RedSecondaryScreenPayload) => {
      if (disposed) return;
      const sig = `${payload.updatedAt}|${payload.currentItemIndex}|${payload.status}|${JSON.stringify(payload.activeHints)}`;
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
