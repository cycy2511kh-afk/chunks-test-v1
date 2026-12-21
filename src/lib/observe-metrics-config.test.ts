import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_OBSERVE_CANVAS_METRICS_CONFIG,
  loadObserveCanvasMetricsConfig,
  OBSERVE_CANVAS_METRICS_STORAGE_KEY,
  resetObserveCanvasMetricsConfig,
  saveObserveCanvasMetricsConfig,
  subscribeObserveCanvasMetricsConfig,
} from './observe-metrics-config';

describe('observe-metrics-config', () => {
  const storageMap = new Map<string, string>();
  const listeners = new Map<string, Set<EventListener>>();

  beforeEach(() => {
    storageMap.clear();
    listeners.clear();
    vi.stubGlobal('window', {
      localStorage: {
        getItem: (key: string) => storageMap.get(key) ?? null,
        setItem: (key: string, val: string) => {
          storageMap.set(key, val);
        },
        removeItem: (key: string) => {
          storageMap.delete(key);
        },
      },
      addEventListener: (type: string, cb: EventListener) => {
        const set = listeners.get(type) ?? new Set<EventListener>();
        set.add(cb);
        listeners.set(type, set);
      },
      removeEventListener: (type: string, cb: EventListener) => {
        listeners.get(type)?.delete(cb);
      },
      dispatchEvent: (event: Event) => {
        for (const cb of listeners.get(event.type) ?? []) {
          cb(event);
        }
        return true;
      },
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('defaults all Observe canvas metrics to visible when storage is empty', () => {
    expect(loadObserveCanvasMetricsConfig()).toEqual(
      DEFAULT_OBSERVE_CANVAS_METRICS_CONFIG
    );
  });

  it('persists toggled RFC / %c settings and notifies subscribers immediately', () => {
    const received: Array<typeof DEFAULT_OBSERVE_CANVAS_METRICS_CONFIG> = [];
    const unsubscribe = subscribeObserveCanvasMetricsConfig((next) => {
      received.push(next);
    });

    const updated = {
      ...DEFAULT_OBSERVE_CANVAS_METRICS_CONFIG,
      rfc: false,
      percentC: false,
    };
    saveObserveCanvasMetricsConfig(updated);

    expect(storageMap.get(OBSERVE_CANVAS_METRICS_STORAGE_KEY)).toBe(
      JSON.stringify(updated)
    );
    expect(loadObserveCanvasMetricsConfig()).toEqual(updated);
    expect(received).toEqual([updated]);

    unsubscribe();
  });

  it('resets all metrics back to defaults', () => {
    saveObserveCanvasMetricsConfig({
      rfc: false,
      percentC: false,
      liveN: false,
      dayPill: false,
    });
    const reset = resetObserveCanvasMetricsConfig();
    expect(reset).toEqual(DEFAULT_OBSERVE_CANVAS_METRICS_CONFIG);
    expect(loadObserveCanvasMetricsConfig()).toEqual(
      DEFAULT_OBSERVE_CANVAS_METRICS_CONFIG
    );
  });
});
