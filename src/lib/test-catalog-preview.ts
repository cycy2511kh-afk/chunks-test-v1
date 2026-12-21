import {
  RedHintItem,
  TestItem,
  TestLevelSpec,
  TestModuleKey,
  TestPackage,
  TestSetId,
  UserAccount,
} from '../types/scoring';
import { getRedHintPlacements } from './red-placement-matrix';

export const BLUE_SPEED_PRESETS = [1.0, 1.25, 1.5, 2.0, 2.5, 3.0] as const;
export const BLUE_SPEED_DEFAULT = 1.5;
export const BLUE_SPEED_MAX = 3.0;
export const GREEN_RED_SPEED_DEFAULT = 1.0;
export const GREEN_RED_SPEED_PRESETS = [0.75, 1.0, 1.25, 1.5, 2.0] as const;
export const AUDIO_RATE_MIN = 0.5;

export const DEFAULT_UNLOCKED_SETS: readonly TestSetId[] = [
  'Set 1',
  'Set 2',
  'Set 3',
];

export function isTestSetLocked(
  targetSetId: TestSetId,
  opts?: {
    activeSetId?: TestSetId;
    isTestRunning?: boolean;
    unlockedSets?: readonly TestSetId[];
  }
): boolean {
  if (opts?.isTestRunning && opts.activeSetId) {
    return targetSetId !== opts.activeSetId;
  }
  const unlocked = opts?.unlockedSets ?? DEFAULT_UNLOCKED_SETS;
  return !unlocked.includes(targetSetId);
}

export function getDefaultPlaybackSpeed(moduleKey?: TestModuleKey): number {
  return moduleKey === 'blue_test'
    ? BLUE_SPEED_DEFAULT
    : GREEN_RED_SPEED_DEFAULT;
}

export function clampAudioRate(
  rate: number,
  fallback = BLUE_SPEED_DEFAULT
): number {
  if (!Number.isFinite(rate)) {
    return fallback;
  }
  return Math.min(BLUE_SPEED_MAX, Math.max(AUDIO_RATE_MIN, rate));
}

export function hasModuleAccess(
  user: UserAccount | null | undefined,
  moduleKey: TestModuleKey
): boolean {
  if (!user || user.status !== 'active') {
    return false;
  }
  if (user.role === 'admin') {
    return true;
  }
  return user.modulePermissions?.[moduleKey] === true;
}

export function hasAnyTestModuleAccess(
  user: UserAccount | null | undefined
): boolean {
  if (!user || user.status !== 'active') {
    return false;
  }
  if (user.role === 'admin') {
    return true;
  }
  return (
    hasModuleAccess(user, 'green_test') ||
    hasModuleAccess(user, 'red_test') ||
    hasModuleAccess(user, 'blue_test')
  );
}

export const TEST_LEVELS_24: TestLevelSpec[] = [
  {
    level: 1,
    mode: 1,
    cvrOhm: 1,
    cciA: 1,
    language: 'en',
    dimension: '0D',
    handFlowName: 'Maneki',
    flowType: 'Blow',
    greenTargetWordRange: '8 (<10)',
    greenCefrTarget: 'A2',
    redHintCount: 1,
    blueSpeedDefault: BLUE_SPEED_DEFAULT,
    blueSpeedMax: BLUE_SPEED_MAX,
  },
  {
    level: 2,
    mode: 1,
    cvrOhm: 1,
    cciA: 1,
    language: 'en',
    dimension: '0D',
    handFlowName: 'Freeze',
    flowType: 'Flow',
    greenTargetWordRange: '8 (<10)',
    greenCefrTarget: 'A2',
    redHintCount: 1,
    blueSpeedDefault: BLUE_SPEED_DEFAULT,
    blueSpeedMax: BLUE_SPEED_MAX,
  },
  {
    level: 3,
    mode: 1,
    cvrOhm: 1,
    cciA: 2,
    language: 'en',
    dimension: '0D',
    handFlowName: 'Peck (n=2)',
    flowType: 'Chunks',
    greenTargetWordRange: '8 (<10)',
    greenCefrTarget: 'A2',
    redHintCount: 1,
    blueSpeedDefault: BLUE_SPEED_DEFAULT,
    blueSpeedMax: BLUE_SPEED_MAX,
  },
  {
    level: 4,
    mode: 2,
    cvrOhm: 3,
    cciA: 2,
    language: 'en',
    dimension: '1D',
    handFlowName: 'Chop-chop',
    flowType: 'Blow',
    greenTargetWordRange: '10 (9-11)',
    greenCefrTarget: 'A2-B1',
    redHintCount: 2,
    blueSpeedDefault: BLUE_SPEED_DEFAULT,
    blueSpeedMax: BLUE_SPEED_MAX,
  },
  {
    level: 5,
    mode: 2,
    cvrOhm: 3,
    cciA: 2,
    language: 'en',
    dimension: '1D',
    handFlowName: 'Flow',
    flowType: 'Flow',
    greenTargetWordRange: '10 (9-11)',
    greenCefrTarget: 'A2-B1',
    redHintCount: 2,
    blueSpeedDefault: BLUE_SPEED_DEFAULT,
    blueSpeedMax: BLUE_SPEED_MAX,
  },
  {
    level: 6,
    mode: 2,
    cvrOhm: 3,
    cciA: 4,
    language: 'en',
    dimension: '1D',
    handFlowName: 'Chunks',
    flowType: 'Chunks',
    greenTargetWordRange: '10 (9-11)',
    greenCefrTarget: 'A2-B1',
    redHintCount: 2,
    blueSpeedDefault: BLUE_SPEED_DEFAULT,
    blueSpeedMax: BLUE_SPEED_MAX,
  },
  {
    level: 7,
    mode: 3,
    cvrOhm: 5,
    cciA: 3,
    language: 'en',
    dimension: '2D',
    handFlowName: 'Tapping',
    flowType: 'Blow',
    greenTargetWordRange: '12 (11-13)',
    greenCefrTarget: 'B1',
    redHintCount: 3,
    blueSpeedDefault: BLUE_SPEED_DEFAULT,
    blueSpeedMax: BLUE_SPEED_MAX,
  },
  {
    level: 8,
    mode: 3,
    cvrOhm: 5,
    cciA: 3,
    language: 'en',
    dimension: '2D',
    handFlowName: 'Drawing',
    flowType: 'Flow',
    greenTargetWordRange: '12 (11-13)',
    greenCefrTarget: 'B1',
    redHintCount: 3,
    blueSpeedDefault: BLUE_SPEED_DEFAULT,
    blueSpeedMax: BLUE_SPEED_MAX,
  },
  {
    level: 9,
    mode: 3,
    cvrOhm: 5,
    cciA: 6,
    language: 'en',
    dimension: '2D',
    handFlowName: 'Poking',
    flowType: 'Chunks',
    greenTargetWordRange: '12 (11-13)',
    greenCefrTarget: 'B1',
    redHintCount: 3,
    blueSpeedDefault: BLUE_SPEED_DEFAULT,
    blueSpeedMax: BLUE_SPEED_MAX,
  },
  {
    level: 10,
    mode: 4,
    cvrOhm: 7,
    cciA: 4,
    language: 'en',
    dimension: '3D',
    handFlowName: 'Robot',
    flowType: 'Blow',
    greenTargetWordRange: '14-17 (max 16-17)',
    greenCefrTarget: 'B1-B2',
    redHintCount: 4,
    blueSpeedDefault: BLUE_SPEED_DEFAULT,
    blueSpeedMax: BLUE_SPEED_MAX,
  },
  {
    level: 11,
    mode: 4,
    cvrOhm: 7,
    cciA: 4,
    language: 'en',
    dimension: '3D',
    handFlowName: 'Tai chi',
    flowType: 'Flow',
    greenTargetWordRange: '14-17 (max 16-17)',
    greenCefrTarget: 'B1-B2',
    redHintCount: 4,
    blueSpeedDefault: BLUE_SPEED_DEFAULT,
    blueSpeedMax: BLUE_SPEED_MAX,
  },
  {
    level: 12,
    mode: 4,
    cvrOhm: 7,
    cciA: 8,
    language: 'en',
    dimension: '3D',
    handFlowName: 'Strike',
    flowType: 'Chunks',
    greenTargetWordRange: '14-17 (max 16-17)',
    greenCefrTarget: 'B1-B2',
    redHintCount: 4,
    blueSpeedDefault: BLUE_SPEED_DEFAULT,
    blueSpeedMax: BLUE_SPEED_MAX,
  },
  {
    level: 13,
    mode: 5,
    cvrOhm: 1,
    cciA: 5,
    language: 'vi',
    dimension: '4D',
    handFlowName: 'Moving Robot',
    flowType: 'Blow',
    greenTargetWordRange: '8 (<10)',
    greenCefrTarget: 'A2',
    redHintCount: 1,
    blueSpeedDefault: BLUE_SPEED_DEFAULT,
    blueSpeedMax: BLUE_SPEED_MAX,
  },
  {
    level: 14,
    mode: 5,
    cvrOhm: 1,
    cciA: 5,
    language: 'vi',
    dimension: '4D',
    handFlowName: 'Moving Taichi',
    flowType: 'Flow',
    greenTargetWordRange: '8 (<10)',
    greenCefrTarget: 'A2',
    redHintCount: 1,
    blueSpeedDefault: BLUE_SPEED_DEFAULT,
    blueSpeedMax: BLUE_SPEED_MAX,
  },
  {
    level: 15,
    mode: 5,
    cvrOhm: 1,
    cciA: 10,
    language: 'vi',
    dimension: '4D',
    handFlowName: 'Moving Strike',
    flowType: 'Chunks',
    greenTargetWordRange: '8 (<10)',
    greenCefrTarget: 'A2',
    redHintCount: 1,
    blueSpeedDefault: BLUE_SPEED_DEFAULT,
    blueSpeedMax: BLUE_SPEED_MAX,
  },
  {
    level: 16,
    mode: 6,
    cvrOhm: 3,
    cciA: 6,
    language: 'vi',
    dimension: '5D',
    handFlowName: 'Improv Blow',
    flowType: 'Blow',
    greenTargetWordRange: '10 (9-11)',
    greenCefrTarget: 'A2-B1',
    redHintCount: 2,
    blueSpeedDefault: BLUE_SPEED_DEFAULT,
    blueSpeedMax: BLUE_SPEED_MAX,
  },
  {
    level: 17,
    mode: 6,
    cvrOhm: 3,
    cciA: 6,
    language: 'vi',
    dimension: '5D',
    handFlowName: 'Improv Flow',
    flowType: 'Flow',
    greenTargetWordRange: '10 (9-11)',
    greenCefrTarget: 'A2-B1',
    redHintCount: 2,
    blueSpeedDefault: BLUE_SPEED_DEFAULT,
    blueSpeedMax: BLUE_SPEED_MAX,
  },
  {
    level: 18,
    mode: 6,
    cvrOhm: 3,
    cciA: 12,
    language: 'vi',
    dimension: '5D',
    handFlowName: 'Improv Chunks',
    flowType: 'Chunks',
    greenTargetWordRange: '10 (9-11)',
    greenCefrTarget: 'A2-B1',
    redHintCount: 2,
    blueSpeedDefault: BLUE_SPEED_DEFAULT,
    blueSpeedMax: BLUE_SPEED_MAX,
  },
  {
    level: 19,
    mode: 7,
    cvrOhm: 5,
    cciA: 7,
    language: 'vi',
    dimension: '6D',
    handFlowName: 'Nuance On Board',
    flowType: 'Blow',
    greenTargetWordRange: '12 (11-13)',
    greenCefrTarget: 'B1',
    redHintCount: 3,
    blueSpeedDefault: BLUE_SPEED_DEFAULT,
    blueSpeedMax: BLUE_SPEED_MAX,
  },
  {
    level: 20,
    mode: 7,
    cvrOhm: 5,
    cciA: 7,
    language: 'vi',
    dimension: '6D',
    handFlowName: 'Nuance Real Time',
    flowType: 'Flow',
    greenTargetWordRange: '12 (11-13)',
    greenCefrTarget: 'B1',
    redHintCount: 3,
    blueSpeedDefault: BLUE_SPEED_DEFAULT,
    blueSpeedMax: BLUE_SPEED_MAX,
  },
  {
    level: 21,
    mode: 7,
    cvrOhm: 5,
    cciA: 14,
    language: 'vi',
    dimension: '6D',
    handFlowName: 'Nuance Mirror',
    flowType: 'Chunks',
    greenTargetWordRange: '12 (11-13)',
    greenCefrTarget: 'B1',
    redHintCount: 3,
    blueSpeedDefault: BLUE_SPEED_DEFAULT,
    blueSpeedMax: BLUE_SPEED_MAX,
  },
  {
    level: 22,
    mode: 8,
    cvrOhm: 7,
    cciA: 8,
    language: 'vi',
    dimension: '7D',
    handFlowName: 'Eye Blow',
    flowType: 'Blow',
    greenTargetWordRange: '14-17 (max 16-17)',
    greenCefrTarget: 'B1-B2',
    redHintCount: 4,
    blueSpeedDefault: BLUE_SPEED_DEFAULT,
    blueSpeedMax: BLUE_SPEED_MAX,
  },
  {
    level: 23,
    mode: 8,
    cvrOhm: 7,
    cciA: 8,
    language: 'vi',
    dimension: '7D',
    handFlowName: 'Eye Flow',
    flowType: 'Flow',
    greenTargetWordRange: '14-17 (max 16-17)',
    greenCefrTarget: 'B1-B2',
    redHintCount: 4,
    blueSpeedDefault: BLUE_SPEED_DEFAULT,
    blueSpeedMax: BLUE_SPEED_MAX,
  },
  {
    level: 24,
    mode: 8,
    cvrOhm: 7,
    cciA: 16,
    language: 'vi',
    dimension: '7D',
    handFlowName: 'Eye Chunks',
    flowType: 'Chunks',
    greenTargetWordRange: '14-17 (max 16-17)',
    greenCefrTarget: 'B1-B2',
    redHintCount: 4,
    blueSpeedDefault: BLUE_SPEED_DEFAULT,
    blueSpeedMax: BLUE_SPEED_MAX,
  },
];

