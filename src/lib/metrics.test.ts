import { describe, expect, it } from 'vitest';
import {
  COLOR_PERCENT_X,
  COLOR_PERCENT_X_VALUES,
  COLOR_SCORE,
  SPECTRUM_META,
  SPECTRUM_ORDER,
  calculateSpectrumStepBreakdown,
  computeMetrics,
  computeSessionTrends,
  formatNum,
  formatPct,
  getAttemptChunkDepth,
  getExpandedStepsForAttempt,
  mapPercentCToBand,
} from './metrics';
import { Attempt, ObserveSession, SpectrumColor } from '../types/scoring';

let seq = 0;

function makeAttempt(
  overrides: Partial<Attempt> & { effectiveColor: SpectrumColor }
): Attempt {
  seq += 1;
  return {
    id: `att-${seq}`,
    sessionId: 'ses-1',
    studentId: 'stu-1',
    questionNumber: seq,
    status: 'finalized',
    enteredProbeFlow: false,
    probeEventCount: 0,
    timestamp: new Date(1_700_000_000_000 + seq * 1000).toISOString(),
    ...overrides,
  };
}

describe('metrics canonical constants parity', () => {
  it('matches canonical COLOR_SCORE, COLOR_PERCENT_X, and COLOR_PERCENT_X_VALUES', () => {
    expect(COLOR_SCORE).toEqual({
      red: 0,
      orange: 0.17,
      yellow: 0.33,
      green: 0.5,
      blue: 0.67,
      indigo: 0.83,
      purple: 1.0,
    });

    expect(COLOR_PERCENT_X).toEqual({
      red: 0,
      orange: 0.17,
      yellow: 0.34,
      green: 0.5,
      blue: 0.67,
      indigo: 0.84,
      purple: 1.0,
    });

    expect(COLOR_PERCENT_X_VALUES).toEqual({
      red: 0,
      orange: 17,
      yellow: 34,
      green: 50,
      blue: 67,
      indigo: 84,
      purple: 100,
    });

    for (const color of SPECTRUM_ORDER) {
      expect(SPECTRUM_META[color].score).toBe(COLOR_SCORE[color]);
      expect(SPECTRUM_META[color].percentX).toBe(COLOR_PERCENT_X[color]);
      expect(SPECTRUM_META[color].percent).toBe(COLOR_PERCENT_X_VALUES[color]);
    }
  });
});

describe('mapPercentCToBand', () => {
  it('maps null, undefined, NaN, and all 7 band boundaries canonically', () => {
    expect(mapPercentCToBand(null)).toBe('red');
    expect(mapPercentCToBand(undefined)).toBe('red');
    expect(mapPercentCToBand(Number.NaN)).toBe('red');

    expect(mapPercentCToBand(0)).toBe('red');
    expect(mapPercentCToBand(8.4)).toBe('red');
    expect(mapPercentCToBand(8.5)).toBe('orange');
    expect(mapPercentCToBand(14)).toBe('orange');
    expect(mapPercentCToBand(25.4)).toBe('orange');
    expect(mapPercentCToBand(25.5)).toBe('yellow');
    expect(mapPercentCToBand(34)).toBe('yellow');
    expect(mapPercentCToBand(41.9)).toBe('yellow');
    expect(mapPercentCToBand(42)).toBe('green');
    expect(mapPercentCToBand(50)).toBe('green');
    expect(mapPercentCToBand(58.4)).toBe('green');
    expect(mapPercentCToBand(58.5)).toBe('blue');
    expect(mapPercentCToBand(67)).toBe('blue');
    expect(mapPercentCToBand(75.4)).toBe('blue');
    expect(mapPercentCToBand(75.5)).toBe('indigo');
    expect(mapPercentCToBand(84)).toBe('indigo');
    expect(mapPercentCToBand(91.9)).toBe('indigo');
    expect(mapPercentCToBand(92)).toBe('purple');
    expect(mapPercentCToBand(95)).toBe('purple');
    expect(mapPercentCToBand(100)).toBe('purple');
  });
});

