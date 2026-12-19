import { useCallback, useEffect, useState } from 'react';

export type ObserveCanvasMetricKey = 'rfc' | 'percentC' | 'liveN' | 'dayPill';

export type ObserveCanvasMetricsConfig = Record<ObserveCanvasMetricKey, boolean>;

export const OBSERVE_CANVAS_METRICS_STORAGE_KEY =
  'chunks-scoring:observe-canvas-metrics-config';

const OBSERVE_CANVAS_METRICS_EVENT =
  'chunks-scoring:observe-canvas-metrics-changed';

export const DEFAULT_OBSERVE_CANVAS_METRICS_CONFIG: ObserveCanvasMetricsConfig =
  {
    rfc: true,
    percentC: true,
    liveN: true,
    dayPill: true,
  };

export const OBSERVE_CANVAS_METRIC_ITEMS: Array<{
  key: ObserveCanvasMetricKey;
  label: string;
  description: string;
}> = [
  {
    key: 'rfc',
    label: 'RFC',
    description: 'Show live RFC percentage chip on student cards in Observe & Test canvas.',
  },
  {
    key: 'percentC',
    label: '%c',
    description: 'Show live %c percentage & spectrum color dot chip on student cards.',
  },
  {
    key: 'liveN',
    label: 'Live n (Chunks Depth)',
    description: 'Show live n= depth badge on student roster cards in the side rail.',
  },
  {
    key: 'dayPill',
    label: 'Day Pill',
    description: 'Show Day counter pill next to student name during Observe sessions.',
  },
];

export function loadObserveCanvasMetricsConfig(): ObserveCanvasMetricsConfig {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return { ...DEFAULT_OBSERVE_CANVAS_METRICS_CONFIG };
    }
    const raw = window.localStorage.getItem(OBSERVE_CANVAS_METRICS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_OBSERVE_CANVAS_METRICS_CONFIG };
    const parsed = JSON.parse(raw) as Partial<Record<string, unknown>>;
    if (!parsed || typeof parsed !== 'object') {
      return { ...DEFAULT_OBSERVE_CANVAS_METRICS_CONFIG };
    }
    return {
      rfc:
        typeof parsed.rfc === 'boolean'
          ? parsed.rfc
          : DEFAULT_OBSERVE_CANVAS_METRICS_CONFIG.rfc,
      percentC:
        typeof parsed.percentC === 'boolean'
          ? parsed.percentC
          : DEFAULT_OBSERVE_CANVAS_METRICS_CONFIG.percentC,
      liveN:
        typeof parsed.liveN === 'boolean'
          ? parsed.liveN
          : DEFAULT_OBSERVE_CANVAS_METRICS_CONFIG.liveN,
      dayPill:
        typeof parsed.dayPill === 'boolean'
          ? parsed.dayPill
          : DEFAULT_OBSERVE_CANVAS_METRICS_CONFIG.dayPill,
    };
  } catch {
    return { ...DEFAULT_OBSERVE_CANVAS_METRICS_CONFIG };
  }
}

export function saveObserveCanvasMetricsConfig(
  next: ObserveCanvasMetricsConfig
): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(
        OBSERVE_CANVAS_METRICS_STORAGE_KEY,
        JSON.stringify(next)
      );
    }
  } catch {
    // ignore storage errors
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent<ObserveCanvasMetricsConfig>(
        OBSERVE_CANVAS_METRICS_EVENT,
        { detail: next }
      )
    );
  }
}

export function resetObserveCanvasMetricsConfig(): ObserveCanvasMetricsConfig {
  const defaults = { ...DEFAULT_OBSERVE_CANVAS_METRICS_CONFIG };
  saveObserveCanvasMetricsConfig(defaults);
  return defaults;
}

export function subscribeObserveCanvasMetricsConfig(
  listener: (config: ObserveCanvasMetricsConfig) => void
): () => void {
  if (typeof window === 'undefined') return () => {};

  const handleCustom = (event: Event) => {
    const custom = event as CustomEvent<ObserveCanvasMetricsConfig>;
    if (custom.detail) {
      listener(custom.detail);
    } else {
      listener(loadObserveCanvasMetricsConfig());
    }
  };

  const handleStorage = (event: StorageEvent) => {
    if (
      event.key === OBSERVE_CANVAS_METRICS_STORAGE_KEY ||
      event.key === null
    ) {
      listener(loadObserveCanvasMetricsConfig());
    }
  };

  window.addEventListener(OBSERVE_CANVAS_METRICS_EVENT, handleCustom);
  window.addEventListener('storage', handleStorage);

  return () => {
    window.removeEventListener(OBSERVE_CANVAS_METRICS_EVENT, handleCustom);
    window.removeEventListener('storage', handleStorage);
  };
}

export function useObserveCanvasMetricsConfig() {
  const [config, setConfig] = useState<ObserveCanvasMetricsConfig>(() =>
    loadObserveCanvasMetricsConfig()
  );

  useEffect(() => {
    return subscribeObserveCanvasMetricsConfig((next) => {
      setConfig(next);
    });
  }, []);

  const setMetricVisible = useCallback(
    (key: ObserveCanvasMetricKey, visible: boolean) => {
      setConfig((prev) => {
        const next: ObserveCanvasMetricsConfig = { ...prev, [key]: visible };
        saveObserveCanvasMetricsConfig(next);
        return next;
      });
    },
    []
  );

  const resetAll = useCallback(() => {
    const defaults = resetObserveCanvasMetricsConfig();
    setConfig(defaults);
  }, []);

  return {
    config,
    setMetricVisible,
    resetAll,
  };
}