const MODULE_LABELS: Record<TestModuleKey, string> = {
  green_test: 'Green Test (Focus)',
  red_test: 'Red Test (Improv)',
  blue_test: 'Blue Test (Observe)',
};

const MODULE_SHORT_CODES: Record<TestModuleKey, string> = {
  green_test: 'GRN',
  red_test: 'RED',
  blue_test: 'BLU',
};

const SET_INDEX: Record<TestSetId, number> = {
  'Set 1': 1,
  'Set 2': 2,
  'Set 3': 3,
};

export function getTestLevelSpec(level: number): TestLevelSpec {
  const clamped = Math.min(24, Math.max(1, Math.trunc(level || 1)));
  return TEST_LEVELS_24[clamped - 1];
}

export function buildPreviewPackageId(
  moduleKey: TestModuleKey,
  setId: TestSetId
): string {
  const setSlug = setId.toLowerCase().replace(/\s+/g, '-');
  return `preview-pkg-${setSlug}-${moduleKey}`;
}

export function isPreviewPackageId(packageId?: string | null): boolean {
  return typeof packageId === 'string' && packageId.startsWith('preview-pkg-');
}

export function buildPreviewTestPackage(
  moduleKey: TestModuleKey,
  setId: TestSetId
): TestPackage {
  return {
    id: buildPreviewPackageId(moduleKey, setId),
    setId,
    moduleKey,
    packageVersion: 'v1-preview',
    title: `${setId} — ${MODULE_LABELS[moduleKey]}`,
    isActive: true,
    isPreviewFallback: true,
  };
}

interface GreenCatalogItem24Q {
  itemUid: string;
  level: number;
  en: string;
  vi: string;
}

interface RedCatalogItem24Q {
  itemUid: string;
  level: number;
  hintCount: 1 | 2 | 3 | 4;
  hints: RedHintItem[];
}