describe('getExpandedStepsForAttempt & getAttemptChunkDepth', () => {
  it('returns direct single color and null depth when not enteredProbeFlow', () => {
    for (const color of SPECTRUM_ORDER) {
      const att = makeAttempt({ effectiveColor: color, enteredProbeFlow: false });
      expect(getExpandedStepsForAttempt(att)).toEqual([color]);
      expect(getAttemptChunkDepth(att)).toBeNull();
    }
  });

  it('expands finalized probed yellow attempts with clamped probeEventCount', () => {
    const p0 = makeAttempt({
      effectiveColor: 'yellow',
      enteredProbeFlow: true,
      probeEventCount: 0,
    });
    const p1 = makeAttempt({
      effectiveColor: 'yellow',
      enteredProbeFlow: true,
      probeEventCount: 1,
    });
    const pNeg = makeAttempt({
      effectiveColor: 'yellow',
      enteredProbeFlow: true,
      probeEventCount: -2,
    });

    expect(getExpandedStepsForAttempt(p0)).toEqual(['green', 'yellow']);
    expect(getAttemptChunkDepth(p0)).toBe(1);

    expect(getExpandedStepsForAttempt(p1)).toEqual(['green', 'blue', 'yellow']);
    expect(getAttemptChunkDepth(p1)).toBe(2);

    expect(getExpandedStepsForAttempt(pNeg)).toEqual(['green', 'yellow']);
    expect(getAttemptChunkDepth(pNeg)).toBe(1);
  });

  it('expands finalized probed indigo attempts with clamped probeEventCount', () => {
    const p1 = makeAttempt({
      effectiveColor: 'indigo',
      enteredProbeFlow: true,
      probeEventCount: 1,
    });
    const p2 = makeAttempt({
      effectiveColor: 'indigo',
      enteredProbeFlow: true,
      probeEventCount: 2,
    });
    const p3 = makeAttempt({
      effectiveColor: 'indigo',
      enteredProbeFlow: true,
      probeEventCount: 3,
    });
    const pNeg = makeAttempt({
      effectiveColor: 'indigo',
      enteredProbeFlow: true,
      probeEventCount: -1,
    });

    expect(getExpandedStepsForAttempt(p1)).toEqual(['green', 'indigo']);
    expect(getAttemptChunkDepth(p1)).toBe(2);

    expect(getExpandedStepsForAttempt(p2)).toEqual(['green', 'blue', 'indigo']);
    expect(getAttemptChunkDepth(p2)).toBe(3);

    expect(getExpandedStepsForAttempt(p3)).toEqual([
      'green',
      'blue',
      'blue',
      'indigo',
    ]);
    expect(getAttemptChunkDepth(p3)).toBe(4);

    expect(getExpandedStepsForAttempt(pNeg)).toEqual(['green', 'indigo']);
    expect(getAttemptChunkDepth(pNeg)).toBe(1);
  });

  it('expands finalized probed else-branch attempts as green + probeCount blues only', () => {
    const g0 = makeAttempt({
      effectiveColor: 'green',
      enteredProbeFlow: true,
      probeEventCount: 0,
    });
    const p2 = makeAttempt({
      effectiveColor: 'purple',
      enteredProbeFlow: true,
      probeEventCount: 2,
    });
    const gNeg = makeAttempt({
      effectiveColor: 'green',
      enteredProbeFlow: true,
      probeEventCount: -1,
    });

    expect(getExpandedStepsForAttempt(g0)).toEqual(['green']);
    expect(getExpandedStepsForAttempt(p2)).toEqual(['green', 'blue', 'blue']);
    expect(getExpandedStepsForAttempt(gNeg)).toEqual(['green']);
  });

  it('expands open probes as green + clamped blue steps', () => {
    const o0 = makeAttempt({
      status: 'probe_open',
      effectiveColor: 'green',
      enteredProbeFlow: true,
      probeEventCount: 0,
    });
    const o2 = makeAttempt({
      status: 'probe_open',
      effectiveColor: 'green',
      enteredProbeFlow: true,
      probeEventCount: 2,
    });
    const oNeg = makeAttempt({
      status: 'probe_open',
      effectiveColor: 'green',
      enteredProbeFlow: true,
      probeEventCount: -1,
    });

    expect(getExpandedStepsForAttempt(o0)).toEqual(['green']);
    expect(getExpandedStepsForAttempt(o2)).toEqual(['green', 'blue', 'blue']);
    expect(getExpandedStepsForAttempt(oNeg)).toEqual(['green']);
  });
});

