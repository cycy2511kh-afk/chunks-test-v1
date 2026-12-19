import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart3,
  CircleDot,
  Eye,
  EyeOff,
  Gauge,
  GripVertical,
  LineChart as LineChartIcon,
  List,
  Maximize2,
  Minimize2,
  PieChart as PieChartIcon,
  RotateCcw,
  TrendingUp,
  X,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  LabelList,
  Line,
  Pie,
  PieChart as RechartsPieChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  Attempt,
  ObserveSession,
  SpectrumColor,
  Student,
  TimeScope,
} from '../types/scoring';
import {
  COLOR_PERCENT_X_VALUES,
  computeMetrics,
  getExpandedStepsForAttempt,
  mapPercentCToBand,
  SPECTRUM_META,
  SPECTRUM_ORDER,
} from '../lib/metrics';

export type ChartKey =
  | 'tube'
  | 'mix'
  | 'sessionPercentC'
  | 'r1r2'
  | 'distribution';
export type SessionChartType = 'bar' | 'line' | 'list';
export type ChartUiState = Record<
  ChartKey,
  { showLabels: boolean; expanded: boolean; hidden: boolean }
>;

interface AnalysisChartsPanelProps {
  sessions: ObserveSession[];
  students: Student[];
  selectedStudentId: string | 'all';
  timeScope: TimeScope;
  selectedSessionId?: string;
}

const DEFAULT_CHART_UI: ChartUiState = {
  tube: { showLabels: true, expanded: false, hidden: false },
  mix: { showLabels: true, expanded: false, hidden: false },
  sessionPercentC: { showLabels: true, expanded: false, hidden: false },
  r1r2: { showLabels: true, expanded: false, hidden: false },
  distribution: { showLabels: true, expanded: false, hidden: false },
};

const DEFAULT_CHART_ORDER: ChartKey[] = [
  'tube',
  'mix',
  'sessionPercentC',
  'r1r2',
  'distribution',
];

const CHART_NAMES: Record<ChartKey, string> = {
  tube: 'Question Record Tube Chart',
  mix: '7-Color Record Mix by Session',
  sessionPercentC: '%c by Session',
  r1r2: 'R1 & R2 Metrics by Session',
  distribution: 'Result Color Distribution',
};

const WARM_COLORS: SpectrumColor[] = ['red', 'orange', 'yellow'];
const COOL_COLORS: SpectrumColor[] = ['green', 'blue', 'indigo', 'purple'];