// Authoritative 24Q/set catalog extracted directly from CHUNKS_TEST_PACKAGES_REVIEW_24Q.xlsx
// 3 Sets x 3 Modules x 24 Levels (1 item per level) = 216 total items
const GREEN_CATALOG_24Q: Record<TestSetId, GreenCatalogItem24Q[]> = {
  "Set 1": [
    {
      "itemUid": "S1-GRN-01",
      "level": 1,
      "en": "She looked calm and professional at work.",
      "vi": "Cô ấy trông rất bình tĩnh và chuyên nghiệp."
    },
    {
      "itemUid": "S1-GRN-02",
      "level": 2,
      "en": "Nowadays, many people work remotely from home.",
      "vi": "Ngày nay, có nhiều người làm việc tại nhà."
    },
    {
      "itemUid": "S1-GRN-03",
      "level": 3,
      "en": "Our driver took the fastest route home.",
      "vi": "Tài xế đã chọn lộ trình nhanh nhất."
    },
    {
      "itemUid": "S1-GRN-04",
      "level": 4,
      "en": "Staff must verify each order before giving a full refund.",
      "vi": "Nhân viên phải xác minh đơn hàng trước khi hoàn tiền."
    },
    {
      "itemUid": "S1-GRN-05",
      "level": 5,
      "en": "Overconfident people rarely listen well during tough team salary talks.",
      "vi": "Người tự tin thái quá thường ít khi chịu lắng nghe."
    },
    {
      "itemUid": "S1-GRN-06",
      "level": 6,
      "en": "Good leaders never sugarcoat bad news during our weekly meetings.",
      "vi": "Sếp giỏi không bao giờ nói giảm nói tránh sự thật."
    },
    {
      "itemUid": "S1-GRN-07",
      "level": 7,
      "en": "Smart investors learn to cut losses early when stock prices drop fast.",
      "vi": "Nhà đầu tư giỏi luôn biết cắt lỗ sớm khi giá giảm mạnh."
    },
    {
      "itemUid": "S1-GRN-08",
      "level": 8,
      "en": "Even after leaving a job, never bad mouth your former office team.",
      "vi": "Dù đã nghỉ việc, bạn đừng bao giờ nói xấu đồng nghiệp cũ."
    },
    {
      "itemUid": "S1-GRN-09",
      "level": 9,
      "en": "Before approving our budget, the big boss reviewed every page of the project.",
      "vi": "Trước khi duyệt chi, sếp lớn đã xem từng trang của dự án."
    },
    {
      "itemUid": "S1-GRN-10",
      "level": 10,
      "en": "Local officials asked families to stay indoors during the storm to keep everyone safe tonight.",
      "vi": "Chính quyền khuyên các gia đình nên ở trong nhà suốt cơn bão để an toàn."
    },
    {
      "itemUid": "S1-GRN-11",
      "level": 11,
      "en": "Honest debate during team meetings is perfectly normal when everyone wants to reach better results.",
      "vi": "Việc tranh luận thẳng thắn khi họp là hết sức bình thường để tìm giải pháp tốt."
    },
    {
      "itemUid": "S1-GRN-12",
      "level": 12,
      "en": "Please send urgent client questions within office hours so our teammates can rest well tonight.",
      "vi": "Hãy gửi câu hỏi gấp trong giờ hành chính để đồng nghiệp được nghỉ ngơi buổi tối."
    },
    {
      "itemUid": "S1-GRN-13",
      "level": 13,
      "en": "The analyst tested a new sales hypothesis.",
      "vi": "Nhà phân tích vừa kiểm chứng giả thuyết mới."
    },
    {
      "itemUid": "S1-GRN-14",
      "level": 14,
      "en": "That old team slogan sounds too cliche.",
      "vi": "Câu khẩu hiệu cũ đó nghe hơi sến súa."
    },
    {
      "itemUid": "S1-GRN-15",
      "level": 15,
      "en": "He worked hard to repay his mentor.",
      "vi": "Anh ấy làm việc chăm chỉ để báo đáp."
    },
    {
      "itemUid": "S1-GRN-16",
      "level": 16,
      "en": "Everyone likes dining with an easygoing colleague after work.",
      "vi": "Mọi người đều thích đi ăn cùng đồng nghiệp dễ tính."
    },
    {
      "itemUid": "S1-GRN-17",
      "level": 17,
      "en": "He chose to resign politely after finishing his handover.",
      "vi": "Anh ấy đã xin từ chức sau khi bàn giao xong."
    },
    {
      "itemUid": "S1-GRN-18",
      "level": 18,
      "en": "The cafe sells fresh sandwiches to busy office workers.",
      "vi": "Quán cà phê này bán bánh mì kẹp tươi mỗi sáng."
    },
    {
      "itemUid": "S1-GRN-19",
      "level": 19,
      "en": "Feeling sleepy is a common side effect after taking this cold medicine.",
      "vi": "Buồn ngủ là tác dụng phụ thường gặp sau khi uống thuốc cảm."
    },
    {
      "itemUid": "S1-GRN-20",
      "level": 20,
      "en": "Even when debates get tense, keep going until we find clarity.",
      "vi": "Dù buổi thảo luận căng thẳng, hãy tiếp tục đi tới giải pháp."
    },
    {
      "itemUid": "S1-GRN-21",
      "level": 21,
      "en": "A clean landing page turns curious ad clicks into real signups.",
      "vi": "Một trang đích rõ ràng giúp chuyển lượt nhấp thành đơn hàng."
    },
    {
      "itemUid": "S1-GRN-22",
      "level": 22,
      "en": "Fair promotions based on real merit pave the way for stronger trust across every department.",
      "vi": "Việc thăng chức công bằng theo năng lực giúp mở đường cho sự tin tưởng chung."
    },
    {
      "itemUid": "S1-GRN-23",
      "level": 23,
      "en": "Finding an undervalued waterfront home during a housing boom is incredibly rare for first-time buyers.",
      "vi": "Tìm được căn nhà giá hời khi thị trường sôi động là điều cực kỳ hiếm."
    },
    {
      "itemUid": "S1-GRN-24",
      "level": 24,
      "en": "I thought this new software would be hard to learn, but it actually feels quite easy.",
      "vi": "Tôi tưởng phần mềm mới này rất khó học, nhưng dùng thử rồi thấy khá dễ."
    }
  ],
  "Set 2": [
    {
      "itemUid": "S2-GRN-01",
      "level": 1,
      "en": "She happened to catch him leaving early.",
      "vi": "Cô ấy vô tình bắt gặp anh về sớm."
    },
    {
      "itemUid": "S2-GRN-02",
      "level": 2,
      "en": "Higher pay often brings a tough trade-off.",
      "vi": "Mức lương cao thường đi kèm sự đánh đổi."
    },
    {
      "itemUid": "S2-GRN-03",
      "level": 3,
      "en": "I can manage both projects on my own.",
      "vi": "Tôi có thể tự xoay sở cả hai việc."
    },
    {
      "itemUid": "S2-GRN-04",
      "level": 4,
      "en": "Strict rules helped contain the new outbreak across our city.",
      "vi": "Quy định chặt chẽ giúp kiềm hãm dịch bệnh lây lan."
    },
    {
      "itemUid": "S2-GRN-05",
      "level": 5,
      "en": "Our sales team managed to outperform every rival this year.",
      "vi": "Đội kinh doanh của tôi đã vượt mặt mọi đối thủ."
    },
    {
      "itemUid": "S2-GRN-06",
      "level": 6,
      "en": "Social media trends change rapidly among young users these days.",
      "vi": "Xu hướng mạng xã hội thay đổi một cách chóng mặt."
    },
    {
      "itemUid": "S2-GRN-07",
      "level": 7,
      "en": "Before we book the party hall, please convince me about your budget.",
      "vi": "Trước khi đặt sảnh tiệc, bạn hãy thuyết phục tôi về ngân sách."
    },
    {
      "itemUid": "S2-GRN-08",
      "level": 8,
      "en": "Smart software helps HR teams filter out weak resumes in a few minutes.",
      "vi": "Phần mềm giúp bộ phận nhân sự lọc ra hồ sơ chưa đạt."
    },
    {
      "itemUid": "S2-GRN-09",
      "level": 9,
      "en": "Long career growth depends almost entirely on strong trust built over time.",
      "vi": "Sự nghiệp bền vững phụ thuộc hoàn toàn vào niềm tin lâu dài."
    },
    {
      "itemUid": "S2-GRN-10",
      "level": 10,
      "en": "During our office coffee break, someone brought sweet condensed milk to stir into iced espresso.",
      "vi": "Trong giờ nghỉ giải lao, một đồng nghiệp mang sữa đặc để pha cùng cà phê đá."
    },
    {
      "itemUid": "S2-GRN-11",
      "level": 11,
      "en": "When the argument grew loud near the lobby, a calm security guard stepped between them.",
      "vi": "Khi cuộc tranh cãi trở nên căng thẳng, nhân viên bảo vệ đã bước vào hòa giải."
    },
    {
      "itemUid": "S2-GRN-12",
      "level": 12,
      "en": "Good moderators steer teammates away from side issues so debates stay focused on real solutions.",
      "vi": "Người điều phối giúp nhóm tránh những vấn đề bên lề để tập trung vào giải pháp."
    },
    {
      "itemUid": "S2-GRN-13",
      "level": 13,
      "en": "Remote work grew rapidly during the pandemic.",
      "vi": "Làm việc từ xa phổ biến suốt đại dịch."
    },
    {
      "itemUid": "S2-GRN-14",
      "level": 14,
      "en": "Our standup meetings feel much shorter lately.",
      "vi": "Các buổi họp dạo gần đây ngắn hơn nhiều."
    },
    {
      "itemUid": "S2-GRN-15",
      "level": 15,
      "en": "Always identify the key buyer early on.",
      "vi": "Hãy xác định đúng khách hàng ngay từ đầu."
    },
    {
      "itemUid": "S2-GRN-16",
      "level": 16,
      "en": "Everyone laughed when the band played cheesy music at night.",
      "vi": "Mọi người đều bật cười khi ban nhạc chơi nhạc sến."
    },
    {
      "itemUid": "S2-GRN-17",
      "level": 17,
      "en": "Busy recruiters spend under ten seconds scanning each resume.",
      "vi": "Những nhà tuyển dụng bận rộn chỉ lướt qua hồ sơ."
    },
    {
      "itemUid": "S2-GRN-18",
      "level": 18,
      "en": "Virtually every mentor agrees networking opens hidden career doors.",
      "vi": "Gần như mọi cố vấn đều khuyên mở rộng kết nối."
    },
    {
      "itemUid": "S2-GRN-19",
      "level": 19,
      "en": "Rising grocery costs reduced local purchasing power during the winter quarter.",
      "vi": "Giá sinh hoạt tăng cao đã làm giảm sức mua của người dân."
    },
    {
      "itemUid": "S2-GRN-20",
      "level": 20,
      "en": "Bored shoppers like to roam around the mall on rainy weekends.",
      "vi": "Nhiều người thích đi lang thang trong trung tâm thương mại cuối tuần."
    },
    {
      "itemUid": "S2-GRN-21",
      "level": 21,
      "en": "Engineering and design teams review each sprint task separately before merging.",
      "vi": "Nhóm kỹ thuật kiểm tra từng công việc một cách riêng biệt."
    },
    {
      "itemUid": "S2-GRN-22",
      "level": 22,
      "en": "Support agents are trained to remain courteous even when angry callers raise their voices.",
      "vi": "Nhân viên chăm sóc khách hàng luôn giữ lịch sự ngay cả khi khách hàng nóng nảy."
    },
    {
      "itemUid": "S2-GRN-23",
      "level": 23,
      "en": "Highlighting three remarkable achievements on your summary sheet makes salary negotiations far more persuasive.",
      "vi": "Việc nêu bật những thành tựu đáng ghi nhận giúp bạn đàm phán lương thuận lợi hơn."
    },
    {
      "itemUid": "S2-GRN-24",
      "level": 24,
      "en": "Everyone waited calmly for the official decision on who would lead the finance unit.",
      "vi": "Cả phòng đang chờ đợi quyết định chính thức về người tiếp quản vị trí trưởng phòng."
    }
  ],
  "Set 3": [
    {
      "itemUid": "S3-GRN-01",
      "level": 1,
      "en": "This smart feature saves us much time.",
      "vi": "Tính năng mới này giúp tiết kiệm thời gian."
    },
    {
      "itemUid": "S3-GRN-02",
      "level": 2,
      "en": "Managers highly appreciate honest people at work.",
      "vi": "Sếp luôn đánh giá cao sự trung thực."
    },
    {
      "itemUid": "S3-GRN-03",
      "level": 3,
      "en": "Young startups often seek patient early investors.",
      "vi": "Công ty trẻ luôn tìm kiếm nhà đầu tư."
    },
    {
      "itemUid": "S3-GRN-04",
      "level": 4,
      "en": "Clear feedback after interviews helps you improve for the next round.",
      "vi": "Phản hồi rõ ràng sau phỏng vấn giúp bạn tiến bộ."
    },
    {
      "itemUid": "S3-GRN-05",
      "level": 5,
      "en": "Security guards kept order inside the large weekend shopping mall.",
      "vi": "Bảo vệ giữ trật tự tại trung tâm mua sắm lớn."
    },
    {
      "itemUid": "S3-GRN-06",
      "level": 6,
      "en": "Check each cost note until all project numbers add up.",
      "vi": "Kiểm tra từng khoản chi để mọi con số hợp lý."
    },
    {
      "itemUid": "S3-GRN-07",
      "level": 7,
      "en": "Support staff work hard to please upset customers after any late delivery.",
      "vi": "Nhân viên luôn cố gắng làm hài lòng khách hàng khi giao trễ."
    },
    {
      "itemUid": "S3-GRN-08",
      "level": 8,
      "en": "She hopes to lead a big team one day after gaining more experience.",
      "vi": "Cô ấy mong một ngày nào đó sẽ dẫn dắt một nhóm lớn."
    },
    {
      "itemUid": "S3-GRN-09",
      "level": 9,
      "en": "Passing a short phone interview helps you reach the final round faster.",
      "vi": "Vượt qua vòng phỏng vấn điện thoại sẽ đưa bạn vào vòng cuối."
    },
    {
      "itemUid": "S3-GRN-10",
      "level": 10,
      "en": "Their biodegradable coffee pod quickly became a game changer for busy cafes seeking sustainable brewing.",
      "vi": "Thiết kế phin lọc mới nhanh chóng trở thành thứ đột phá cho các quán cà phê."
    },
    {
      "itemUid": "S3-GRN-11",
      "level": 11,
      "en": "Balancing steady consistency and quiet persistence matters more than choosing between those two career strengths.",
      "vi": "Sự cân bằng giữa hai thứ đó giúp bạn tiến xa hơn trên con đường sự nghiệp."
    },
    {
      "itemUid": "S3-GRN-12",
      "level": 12,
      "en": "Keeping clear boundaries at work protects teammates whenever close friendships turn more serious over time.",
      "vi": "Giữ ranh giới rõ ràng ở chỗ làm giúp mọi người làm việc thoải mái hơn."
    },
    {
      "itemUid": "S3-GRN-13",
      "level": 13,
      "en": "Your creative pitch deck looks truly awesome.",
      "vi": "Bài thuyết trình hôm nay thật sự tuyệt vời."
    },
    {
      "itemUid": "S3-GRN-14",
      "level": 14,
      "en": "Companies need explicit rules on office dating.",
      "vi": "Công ty cần có quy định thật minh bạch."
    },
    {
      "itemUid": "S3-GRN-15",
      "level": 15,
      "en": "Our launch schedule is pretty much ready.",
      "vi": "Kế hoạch dự án đã gần như hoàn tất."
    },
    {
      "itemUid": "S3-GRN-16",
      "level": 16,
      "en": "Only supervisors hold the authority to approve full store refunds.",
      "vi": "Chỉ có quản lý mới có thẩm quyền duyệt hoàn tiền."
    },
    {
      "itemUid": "S3-GRN-17",
      "level": 17,
      "en": "Taking tougher projects helped me prove myself during annual reviews.",
      "vi": "Nhận dự án khó giúp tôi chứng tỏ được chính mình."
    },
    {
      "itemUid": "S3-GRN-18",
      "level": 18,
      "en": "There is no rush when building genuine friendships over lunch.",
      "vi": "Cứ từ từ, không vội khi xây dựng một tình bạn."
    },
    {
      "itemUid": "S3-GRN-19",
      "level": 19,
      "en": "Housing demand looked pretty bad right before interest rates eased last quarter.",
      "vi": "Tình hình thị trường khá là tệ trước khi lãi suất hạ nhiệt."
    },
    {
      "itemUid": "S3-GRN-20",
      "level": 20,
      "en": "Nobody arrives late on their first morning at a new office on purpose.",
      "vi": "Không ai lại cố tình đến trễ trong ngày đầu tiên đi làm."
    },
    {
      "itemUid": "S3-GRN-21",
      "level": 21,
      "en": "Clear communication helps dedicated colleagues get ahead without stepping over anyone else.",
      "vi": "Kỹ năng giao tiếp tốt sẽ giúp bạn đi đầu trong công việc."
    },
    {
      "itemUid": "S3-GRN-22",
      "level": 22,
      "en": "A steady project manager spots staffing gaps early instead of waiting until deadlines slip badly.",
      "vi": "Một nhà quản lý dự án giỏi luôn phát hiện sớm tình trạng thiếu nhân sự."
    },
    {
      "itemUid": "S3-GRN-23",
      "level": 23,
      "en": "Analysts warned that rushing to raise prices during flat demand could push buyers toward competitors.",
      "vi": "Chuyên gia cảnh báo việc tăng giá vội vàng khi sức mua yếu sẽ làm mất khách."
    },
    {
      "itemUid": "S3-GRN-24",
      "level": 24,
      "en": "Fast-loading mobile pages convert curious potential customers far better than cluttered desktop banners online.",
      "vi": "Trang đích tải nhanh giúp thu hút những khách hàng tiềm năng hiệu quả hơn nhiều."
    }
  ]
};