describe('calculateSpectrumStepBreakdown', () => {
  it('returns all zeros for empty input and ignores probe_open attempts', () => {
    expect(calculateSpectrumStepBreakdown([])).toEqual({
      byColor: {
        red: 0,
        orange: 0,
        yellow: 0,
        green: 0,
        blue: 0,
        indigo: 0,
        purple: 0,
      },
      primaryRecords: 0,
      probeRecords: 0,
      N_total: 0,
      warmSteps: 0,
      coolSteps: 0,
    });

    const openOnly = [
      makeAttempt({
        status: 'probe_open',
        effectiveColor: 'green',
        enteredProbeFlow: true,
        probeEventCount: 3,
      }),
    ];
    expect(calculateSpectrumStepBreakdown(openOnly).N_total).toBe(0);
  });

  it('clamps negative probeEventCount and handles else-branch probed attempts canonically', () => {
    const attempts = [
      makeAttempt({
        effectiveColor: 'yellow',
        enteredProbeFlow: true,
        probeEventCount: -1,
      }),
      makeAttempt({
        effectiveColor: 'indigo',
        enteredProbeFlow: true,
        probeEventCount: 1,
      }),
      makeAttempt({
        effectiveColor: 'green',
        enteredProbeFlow: true,
        probeEventCount: 0,
      }),
      makeAttempt({
        effectiveColor: 'purple',
        enteredProbeFlow: true,
        probeEventCount: 2,
      }),
    ];

    const breakdown = calculateSpectrumStepBreakdown(attempts);
    expect(breakdown.byColor).toEqual({
      red: 0,
      orange: 0,
      yellow: 1,
      green: 4,
      blue: 2,
      indigo: 1,
      purple: 0,
    });
    expect(breakdown.primaryRecords).toBe(4);
    expect(breakdown.probeRecords).toBe(4);
    expect(breakdown.N_total).toBe(8);
    expect(breakdown.warmSteps).toBe(1);
    expect(breakdown.coolSteps).toBe(7);

    const colorSum = SPECTRUM_ORDER.reduce(
      (sum, c) => sum + breakdown.byColor[c],
      0
    );
    expect(colorSum).toBe(breakdown.N_total);

    const negIndigo = calculateSpectrumStepBreakdown([
      makeAttempt({
        effectiveColor: 'indigo',
        enteredProbeFlow: true,
        probeEventCount: -1,
      }),
    ]);
    expect(negIndigo.byColor).toEqual({
      red: 0,
      orange: 0,
      yellow: 0,
      green: 1,
      blue: 0,
      indigo: 1,
      purple: 0,
    });
    expect(negIndigo.primaryRecords).toBe(1);
    expect(negIndigo.probeRecords).toBe(0);
    expect(negIndigo.N_total).toBe(1);
  });

  it('matches canonical Chunks-LMS mixed 5-attempt fixture', () => {
    const attempts = [
      makeAttempt({ effectiveColor: 'red' }),
      makeAttempt({ effectiveColor: 'orange' }),
      makeAttempt({
        effectiveColor: 'yellow',
        enteredProbeFlow: true,
        probeEventCount: 0,
      }),
      makeAttempt({
        effectiveColor: 'indigo',
        enteredProbeFlow: true,
        probeEventCount: 3,
      }),
      makeAttempt({ effectiveColor: 'purple' }),
    ];

    const breakdown = calculateSpectrumStepBreakdown(attempts);
    expect(breakdown).toEqual({
      byColor: {
        red: 1,
        orange: 1,
        yellow: 1,
        green: 2,
        blue: 2,
        indigo: 1,
        purple: 1,
      },
      primaryRecords: 5,
      probeRecords: 4,
      N_total: 9,
      warmSteps: 3,
      coolSteps: 6,
    });
  });
});

describe('computeMetrics empty & probe-only windows', () => {
  it('returns null for all metrics including %R1, n mean, and %R2 on empty and probe_open-only arrays', () => {
    const empty = computeMetrics([]);
    expect(empty.finalizedCount).toBe(0);
    expect(empty.openProbeCount).toBe(0);
    expect(empty.rfc).toBeNull();
    expect(empty.percentC).toBeNull();
    expect(empty.percentCBand).toBeNull();
    expect(empty.averagePerformance).toBeNull();
    expect(empty.purpleMastery).toBeNull();
    expect(empty.clarificationRate).toBeNull();
    expect(empty.nCount).toBeNull();
    expect(empty.nDepthMax).toBeNull();
    expect(empty.nDepthAvg).toBeNull();
    expect(empty.dynamicAcn).toBeNull();
    expect(empty.awarenessRecovery).toBeNull();
    expect(empty.focusStability).toBeNull();
    expect(empty.percentN).toBeNull();
    expect(empty.percentBigN).toBeNull();
    expect(empty.percentR2).toBeNull();

    const probeOnly = [
      makeAttempt({
        status: 'probe_open',
        effectiveColor: 'green',
        enteredProbeFlow: true,
        probeEventCount: 2,
      }),
    ];
    for (const preset of ['v2_completed', 'v2_fixed49', 'v1_legacy'] as const) {
      const m = computeMetrics(probeOnly, preset);
      expect(m.finalizedCount).toBe(0);
      expect(m.openProbeCount).toBe(1);
      expect(m.nCount).toBeNull();
      expect(m.dynamicAcn).toBeNull();
      expect(m.rfc).toBeNull();
      expect(m.focusStability).toBeNull();
      expect(m.percentN).toBeNull();
      expect(m.percentBigN).toBeNull();
      expect(m.percentR2).toBeNull();
    }
  });
});

