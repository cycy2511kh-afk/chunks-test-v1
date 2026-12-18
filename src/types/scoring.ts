export type SpectrumColor =
  | 'red'
  | 'orange'
  | 'yellow'
  | 'green'
  | 'blue'
  | 'indigo'
  | 'purple';

export type PrimaryColor = 'red' | 'orange' | 'green' | 'purple';

export type AttemptStatus = 'probe_open' | 'finalized';

export type AcnPreset = 'v2_completed' | 'v2_fixed49' | 'v1_legacy';

export type TimeScope = 'all' | 'single' | 'range';

export type UserRole = 'admin' | 'teacher';

export type AccountStatus = 'active' | 'inactive';

export type WorkspaceRole = 'admin' | 'teacher';

export type AdminNavView = 'accounts';

export type TeacherNavView = 'students' | 'live' | 'analysis';

export interface UserAccount {
  id: string;
  username: string;
  name: string;
  role: UserRole;
  status: AccountStatus;
  createdAt: string;
}

export interface Student {
  id: string;
  teacherId: string;
  name: string;
  createdAt: string;
}

export interface Attempt {
  id: string;
  sessionId: string;
  studentId: string;
  questionNumber: number;
  status: AttemptStatus;
  enteredProbeFlow: boolean;
  probeEventCount: number;
  effectiveColor: SpectrumColor;
  timestamp: string;
}

export interface ObserveSession {
  id: string;
  teacherId: string;
  title: string;
  studentIds: string[];
  startedAt: string;
  finishedAt: string;
  attempts: Attempt[];
}

export interface SpectrumStepBreakdown {
  byColor: Record<SpectrumColor, number>;
  primaryRecords: number;
  probeRecords: number;
  N_total: number;
  warmSteps: number;
  coolSteps: number;
}

export interface ComputedMetrics {
  breakdown: SpectrumStepBreakdown;
  finalizedCount: number;
  openProbeCount: number;
  rfc: number | null;
  percentC: number | null;
  percentCBand: SpectrumColor | null;
  averagePerformance: number | null;
  purpleMastery: number | null;
  clarificationRate: number | null;
  nCount: number | null;
  nDepthMax: number | null;
  nDepthAvg: number | null;
  dynamicAcn: number | null;
  awarenessRecovery: number | null;
  focusStability: number | null;
  percentN: number | null; // Displayed as "%R1"
  percentR1Weighted: number | null; // 0–100 scale, displayed as bold "%R1"
  percentBigN: number | null; // Displayed as "n mean"
  percentR2: number | null; // Displayed as "%R2"
  percentR2Weighted: number | null; // 0–100 scale, displayed as bold "%R2"
  probeOutcomeIndigoCount: number;
  probeOutcomeYellowCount: number;
  probeOutcomeIndigoRate: number | null;
  probeOutcomeYellowRate: number | null;
}

export interface SessionTrendPoint {
  sessionId: string;
  label: string;
  dateLabel: string;
  startedAt: string;
  rfc: number | null;
  percentC: number | null;
  percentCBand: SpectrumColor | null;
  finalizedCount: number;
  N_total: number;
  nDepthMax: number | null;
  purpleMastery: number | null;
}