const RED_CATALOG_24Q: Record<TestSetId, RedCatalogItem24Q[]> = {
  "Set 1": [
    {
      "itemUid": "S1-RED-01",
      "level": 1,
      "hintCount": 1,
      "hints": [
        {
          "slot": 1,
          "category": "Chunks",
          "text": "Approach",
          "translation": "Tiếp cận"
        }
      ]
    },
    {
      "itemUid": "S1-RED-02",
      "level": 2,
      "hintCount": 1,
      "hints": [
        {
          "slot": 1,
          "category": "Chunks",
          "text": "Context",
          "translation": "Hoàn cảnh"
        }
      ]
    },
    {
      "itemUid": "S1-RED-03",
      "level": 3,
      "hintCount": 1,
      "hints": [
        {
          "slot": 1,
          "category": "Chunks",
          "text": "Business",
          "translation": "Doanh nghiệp"
        }
      ]
    },
    {
      "itemUid": "S1-RED-04",
      "level": 4,
      "hintCount": 2,
      "hints": [
        {
          "slot": 1,
          "category": "Chunks",
          "text": "Coworker",
          "translation": "Đồng nghiệp"
        },
        {
          "slot": 2,
          "category": "Word types",
          "detail": "Verb",
          "text": "connect",
          "translation": "kết nối"
        }
      ]
    },
    {
      "itemUid": "S1-RED-05",
      "level": 5,
      "hintCount": 2,
      "hints": [
        {
          "slot": 1,
          "category": "Chunks",
          "text": "Candidate",
          "translation": "Ứng viên"
        },
        {
          "slot": 2,
          "category": "Word types",
          "detail": "Verb",
          "text": "prepare",
          "translation": "chuẩn bị"
        }
      ]
    },
    {
      "itemUid": "S1-RED-06",
      "level": 6,
      "hintCount": 2,
      "hints": [
        {
          "slot": 1,
          "category": "Chunks",
          "text": "Subordinate",
          "translation": "Cấp dưới"
        },
        {
          "slot": 2,
          "category": "Word types",
          "detail": "Noun",
          "text": "boundary",
          "translation": "ranh giới"
        }
      ]
    },
    {
      "itemUid": "S1-RED-07",
      "level": 7,
      "hintCount": 3,
      "hints": [
        {
          "slot": 1,
          "category": "Chunks",
          "text": "Approve",
          "translation": "Phê duyệt"
        },
        {
          "slot": 2,
          "category": "Word types",
          "detail": "Verb",
          "text": "verify",
          "translation": "kiểm tra"
        },
        {
          "slot": 3,
          "category": "Logic word",
          "text": "therefore",
          "translation": "do đó"
        }
      ]
    },
    {
      "itemUid": "S1-RED-08",
      "level": 8,
      "hintCount": 3,
      "hints": [
        {
          "slot": 1,
          "category": "Chunks",
          "text": "Capability",
          "translation": "Năng lực"
        },
        {
          "slot": 2,
          "category": "Word types",
          "detail": "Adverb",
          "text": "steadily",
          "translation": "đều đặn"
        },
        {
          "slot": 3,
          "category": "Logic word",
          "text": "because",
          "translation": "bởi vì"
        }
      ]
    },
    {
      "itemUid": "S1-RED-09",
      "level": 9,
      "hintCount": 3,
      "hints": [
        {
          "slot": 1,
          "category": "Chunks",
          "text": "Consequence",
          "translation": "Hậu quả"
        },
        {
          "slot": 2,
          "category": "Word types",
          "detail": "Adjective",
          "text": "frustrated",
          "translation": "bức xúc"
        },
        {
          "slot": 3,
          "category": "Logic word",
          "text": "moreover",
          "translation": "hơn nữa"
        }
      ]
    },
    {
      "itemUid": "S1-RED-10",
      "level": 10,
      "hintCount": 4,
      "hints": [
        {
          "slot": 1,
          "category": "Chunks",
          "text": "Experience",
          "translation": "Trải nghiệm"
        },
        {
          "slot": 2,
          "category": "Word types",
          "detail": "Verb",
          "text": "rebuild",
          "translation": "tái tạo"
        },
        {
          "slot": 3,
          "category": "Logic word",
          "text": "although",
          "translation": "mặc dù"
        },
        {
          "slot": 4,
          "category": "Fancy word",
          "text": "breakthrough",
          "translation": "đột phá"
        }
      ]
    },
    {
      "itemUid": "S1-RED-11",
      "level": 11,
      "hintCount": 4,
      "hints": [
        {
          "slot": 1,
          "category": "Chunks",
          "text": "Campfire",
          "translation": "Lửa trại"
        },
        {
          "slot": 2,
          "category": "Word types",
          "detail": "Verb",
          "text": "celebrate",
          "translation": "ăn mừng"
        },
        {
          "slot": 3,
          "category": "Logic word",
          "text": "meanwhile",
          "translation": "đồng thời"
        },
        {
          "slot": 4,
          "category": "Fancy word",
          "text": "cherish",
          "translation": "trân trọng"
        }
      ]
    },
    {
      "itemUid": "S1-RED-12",
      "level": 12,
      "hintCount": 4,
      "hints": [
        {
          "slot": 1,
          "category": "Chunks",
          "text": "Exception",
          "translation": "Ngoại lệ"
        },
        {
          "slot": 2,
          "category": "Word types",
          "detail": "Adjective",
          "text": "reasonable",
          "translation": "hợp lý"
        },
        {
          "slot": 3,
          "category": "Logic word",
          "text": "however",
          "translation": "tuy nhiên"
        },
        {
          "slot": 4,
          "category": "Fancy word",
          "text": "outlook",
          "translation": "tầm nhìn"
        }
      ]
    },
    {
      "itemUid": "S1-RED-13",
      "level": 13,
      "hintCount": 1,
      "hints": [
        {
          "slot": 1,
          "category": "Chunks",
          "text": "Hoàn tiền",
          "translation": "Refund"
        }
      ]
    },
    {
      "itemUid": "S1-RED-14",
      "level": 14,
      "hintCount": 1,
      "hints": [
        {
          "slot": 1,
          "category": "Chunks",
          "text": "Lính mới",
          "translation": "Newbie"
        }
      ]
    },
    {
      "itemUid": "S1-RED-15",
      "level": 15,
      "hintCount": 1,
      "hints": [
        {
          "slot": 1,
          "category": "Chunks",
          "text": "Biên nhận",
          "translation": "Receipt"
        }
      ]
    },
    {
      "itemUid": "S1-RED-16",
      "level": 16,
      "hintCount": 2,
      "hints": [
        {
          "slot": 1,
          "category": "Chunks",
          "text": "Năng nổ",
          "translation": "Energetic"
        },
        {
          "slot": 2,
          "category": "Word types",
          "detail": "Verb",
          "text": "tôn trọng",
          "translation": "respect"
        }
      ]
    },
    {
      "itemUid": "S1-RED-17",
      "level": 17,
      "hintCount": 2,
      "hints": [
        {
          "slot": 1,
          "category": "Chunks",
          "text": "Thực hiện",
          "translation": "Conduct"
        },
        {
          "slot": 2,
          "category": "Word types",
          "detail": "Noun",
          "text": "kỷ luật",
          "translation": "discipline"
        }
      ]
    },
    {
      "itemUid": "S1-RED-18",
      "level": 18,
      "hintCount": 2,
      "hints": [
        {
          "slot": 1,
          "category": "Chunks",
          "text": "Hộp thư",
          "translation": "Mailbox"
        },
        {
          "slot": 2,
          "category": "Word types",
          "detail": "Noun",
          "text": "hạn chót",
          "translation": "deadline"
        }
      ]
    },
    {
      "itemUid": "S1-RED-19",
      "level": 19,
      "hintCount": 3,
      "hints": [
        {
          "slot": 1,
          "category": "Chunks",
          "text": "Mua",
          "translation": "Purchase"
        },
        {
          "slot": 2,
          "category": "Word types",
          "detail": "Noun",
          "text": "thói quen",
          "translation": "habit"
        },
        {
          "slot": 3,
          "category": "Logic word",
          "text": "bởi vì",
          "translation": "because"
        }
      ]
    },
    {
      "itemUid": "S1-RED-20",
      "level": 20,
      "hintCount": 3,
      "hints": [
        {
          "slot": 1,
          "category": "Chunks",
          "text": "Giám sát",
          "translation": "Supervise"
        },
        {
          "slot": 2,
          "category": "Word types",
          "detail": "Adverb",
          "text": "chăm chú",
          "translation": "attentively"
        },
        {
          "slot": 3,
          "category": "Logic word",
          "text": "tuy nhiên",
          "translation": "however"
        }
      ]
    },
    {
      "itemUid": "S1-RED-21",
      "level": 21,
      "hintCount": 3,
      "hints": [
        {
          "slot": 1,
          "category": "Chunks",
          "text": "Vòng eo",
          "translation": "Waistline"
        },
        {
          "slot": 2,
          "category": "Word types",
          "detail": "Adjective",
          "text": "khỏe mạnh",
          "translation": "healthy"
        },
        {
          "slot": 3,
          "category": "Logic word",
          "text": "ngoài ra",
          "translation": "besides"
        }
      ]
    },
    {
      "itemUid": "S1-RED-22",
      "level": 22,
      "hintCount": 4,
      "hints": [
        {
          "slot": 1,
          "category": "Chunks",
          "text": "Doanh số",
          "translation": "Sales"
        },
        {
          "slot": 2,
          "category": "Word types",
          "detail": "Verb",
          "text": "đánh giá",
          "translation": "evaluate"
        },
        {
          "slot": 3,
          "category": "Logic word",
          "text": "sau cùng",
          "translation": "finally"
        },
        {
          "slot": 4,
          "category": "Fancy word",
          "text": "bứt phá",
          "translation": "breakthrough"
        }
      ]
    },
    {
      "itemUid": "S1-RED-23",
      "level": 23,
      "hintCount": 4,
      "hints": [
        {
          "slot": 1,
          "category": "Chunks",
          "text": "Ưu tiên",
          "translation": "Prioritize"
        },
        {
          "slot": 2,
          "category": "Word types",
          "detail": "Adverb",
          "text": "khôn ngoan",
          "translation": "wisely"
        },
        {
          "slot": 3,
          "category": "Logic word",
          "text": "mặc dù",
          "translation": "although"
        },
        {
          "slot": 4,
          "category": "Fancy word",
          "text": "tinh tế",
          "translation": "refined"
        }
      ]
    },
    {
      "itemUid": "S1-RED-24",
      "level": 24,
      "hintCount": 4,
      "hints": [
        {
          "slot": 1,
          "category": "Chunks",
          "text": "Giao dịch",
          "translation": "Transaction"
        },
        {
          "slot": 2,
          "category": "Word types",
          "detail": "Adjective",
          "text": "hiệu quả",
          "translation": "effective"
        },
        {
          "slot": 3,
          "category": "Logic word",
          "text": "hơn nữa",
          "translation": "moreover"
        },
        {
          "slot": 4,
          "category": "Fancy word",
          "text": "then chốt",
          "translation": "pivotal"
        }
      ]
    }
  ],
  "Set 2": [
    {
      "itemUid": "S2-RED-01",
      "level": 1,
      "hintCount": 1,
      "hints": [
        {
          "slot": 1,
          "category": "Chunks",
          "text": "Transfer",
          "translation": "Chuyển khoản"
        }
      ]
    },
    {
      "itemUid": "S2-RED-02",
      "level": 2,
      "hintCount": 1,
      "hints": [
        {
          "slot": 1,
          "category": "Chunks",
          "text": "Partner",
          "translation": "Bạn đời"
        }
      ]
    },
    {
      "itemUid": "S2-RED-03",
      "level": 3,
      "hintCount": 1,
      "hints": [
        {
          "slot": 1,
          "category": "Chunks",
          "text": "Donate",
          "translation": "Viện trợ"
        }
      ]
    },
    {
      "itemUid": "S2-RED-04",
      "level": 4,
      "hintCount": 2,
      "hints": [
        {
          "slot": 1,
          "category": "Chunks",
          "text": "Bother",
          "translation": "Làm phiền"
        },
        {
          "slot": 2,
          "category": "Word types",
          "detail": "Verb",
          "text": "remind",
          "translation": "nhắc nhở"
        }
      ]
    },
    {
      "itemUid": "S2-RED-05",
      "level": 5,
      "hintCount": 2,
      "hints": [
        {
          "slot": 1,
          "category": "Chunks",
          "text": "Oversleep",
          "translation": "Ngủ quên"
        },
        {
          "slot": 2,
          "category": "Word types",
          "detail": "Adverb",
          "text": "politely",
          "translation": "lịch sự"
        }
      ]
    },
    {
      "itemUid": "S2-RED-06",
      "level": 6,
      "hintCount": 2,
      "hints": [
        {
          "slot": 1,
          "category": "Chunks",
          "text": "Corporation",
          "translation": "Tập đoàn"
        },
        {
          "slot": 2,
          "category": "Word types",
          "detail": "Noun",
          "text": "schedule",
          "translation": "lịch trình"
        }
      ]
    },
    {
      "itemUid": "S2-RED-07",
      "level": 7,
      "hintCount": 3,
      "hints": [
        {
          "slot": 1,
          "category": "Chunks",
          "text": "Avoid",
          "translation": "Trốn tránh"
        },
        {
          "slot": 2,
          "category": "Word types",
          "detail": "Verb",
          "text": "notify",
          "translation": "thông báo"
        },
        {
          "slot": 3,
          "category": "Logic word",
          "text": "therefore",
          "translation": "do đó"
        }
      ]
    },
    {
      "itemUid": "S2-RED-08",
      "level": 8,
      "hintCount": 3,
      "hints": [
        {
          "slot": 1,
          "category": "Chunks",
          "text": "Interest",
          "translation": "Lợi ích"
        },
        {
          "slot": 2,
          "category": "Word types",
          "detail": "Adverb",
          "text": "actively",
          "translation": "tích cực"
        },
        {
          "slot": 3,
          "category": "Logic word",
          "text": "because",
          "translation": "bởi vì"
        }
      ]
    },
    {
      "itemUid": "S2-RED-09",
      "level": 9,
      "hintCount": 3,
      "hints": [
        {
          "slot": 1,
          "category": "Chunks",
          "text": "Tough",
          "translation": "Cứng rắn"
        },
        {
          "slot": 2,
          "category": "Word types",
          "detail": "Adjective",
          "text": "reliable",
          "translation": "tin cậy"
        },
        {
          "slot": 3,
          "category": "Logic word",
          "text": "if",
          "translation": "nếu"
        }
      ]
    },
    {
      "itemUid": "S2-RED-10",
      "level": 10,
      "hintCount": 4,
      "hints": [
        {
          "slot": 1,
          "category": "Chunks",
          "text": "Objective",
          "translation": "Khách quan"
        },
        {
          "slot": 2,
          "category": "Word types",
          "detail": "Verb",
          "text": "reflect",
          "translation": "suy ngẫm"
        },
        {
          "slot": 3,
          "category": "Logic word",
          "text": "hence",
          "translation": "do đó"
        },
        {
          "slot": 4,
          "category": "Fancy word",
          "text": "foresight",
          "translation": "nhìn xa"
        }
      ]
    },
    {
      "itemUid": "S2-RED-11",
      "level": 11,
      "hintCount": 4,
      "hints": [
        {
          "slot": 1,
          "category": "Chunks",
          "text": "Aspect",
          "translation": "Khía cạnh"
        },
        {
          "slot": 2,
          "category": "Word types",
          "detail": "Adjective",
          "text": "steadfast",
          "translation": "kiên trì"
        },
        {
          "slot": 3,
          "category": "Logic word",
          "text": "so",
          "translation": "nên"
        },
        {
          "slot": 4,
          "category": "Fancy word",
          "text": "devotion",
          "translation": "tận tâm"
        }
      ]
    },
    {
      "itemUid": "S2-RED-12",
      "level": 12,
      "hintCount": 4,
      "hints": [
        {
          "slot": 1,
          "category": "Chunks",
          "text": "Threaten",
          "translation": "Đe dọa"
        },
        {
          "slot": 2,
          "category": "Word types",
          "detail": "Adjective",
          "text": "brave",
          "translation": "dũng cảm"
        },
        {
          "slot": 3,
          "category": "Logic word",
          "text": "yet",
          "translation": "nhưng"
        },
        {
          "slot": 4,
          "category": "Fancy word",
          "text": "glimmer",
          "translation": "tia sáng"
        }
      ]
    },
    {
      "itemUid": "S2-RED-13",
      "level": 13,
      "hintCount": 1,
      "hints": [
        {
          "slot": 1,
          "category": "Chunks",
          "text": "Ngây thơ",
          "translation": "Naive"
        }
      ]
    },
    {
      "itemUid": "S2-RED-14",
      "level": 14,
      "hintCount": 1,
      "hints": [
        {
          "slot": 1,
          "category": "Chunks",
          "text": "Nạn nhân",
          "translation": "Victim"
        }
      ]
    },
    {
      "itemUid": "S2-RED-15",
      "level": 15,
      "hintCount": 1,
      "hints": [
        {
          "slot": 1,
          "category": "Chunks",
          "text": "Bỏ sót",
          "translation": "Overlook"
        }
      ]
    },
    {
      "itemUid": "S2-RED-16",
      "level": 16,
      "hintCount": 2,
      "hints": [
        {
          "slot": 1,
          "category": "Chunks",
          "text": "Bắt mắt",
          "translation": "Eye-catching"
        },
        {
          "slot": 2,
          "category": "Word types",
          "detail": "Adjective",
          "text": "ấm cúng",
          "translation": "warm"
        }
      ]
    },
    {
      "itemUid": "S2-RED-17",
      "level": 17,
      "hintCount": 2,
      "hints": [
        {
          "slot": 1,
          "category": "Chunks",
          "text": "Tối thiểu",
          "translation": "Minimum"
        },
        {
          "slot": 2,
          "category": "Word types",
          "detail": "Adverb",
          "text": "chính xác",
          "translation": "precisely"
        }
      ]
    },
    {
      "itemUid": "S2-RED-18",
      "level": 18,
      "hintCount": 2,
      "hints": [
        {
          "slot": 1,
          "category": "Chunks",
          "text": "Nghi ngờ",
          "translation": "Suspect"
        },
        {
          "slot": 2,
          "category": "Word types",
          "detail": "Noun",
          "text": "ngân sách",
          "translation": "budget"
        }
      ]
    },
    {
      "itemUid": "S2-RED-19",
      "level": 19,
      "hintCount": 3,
      "hints": [
        {
          "slot": 1,
          "category": "Chunks",
          "text": "Dao động",
          "translation": "Fluctuate"
        },
        {
          "slot": 2,
          "category": "Word types",
          "detail": "Noun",
          "text": "thị trường",
          "translation": "market"
        },
        {
          "slot": 3,
          "category": "Logic word",
          "text": "nên",
          "translation": "so"
        }
      ]
    },
    {
      "itemUid": "S2-RED-20",
      "level": 20,
      "hintCount": 3,
      "hints": [
        {
          "slot": 1,
          "category": "Chunks",
          "text": "Chỉ ra",
          "translation": "Indicate"
        },
        {
          "slot": 2,
          "category": "Word types",
          "detail": "Adverb",
          "text": "trôi chảy",
          "translation": "smoothly"
        },
        {
          "slot": 3,
          "category": "Logic word",
          "text": "vì",
          "translation": "because"
        }
      ]
    },
    {
      "itemUid": "S2-RED-21",
      "level": 21,
      "hintCount": 3,
      "hints": [
        {
          "slot": 1,
          "category": "Chunks",
          "text": "Đáng sợ",
          "translation": "Intimidating"
        },
        {
          "slot": 2,
          "category": "Word types",
          "detail": "Adjective",
          "text": "bình tĩnh",
          "translation": "calm"
        },
        {
          "slot": 3,
          "category": "Logic word",
          "text": "nhưng",
          "translation": "but"
        }
      ]
    },
    {
      "itemUid": "S2-RED-22",
      "level": 22,
      "hintCount": 4,
      "hints": [
        {
          "slot": 1,
          "category": "Chunks",
          "text": "Miêu tả",
          "translation": "Illustrate"
        },
        {
          "slot": 2,
          "category": "Word types",
          "detail": "Verb",
          "text": "khám phá",
          "translation": "explore"
        },
        {
          "slot": 3,
          "category": "Logic word",
          "text": "vì vậy",
          "translation": "therefore"
        },
        {
          "slot": 4,
          "category": "Fancy word",
          "text": "rực rỡ",
          "translation": "radiant"
        }
      ]
    },
    {
      "itemUid": "S2-RED-23",
      "level": 23,
      "hintCount": 4,
      "hints": [
        {
          "slot": 1,
          "category": "Chunks",
          "text": "Tương đối",
          "translation": "Relative"
        },
        {
          "slot": 2,
          "category": "Word types",
          "detail": "Adverb",
          "text": "rõ nét",
          "translation": "clearly"
        },
        {
          "slot": 3,
          "category": "Logic word",
          "text": "ngược lại",
          "translation": "however"
        },
        {
          "slot": 4,
          "category": "Fancy word",
          "text": "vượt trội",
          "translation": "outstanding"
        }
      ]
    },
    {
      "itemUid": "S2-RED-24",
      "level": 24,
      "hintCount": 4,
      "hints": [
        {
          "slot": 1,
          "category": "Chunks",
          "text": "Thao túng",
          "translation": "Manipulate"
        },
        {
          "slot": 2,
          "category": "Word types",
          "detail": "Adjective",
          "text": "sáng tạo",
          "translation": "creative"
        },
        {
          "slot": 3,
          "category": "Logic word",
          "text": "ngoài ra",
          "translation": "besides"
        },
        {
          "slot": 4,
          "category": "Fancy word",
          "text": "linh hoạt",
          "translation": "agile"
        }
      ]
    }
  ],
  "Set 3": [
    {
      "itemUid": "S3-RED-01",
      "level": 1,
      "hintCount": 1,
      "hints": [
        {
          "slot": 1,
          "category": "Chunks",
          "text": "Exist",
          "translation": "Tồn tại"
        }
      ]
    },
    {
      "itemUid": "S3-RED-02",
      "level": 2,
      "hintCount": 1,
      "hints": [
        {
          "slot": 1,
          "category": "Chunks",
          "text": "Destroy",
          "translation": "Hủy hoại"
        }
      ]
    },
    {
      "itemUid": "S3-RED-03",
      "level": 3,
      "hintCount": 1,
      "hints": [
        {
          "slot": 1,
          "category": "Chunks",
          "text": "Demote",
          "translation": "Giáng chức"
        }
      ]
    },
    {
      "itemUid": "S3-RED-04",
      "level": 4,
      "hintCount": 2,
      "hints": [
        {
          "slot": 1,
          "category": "Chunks",
          "text": "Decoy",
          "translation": "Chim mồi"
        },
        {
          "slot": 2,
          "category": "Word types",
          "detail": "Verb",
          "text": "interview",
          "translation": "phỏng vấn"
        }
      ]
    },
    {
      "itemUid": "S3-RED-05",
      "level": 5,
      "hintCount": 2,
      "hints": [
        {
          "slot": 1,
          "category": "Chunks",
          "text": "Roughly",
          "translation": "Vào khoảng"
        },
        {
          "slot": 2,
          "category": "Word types",
          "detail": "Adverb",
          "text": "strictly",
          "translation": "nghiêm ngặt"
        }
      ]
    },
    {
      "itemUid": "S3-RED-06",
      "level": 6,
      "hintCount": 2,
      "hints": [
        {
          "slot": 1,
          "category": "Chunks",
          "text": "Tasteless",
          "translation": "Vô vị"
        },
        {
          "slot": 2,
          "category": "Word types",
          "detail": "Noun",
          "text": "itinerary",
          "translation": "lịch trình"
        }
      ]
    },
    {
      "itemUid": "S3-RED-07",
      "level": 7,
      "hintCount": 3,
      "hints": [
        {
          "slot": 1,
          "category": "Chunks",
          "text": "Typically",
          "translation": "Thông thường"
        },
        {
          "slot": 2,
          "category": "Word types",
          "detail": "Verb",
          "text": "compare",
          "translation": "so sánh"
        },
        {
          "slot": 3,
          "category": "Logic word",
          "text": "therefore",
          "translation": "do đó"
        }
      ]
    },
    {
      "itemUid": "S3-RED-08",
      "level": 8,
      "hintCount": 3,
      "hints": [
        {
          "slot": 1,
          "category": "Chunks",
          "text": "Misconstrue",
          "translation": "Hiểu sai"
        },
        {
          "slot": 2,
          "category": "Word types",
          "detail": "Adverb",
          "text": "widely",
          "translation": "rộng rãi"
        },
        {
          "slot": 3,
          "category": "Logic word",
          "text": "moreover",
          "translation": "hơn nữa"
        }
      ]
    },
    {
      "itemUid": "S3-RED-09",
      "level": 9,
      "hintCount": 3,
      "hints": [
        {
          "slot": 1,
          "category": "Chunks",
          "text": "Mumble",
          "translation": "Lầm bầm"
        },
        {
          "slot": 2,
          "category": "Word types",
          "detail": "Adjective",
          "text": "practical",
          "translation": "thực tế"
        },
        {
          "slot": 3,
          "category": "Logic word",
          "text": "although",
          "translation": "mặc dù"
        }
      ]
    },
    {
      "itemUid": "S3-RED-10",
      "level": 10,
      "hintCount": 4,
      "hints": [
        {
          "slot": 1,
          "category": "Chunks",
          "text": "Frustrating",
          "translation": "Nản"
        },
        {
          "slot": 2,
          "category": "Word types",
          "detail": "Verb",
          "text": "simplify",
          "translation": "tối giản"
        },
        {
          "slot": 3,
          "category": "Logic word",
          "text": "finally",
          "translation": "sau cùng"
        },
        {
          "slot": 4,
          "category": "Fancy word",
          "text": "catalyst",
          "translation": "xúc tác"
        }
      ]
    },
    {
      "itemUid": "S3-RED-11",
      "level": 11,
      "hintCount": 4,
      "hints": [
        {
          "slot": 1,
          "category": "Chunks",
          "text": "Stop",
          "translation": "Can ngăn"
        },
        {
          "slot": 2,
          "category": "Word types",
          "detail": "Adverb",
          "text": "eagerly",
          "translation": "hào hứng"
        },
        {
          "slot": 3,
          "category": "Logic word",
          "text": "unless",
          "translation": "trừ khi"
        },
        {
          "slot": 4,
          "category": "Fancy word",
          "text": "prodigy",
          "translation": "tài năng"
        }
      ]
    },
    {
      "itemUid": "S3-RED-12",
      "level": 12,
      "hintCount": 4,
      "hints": [
        {
          "slot": 1,
          "category": "Chunks",
          "text": "Flow",
          "translation": "Chảy"
        },
        {
          "slot": 2,
          "category": "Word types",
          "detail": "Adjective",
          "text": "organic",
          "translation": "tự nhiên"
        },
        {
          "slot": 3,
          "category": "Logic word",
          "text": "instead",
          "translation": "thay vì"
        },
        {
          "slot": 4,
          "category": "Fancy word",
          "text": "ripple",
          "translation": "lan tỏa"
        }
      ]
    },
    {
      "itemUid": "S3-RED-13",
      "level": 13,
      "hintCount": 1,
      "hints": [
        {
          "slot": 1,
          "category": "Chunks",
          "text": "Hạn chót",
          "translation": "Deadline"
        }
      ]
    },
    {
      "itemUid": "S3-RED-14",
      "level": 14,
      "hintCount": 1,
      "hints": [
        {
          "slot": 1,
          "category": "Chunks",
          "text": "Cảnh báo",
          "translation": "Warning"
        }
      ]
    },
    {
      "itemUid": "S3-RED-15",
      "level": 15,
      "hintCount": 1,
      "hints": [
        {
          "slot": 1,
          "category": "Chunks",
          "text": "Thất bại",
          "translation": "Failure"
        }
      ]
    },
    {
      "itemUid": "S3-RED-16",
      "level": 16,
      "hintCount": 2,
      "hints": [
        {
          "slot": 1,
          "category": "Chunks",
          "text": "Hoạt động",
          "translation": "Activity"
        },
        {
          "slot": 2,
          "category": "Word types",
          "detail": "Adjective",
          "text": "năng động",
          "translation": "active"
        }
      ]
    },
    {
      "itemUid": "S3-RED-17",
      "level": 17,
      "hintCount": 2,
      "hints": [
        {
          "slot": 1,
          "category": "Chunks",
          "text": "Cẩn trọng",
          "translation": "Careful"
        },
        {
          "slot": 2,
          "category": "Word types",
          "detail": "Adverb",
          "text": "chậm rãi",
          "translation": "slowly"
        }
      ]
    },
    {
      "itemUid": "S3-RED-18",
      "level": 18,
      "hintCount": 2,
      "hints": [
        {
          "slot": 1,
          "category": "Chunks",
          "text": "Dấu hiệu",
          "translation": "Signal"
        },
        {
          "slot": 2,
          "category": "Word types",
          "detail": "Noun",
          "text": "trực giác",
          "translation": "intuition"
        }
      ]
    },
    {
      "itemUid": "S3-RED-19",
      "level": 19,
      "hintCount": 3,
      "hints": [
        {
          "slot": 1,
          "category": "Chunks",
          "text": "Từ bỏ",
          "translation": "Abandon"
        },
        {
          "slot": 2,
          "category": "Word types",
          "detail": "Noun",
          "text": "kế hoạch",
          "translation": "plan"
        },
        {
          "slot": 3,
          "category": "Logic word",
          "text": "bởi vì",
          "translation": "because"
        }
      ]
    },
    {
      "itemUid": "S3-RED-20",
      "level": 20,
      "hintCount": 3,
      "hints": [
        {
          "slot": 1,
          "category": "Chunks",
          "text": "Khách hàng",
          "translation": "Customer"
        },
        {
          "slot": 2,
          "category": "Word types",
          "detail": "Adverb",
          "text": "nhẹ nhàng",
          "translation": "gently"
        },
        {
          "slot": 3,
          "category": "Logic word",
          "text": "mặc dù",
          "translation": "although"
        }
      ]
    },
    {
      "itemUid": "S3-RED-21",
      "level": 21,
      "hintCount": 3,
      "hints": [
        {
          "slot": 1,
          "category": "Chunks",
          "text": "Khó tính",
          "translation": "Demanding"
        },
        {
          "slot": 2,
          "category": "Word types",
          "detail": "Adjective",
          "text": "nghiêm khắc",
          "translation": "strict"
        },
        {
          "slot": 3,
          "category": "Logic word",
          "text": "hơn nữa",
          "translation": "moreover"
        }
      ]
    },
    {
      "itemUid": "S3-RED-22",
      "level": 22,
      "hintCount": 4,
      "hints": [
        {
          "slot": 1,
          "category": "Chunks",
          "text": "Ý tưởng",
          "translation": "Idea"
        },
        {
          "slot": 2,
          "category": "Word types",
          "detail": "Verb",
          "text": "trình bày",
          "translation": "present"
        },
        {
          "slot": 3,
          "category": "Logic word",
          "text": "vì vậy",
          "translation": "therefore"
        },
        {
          "slot": 4,
          "category": "Fancy word",
          "text": "sắc bén",
          "translation": "sharp"
        }
      ]
    },
    {
      "itemUid": "S3-RED-23",
      "level": 23,
      "hintCount": 4,
      "hints": [
        {
          "slot": 1,
          "category": "Chunks",
          "text": "Hối tiếc",
          "translation": "Regret"
        },
        {
          "slot": 2,
          "category": "Word types",
          "detail": "Adverb",
          "text": "sâu sắc",
          "translation": "deeply"
        },
        {
          "slot": 3,
          "category": "Logic word",
          "text": "do vậy",
          "translation": "hence"
        },
        {
          "slot": 4,
          "category": "Fancy word",
          "text": "bền bỉ",
          "translation": "resilient"
        }
      ]
    },
    {
      "itemUid": "S3-RED-24",
      "level": 24,
      "hintCount": 4,
      "hints": [
        {
          "slot": 1,
          "category": "Chunks",
          "text": "Trở ngại",
          "translation": "Obstacle"
        },
        {
          "slot": 2,
          "category": "Word types",
          "detail": "Adjective",
          "text": "bế tắc",
          "translation": "stuck"
        },
        {
          "slot": 3,
          "category": "Logic word",
          "text": "tuy nhiên",
          "translation": "however"
        },
        {
          "slot": 4,
          "category": "Fancy word",
          "text": "tỏa sáng",
          "translation": "shine"
        }
      ]
    }
  ]
};

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