describe('computeMetrics numeric parity with Chunks-LMS', () => {
  it('matches 100-attempt fixture (20 red, 7 orange, 50 indigo, 23 purple)', () => {
    const attempts: Attempt[] = [
      ...Array.from({ length: 20 }, () => makeAttempt({ effectiveColor: 'red' })),
      ...Array.from({ length: 7 }, () => makeAttempt({ effectiveColor: 'orange' })),
      ...Array.from({ length: 50 }, () => makeAttempt({ effectiveColor: 'indigo' })),
      ...Array.from({ length: 23 }, () => makeAttempt({ effectiveColor: 'purple' })),
    ];

    const m = computeMetrics(attempts, 'v2_completed');
    expect(m.finalizedCount).toBe(100);
    expect(m.rfc).toBeCloseTo(0.27, 8);
    expect(m.percentC).toBeCloseTo(66.19, 8);
    expect(m.percentCBand).toBe('blue');
    expect(m.averagePerformance).toBeCloseTo(0.6569, 8);
    expect(m.purpleMastery).toBeCloseTo(0.23, 8);
    expect(m.clarificationRate).toBe(0);
    expect(m.nCount).toBe(0);
    expect(m.nDepthMax).toBeNull();
    expect(m.nDepthAvg).toBeNull();
    expect(m.awarenessRecovery).toBeNull();
    expect(m.dynamicAcn).toBeCloseTo(0.5, 8);
  });

  it('handles zero-probe non-empty window cleanly', () => {
    const attempts = [
      makeAttempt({ effectiveColor: 'red' }),
      makeAttempt({ effectiveColor: 'green' }),
      makeAttempt({ effectiveColor: 'purple' }),
    ];

    const m = computeMetrics(attempts, 'v1_legacy');
    expect(m.clarificationRate).toBe(0);
    expect(m.nCount).toBe(0);
    expect(m.nDepthMax).toBeNull();
    expect(m.nDepthAvg).toBeNull();
    expect(m.awarenessRecovery).toBeNull();
    expect(m.dynamicAcn).toBeNull();
  });

  it('differentiates COLOR_SCORE (0.33/0.83) from COLOR_PERCENT_X (0.34/0.84) in averagePerformance', () => {
    const attempts = [
      makeAttempt({ effectiveColor: 'red' }),
      makeAttempt({ effectiveColor: 'orange' }),
      makeAttempt({
        effectiveColor: 'yellow',
        enteredProbeFlow: true,
        probeEventCount: 0,
      }),
      makeAttempt({
        effectiveColor: 'indigo',
        enteredProbeFlow: true,
        probeEventCount: 2,
      }),
    ];

    const m = computeMetrics(attempts);
    expect(m.breakdown.N_total).toBe(7);
    expect(m.rfc).toBeCloseTo(3 / 7, 8);
    expect(m.percentC).toBeCloseTo(302 / 7, 8);
    expect(m.percentCBand).toBe('green');
    expect(m.averagePerformance).toBeCloseTo(0.3325, 8);
    expect(m.clarificationRate).toBeCloseTo(0.5, 8);
    expect(m.nCount).toBe(2);
    expect(m.nDepthMax).toBe(3);
    expect(m.nDepthAvg).toBeCloseTo(2, 8);
    expect(m.awarenessRecovery).toBeCloseTo(0.5, 8);
  });

  it('matches canonical mixed 5-attempt fixture metrics', () => {
    const attempts = [
      makeAttempt({ effectiveColor: 'red' }),
      makeAttempt({ effectiveColor: 'orange' }),
      makeAttempt({
        effectiveColor: 'yellow',
        enteredProbeFlow: true,
        probeEventCount: 0,
      }),
      makeAttempt({
        effectiveColor: 'indigo',
        enteredProbeFlow: true,
        probeEventCount: 3,
      }),
      makeAttempt({ effectiveColor: 'purple' }),
    ];

    const m = computeMetrics(attempts);
    expect(m.rfc).toBeCloseTo(3 / 9, 8);
    expect(m.percentC).toBeCloseTo(469 / 9, 8);
    expect(m.percentCBand).toBe('green');
  });

  it('computes chunk depth max and avg over probed attempts only', () => {
    const attempts = [
      makeAttempt({ effectiveColor: 'red' }),
      makeAttempt({
        effectiveColor: 'indigo',
        enteredProbeFlow: true,
        probeEventCount: 9,
      }),
      makeAttempt({
        effectiveColor: 'yellow',
        enteredProbeFlow: true,
        probeEventCount: 1,
      }),
    ];

    const m = computeMetrics(attempts);
    expect(m.nCount).toBe(2);
    expect(m.nDepthMax).toBe(10);
    expect(m.nDepthAvg).toBeCloseTo(6, 8);
  });

  it('matches E2E parity fixture (Red, Green->Blue->Indigo n=3, Purple)', () => {
    const attempts = [
      makeAttempt({
        questionNumber: 1,
        effectiveColor: 'red',
        timestamp: '2026-12-01T10:00:00.000Z',
      }),
      makeAttempt({
        questionNumber: 2,
        effectiveColor: 'indigo',
        enteredProbeFlow: true,
        probeEventCount: 2,
        timestamp: '2026-12-01T10:01:00.000Z',
      }),
      makeAttempt({
        questionNumber: 3,
        effectiveColor: 'purple',
        timestamp: '2026-12-01T10:02:00.000Z',
      }),
    ];

    const m = computeMetrics(attempts, 'v2_completed');
    expect(m.rfc).toBeCloseTo(0.2, 8);
    expect(m.percentC).toBeCloseTo(60.2, 8);
    expect(m.averagePerformance).toBeCloseTo(0.61, 8);
    expect(m.purpleMastery).toBeCloseTo(1 / 3, 8);
    expect(m.clarificationRate).toBeCloseTo(1 / 3, 8);
    expect(m.nCount).toBe(1);
    expect(m.nDepthMax).toBe(3);
    expect(m.nDepthAvg).toBeCloseTo(3, 8);
    expect(m.dynamicAcn).toBeCloseTo(2 / 3, 8);
    expect(m.awarenessRecovery).toBeCloseTo(1, 8);
    expect(m.focusStability).toBeCloseTo(5 / 6, 8);
  });
});

