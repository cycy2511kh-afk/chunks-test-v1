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

export type TestModuleKey = 'green_test' | 'red_test' | 'blue_test';

export type TestSetId = 'Set 1' | 'Set 2' | 'Set 3';

export type ModulePermissions = Record<TestModuleKey, boolean>;

export const DEFAULT_TEACHER_MODULE_PERMISSIONS: ModulePermissions = {
  green_test: false,
  red_test: false,
  blue_test: false,
};

export const ADMIN_MODULE_PERMISSIONS: ModulePermissions = {
  green_test: true,
  red_test: true,
  blue_test: true,
};

export type AdminNavView = 'accounts' | 'narration';

export type TeacherNavView =
  | 'students'
  | 'live'
  | 'results'
  | 'analysis'
  | 'test_green'
  | 'test_red'
  | 'test_blue';

export interface UserAccount {
  id: string;
  username: string;
  name: string;
  role: UserRole;
  status: AccountStatus;
  createdAt: string;
  modulePermissions: ModulePermissions;
}

export interface Student {
  id: string;
  teacherId: string;
  name: string;
  createdAt: string;
  course?: string;
  level?: number;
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
  testItemId?: string;
}

export interface ObserveSession {
  id: string;
  teacherId: string;
  title: string;
  studentIds: string[];
  startedAt: string;
  finishedAt: string;
  attempts: Attempt[];
  moduleKey?: TestModuleKey;
  setId?: TestSetId;
  packageId?: string;
  testLevel?: number;
  playbackSpeed?: number;
  isPreviewFallback?: boolean;
}

export interface TestLevelSpec {
  level: number;
  mode: number;
  cvrOhm: 1 | 3 | 5 | 7;
  cciA: number;
  language: 'en' | 'vi';
  dimension: string;
  handFlowName: string;
  flowType: 'Blow' | 'Flow' | 'Chunks';
  greenTargetWordRange: string;
  greenCefrTarget: string;
  redHintCount: 1 | 2 | 3 | 4;
  blueSpeedDefault: number;
  blueSpeedMax: number;
}

export type RedHintPlacement = 'start' | 'middle' | 'end';

export interface RedHintItem {
  slot: 1 | 2 | 3 | 4;
  category: 'Chunks' | 'Word types' | 'Logic word' | 'Fancy word' | string;
  detail?: string;
  text: string;
  translation?: string;
  placement?: RedHintPlacement;
}

export interface TestItem {
  id: string;
  packageId: string;
  setId: TestSetId;
  moduleKey: TestModuleKey;
  itemUid: string;
  mode: number;
  level: number;
  orderInLevel: number;
  cvrOhm: 1 | 3 | 5 | 7;
  cciA: number;
  promptLanguage: 'en' | 'vi';
  promptTextForTts: string;
  sentenceEn?: string;
  sentenceVi?: string;
  hintCount?: 1 | 2 | 3 | 4;
  hints?: RedHintItem[];
  pauseBetweenHintsSec: number;
  sourceGreenItemUid?: string;
  audioAssetId?: string;
  audioUrl?: string;
}

export interface TestPackage {
  id: string;
  setId: TestSetId;
  moduleKey: TestModuleKey;
  packageVersion: string;
  title: string;
  isActive: boolean;
  isPreviewFallback?: boolean;
}

export type NarrationTargetType =
  | 'test_intro'
  | 'test_endtro'
  | 'session_intro';

export type NarrationAudioSourceMode = 'tts' | 'custom_upload';

export interface NarrationConfigRecord {
  id: string;
  scope: 'package' | 'session';
  packageId?: string;
  sessionId?: string;
  targetType: NarrationTargetType;
  levelOrModeKey: string | null;
  enabled: boolean;
  audioSourceMode: NarrationAudioSourceMode;
  customTextEn: string;
  customTextVi: string;
  audioAssetIdEn?: string | null;
  audioUrlEn?: string | null;
  textSha256En?: string | null;
  assetSha256En?: string | null;
  audioAssetIdVi?: string | null;
  audioUrlVi?: string | null;
  textSha256Vi?: string | null;
  assetSha256Vi?: string | null;
  updatedAt?: string;
}

export interface TestRunnerOptions {
  includeNumberPrefix: boolean;
  playColorFeedback: boolean;
  autoAdvance: boolean;
  playbackSpeed: number;
}

export interface LaunchTestSessionInput {
  studentId: string;
  title: string;
  moduleKey: TestModuleKey;
  setId: TestSetId;
  packageId?: string;
  level: number;
  isPreviewFallback: boolean;
  items: TestItem[];
  runnerOptions: TestRunnerOptions;
}

export type RedHintRevealMode = 'step' | 'all' | 'after_audio';

export interface RedSecondaryScreenPayload {
  runId: string;
  studentName?: string;
  level: number;
  mode: number;
  promptLanguage?: 'en' | 'vi';
  currentItemIndex: number;
  hintCount: number;
  revealedHintCount?: number;
  hintRevealMode?: RedHintRevealMode;
  activeHints: Array<{
    slot: number;
    category: string;
    detail?: string;
    text: string;
    placement?: RedHintPlacement;
  }>;
  status: 'active' | 'completed';
  updatedAt: string;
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
