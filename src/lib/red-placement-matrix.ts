import { RedHintPlacement, TestSetId } from '../types/scoring';

export type { RedHintPlacement };

const PLACEMENT_RANK: Record<RedHintPlacement, number> = {
  start: 0,
  middle: 1,
  end: 2,
};

export function expandPlacementCounts(
  startCount: number,
  middleCount: number,
  endCount: number
): RedHintPlacement[] {
  const result: RedHintPlacement[] = [];
  for (let i = 0; i < Math.max(0, Math.trunc(startCount)); i += 1) {
    result.push('start');
  }
  for (let i = 0; i < Math.max(0, Math.trunc(middleCount)); i += 1) {
    result.push('middle');
  }
  for (let i = 0; i < Math.max(0, Math.trunc(endCount)); i += 1) {
    result.push('end');
  }
  return result;
}

export function sortPlacementsCanonical(
  placements: readonly RedHintPlacement[]
): RedHintPlacement[] {
  return [...placements].sort(
    (a, b) => PLACEMENT_RANK[a] - PLACEMENT_RANK[b]
  );
}

/**
 * Deterministic 24-level phrase placement matrix for Red Test hints.
 * Ordered monotonically: start (đầu câu) -> middle (giữa câu) -> end (cuối câu).
 * Guarantees zero adjacent placement collisions across all 24 levels (Q1..Q24).
 */
export const RED_PLACEMENT_MATRIX_24: readonly (readonly RedHintPlacement[])[] = [
  // M1 (0D, 1 hint): L1..L3
  expandPlacementCounts(1, 0, 0), // L1: ['start']
  expandPlacementCounts(0, 1, 0), // L2: ['middle']
  expandPlacementCounts(0, 0, 1), // L3: ['end']

  // M2 (1D, 2 hints): L4..L6
  expandPlacementCounts(1, 1, 0), // L4: ['start', 'middle']
  expandPlacementCounts(1, 0, 1), // L5: ['start', 'end']
  expandPlacementCounts(0, 1, 1), // L6: ['middle', 'end']

  // M3 (2D, 3 hints): L7..L9 — max 1 start, max 1 end, extras in middle
  expandPlacementCounts(1, 1, 1), // L7: ['start', 'middle', 'end']
  expandPlacementCounts(1, 2, 0), // L8: ['start', 'middle', 'middle']
  expandPlacementCounts(0, 2, 1), // L9: ['middle', 'middle', 'end']

  // M4 (3D, 4 hints): L10..L12 — max 1 start, max 1 end, extras in middle
  expandPlacementCounts(1, 2, 1), // L10: ['start', 'middle', 'middle', 'end']
  expandPlacementCounts(1, 3, 0), // L11: ['start', 'middle', 'middle', 'middle']
  expandPlacementCounts(0, 3, 1), // L12: ['middle', 'middle', 'middle', 'end']

  // M5 (4D, 1 hint): L13..L15
  expandPlacementCounts(0, 1, 0), // L13: ['middle']
  expandPlacementCounts(0, 0, 1), // L14: ['end']
  expandPlacementCounts(1, 0, 0), // L15: ['start']

  // M6 (5D, 2 hints): L16..L18
  expandPlacementCounts(1, 0, 1), // L16: ['start', 'end']
  expandPlacementCounts(0, 1, 1), // L17: ['middle', 'end']
  expandPlacementCounts(1, 1, 0), // L18: ['start', 'middle']

  // M7 (6D, 3 hints): L19..L21 — max 1 start, max 1 end, extras in middle
  expandPlacementCounts(0, 2, 1), // L19: ['middle', 'middle', 'end']
  expandPlacementCounts(1, 1, 1), // L20: ['start', 'middle', 'end']
  expandPlacementCounts(1, 2, 0), // L21: ['start', 'middle', 'middle']

  // M8 (7D, 4 hints): L22..L24 — max 1 start, max 1 end, extras in middle
  expandPlacementCounts(1, 3, 0), // L22: ['start', 'middle', 'middle', 'middle']
  expandPlacementCounts(1, 2, 1), // L23: ['start', 'middle', 'middle', 'end']
  expandPlacementCounts(0, 3, 1), // L24: ['middle', 'middle', 'middle', 'end']
];

export function getRedHintPlacements(
  level: number,
  hintCount?: 1 | 2 | 3 | 4,
  setId?: TestSetId
): RedHintPlacement[] {
  const clampedLevel = Math.min(24, Math.max(1, Math.trunc(level || 1)));
  const groupStart = Math.floor((clampedLevel - 1) / 3) * 3;
  const posInGroup = (clampedLevel - 1) % 3;
  const setOffset = setId === 'Set 2' ? 1 : setId === 'Set 3' ? 2 : 0;
  const matrixIdx = groupStart + ((posInGroup + setOffset) % 3);

  const base = [...RED_PLACEMENT_MATRIX_24[matrixIdx]];
  const targetCount = hintCount
    ? Math.min(4, Math.max(1, Math.trunc(hintCount)))
    : base.length;

  if (base.length === targetCount) {
    return base;
  }

  if (base.length > targetCount) {
    return sortPlacementsCanonical(base.slice(0, targetCount));
  }

  const fallbackOrder: RedHintPlacement[] = ['start', 'middle', 'end', 'middle'];
  const padded = [...base];
  while (padded.length < targetCount) {
    padded.push(fallbackOrder[padded.length % fallbackOrder.length]);
  }
  return sortPlacementsCanonical(padded);
}

export function formatPlacementLabel(
  placement: RedHintPlacement,
  language: 'en' | 'vi'
): string {
  if (language === 'vi') {
    switch (placement) {
      case 'start':
        return 'Đầu câu';
      case 'middle':
        return 'Giữa câu';
      case 'end':
        return 'Cuối câu';
    }
  }
  switch (placement) {
    case 'start':
      return 'Start of sentence';
    case 'middle':
      return 'Middle of sentence';
    case 'end':
      return 'End of sentence';
  }
}