function stepTooltipLabel(
  color: SpectrumColor,
  index: number,
  total: number
): string {
  const label = SPECTRUM_META[color].label;
  if (index === 1 && color === 'green') {
    return `Step ${index}/${total}: Green primary opens probe flow`;
  }
  if (color === 'blue') return `Step ${index}/${total}: Blue probe Continue`;
  if (color === 'yellow') return `Step ${index}/${total}: Yellow probe Fail`;
  if (color === 'indigo') return `Step ${index}/${total}: Indigo probe Done`;
  return `Step ${index}/${total}: ${label} primary`;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] ?? ''}${parts[parts.length - 1][0] ?? ''}`.toUpperCase();
}

interface SessionOption {
  id: string;
  sessionNumber: number;
  shortLabel: string;
  title: string;
  startedAt: string;
  dateText: string;
  session: ObserveSession;
}

interface NormalizedAttemptRow {
  id: string;
  attempt: Attempt;
  sessionId: string;
  sessionNumber: number;
  shortSessionLabel: string;
  sessionTitle: string;
  sessionDateText: string;
  sessionStartedAtMs: number;
  studentId: string;
  studentName: string;
  studentInitials: string;
  questionNumber: number;
  color: SpectrumColor;
  steps: SpectrumColor[];
  shortLabel: string;
}

export const AnalysisChartsPanel: React.FC<AnalysisChartsPanelProps> = ({
  sessions,
  students,
  selectedStudentId,
  timeScope,
  selectedSessionId,
}) => {
  const [selectedSessionNums, setSelectedSessionNums] = useState<number[]>([]);
  const [selectedColors, setSelectedColors] = useState<SpectrumColor[]>([
    ...SPECTRUM_ORDER,
  ]);
  const [chartUi, setChartUi] = useState<ChartUiState>(DEFAULT_CHART_UI);
  const [chartOrder, setChartOrder] = useState<ChartKey[]>(DEFAULT_CHART_ORDER);
  const [draggingChart, setDraggingChart] = useState<ChartKey | null>(null);
  const [sessionGroupMode, setSessionGroupMode] = useState<'dynamic' | 'session'>(
    'session'
  );
  const [dynamicChunkSize, setDynamicChunkSize] = useState<number>(10);
  const [sessionChartType, setSessionChartType] =
    useState<SessionChartType>('bar');
  const [metricVisibility, setMetricVisibility] = useState({
    rfc: true,
    percentC: true,
    chunks: true,
    probeDepth: true,
  });

  const filterCardRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    function closeFilters(event: PointerEvent) {
      const target = event.target as Node | null;
      if (target && filterCardRef.current?.contains(target)) return;
      filterCardRef.current
        ?.querySelectorAll('details[open]')
        .forEach((detail) => detail.removeAttribute('open'));
    }
    window.addEventListener('pointerdown', closeFilters);
    return () => window.removeEventListener('pointerdown', closeFilters);
  }, []);

  const studentNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const s of students) map.set(s.id, s.name);
    return map;
  }, [students]);

  // Derive chronological 1-based S1..SN from sessions in scope
  const orderedSessionOptions = useMemo<SessionOption[]>(() => {
    const sorted = [...sessions].sort(
      (a, b) => new Date(a.startedAt).getTime() - new Date(b.startedAt).getTime()
    );
    return sorted.map((s, idx) => {
      const sessionNumber = idx + 1;
      const dateText = new Date(s.startedAt).toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
      });
      return {
        id: s.id,
        sessionNumber,
        shortLabel: `S${sessionNumber}`,
        title: s.title || `Session ${sessionNumber}`,
        startedAt: s.startedAt,
        dateText,
        session: s,
      };
    });
  }, [sessions]);

  const sessionOptionById = useMemo(() => {
    const map = new Map<string, SessionOption>();
    for (const opt of orderedSessionOptions) {
      map.set(opt.id, opt);
    }
    return map;
  }, [orderedSessionOptions]);

  // Prune stale session selections when scope changes
  useEffect(() => {
    const valid = new Set(orderedSessionOptions.map((s) => s.sessionNumber));
    setSelectedSessionNums((prev) => {
      const filtered = prev.filter((n) => valid.has(n));
      return filtered.length === prev.length ? prev : filtered;
    });
  }, [orderedSessionOptions]);

  // Reset selectedSessionNums when switching single session explicitly
  useEffect(() => {
    if (timeScope === 'single') {
      setSelectedSessionNums([]);
    }
  }, [timeScope, selectedSessionId]);

  // All finalized attempts in scope, sorted chronologically by (session.startedAt, attempt.timestamp, attempt.questionNumber)
  const attempts = useMemo<NormalizedAttemptRow[]>(() => {
    const rows: NormalizedAttemptRow[] = [];
    for (const opt of orderedSessionOptions) {
      const startedAtMs = new Date(opt.startedAt).getTime();
      for (const att of opt.session.attempts) {
        if (att.status !== 'finalized') continue;
        if (
          selectedStudentId !== 'all' &&
          att.studentId !== selectedStudentId
        ) {
          continue;
        }
        const studentName = studentNameById.get(att.studentId) ?? 'Student';
        const steps = getExpandedStepsForAttempt(att);
        rows.push({
          id: att.id,
          attempt: att,
          sessionId: opt.id,
          sessionNumber: opt.sessionNumber,
          shortSessionLabel: opt.shortLabel,
          sessionTitle: opt.title,
          sessionDateText: opt.dateText,
          sessionStartedAtMs: startedAtMs,
          studentId: att.studentId,
          studentName,
          studentInitials: getInitials(studentName),
          questionNumber: att.questionNumber,
          color: att.effectiveColor,
          steps,
          shortLabel: `Q${att.questionNumber}`,
        });
      }
    }

    rows.sort((a, b) => {
      if (a.sessionStartedAtMs !== b.sessionStartedAtMs) {
        return a.sessionStartedAtMs - b.sessionStartedAtMs;
      }
      const timeA = new Date(a.attempt.timestamp).getTime();
      const timeB = new Date(b.attempt.timestamp).getTime();
      if (timeA !== timeB) return timeA - timeB;
      if (a.questionNumber !== b.questionNumber) {
        return a.questionNumber - b.questionNumber;
      }
      return a.id.localeCompare(b.id);
    });

    return rows;
  }, [orderedSessionOptions, selectedStudentId, studentNameById]);

  const availableSessions = useMemo(() => {
    const activeNums = new Set(attempts.map((a) => a.sessionNumber));
    const withAttempts = orderedSessionOptions.filter((s) =>
      activeNums.has(s.sessionNumber)
    );
    return withAttempts.length > 0 ? withAttempts : orderedSessionOptions;
  }, [attempts, orderedSessionOptions]);

  const chartAttempts = useMemo(() => {
    const sessionSet = selectedSessionNums.length
      ? new Set(selectedSessionNums)
      : null;
    const colorSet = new Set<SpectrumColor>(selectedColors);
    const isSingleSession =
      selectedSessionNums.length === 1 ||
      (selectedSessionNums.length === 0 && availableSessions.length <= 1);

    return attempts
      .filter((row) => {
        if (sessionSet && !sessionSet.has(row.sessionNumber)) return false;
        if (!colorSet.has(row.color)) return false;
        return true;
      })
      .map((row) => ({
        ...row,
        shortLabel: isSingleSession
          ? `Q${row.questionNumber}`
          : `${row.shortSessionLabel}-Q${row.questionNumber}`,
      }));
  }, [attempts, selectedColors, selectedSessionNums, availableSessions.length]);

  const hasMultipleStudents = useMemo(() => {
    const ids = new Set(chartAttempts.map((a) => a.studentId));
    return ids.size > 1;
  }, [chartAttempts]);

  const visibleMetricCount = useMemo(
    () => Object.values(metricVisibility).filter(Boolean).length,
    [metricVisibility]
  );

  const toggleMetric = useCallback((key: keyof typeof metricVisibility) => {
    setMetricVisibility((prev) => ({
      ...prev,
      [key]: !prev[key],
    }));
  }, []);

  // 1. Tube rows
  const recordTubeRows = useMemo(() => {
    return chartAttempts.map((row) => ({
      ...row,
      stepItems: row.steps.map((color, idx, all) => ({
        color,
        index: idx + 1,
        label: stepTooltipLabel(color, idx + 1, all.length),
      })),
    }));
  }, [chartAttempts]);

  // 2. 7-Color Record Mix by Session
  const sessionRecordMixRows = useMemo(() => {
    const map = new Map<
      number,
      Record<SpectrumColor, number> & {
        sessionNumber: number;
        shortLabel: string;
        label: string;
        dateText: string;
        nTotal: number;
      }
    >();

    for (const opt of availableSessions) {
      map.set(opt.sessionNumber, {
        sessionNumber: opt.sessionNumber,
        shortLabel: opt.shortLabel,
        label: `${opt.shortLabel} · ${opt.title}`,
        dateText: opt.dateText,
        nTotal: 0,
        red: 0,
        orange: 0,
        yellow: 0,
        green: 0,
        blue: 0,
        indigo: 0,
        purple: 0,
      });
    }

    for (const row of recordTubeRows) {
      if (!map.has(row.sessionNumber)) {
        const opt = sessionOptionById.get(row.sessionId);
        map.set(row.sessionNumber, {
          sessionNumber: row.sessionNumber,
          shortLabel: row.shortSessionLabel,
          label: `${row.shortSessionLabel} · ${row.sessionTitle}`,
          dateText: opt?.dateText ?? row.sessionDateText,
          nTotal: 0,
          red: 0,
          orange: 0,
          yellow: 0,
          green: 0,
          blue: 0,
          indigo: 0,
          purple: 0,
        });
      }
      const target = map.get(row.sessionNumber)!;
      for (const step of row.steps) {
        target[step] += 1;
        target.nTotal += 1;
      }
    }

    return Array.from(map.values())
      .sort((a, b) => a.sessionNumber - b.sessionNumber)
      .filter(
        (entry) =>
          selectedSessionNums.length === 0 ||
          selectedSessionNums.includes(entry.sessionNumber)
      )
      .map((entry) => {
        const sumPercentX = SPECTRUM_ORDER.reduce(
          (sum, color) => sum + entry[color] * COLOR_PERCENT_X_VALUES[color],
          0
        );
        const avgPercentX = entry.nTotal > 0 ? sumPercentX / entry.nTotal : 0;
        const avgXColor = mapPercentCToBand(avgPercentX);
        return { ...entry, sumPercentX, avgPercentX, avgXColor };
      });
  }, [
    availableSessions,
    recordTubeRows,
    selectedSessionNums,
    sessionOptionById,
  ]);

  // 3. %c by Session (or Dynamic Question Chunks)
  const sessionPercentCBuckets = useMemo(() => {
    if (chartAttempts.length === 0) return [];

    if (sessionGroupMode === 'dynamic') {
      const buckets: Array<{
        id: string;
        label: string;
        shortLabel: string;
        percentC: number;
        bandColor: SpectrumColor;
        questionCount: number;
        rfc: number;
        chunks: number;
        probeDepth: number;
        percentR1: number | null;
        percentR1Weighted: number | null;
        percentR2: number | null;
        percentR2Weighted: number | null;
      }> = [];

      const totalAttempts = chartAttempts.length;
      const size = Math.max(1, dynamicChunkSize);
      const numBuckets = Math.ceil(totalAttempts / size);

      for (let i = 0; i < numBuckets; i += 1) {
        const slice = chartAttempts.slice(i * size, (i + 1) * size);
        if (slice.length === 0) continue;

        const first = slice[0];
        const last = slice[slice.length - 1];
        const m = computeMetrics(slice.map((r) => r.attempt));
        const percentC = Number((m.percentC ?? 0).toFixed(1));
        const bandColor = m.percentCBand ?? mapPercentCToBand(percentC);
        const rfc = m.rfc !== null ? Number((m.rfc * 100).toFixed(1)) : 0;
        const chunks = m.nCount ?? 0;
        const probeDepth =
          m.nDepthAvg !== null ? Number(m.nDepthAvg.toFixed(1)) : 0;
        const percentR1 =
          m.percentN !== null ? Number((m.percentN * 100).toFixed(1)) : null;
        const percentR1Weighted =
          m.percentR1Weighted !== null
            ? Number(m.percentR1Weighted.toFixed(1))
            : null;
        const percentR2 =
          m.percentR2 !== null ? Number((m.percentR2 * 100).toFixed(1)) : null;
        const percentR2Weighted =
          m.percentR2Weighted !== null
            ? Number(m.percentR2Weighted.toFixed(1))
            : null;

        const rangeLabel =
          first.sessionNumber === last.sessionNumber
            ? `${first.shortSessionLabel} (Q${first.questionNumber}–Q${last.questionNumber})`
            : `${first.shortSessionLabel}-Q${first.questionNumber} → ${last.shortSessionLabel}-Q${last.questionNumber}`;

        buckets.push({
          id: `dynamic-${i}`,
          label: `Group ${i + 1} · ${rangeLabel}`,
          shortLabel:
            first.sessionNumber === last.sessionNumber
              ? `Q${first.questionNumber}-${last.questionNumber}`
              : `G${i + 1}`,
          percentC,
          bandColor,
          questionCount: slice.length,
          rfc,
          chunks,
          probeDepth,
          percentR1,
          percentR1Weighted,
          percentR2,
          percentR2Weighted,
        });
      }
      return buckets;
    }

    // By Session mode
    const map = new Map<number, NormalizedAttemptRow[]>();
    for (const row of chartAttempts) {
      const arr = map.get(row.sessionNumber) ?? [];
      arr.push(row);
      map.set(row.sessionNumber, arr);
    }

    const sessionsToInclude = availableSessions.filter(
      (opt) =>
        selectedSessionNums.length === 0 ||
        selectedSessionNums.includes(opt.sessionNumber)
    );

    return sessionsToInclude
      .map((opt) => {
        const slice = map.get(opt.sessionNumber) ?? [];
        const m = computeMetrics(slice.map((r) => r.attempt));
        const percentC = Number((m.percentC ?? 0).toFixed(1));
        const bandColor = m.percentCBand ?? mapPercentCToBand(percentC);
        const rfc = m.rfc !== null ? Number((m.rfc * 100).toFixed(1)) : 0;
        const chunks = m.nCount ?? 0;
        const probeDepth =
          m.nDepthAvg !== null ? Number(m.nDepthAvg.toFixed(1)) : 0;
        const percentR1 =
          m.percentN !== null ? Number((m.percentN * 100).toFixed(1)) : null;
        const percentR1Weighted =
          m.percentR1Weighted !== null
            ? Number(m.percentR1Weighted.toFixed(1))
            : null;
        const percentR2 =
          m.percentR2 !== null ? Number((m.percentR2 * 100).toFixed(1)) : null;
        const percentR2Weighted =
          m.percentR2Weighted !== null
            ? Number(m.percentR2Weighted.toFixed(1))
            : null;

        return {
          id: `session-${opt.sessionNumber}`,
          label: `${opt.shortLabel} · ${opt.title} (${opt.dateText})`,
          shortLabel: opt.shortLabel,
          percentC,
          bandColor,
          questionCount: slice.length,
          rfc,
          chunks,
          probeDepth,
          percentR1,
          percentR1Weighted,
          percentR2,
          percentR2Weighted,
        };
      })
      .filter((b) => b.questionCount > 0);
  }, [
    availableSessions,
    chartAttempts,
    dynamicChunkSize,
    selectedSessionNums,
    sessionGroupMode,
  ]);

  // 4. Result Color Distribution
  const colorDistribution = useMemo(() => {
    const allSteps = recordTubeRows.flatMap((row) => row.steps);
    const total = Math.max(allSteps.length, 1);
    return SPECTRUM_ORDER.map((color) => {
      const count = allSteps.filter((step) => step === color).length;
      return {
        color,
        name: SPECTRUM_META[color].label,
        count,
        percent: allSteps.length ? Math.round((count / total) * 100) : 0,
        fill: SPECTRUM_META[color].hex,
      };
    });
  }, [recordTubeRows]);

  const selectedColorGroup = useMemo(() => {
    const selected = new Set(selectedColors);
    const isWarm =
      WARM_COLORS.length === selectedColors.length &&
      WARM_COLORS.every((color) => selected.has(color));
    const isCool =
      COOL_COLORS.length === selectedColors.length &&
      COOL_COLORS.every((color) => selected.has(color));
    if (isWarm) return 'warm';
    if (isCool) return 'cool';
    return 'custom';
  }, [selectedColors]);

  const toggleSession = useCallback((sessionNum: number) => {
    setSelectedSessionNums((current) => {
      if (current.includes(sessionNum)) {
        return current.filter((value) => value !== sessionNum);
      }
      return [...current, sessionNum].sort((a, b) => a - b);
    });
  }, []);

  const toggleColor = useCallback((color: SpectrumColor) => {
    setSelectedColors((current) => {
      if (current.includes(color)) {
        const next = current.filter((value) => value !== color);
        return next.length === 0 ? [...SPECTRUM_ORDER] : next;
      }
      return [...current, color];
    });
  }, []);

  const selectColorGroup = useCallback((group: 'warm' | 'cool') => {
    setSelectedColors(group === 'warm' ? [...WARM_COLORS] : [...COOL_COLORS]);
  }, []);

  const updateChartUi = useCallback(
    (key: ChartKey, patch: Partial<ChartUiState[ChartKey]>) => {
      setChartUi((current) => ({
        ...current,
        [key]: { ...current[key], ...patch },
      }));
    },
    []
  );

  const resetChartUi = useCallback(() => {
    setChartUi(DEFAULT_CHART_UI);
    setChartOrder(DEFAULT_CHART_ORDER);
  }, []);

  const moveChartTo = useCallback((key: ChartKey, targetKey: ChartKey) => {
    setChartOrder((current) => {
      const index = current.indexOf(key);
      const nextIndex = current.indexOf(targetKey);
      if (index < 0 || nextIndex < 0 || index === nextIndex) return current;
      const next = [...current];
      const [item] = next.splice(index, 1);
      if (!item) return current;
      next.splice(nextIndex, 0, item);
      return next;
    });
  }, []);

  const renderChartActions = (key: ChartKey, hasLabels = true) => (
    <div className="flex items-center gap-1 shrink-0">
      {hasLabels && (
        <button
          type="button"
          onClick={() =>
            updateChartUi(key, { showLabels: !chartUi[key].showLabels })
          }
          title={chartUi[key].showLabels ? 'Hide labels' : 'Show labels'}
          aria-label={chartUi[key].showLabels ? 'Hide labels' : 'Show labels'}
          className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-500 hover:border-red-200 hover:bg-red-50 hover:text-red-700 transition-colors"
        >
          {chartUi[key].showLabels ? (
            <Eye className="h-3.5 w-3.5" />
          ) : (
            <EyeOff className="h-3.5 w-3.5" />
          )}
        </button>
      )}
      <button
        type="button"
        onClick={() =>
          updateChartUi(key, { expanded: !chartUi[key].expanded })
        }
        title={chartUi[key].expanded ? 'Shrink chart' : 'Expand chart'}
        aria-label={chartUi[key].expanded ? 'Shrink chart' : 'Expand chart'}
        className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-500 hover:border-red-200 hover:bg-red-50 hover:text-red-700 transition-colors"
      >
        {chartUi[key].expanded ? (
          <Minimize2 className="h-3.5 w-3.5" />
        ) : (
          <Maximize2 className="h-3.5 w-3.5" />
        )}
      </button>
      <button
        type="button"
        onClick={() => updateChartUi(key, { hidden: true })}
        title="Hide chart"
        aria-label="Hide chart"
        className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-500 hover:border-red-200 hover:bg-red-50 hover:text-red-700 transition-colors"
      >
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  );

  if (attempts.length === 0) {
    return null;
  }

  return (
    <section
      aria-label="Analysis Charts Workbench"
      className="space-y-3 min-w-0"
    >
      {/* Workbench Filter Bar */}
      <div
        ref={filterCardRef}
        aria-label="Chart workbench filters"
        className="relative z-20 flex flex-wrap items-center gap-2 rounded-xl border border-slate-200/80 bg-white p-2.5 shadow-sm"
      >
        <div className="flex items-center gap-2 rounded-lg bg-slate-50 px-2.5 py-1.5 border border-slate-200/70">
          <Gauge className="h-3.5 w-3.5 text-red-700 shrink-0" />
          <div className="leading-tight">
            <div className="text-[11px] font-bold text-slate-900">
              Chart Filters
            </div>
            <div className="font-mono text-[10px] text-slate-500 tabular-nums">
              {chartAttempts.length}/{attempts.length} attempts
            </div>
          </div>
        </div>

        {/* Sessions multi-select dropdown */}
        <details className="relative">
          <summary className="flex cursor-pointer list-none items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 select-none [&::-webkit-details-marker]:hidden">
            <span className="text-slate-500">Sessions</span>
            <span className="font-mono text-[11px] text-slate-900">
              {selectedSessionNums.length
                ? `${selectedSessionNums.length} selected`
                : 'All'}
            </span>
          </summary>
          <div className="absolute left-0 top-[calc(100%+0.35rem)] z-40 w-64 max-w-[calc(100vw-2.5rem)] rounded-xl border border-slate-200 bg-white p-2.5 shadow-xl">
            <div className="mb-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">
              Filter Sessions
            </div>
            <div className="flex flex-wrap gap-1.5 max-h-48 overflow-y-auto">
              <button
                type="button"
                onClick={() => setSelectedSessionNums([])}
                className={`rounded-md px-2 py-1 text-[11px] font-semibold border transition-colors ${
                  selectedSessionNums.length === 0
                    ? 'border-red-700 bg-red-700 text-white'
                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                }`}
              >
                All
              </button>
              {availableSessions.map((opt) => {
                const active = selectedSessionNums.includes(opt.sessionNumber);
                return (
                  <button
                    key={opt.id}
                    type="button"
                    title={`${opt.shortLabel}: ${opt.title} (${opt.dateText})`}
                    onClick={() => toggleSession(opt.sessionNumber)}
                    className={`rounded-md px-2 py-1 font-mono text-[11px] font-semibold border transition-colors ${
                      active
                        ? 'border-red-700 bg-red-700 text-white'
                        : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    {opt.shortLabel}
                  </button>
                );
              })}
            </div>
          </div>
        </details>

        {/* Colors multi-select dropdown */}
        <details className="relative">
          <summary className="flex cursor-pointer list-none items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 select-none [&::-webkit-details-marker]:hidden">
            <span className="text-slate-500">Colors</span>
            <span className="font-mono text-[11px] text-slate-900">
              {selectedColors.length === SPECTRUM_ORDER.length
                ? 'All'
                : `${selectedColors.length} selected`}
            </span>
          </summary>
          <div className="absolute left-0 top-[calc(100%+0.35rem)] z-40 w-64 max-w-[calc(100vw-2.5rem)] rounded-xl border border-slate-200 bg-white p-2.5 shadow-xl">
            <div className="mb-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">
              Filter Colors
            </div>
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => setSelectedColors([...SPECTRUM_ORDER])}
                className={`rounded-md px-2 py-1 text-[11px] font-semibold border transition-colors ${
                  selectedColors.length === SPECTRUM_ORDER.length
                    ? 'border-slate-900 bg-slate-900 text-white'
                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                }`}
              >
                All
              </button>
              <button
                type="button"
                onClick={() => selectColorGroup('warm')}
                title="Warm = Red + Orange + Yellow"
                className={`rounded-md px-2 py-1 text-[11px] font-semibold border transition-colors ${
                  selectedColorGroup === 'warm'
                    ? 'border-red-600 bg-red-50 text-red-800'
                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                }`}
              >
                Warm
              </button>
              <button
                type="button"
                onClick={() => selectColorGroup('cool')}
                title="Cool = Green + Blue + Indigo + Purple"
                className={`rounded-md px-2 py-1 text-[11px] font-semibold border transition-colors ${
                  selectedColorGroup === 'cool'
                    ? 'border-indigo-600 bg-indigo-50 text-indigo-800'
                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                }`}
              >
                Cool
              </button>
              {SPECTRUM_ORDER.map((color) => {
                const active =
                  selectedColors.length < SPECTRUM_ORDER.length &&
                  selectedColors.includes(color);
                const meta = SPECTRUM_META[color];
                return (
                  <button
                    key={color}
                    type="button"
                    onClick={() => toggleColor(color)}
                    style={
                      active
                        ? {
                            borderColor: meta.hex,
                            backgroundColor: `${meta.hex}1a`,
                          }
                        : undefined
                    }
                    className={`inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-[11px] font-semibold border transition-colors ${
                      active
                        ? 'text-slate-900'
                        : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    <span
                      className="h-2 w-2 rounded-full shrink-0"
                      style={{ backgroundColor: meta.hex }}
                    />
                    <span>{meta.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </details>

        {/* Metrics toggle dropdown */}
        <details className="relative">
          <summary className="flex cursor-pointer list-none items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 select-none [&::-webkit-details-marker]:hidden">
            <span className="text-slate-500">Metrics</span>
            <span className="font-mono text-[11px] text-slate-900">
              {visibleMetricCount}/4
            </span>
          </summary>
          <div className="absolute left-0 top-[calc(100%+0.35rem)] z-40 w-60 max-w-[calc(100vw-2.5rem)] rounded-xl border border-slate-200 bg-white p-2.5 shadow-xl">
            <div className="mb-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">
              Toggle Chart Series
            </div>
            <div className="flex flex-col gap-1">
              {(
                [
                  { key: 'rfc', label: 'RFC', hex: '#ef4444' },
                  { key: 'percentC', label: '%c', hex: '#22c55e' },
                  { key: 'chunks', label: 'Chunks', hex: '#38bdf8' },
                  { key: 'probeDepth', label: 'Probe Depth', hex: '#a855f7' },
                ] as const
              ).map((item) => {
                const active = metricVisibility[item.key];
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => toggleMetric(item.key)}
                    style={
                      active
                        ? {
                            borderColor: item.hex,
                            backgroundColor: `${item.hex}18`,
                          }
                        : undefined
                    }
                    className={`flex items-center justify-between rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                      active
                        ? 'text-slate-900'
                        : 'border-slate-200 bg-white text-slate-400 hover:bg-slate-50'
                    }`}
                  >
                    <span className="inline-flex items-center gap-2">
                      <span
                        className="h-2.5 w-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: item.hex }}
                      />
                      <span>{item.label}</span>
                    </span>
                    <span className="font-mono text-[10px]">
                      {active ? 'ON' : 'OFF'}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </details>

        {/* Charts layout dropdown */}
        <details className="relative">
          <summary className="flex cursor-pointer list-none items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 select-none [&::-webkit-details-marker]:hidden">
            <span className="text-slate-500">Charts</span>
            <span className="font-mono text-[11px] text-slate-900">
              {chartOrder.filter((k) => !chartUi[k].hidden).length}/
              {chartOrder.length}
            </span>
          </summary>
          <div className="absolute right-0 sm:left-0 sm:right-auto top-[calc(100%+0.35rem)] z-40 w-72 max-w-[calc(100vw-2.5rem)] rounded-xl border border-slate-200 bg-white p-2.5 shadow-xl">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Chart Order &amp; Visibility
              </span>
              <button
                type="button"
                onClick={resetChartUi}
                title="Reset chart layout"
                className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] font-semibold text-slate-600 hover:border-red-200 hover:bg-red-50 hover:text-red-700"
              >
                <RotateCcw className="h-3 w-3" />
                <span>Reset</span>
              </button>
            </div>
            <div className="space-y-1">
              {chartOrder.map((key, index) => {
                const isHidden = chartUi[key].hidden;
                const isDragging = draggingChart === key;
                return (
                  <div
                    key={key}
                    draggable
                    onDragStart={() => setDraggingChart(key)}
                    onDragEnd={() => setDraggingChart(null)}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={(e) => {
                      e.preventDefault();
                      if (draggingChart) moveChartTo(draggingChart, key);
                      setDraggingChart(null);
                    }}
                    className={`flex items-center gap-1.5 rounded-lg border px-2 py-1 text-xs transition-colors cursor-grab active:cursor-grabbing ${
                      isDragging
                        ? 'border-slate-900 bg-slate-50 opacity-60'
                        : 'border-slate-200/80 bg-white hover:bg-slate-50'
                    } ${isHidden ? 'opacity-60' : ''}`}
                  >
                    <GripVertical className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                    <button
                      type="button"
                      onClick={() =>
                        updateChartUi(key, { hidden: !isHidden })
                      }
                      className="flex min-w-0 flex-1 items-center gap-2 text-left"
                    >
                      <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-slate-900 font-mono text-[9px] font-bold text-white">
                        {index + 1}
                      </span>
                      <span
                        className={`truncate font-semibold ${
                          isHidden
                            ? 'text-slate-400 line-through'
                            : 'text-slate-800'
                        }`}
                      >
                        {CHART_NAMES[key]}
                      </span>
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        </details>
      </div>

      {/* 4-Chart Responsive Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 min-w-0">
        {/* 1. Question Record Tube Chart */}
        {!chartUi.tube.hidden && (
          <div
            style={{ order: chartOrder.indexOf('tube') }}
            className={`min-w-0 rounded-xl border border-slate-200/80 bg-white shadow-sm overflow-hidden flex flex-col ${
              chartUi.tube.expanded ? 'lg:col-span-2' : ''
            }`}
          >
            <div className="min-h-10 px-4 py-2.5 border-b border-slate-100 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg border border-slate-200/80 bg-slate-50 text-slate-600">
                  <CircleDot className="h-3.5 w-3.5" />
                </span>
                <div className="min-w-0">
                  <h2 className="font-display text-sm font-semibold text-slate-900 truncate">
                    Question Record Tube Chart
                  </h2>
                </div>
              </div>
              {renderChartActions('tube')}
            </div>

            <div className="p-3 min-w-0">
              <div
                className={`w-full max-w-full overflow-x-auto overflow-y-hidden ${
                  chartUi.tube.expanded ? 'h-80' : 'h-64'
                }`}
                role="img"
                aria-label="Question record tube chart showing Bell number color steps by attempt"
              >
                {recordTubeRows.length > 0 ? (
                  <div className="flex h-full min-w-max items-end gap-2 pb-2 pt-3 px-1">
                    {recordTubeRows.map((row) => (
                      <div
                        key={row.id}
                        className="flex min-w-[2.5rem] shrink-0 flex-col items-center gap-1 text-center"
                      >
                        <div
                          className="flex min-h-32 flex-col-reverse justify-start gap-1 rounded-full border border-slate-200 bg-slate-50 px-1.5 py-2 shadow-inner"
                          title={`${row.studentName} · ${row.sessionTitle} (${row.shortSessionLabel}) · Q${row.questionNumber} · Bell number ${row.steps.length}`}
                        >
                          {row.stepItems.map((step) => (
                            <span
                              key={`${row.id}-${step.index}`}
                              className="block h-4 w-4 rounded-full border-2 border-white shadow-sm ring-1 ring-slate-900/10"
                              style={{
                                backgroundColor: SPECTRUM_META[step.color].hex,
                              }}
                              title={`${row.studentName} · ${row.shortLabel} (${row.shortSessionLabel}) — ${step.label}`}
                              aria-label={`${row.studentName} ${row.shortLabel} ${step.label}`}
                            />
                          ))}
                        </div>
                        {chartUi.tube.showLabels && (
                          <>
                            <span className="font-mono text-[11px] font-bold text-slate-700 leading-none">
                              {row.shortLabel}
                            </span>
                            {hasMultipleStudents && (
                              <span
                                className="font-mono text-[9px] text-slate-400 leading-none truncate max-w-10"
                                title={row.studentName}
                              >
                                {row.studentInitials}
                              </span>
                            )}
                            <span className="font-mono text-[10px] text-slate-400 leading-none">
                              {row.steps.length}
                            </span>
                          </>
                        )}
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="flex h-full w-full items-center justify-center rounded-xl border border-dashed border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                    No finalized records in the current filter.
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* 2. 7-Color Record Mix by Session */}
        {!chartUi.mix.hidden && (
          <div
            style={{ order: chartOrder.indexOf('mix') }}
            className={`min-w-0 rounded-xl border border-slate-200/80 bg-white shadow-sm overflow-hidden flex flex-col ${
              chartUi.mix.expanded ? 'lg:col-span-2' : ''
            }`}
          >
            <div className="min-h-10 px-4 py-2.5 border-b border-slate-100 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg border border-slate-200/80 bg-slate-50 text-slate-600">
                  <BarChart3 className="h-3.5 w-3.5" />
                </span>
                <div className="min-w-0">
                  <h2 className="font-display text-sm font-semibold text-slate-900 truncate">
                    7-Color Record Mix by Session
                  </h2>
                </div>
              </div>
              {renderChartActions('mix')}
            </div>

            <div className="p-3 min-w-0">
              <div
                className={`w-full min-w-0 ${
                  chartUi.mix.expanded ? 'h-80' : 'h-64'
                }`}
              >
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={sessionRecordMixRows}
                    margin={{ top: 24, right: 16, bottom: 4, left: -12 }}
                  >
                    <CartesianGrid
                      strokeDasharray="3 3"
                      stroke="#cbd5e1"
                      opacity={0.6}
                    />
                    <XAxis
                      dataKey="shortLabel"
                      stroke="#64748b"
                      fontSize={11}
                      tickLine={false}
                      interval={0}
                    />
                    <YAxis
                      stroke="#64748b"
                      fontSize={11}
                      tickLine={false}
                      allowDecimals={false}
                    />
                    <Tooltip
                      cursor={{ fill: 'rgba(15, 23, 42, 0.04)' }}
                      content={({ active, payload }) => {
                        if (!active || !payload?.length) return null;
                        const row = payload[0]?.payload as
                          | (typeof sessionRecordMixRows)[number]
                          | undefined;
                        if (!row) return null;
                        return (
                          <div className="rounded-xl border border-slate-200 bg-white p-3 text-xs text-slate-700 shadow-xl">
                            <div className="mb-1 font-bold text-slate-900">
                              {row.label} ({row.dateText})
                            </div>
                            <div className="mb-1.5 font-mono text-[11px]">
                              Bell number: <strong>{row.nTotal}</strong> · %c:{' '}
                              <strong
                                style={{
                                  color: SPECTRUM_META[row.avgXColor].hex,
                                }}
                              >
                                {row.avgPercentX.toFixed(1)}%
                              </strong>
                            </div>
                            <div className="grid grid-cols-2 gap-x-3 gap-y-0.5 font-mono text-[11px]">
                              {SPECTRUM_ORDER.map((color) => (
                                <span
                                  key={color}
                                  style={{ color: SPECTRUM_META[color].hex }}
                                >
                                  {SPECTRUM_META[color].label}:{' '}
                                  <strong>{row[color]}</strong>
                                </span>
                              ))}
                            </div>
                          </div>
                        );
                      }}
                    />
                    {SPECTRUM_ORDER.map((color, index) => (
                      <Bar
                        key={color}
                        dataKey={color}
                        stackId="records"
                        name={SPECTRUM_META[color].label}
                        fill={SPECTRUM_META[color].hex}
                        isAnimationActive={false}
                      >
                        {chartUi.mix.showLabels &&
                        index === SPECTRUM_ORDER.length - 1 ? (
                          <LabelList
                            dataKey="nTotal"
                            position="top"
                            fill="#334155"
                            fontSize={11}
                            fontWeight={700}
                          />
                        ) : null}
                      </Bar>
                    ))}
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>
        )}

        {/* 3. %c by Session */}
        {!chartUi.sessionPercentC.hidden && (
          <div
            style={{ order: chartOrder.indexOf('sessionPercentC') }}
            className={`min-w-0 rounded-xl border border-slate-200/80 bg-white shadow-sm overflow-hidden flex flex-col ${
              chartUi.sessionPercentC.expanded ? 'lg:col-span-2' : ''
            }`}
          >
            <div className="min-h-10 px-4 py-2.5 border-b border-slate-100 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg border border-slate-200/80 bg-slate-50 text-slate-600">
                  <LineChartIcon className="h-3.5 w-3.5" />
                </span>
                <div className="min-w-0">
                  <h2 className="font-display text-sm font-semibold text-slate-900 truncate">
                    %c by Session
                  </h2>
                </div>
              </div>
              {renderChartActions('sessionPercentC')}
            </div>

            <div className="p-3 min-w-0 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-1.5 text-slate-500">
                  <label
                    htmlFor="charts-group-mode"
                    className="text-[11px] font-medium text-slate-500"
                  >
                    Group:
                  </label>
                  <select
                    id="charts-group-mode"
                    value={
                      sessionGroupMode === 'session'
                        ? 'session'
                        : String(dynamicChunkSize)
                    }
                    onChange={(e) => {
                      const val = e.target.value;
                      if (val === 'session') {
                        setSessionGroupMode('session');
                      } else {
                        setSessionGroupMode('dynamic');
                        setDynamicChunkSize(Number(val));
                      }
                    }}
                    className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-xs font-semibold text-slate-800 focus:border-red-700 focus:outline-none"
                  >
                    <option value="10">10 questions (Default)</option>
                    <option value="5">5 questions</option>
                    <option value="15">15 questions</option>
                    <option value="20">20 questions</option>
                    <option value="session">By Session (S1..SN)</option>
                  </select>
                </div>

                <div
                  role="group"
                  aria-label="Chart view mode"
                  className="inline-flex items-center gap-0.5 rounded-lg bg-slate-100 p-0.5 border border-slate-200/70"
                >
                  <button
                    type="button"
                    title="Bar chart"
                    aria-label="Bar chart"
                    aria-pressed={sessionChartType === 'bar'}
                    onClick={() => setSessionChartType('bar')}
                    className={`rounded-md p-1.5 transition-colors ${
                      sessionChartType === 'bar'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-500 hover:text-slate-800'
                    }`}
                  >
                    <BarChart3 className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    title="Line chart"
                    aria-label="Line chart"
                    aria-pressed={sessionChartType === 'line'}
                    onClick={() => setSessionChartType('line')}
                    className={`rounded-md p-1.5 transition-colors ${
                      sessionChartType === 'line'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-500 hover:text-slate-800'
                    }`}
                  >
                    <TrendingUp className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    title="List view"
                    aria-label="List view"
                    aria-pressed={sessionChartType === 'list'}
                    onClick={() => setSessionChartType('list')}
                    className={`rounded-md p-1.5 transition-colors ${
                      sessionChartType === 'list'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-500 hover:text-slate-800'
                    }`}
                  >
                    <List className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              <div
                className={`w-full min-w-0 ${
                  chartUi.sessionPercentC.expanded ? 'h-80' : 'h-72'
                }`}
              >
                {sessionChartType === 'list' ? (
                  <div className="h-full overflow-auto rounded-xl border border-slate-200/80 bg-white">
                    <table className="w-full text-left text-xs border-collapse">
                      <thead className="sticky top-0 bg-slate-50 border-b border-slate-100 text-[11px] font-semibold text-slate-500">
                        <tr>
                          <th className="py-2 px-3">Group / Session</th>
                          {metricVisibility.percentC && (
                            <th className="py-2 px-3">%c (Avg %x)</th>
                          )}
                          {metricVisibility.rfc && (
                            <th className="py-2 px-3">RFC</th>
                          )}
                          {metricVisibility.chunks && (
                            <th className="py-2 px-3">Chunks</th>
                          )}
                          {metricVisibility.probeDepth && (
                            <th className="py-2 px-3">Probe Depth</th>
                          )}
                          <th className="py-2 px-3 text-right">Questions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 text-slate-700">
                        {sessionPercentCBuckets.map((b) => (
                          <tr key={b.id} className="hover:bg-slate-50/70">
                            <td className="py-2 px-3 font-medium text-slate-900">
                              {b.label}
                            </td>
                            {metricVisibility.percentC && (
                              <td className="py-2 px-3">
                                <span
                                  className="inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 font-mono text-xs font-bold"
                                  style={{
                                    backgroundColor: `${SPECTRUM_META[b.bandColor].hex}20`,
                                    color: SPECTRUM_META[b.bandColor].hex,
                                  }}
                                >
                                  {b.percentC.toFixed(1)}%
                                </span>
                              </td>
                            )}
                            {metricVisibility.rfc && (
                              <td className="py-2 px-3 font-mono font-semibold text-red-600">
                                {b.rfc.toFixed(1)}%
                              </td>
                            )}
                            {metricVisibility.chunks && (
                              <td className="py-2 px-3 font-mono font-semibold text-sky-600">
                                {b.chunks}
                              </td>
                            )}
                            {metricVisibility.probeDepth && (
                              <td className="py-2 px-3 font-mono font-semibold text-purple-600">
                                {b.probeDepth.toFixed(1)}
                              </td>
                            )}
                            <td className="py-2 px-3 text-right font-mono text-slate-500">
                              {b.questionCount} questions
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <ResponsiveContainer width="100%" height="100%">
                    <ComposedChart
                      data={sessionPercentCBuckets}
                      margin={{
                        top: 24,
                        right:
                          metricVisibility.chunks || metricVisibility.probeDepth
                            ? 28
                            : 16,
                        bottom: 4,
                        left: -12,
                      }}
                    >
                      <CartesianGrid
                        strokeDasharray="3 3"
                        stroke="#cbd5e1"
                        opacity={0.6}
                      />
                      <XAxis
                        dataKey="shortLabel"
                        stroke="#64748b"
                        fontSize={11}
                        tickLine={false}
                        interval={0}
                      />
                      <YAxis
                        domain={[0, 100]}
                        tickFormatter={(value) => `${value}%`}
                        stroke="#64748b"
                        fontSize={11}
                        tickLine={false}
                      />
                      {(metricVisibility.chunks ||
                        metricVisibility.probeDepth) && (
                        <YAxis
                          yAxisId="depth"
                          orientation="right"
                          stroke="#8b5cf6"
                          fontSize={11}
                          tickLine={false}
                          domain={[0, 'auto']}
                          allowDecimals={false}
                        />
                      )}
                      <Tooltip
                        cursor={{
                          fill: 'rgba(15, 23, 42, 0.04)',
                          stroke: '#6366f1',
                          strokeDasharray: '3 3',
                        }}
                        content={({ active, payload }) => {
                          if (!active || !payload?.length) return null;
                          const row = payload[0]?.payload as
                            | (typeof sessionPercentCBuckets)[number]
                            | undefined;
                          if (!row) return null;
                          return (
                            <div className="rounded-xl border border-slate-200 bg-white p-3 text-xs text-slate-700 shadow-xl">
                              <div className="mb-1 font-bold text-slate-900">
                                {row.label}
                              </div>
                              {metricVisibility.percentC && (
                                <div className="my-0.5 flex items-center gap-1.5 font-mono">
                                  <span>%c:</span>
                                  <strong
                                    style={{
                                      color: SPECTRUM_META[row.bandColor].hex,
                                    }}
                                  >
                                    {row.percentC.toFixed(1)}%
                                  </strong>
                                  <span
                                    className="rounded px-1.5 py-0.5 text-[10px] font-bold text-white"
                                    style={{
                                      backgroundColor:
                                        SPECTRUM_META[row.bandColor].hex,
                                    }}
                                  >
                                    {SPECTRUM_META[row.bandColor].label}
                                  </span>
                                </div>
                              )}
                              <div className="font-mono">
                                Questions: <strong>{row.questionCount}</strong>
                              </div>
                              {metricVisibility.rfc && (
                                <div className="font-mono">
                                  RFC:{' '}
                                  <strong className="text-red-600">
                                    {row.rfc.toFixed(1)}%
                                  </strong>
                                </div>
                              )}
                              {metricVisibility.chunks && (
                                <div className="font-mono">
                                  Chunks: <strong>{row.chunks}</strong>
                                </div>
                              )}
                              {metricVisibility.probeDepth && (
                                <div className="font-mono">
                                  Probe Depth:{' '}
                                  <strong>{row.probeDepth.toFixed(1)}</strong>
                                </div>
                              )}
                            </div>
                          );
                        }}
                      />
                      <ReferenceLine
                        y={50}
                        stroke="#22c55e"
                        strokeDasharray="3 3"
                        label={{
                          value: '50% Green',
                          fill: '#16a34a',
                          fontSize: 10,
                          position: 'insideTopLeft',
                        }}
                      />
                      <ReferenceLine
                        y={75}
                        stroke="#a855f7"
                        strokeDasharray="3 3"
                        label={{
                          value: '75% Mastery',
                          fill: '#9333ea',
                          fontSize: 10,
                          position: 'insideTopLeft',
                        }}
                      />
                      {metricVisibility.chunks && (
                        <Bar
                          yAxisId="depth"
                          dataKey="chunks"
                          name="Chunks"
                          fill="#38bdf8"
                          opacity={0.6}
                          radius={[4, 4, 0, 0]}
                          isAnimationActive={false}
                        >
                          {chartUi.sessionPercentC.showLabels && (
                            <LabelList
                              dataKey="chunks"
                              position="top"
                              fill="#0284c7"
                              fontSize={10}
                              fontWeight={700}
                            />
                          )}
                        </Bar>
                      )}
                      {metricVisibility.percentC &&
                        (sessionChartType === 'bar' ? (
                          <Bar
                            dataKey="percentC"
                            name="%c"
                            radius={[4, 4, 0, 0]}
                            isAnimationActive={false}
                          >
                            {sessionPercentCBuckets.map((b) => (
                              <Cell
                                key={b.id}
                                fill={SPECTRUM_META[b.bandColor].hex}
                              />
                            ))}
                            {chartUi.sessionPercentC.showLabels && (
                              <LabelList
                                dataKey="percentC"
                                position="top"
                                formatter={(v: unknown) =>
                                  `${Number(v).toFixed(0)}%`
                                }
                                fill="#0f172a"
                                fontSize={10}
                                fontWeight={700}
                              />
                            )}
                          </Bar>
                        ) : (
                          <Line
                            type="monotone"
                            dataKey="percentC"
                            name="%c"
                            stroke="#16a34a"
                            strokeWidth={2.5}
                            isAnimationActive={false}
                            dot={(props: {
                              key?: React.Key | null;
                              cx?: number;
                              cy?: number;
                              payload?: (typeof sessionPercentCBuckets)[number];
                            }) => {
                              const { cx, cy, payload, key } = props;
                              if (cx == null || cy == null || !payload) {
                                return <g key={key ?? undefined} />;
                              }
                              return (
                                <circle
                                  key={key ?? undefined}
                                  cx={cx}
                                  cy={cy}
                                  r={5}
                                  fill={SPECTRUM_META[payload.bandColor].hex}
                                  stroke="#ffffff"
                                  strokeWidth={2}
                                />
                              );
                            }}
                            activeDot={{
                              r: 7,
                              stroke: '#0f172a',
                              strokeWidth: 2,
                            }}
                          >
                            {chartUi.sessionPercentC.showLabels && (
                              <LabelList
                                dataKey="percentC"
                                position="top"
                                offset={10}
                                formatter={(v: unknown) =>
                                  `${Number(v).toFixed(0)}%`
                                }
                                fill="#0f172a"
                                fontSize={10}
                                fontWeight={700}
                              />
                            )}
                          </Line>
                        ))}
                      {metricVisibility.rfc && (
                        <Line
                          type="monotone"
                          dataKey="rfc"
                          name="RFC"
                          stroke="#ef4444"
                          strokeWidth={2.5}
                          isAnimationActive={false}
                          dot={{
                            r: 4,
                            fill: '#ef4444',
                            stroke: '#ffffff',
                            strokeWidth: 2,
                          }}
                          activeDot={{
                            r: 6,
                            fill: '#ef4444',
                            stroke: '#0f172a',
                            strokeWidth: 2,
                          }}
                        >
                          {chartUi.sessionPercentC.showLabels && (
                            <LabelList
                              dataKey="rfc"
                              position="top"
                              offset={10}
                              formatter={(v: unknown) =>
                                `${Number(v).toFixed(0)}%`
                              }
                              fill="#ef4444"
                              fontSize={10}
                              fontWeight={700}
                            />
                          )}
                        </Line>
                      )}
                      {metricVisibility.probeDepth && (
                        <Line
                          yAxisId="depth"
                          type="monotone"
                          dataKey="probeDepth"
                          name="Probe Depth"
                          stroke="#a855f7"
                          strokeWidth={2}
                          strokeDasharray="4 4"
                          isAnimationActive={false}
                          dot={{
                            r: 4,
                            fill: '#a855f7',
                            stroke: '#ffffff',
                            strokeWidth: 2,
                          }}
                          activeDot={{
                            r: 6,
                            fill: '#a855f7',
                            stroke: '#0f172a',
                            strokeWidth: 2,
                          }}
                        >
                          {chartUi.sessionPercentC.showLabels && (
                            <LabelList
                              dataKey="probeDepth"
                              position="top"
                              offset={10}
                              formatter={(v: unknown) =>
                                `${Number(v).toFixed(1)}`
                              }
                              fill="#a855f7"
                              fontSize={10}
                              fontWeight={700}
                            />
                          )}
                        </Line>
                      )}
                    </ComposedChart>
                  </ResponsiveContainer>
                )}
              </div>
            </div>
          </div>
        )}

        {/* 4. R1 & R2 Metrics by Session */}
        {!chartUi.r1r2.hidden && (
          <div
            data-testid="analysis-chart-r1r2"
            style={{ order: chartOrder.indexOf('r1r2') }}
            className={`min-w-0 rounded-xl border border-slate-200/80 bg-white shadow-sm overflow-hidden flex flex-col ${
              chartUi.r1r2.expanded ? 'lg:col-span-2' : ''
            }`}
          >
            <div className="min-h-10 px-4 py-2.5 border-b border-slate-100 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg border border-slate-200/80 bg-slate-50 text-slate-600">
                  <BarChart3 className="h-3.5 w-3.5" />
                </span>
                <div className="min-w-0">
                  <h2 className="font-display text-sm font-semibold text-slate-900 truncate">
                    R1 &amp; R2 Metrics by Session
                  </h2>
                </div>
              </div>
              {renderChartActions('r1r2')}
            </div>

            <div className="p-3 min-w-0 space-y-2">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-600">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-sm bg-[#22c55e]" />
                  <span>%R1</span>
                </span>
                <span className="inline-flex items-center gap-1.5 font-extrabold text-slate-900">
                  <span className="h-2.5 w-2.5 rounded-sm bg-[#15803d]" />
                  <span>%R1 (weighted)</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-sm bg-[#38bdf8]" />
                  <span>%R2</span>
                </span>
                <span className="inline-flex items-center gap-1.5 font-extrabold text-slate-900">
                  <span className="h-2.5 w-2.5 rounded-sm bg-[#6366f1]" />
                  <span>%R2 (weighted)</span>
                </span>
              </div>

              <div
                className={`w-full min-w-0 ${
                  chartUi.r1r2.expanded ? 'h-80' : 'h-64'
                }`}
              >
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={sessionPercentCBuckets}
                    margin={{ top: 20, right: 16, bottom: 4, left: -12 }}
                  >
                    <CartesianGrid
                      strokeDasharray="3 3"
                      stroke="#cbd5e1"
                      opacity={0.6}
                    />
                    <XAxis
                      dataKey="shortLabel"
                      stroke="#64748b"
                      fontSize={11}
                      tickLine={false}
                      interval={0}
                    />
                    <YAxis
                      domain={[0, 100]}
                      tickFormatter={(value) => `${value}%`}
                      stroke="#64748b"
                      fontSize={11}
                      tickLine={false}
                    />
                    <Tooltip
                      cursor={{ fill: 'rgba(15, 23, 42, 0.04)' }}
                      content={({ active, payload }) => {
                        if (!active || !payload?.length) return null;
                        const row = payload[0]?.payload as
                          | (typeof sessionPercentCBuckets)[number]
                          | undefined;
                        if (!row) return null;
                        const fmt = (v: number | null) =>
                          v !== null ? `${v.toFixed(1)}%` : '—';
                        return (
                          <div className="rounded-xl border border-slate-200 bg-white p-3 text-xs text-slate-700 shadow-xl space-y-0.5">
                            <div className="mb-1 font-bold text-slate-900">
                              {row.label}
                            </div>
                            <div className="font-mono">
                              %R1:{' '}
                              <strong className="text-emerald-600">
                                {fmt(row.percentR1)}
                              </strong>
                            </div>
                            <div className="font-mono">
                              <strong className="text-slate-900">%R1</strong>{' '}
                              (weighted):{' '}
                              <strong className="text-emerald-800">
                                {fmt(row.percentR1Weighted)}
                              </strong>
                            </div>
                            <div className="font-mono">
                              %R2:{' '}
                              <strong className="text-sky-600">
                                {fmt(row.percentR2)}
                              </strong>
                            </div>
                            <div className="font-mono">
                              <strong className="text-slate-900">%R2</strong>{' '}
                              (weighted):{' '}
                              <strong className="text-indigo-600">
                                {fmt(row.percentR2Weighted)}
                              </strong>
                            </div>
                          </div>
                        );
                      }}
                    />
                    <Bar
                      dataKey="percentR1"
                      name="%R1"
                      fill="#22c55e"
                      radius={[4, 4, 0, 0]}
                      isAnimationActive={false}
                    >
                      {chartUi.r1r2.showLabels && (
                        <LabelList
                          dataKey="percentR1"
                          position="top"
                          formatter={(v: unknown) =>
                            v != null && v !== '' ? `${Number(v).toFixed(0)}%` : ''
                          }
                          fill="#15803d"
                          fontSize={10}
                          fontWeight={600}
                        />
                      )}
                    </Bar>
                    <Bar
                      dataKey="percentR1Weighted"
                      name="%R1 (weighted)"
                      fill="#15803d"
                      radius={[4, 4, 0, 0]}
                      isAnimationActive={false}
                    >
                      {chartUi.r1r2.showLabels && (
                        <LabelList
                          dataKey="percentR1Weighted"
                          position="top"
                          formatter={(v: unknown) =>
                            v != null && v !== '' ? `${Number(v).toFixed(0)}%` : ''
                          }
                          fill="#14532d"
                          fontSize={10}
                          fontWeight={700}
                        />
                      )}
                    </Bar>
                    <Bar
                      dataKey="percentR2"
                      name="%R2"
                      fill="#38bdf8"
                      radius={[4, 4, 0, 0]}
                      isAnimationActive={false}
                    >
                      {chartUi.r1r2.showLabels && (
                        <LabelList
                          dataKey="percentR2"
                          position="top"
                          formatter={(v: unknown) =>
                            v != null && v !== '' ? `${Number(v).toFixed(0)}%` : ''
                          }
                          fill="#0369a1"
                          fontSize={10}
                          fontWeight={600}
                        />
                      )}
                    </Bar>
                    <Bar
                      dataKey="percentR2Weighted"
                      name="%R2 (weighted)"
                      fill="#6366f1"
                      radius={[4, 4, 0, 0]}
                      isAnimationActive={false}
                    >
                      {chartUi.r1r2.showLabels && (
                        <LabelList
                          dataKey="percentR2Weighted"
                          position="top"
                          formatter={(v: unknown) =>
                            v != null && v !== '' ? `${Number(v).toFixed(0)}%` : ''
                          }
                          fill="#4338ca"
                          fontSize={10}
                          fontWeight={700}
                        />
                      )}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>
        )}

        {/* 5. Result Color Distribution */}
        {!chartUi.distribution.hidden && (
          <div
            style={{ order: chartOrder.indexOf('distribution') }}
            className={`min-w-0 rounded-xl border border-slate-200/80 bg-white shadow-sm overflow-hidden flex flex-col ${
              chartUi.distribution.expanded ? 'lg:col-span-2' : ''
            }`}
          >
            <div className="min-h-10 px-4 py-2.5 border-b border-slate-100 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg border border-slate-200/80 bg-slate-50 text-slate-600">
                  <PieChartIcon className="h-3.5 w-3.5" />
                </span>
                <div className="min-w-0">
                  <h2 className="font-display text-sm font-semibold text-slate-900 truncate">
                    Result Color Distribution
                  </h2>
                </div>
              </div>
              {renderChartActions('distribution')}
            </div>

            <div className="p-3 min-w-0">
              <div
                className={`w-full min-w-0 ${
                  chartUi.distribution.expanded ? 'h-80' : 'h-64'
                }`}
              >
                <ResponsiveContainer width="100%" height="100%">
                  <RechartsPieChart>
                    <Tooltip
                      content={({ active, payload }) => {
                        if (!active || !payload?.length) return null;
                        const row = payload[0]?.payload as
                          | (typeof colorDistribution)[number]
                          | undefined;
                        if (!row) return null;
                        return (
                          <div className="rounded-xl border border-slate-200 bg-white p-3 text-xs text-slate-700 shadow-xl">
                            <div
                              className="font-bold"
                              style={{ color: row.fill }}
                            >
                              {row.name}
                            </div>
                            <div className="font-mono">
                              Steps: <strong>{row.count}</strong>
                            </div>
                            <div className="font-mono">
                              Share: <strong>{row.percent}%</strong>
                            </div>
                          </div>
                        );
                      }}
                    />
                    <Pie
                      data={colorDistribution}
                      dataKey="count"
                      nameKey="name"
                      cx="50%"
                      cy="50%"
                      innerRadius="45%"
                      outerRadius="78%"
                      paddingAngle={2}
                      label={
                        chartUi.distribution.showLabels
                          ? ({
                              payload,
                            }: {
                              payload?: { percent?: number };
                            }) => (payload?.percent ? `${payload.percent}%` : '')
                          : false
                      }
                      isAnimationActive={false}
                    >
                      {colorDistribution.map((entry) => (
                        <Cell key={entry.color} fill={entry.fill} />
                      ))}
                    </Pie>
                  </RechartsPieChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>
        )}
      </div>
    </section>
  );
};