const POS_PREFIX_REGEX =
  /^(?:noun|verb|adjective|adverb|danh từ|động từ|tính từ|trạng từ)\s*:\s*/i;

export function stripPosPrefix(text: string): string {
  return text.replace(POS_PREFIX_REGEX, '').trim();
}

export function buildRedHintsSsml(
  hints: RedHintItem[],
  pauseSec = 1.0
): string {
  const cleanTexts = hints
    .map((hint) => stripPosPrefix(hint.text))
    .filter((t) => t.length > 0);
  if (cleanTexts.length === 0) {
    return '<speak></speak>';
  }
  if (cleanTexts.length === 1 || pauseSec <= 0) {
    return `<speak>${escapeXml(cleanTexts.join(' '))}</speak>`;
  }
  const pauseMs = Math.max(0, Math.round(pauseSec * 1000));
  const pauseTag = `<break time="${pauseMs}ms"/>`;
  return `<speak>${cleanTexts.map(escapeXml).join(pauseTag)}</speak>`;
}

function buildGreenPreviewItem(
  setId: TestSetId,
  level: number
): TestItem {
  const spec = getTestLevelSpec(level);
  const pkgId = buildPreviewPackageId('green_test', setId);
  const entry = GREEN_CATALOG_24Q[setId][spec.level - 1];

  return {
    id: `preview-item-${entry.itemUid.toLowerCase()}`,
    packageId: pkgId,
    setId,
    moduleKey: 'green_test',
    itemUid: entry.itemUid,
    mode: spec.mode,
    level: spec.level,
    orderInLevel: 1,
    cvrOhm: spec.cvrOhm,
    cciA: spec.cciA,
    promptLanguage: spec.language,
    promptTextForTts: spec.language === 'en' ? entry.en : entry.vi,
    sentenceEn: entry.en,
    sentenceVi: entry.vi,
    pauseBetweenHintsSec: 0,
    audioUrl: undefined,
  };
}