describe('Dynamic ACN presets', () => {
  const probedSet = [
    makeAttempt({ effectiveColor: 'purple' }),
    makeAttempt({
      effectiveColor: 'indigo',
      enteredProbeFlow: true,
      probeEventCount: 2,
    }),
  ];

  const nonProbedSet = [
    makeAttempt({ effectiveColor: 'red' }),
    makeAttempt({ effectiveColor: 'purple' }),
  ];

  it('computes v2_completed, v2_fixed49 (default & custom totalItemsCount), and v1_legacy', () => {
    // N_total = 4, G+B+I = 3 => numerator = 1, finalized = 2, depth = 3
    expect(computeMetrics(probedSet, 'v2_completed').dynamicAcn).toBeCloseTo(
      0.5,
      8
    );
    expect(computeMetrics(probedSet, 'v2_fixed49').dynamicAcn).toBeCloseTo(
      1 / 49,
      8
    );
    expect(computeMetrics(probedSet, 'v2_fixed49', 20).dynamicAcn).toBeCloseTo(
      1 / 20,
      8
    );
    expect(computeMetrics(probedSet, 'v2_fixed49', 0).dynamicAcn).toBeCloseTo(
      1,
      8
    );
    expect(computeMetrics(probedSet, 'v1_legacy').dynamicAcn).toBeCloseTo(3, 8);

    expect(computeMetrics(nonProbedSet, 'v2_completed').dynamicAcn).toBeCloseTo(
      1,
      8
    );
    expect(
      computeMetrics(nonProbedSet, 'v2_fixed49', 10).dynamicAcn
    ).toBeCloseTo(0.2, 8);
    expect(computeMetrics(nonProbedSet, 'v1_legacy').dynamicAcn).toBeNull();
  });
});

describe('Focus Stability edge cases', () => {
  it('returns null for n=1 and for 2 attempts across 2 distinct students', () => {
    expect(
      computeMetrics([makeAttempt({ studentId: 's1', effectiveColor: 'red' })])
        .focusStability
    ).toBeNull();

    expect(
      computeMetrics([
        makeAttempt({ studentId: 's1', effectiveColor: 'red' }),
        makeAttempt({ studentId: 's2', effectiveColor: 'purple' }),
      ]).focusStability
    ).toBeNull();
  });

  it('uses COLOR_SCORE (0..1) rather than 0..3 stability scores', () => {
    expect(
      computeMetrics([
        makeAttempt({
          studentId: 's1',
          questionNumber: 1,
          effectiveColor: 'red',
          timestamp: '2026-12-01T10:00:00Z',
        }),
        makeAttempt({
          studentId: 's1',
          questionNumber: 2,
          effectiveColor: 'purple',
          timestamp: '2026-12-01T10:01:00Z',
        }),
      ]).focusStability
    ).toBeCloseTo(2 / 3, 8);

    expect(
      computeMetrics([
        makeAttempt({
          studentId: 's1',
          questionNumber: 1,
          effectiveColor: 'yellow',
          timestamp: '2026-12-01T10:00:00Z',
        }),
        makeAttempt({
          studentId: 's1',
          questionNumber: 2,
          effectiveColor: 'indigo',
          timestamp: '2026-12-01T10:01:00Z',
        }),
      ]).focusStability
    ).toBeCloseTo(5 / 6, 8);
  });

  it('isolates student boundaries and normalizes descending or equal-timestamp inputs', () => {
    const s1a = makeAttempt({
      studentId: 's1',
      questionNumber: 1,
      effectiveColor: 'red',
      timestamp: '2026-12-01T10:00:00Z',
    });
    const s1b = makeAttempt({
      studentId: 's1',
      questionNumber: 2,
      effectiveColor: 'green',
      timestamp: '2026-12-01T10:01:00Z',
    });
    const s2a = makeAttempt({
      studentId: 's2',
      questionNumber: 1,
      effectiveColor: 'purple',
      timestamp: '2026-12-01T10:02:00Z',
    });
    const s2b = makeAttempt({
      studentId: 's2',
      questionNumber: 2,
      effectiveColor: 'purple',
      timestamp: '2026-12-01T10:03:00Z',
    });
    // Student 1 delta = 0.5, Student 2 delta = 0 (no delta between s1b and s2a)
    // meanDelta = 0.25 => 1 - 0.25/3 = 11/12
    const asc = computeMetrics([s1a, s1b, s2a, s2b]);
    const desc = computeMetrics([s2b, s2a, s1b, s1a]);
    expect(asc.focusStability).toBeCloseTo(11 / 12, 8);
    expect(desc.focusStability).toBeCloseTo(11 / 12, 8);

    // Equal timestamps tie-break by questionNumber ascending: [Q3=red, Q1=red, Q2=purple]
    // Sorted => [Q1=red, Q2=purple, Q3=red] => deltas [1, 1] => meanDelta = 1 => 1 - 1/3 = 2/3
    // Unsorted would give [Q3=red, Q1=red, Q2=purple] => deltas [0, 1] => meanDelta = 0.5 => 5/6
    const tied = [
      makeAttempt({
        studentId: 's1',
        questionNumber: 3,
        effectiveColor: 'red',
        timestamp: '2026-12-01T10:00:00Z',
      }),
      makeAttempt({
        studentId: 's1',
        questionNumber: 1,
        effectiveColor: 'red',
        timestamp: '2026-12-01T10:00:00Z',
      }),
      makeAttempt({
        studentId: 's1',
        questionNumber: 2,
        effectiveColor: 'purple',
        timestamp: '2026-12-01T10:00:00Z',
      }),
    ];
    expect(computeMetrics(tied).focusStability).toBeCloseTo(2 / 3, 8);
  });

  it('excludes probe_open attempts from focusStability', () => {
    const attempts = [
      makeAttempt({
        studentId: 's1',
        questionNumber: 1,
        effectiveColor: 'red',
        timestamp: '2026-12-01T10:00:00Z',
      }),
      makeAttempt({
        studentId: 's1',
        questionNumber: 2,
        status: 'probe_open',
        enteredProbeFlow: true,
        probeEventCount: 1,
        effectiveColor: 'green',
        timestamp: '2026-12-01T10:01:00Z',
      }),
      makeAttempt({
        studentId: 's1',
        questionNumber: 3,
        effectiveColor: 'purple',
        timestamp: '2026-12-01T10:02:00Z',
      }),
    ];

    expect(computeMetrics(attempts).focusStability).toBeCloseTo(2 / 3, 8);
  });
});