export function getPreviewTestItems(
  moduleKey: TestModuleKey,
  setId: TestSetId,
  level: number
): TestItem[] {
  const spec = getTestLevelSpec(level);

  if (moduleKey === 'green_test') {
    return [buildGreenPreviewItem(setId, spec.level)];
  }

  if (moduleKey === 'blue_test') {
    const pkgId = buildPreviewPackageId('blue_test', setId);
    const greenItem = buildGreenPreviewItem(setId, spec.level);
    const s = SET_INDEX[setId];
    const lvl = String(spec.level).padStart(2, '0');
    const itemUid = `S${s}-${MODULE_SHORT_CODES.blue_test}-${lvl}`;
    return [
      {
        ...greenItem,
        id: `preview-item-${itemUid.toLowerCase()}`,
        packageId: pkgId,
        moduleKey: 'blue_test',
        itemUid,
        sourceGreenItemUid: greenItem.itemUid,
      },
    ];
  }

  // red_test: 1 item per level (24Q/set), exact hintCount (1..4), clean Hint 2 spoken text + separate POS detail + placement
  const pkgId = buildPreviewPackageId('red_test', setId);
  const entry = RED_CATALOG_24Q[setId][spec.level - 1];
  const hintCount = entry.hintCount;
  const pauseBetweenHintsSec = hintCount >= 2 ? 1.0 : 0.0;
  const placements = getRedHintPlacements(spec.level, hintCount, setId);
  const hints: RedHintItem[] = entry.hints.map((h, idx) => ({
    ...h,
    text: h.slot === 2 ? stripPosPrefix(h.text) : h.text,
    placement: h.placement ?? placements[idx],
  }));
  const promptTextForTts = hints
    .map((h) => h.text)
    .join(pauseBetweenHintsSec > 0 ? ' [PAUSE 1.0s] ' : ' ');

  return [
    {
      id: `preview-item-${entry.itemUid.toLowerCase()}`,
      packageId: pkgId,
      setId,
      moduleKey: 'red_test',
      itemUid: entry.itemUid,
      mode: spec.mode,
      level: spec.level,
      orderInLevel: 1,
      cvrOhm: spec.cvrOhm,
      cciA: spec.cciA,
      promptLanguage: spec.language,
      promptTextForTts,
      hintCount,
      hints,
      pauseBetweenHintsSec,
      audioUrl: undefined,
    },
  ];
}