describe('computeSessionTrends & formatters', () => {
  it('sorts trends chronologically, filters by studentId, and drops empty sessions', () => {
    const sessions: ObserveSession[] = [
      {
        id: 'ses-late',
        teacherId: 't-1',
        title: 'Day 2',
        studentIds: ['s1', 's2'],
        startedAt: '2026-12-02T10:00:00Z',
        finishedAt: '2026-12-02T10:15:00Z',
        attempts: [
          makeAttempt({
            sessionId: 'ses-late',
            studentId: 's1',
            effectiveColor: 'purple',
          }),
          makeAttempt({
            sessionId: 'ses-late',
            studentId: 's2',
            effectiveColor: 'red',
          }),
        ],
      },
      {
        id: 'ses-empty',
        teacherId: 't-1',
        title: 'Day 3 Open Only',
        studentIds: ['s1'],
        startedAt: '2026-12-03T10:00:00Z',
        finishedAt: '2026-12-03T10:15:00Z',
        attempts: [
          makeAttempt({
            sessionId: 'ses-empty',
            studentId: 's1',
            status: 'probe_open',
            enteredProbeFlow: true,
            effectiveColor: 'green',
          }),
        ],
      },
      {
        id: 'ses-early',
        teacherId: 't-1',
        title: 'Day 1',
        studentIds: ['s1'],
        startedAt: '2026-12-01T10:00:00Z',
        finishedAt: '2026-12-01T10:15:00Z',
        attempts: [
          makeAttempt({
            sessionId: 'ses-early',
            studentId: 's1',
            effectiveColor: 'red',
          }),
        ],
      },
    ];

    const allTrends = computeSessionTrends(sessions, 'all');
    expect(allTrends.map((t) => t.sessionId)).toEqual(['ses-early', 'ses-late']);
    expect(allTrends[0].rfc).toBeCloseTo(1, 8);
    expect(allTrends[1].rfc).toBeCloseTo(0.5, 8);

    const s2Trends = computeSessionTrends(sessions, 's2');
    expect(s2Trends.map((t) => t.sessionId)).toEqual(['ses-late']);
    expect(s2Trends[0].purpleMastery).toBe(0);
  });

  it('formats percentages and numbers with null and NaN guards', () => {
    expect(formatPct(null)).toBe('—');
    expect(formatPct(Number.NaN)).toBe('—');
    expect(formatPct(0.61)).toBe('61.0%');

    expect(formatNum(null, 3)).toBe('—');
    expect(formatNum(Number.NaN, 3)).toBe('—');
    expect(formatNum(0.6666, 3)).toBe('0.667');
  });

  it('computes %R1, %R2, n mean, and Indigo vs Yellow probe outcome breakdown accurately', () => {
    // Worked example: 3 questions -> Orange, Purple, Green->Blue->Indigo (probeEventCount=2 -> depth=3)
    const worked = [
      makeAttempt({ effectiveColor: 'orange' }),
      makeAttempt({ effectiveColor: 'purple' }),
      makeAttempt({
        effectiveColor: 'indigo',
        enteredProbeFlow: true,
        probeEventCount: 2,
      }),
    ];
    const m = computeMetrics(worked);
    expect(m.percentN).toBeCloseTo(2 / 3, 8);
    expect(m.percentBigN).toBeCloseTo(3 / 2, 8);
    expect(m.percentR2).toBe(1);
    expect(m.probeOutcomeIndigoCount).toBe(1);
    expect(m.probeOutcomeYellowCount).toBe(0);
    expect(m.probeOutcomeIndigoRate).toBe(1);
    expect(m.probeOutcomeYellowRate).toBe(0);

    // Mixed probe outcomes: 1 Indigo (depth=3) + 1 immediate Yellow Fail (probeEventCount=0 -> depth=1) + 1 Purple + 1 Orange
    const mixed = [
      ...worked,
      makeAttempt({
        effectiveColor: 'yellow',
        enteredProbeFlow: true,
        probeEventCount: 0,
      }),
    ];
    const m2 = computeMetrics(mixed);
    // Green count = 2, Purple count = 1, finalized = 4 => %R1 = 3/4 = 0.75
    expect(m2.percentN).toBeCloseTo(3 / 4, 8);
    // Depth sum = 3 + 1 = 4; denom = 2 probed + 1 purple = 3 => n mean = 4/3
    expect(m2.percentBigN).toBeCloseTo(4 / 3, 8);
    // Blue = 1, Indigo = 1, probed Yellow = 1 => %R2 = 2/3
    expect(m2.percentR2).toBeCloseTo(2 / 3, 8);
    expect(m2.probeOutcomeIndigoCount).toBe(1);
    expect(m2.probeOutcomeYellowCount).toBe(1);
    expect(m2.probeOutcomeIndigoRate).toBeCloseTo(0.5, 8);
    expect(m2.probeOutcomeYellowRate).toBeCloseTo(0.5, 8);

    // Warm-only returns null for n mean and %R2, and 0 for %R1
    const warmOnly = [makeAttempt({ effectiveColor: 'red' })];
    const m3 = computeMetrics(warmOnly);
    expect(m3.percentN).toBe(0);
    expect(m3.percentBigN).toBeNull();
    expect(m3.percentR2).toBeNull();
    expect(m3.probeOutcomeIndigoRate).toBeNull();
    expect(m3.probeOutcomeYellowRate).toBeNull();
  });

  it('computes %R2 edge cases and formats %R1, %R2, and n mean cleanly', () => {
    // 1. Zero probe denominator: empty, probe_open-only, and non-probed attempts only (including non-probed yellow)
    expect(computeMetrics([]).percentR2).toBeNull();
    expect(
      computeMetrics([
        makeAttempt({
          status: 'probe_open',
          effectiveColor: 'green',
          enteredProbeFlow: true,
          probeEventCount: 1,
        }),
      ]).percentR2
    ).toBeNull();

    const nonProbedOnly = [
      makeAttempt({ effectiveColor: 'red' }),
      makeAttempt({ effectiveColor: 'yellow', enteredProbeFlow: false }),
      makeAttempt({ effectiveColor: 'purple', enteredProbeFlow: false }),
    ];
    const nonProbedMetrics = computeMetrics(nonProbedOnly);
    expect(nonProbedMetrics.breakdown.byColor.yellow).toBe(1);
    expect(nonProbedMetrics.probeOutcomeYellowCount).toBe(0);
    expect(nonProbedMetrics.percentR2).toBeNull();
    expect(formatPct(nonProbedMetrics.percentR2)).toBe('—');
    expect(formatPct(nonProbedMetrics.percentN)).toBe('33.3%');
    expect(formatNum(nonProbedMetrics.percentBigN, 2)).toBe('0.00');

    // 2. Non-probed yellow excluded from %R2 even when mixed with probed attempts
    const mixedNonProbedYellowWithIndigo = [
      makeAttempt({ effectiveColor: 'yellow', enteredProbeFlow: false }),
      makeAttempt({
        effectiveColor: 'indigo',
        enteredProbeFlow: true,
        probeEventCount: 2,
      }),
    ];
    const mixedIndigoMetrics = computeMetrics(mixedNonProbedYellowWithIndigo);
    expect(mixedIndigoMetrics.breakdown.byColor.yellow).toBe(1);
    expect(mixedIndigoMetrics.probeOutcomeYellowCount).toBe(0);
    expect(mixedIndigoMetrics.percentR2).toBe(1);
    expect(formatPct(mixedIndigoMetrics.percentR2)).toBe('100.0%');

    const mixedNonProbedYellowWithProbedYellow = [
      makeAttempt({ effectiveColor: 'yellow', enteredProbeFlow: false }),
      makeAttempt({
        effectiveColor: 'yellow',
        enteredProbeFlow: true,
        probeEventCount: 0,
      }),
    ];
    const mixedYellowMetrics = computeMetrics(mixedNonProbedYellowWithProbedYellow);
    expect(mixedYellowMetrics.breakdown.byColor.yellow).toBe(2);
    expect(mixedYellowMetrics.probeOutcomeYellowCount).toBe(1);
    expect(mixedYellowMetrics.percentR2).toBe(0);
    expect(formatPct(mixedYellowMetrics.percentR2)).toBe('0.0%');

    // 3. Probed yellow included in %R2: Green -> Yellow (0) and Green -> Blue -> Yellow (0.5)
    const greenToYellow = computeMetrics([
      makeAttempt({
        effectiveColor: 'yellow',
        enteredProbeFlow: true,
        probeEventCount: 0,
      }),
    ]);
    expect(greenToYellow.percentR2).toBe(0);
    expect(formatPct(greenToYellow.percentR2)).toBe('0.0%');

    const greenBlueToYellow = computeMetrics([
      makeAttempt({
        effectiveColor: 'yellow',
        enteredProbeFlow: true,
        probeEventCount: 1,
      }),
    ]);
    expect(greenBlueToYellow.percentR2).toBeCloseTo(0.5, 8);
    expect(formatPct(greenBlueToYellow.percentR2)).toBe('50.0%');

    // 4. Probed indigo: Green -> Indigo (1) and Green -> Blue -> Indigo (1)
    const greenToIndigo = computeMetrics([
      makeAttempt({
        effectiveColor: 'indigo',
        enteredProbeFlow: true,
        probeEventCount: 1,
      }),
    ]);
    expect(greenToIndigo.percentR2).toBe(1);
    expect(formatPct(greenToIndigo.percentR2)).toBe('100.0%');

    const greenBlueToIndigo = computeMetrics([
      makeAttempt({
        effectiveColor: 'indigo',
        enteredProbeFlow: true,
        probeEventCount: 2,
      }),
    ]);
    expect(greenBlueToIndigo.percentR2).toBe(1);
    expect(formatPct(greenBlueToIndigo.percentR2)).toBe('100.0%');

    // 5. Formatting check for %R1, %R2, and n mean (2 decimals)
    const scenario1 = computeMetrics([
      makeAttempt({ effectiveColor: 'red' }),
      makeAttempt({ effectiveColor: 'orange' }),
      makeAttempt({
        effectiveColor: 'indigo',
        enteredProbeFlow: true,
        probeEventCount: 2,
      }),
      makeAttempt({ effectiveColor: 'purple' }),
      makeAttempt({
        effectiveColor: 'yellow',
        enteredProbeFlow: true,
        probeEventCount: 0,
      }),
    ]);
    expect(scenario1.percentN).toBeCloseTo(0.6, 8);
    expect(scenario1.percentR2).toBeCloseTo(2 / 3, 8);
    expect(scenario1.percentBigN).toBeCloseTo(4 / 3, 8);
    expect(formatPct(scenario1.percentN)).toBe('60.0%');
    expect(formatPct(scenario1.percentR2)).toBe('66.7%');
    expect(formatNum(scenario1.percentBigN, 2)).toBe('1.33');
  });

  it('computes weighted %R1 and %R2 using COLOR_PERCENT_X_VALUES weights', () => {
    const empty = computeMetrics([]);
    expect(empty.percentR1Weighted).toBeNull();
    expect(empty.percentR2Weighted).toBeNull();

    const probeOpenOnly = computeMetrics([
      makeAttempt({
        status: 'probe_open',
        effectiveColor: 'green',
        enteredProbeFlow: true,
        probeEventCount: 1,
      }),
    ]);
    expect(probeOpenOnly.percentR1Weighted).toBeNull();
    expect(probeOpenOnly.percentR2Weighted).toBeNull();

    const warmOnly = computeMetrics([
      makeAttempt({ effectiveColor: 'red' }),
      makeAttempt({ effectiveColor: 'orange' }),
      makeAttempt({ effectiveColor: 'yellow' }),
    ]);
    expect(warmOnly.percentR1Weighted).toBe(0);
    expect(warmOnly.percentR2Weighted).toBeNull();

    // 5 finalized: R, O, G->B->I (probeEventCount=2), P, G->Y (probeEventCount=0)
    // G=2, P=1 -> (50*2 + 100*1) / 5 = 40.0
    // B=1, I=1, probedY=1 -> (67*1 + 84*1) / 3 = 151/3
    const mixed = computeMetrics([
      makeAttempt({ effectiveColor: 'red' }),
      makeAttempt({ effectiveColor: 'orange' }),
      makeAttempt({
        effectiveColor: 'indigo',
        enteredProbeFlow: true,
        probeEventCount: 2,
      }),
      makeAttempt({ effectiveColor: 'purple' }),
      makeAttempt({
        effectiveColor: 'yellow',
        enteredProbeFlow: true,
        probeEventCount: 0,
      }),
    ]);
    expect(mixed.percentR1Weighted).toBeCloseTo(40, 8);
    expect(mixed.percentR2Weighted).toBeCloseTo((67 + 84) / 3, 8);
    // Original unweighted %R1 and %R2 remain unchanged
    expect(mixed.percentN).toBeCloseTo(0.6, 8);
    expect(mixed.percentR2).toBeCloseTo(2 / 3, 8);

    // Non-probed yellow does not enter percentR2Weighted denominator
    const withNonProbedYellow = computeMetrics([
      makeAttempt({ effectiveColor: 'yellow', enteredProbeFlow: false }),
      makeAttempt({
        effectiveColor: 'indigo',
        enteredProbeFlow: true,
        probeEventCount: 1,
      }),
    ]);
    // G=1, P=0, finalized=2 -> 25; B=0, I=1, probedY=0 -> 84
    expect(withNonProbedYellow.percentR1Weighted).toBeCloseTo(25, 8);
    expect(withNonProbedYellow.percentR2Weighted).toBeCloseTo(84, 8);
  });
});
