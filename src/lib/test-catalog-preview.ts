import {
  RedHintItem,
  TestItem,
  TestLevelSpec,
  TestModuleKey,
  TestPackage,
  TestSetId,
  UserAccount,
} from '../types/scoring';

export const BLUE_SPEED_PRESETS = [1.0, 1.25, 1.5, 2.0, 2.5, 3.0] as const;
export const BLUE_SPEED_DEFAULT = 1.5;
export const BLUE_SPEED_MAX = 3.0;
export const AUDIO_RATE_MIN = 0.5;

export function clampAudioRate(rate: number): number {
  if (!Number.isFinite(rate)) {
    return BLUE_SPEED_DEFAULT;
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

interface BilingualPair {
  en: string;
  vi: string;
}

const GREEN_PREVIEW_BANK: Record<
  TestSetId,
  Record<1 | 3 | 5 | 7, BilingualPair[]>
> = {
  'Set 1': {
    1: [
      {
        en: 'Please arrive early before our morning meeting starts.',
        vi: 'Vui lòng đến sớm trước khi cuộc họp sáng bắt đầu.',
      },
      {
        en: 'I always check my schedule over black coffee.',
        vi: 'Tôi luôn kiểm tra lịch làm việc cùng tách cà phê đen.',
      },
      {
        en: 'She shared helpful notes with the new teammate.',
        vi: 'Cô ấy đã chia sẻ ghi chú hữu ích cho đồng đội mới.',
      },
      {
        en: 'Let us review the main goals before noon.',
        vi: 'Chúng ta hãy xem lại các mục tiêu chính trước buổi trưa.',
      },
    ],
    3: [
      {
        en: 'Our project team finished the first draft ahead of Friday.',
        vi: 'Nhóm dự án của chúng tôi đã hoàn thành bản nháp đầu trước thứ Sáu.',
      },
      {
        en: 'Please keep your microphone muted while another colleague presents.',
        vi: 'Vui lòng tắt micro của bạn trong khi đồng nghiệp khác đang trình bày.',
      },
      {
        en: 'We booked a quiet corner room for client feedback today.',
        vi: 'Hôm nay chúng tôi đặt phòng góc yên tĩnh để lắng nghe phản hồi khách hàng.',
      },
      {
        en: 'Clear instructions help every newcomer settle into daily routines.',
        vi: 'Hướng dẫn rõ ràng giúp mọi người mới nhanh chóng quen với nhịp làm việc.',
      },
    ],
    5: [
      {
        en: 'Although the deadline moved closer, everyone stayed calm and organized tasks.',
        vi: 'Mặc dù hạn chót đến gần hơn, mọi người vẫn bình tĩnh và sắp xếp công việc.',
      },
      {
        en: 'After reviewing customer survey results, we simplified the onboarding checklist.',
        vi: 'Sau khi xem kết quả khảo sát khách hàng, chúng tôi đã đơn giản hóa danh sách hướng dẫn.',
      },
      {
        en: 'Because the traffic looked heavy downtown, they joined the call remotely.',
        vi: 'Vì giao thông khu trung tâm đông đúc, họ đã tham gia cuộc họp từ xa.',
      },
      {
        en: 'Whenever new updates launch, support agents prepare clear answers beforehand.',
        vi: 'Mỗi khi có bản cập nhật mới, nhân viên hỗ trợ chuẩn bị sẵn câu trả lời rõ ràng.',
      },
    ],
    7: [
      {
        en: 'If we align weekly priorities early on Monday, cross-functional teams avoid unnecessary rework later.',
        vi: 'Nếu chúng ta thống nhất ưu tiên tuần từ sáng thứ Hai, các nhóm liên phòng ban sẽ tránh làm lại.',
      },
      {
        en: 'Even though unexpected bugs delayed testing, the engineers documented every fix clearly before release.',
        vi: 'Dù lỗi bất ngờ làm chậm khâu kiểm thử, các kỹ sư vẫn ghi chú rõ từng bản sửa trước khi phát hành.',
      },
      {
        en: 'Sharing constructive feedback in small groups builds lasting trust without slowing daily execution.',
        vi: 'Chia sẻ góp ý mang tính xây dựng trong nhóm nhỏ tạo niềm tin bền vững mà không làm chậm tiến độ.',
      },
      {
        en: 'Before signing any annual vendor contract, finance managers carefully compare service levels and hidden fees.',
        vi: 'Trước khi ký hợp đồng nhà cung cấp hàng năm, quản lý tài chính đối chiếu kỹ cam kết và phí ẩn.',
      },
    ],
  },
  'Set 2': {
    1: [
      {
        en: 'My flight leaves on time despite light rain.',
        vi: 'Chuyến bay của tôi khởi hành đúng giờ dù có mưa nhẹ.',
      },
      {
        en: 'We found a cozy bakery near the station.',
        vi: 'Chúng tôi tìm thấy một tiệm bánh ấm cúng gần nhà ga.',
      },
      {
        en: 'Pack comfortable shoes for the weekend walking tour.',
        vi: 'Hãy mang theo giày thoải mái cho chuyến đi bộ cuối tuần.',
      },
      {
        en: 'Fresh fruit tastes wonderful after a long hike.',
        vi: 'Trái cây tươi có vị thật tuyệt sau chuyến leo núi dài.',
      },
    ],
    3: [
      {
        en: 'Local trains run every ten minutes throughout the busy afternoon.',
        vi: 'Tàu địa phương chạy mỗi mười phút suốt buổi chiều đông đúc.',
      },
      {
        en: 'Waiters recommended spicy noodle soup on that rainy evening.',
        vi: 'Nhân viên phục vụ gợi ý món bún cay vào buổi tối mưa đó.',
      },
      {
        en: 'Travellers often exchange digital tickets before entering the museum hall.',
        vi: 'Du khách thường đổi vé điện tử trước khi bước vào sảnh bảo tàng.',
      },
      {
        en: 'Morning markets offer handmade ceramics and warm roasted chestnuts.',
        vi: 'Chợ sáng bày bán đồ gốm thủ công và hạt dẻ rang nóng hổi.',
      },
    ],
    5: [
      {
        en: 'Since our hotel stood beside the river, we watched sunrise boats pass.',
        vi: 'Vì khách sạn nằm ngay bên bờ sông, chúng tôi ngắm thuyền qua lúc bình minh.',
      },
      {
        en: 'While waiting at the luggage counter, she wrote postcards to her cousins.',
        vi: 'Trong lúc chờ ở quầy hành lý, cô ấy viết bưu thiếp gửi cho các anh chị em họ.',
      },
      {
        en: 'Unless the coastal wind grows stronger, the ferry will depart at dusk.',
        vi: 'Trừ khi gió biển thổi mạnh hơn, chuyến phà sẽ rời bến vào lúc hoàng hôn.',
      },
      {
        en: 'Once everyone checked into their cabins, the tour guide explained safety rules.',
        vi: 'Ngay khi mọi người nhận xong phòng, hướng dẫn viên giải thích các quy tắc an toàn.',
      },
    ],
    7: [
      {
        en: 'Booking museum passes online two weeks ahead saves hours of standing under the midday sun.',
        vi: 'Đặt vé bảo tàng trực tuyến trước hai tuần giúp tiết kiệm hàng giờ đứng chờ dưới nắng trưa.',
      },
      {
        en: 'Although street maps appeared confusing at first, friendly shopkeepers pointed us straight toward the harbor.',
        vi: 'Dù bản đồ phố ban đầu hơi rối, các chủ tiệm thân thiện đã chỉ thẳng đường ra bến cảng.',
      },
      {
        en: 'Tasting regional dishes at family-owned stalls taught us more about local history than any guidebook.',
        vi: 'Thưởng thức món địa phương ở quán gia đình giúp chúng tôi hiểu lịch sử bản xứ hơn mọi cẩm nang.',
      },
      {
        en: 'When unexpected storms cancel mountain trails, flexible travelers discover hidden galleries and quiet tea houses.',
        vi: 'Khi bão bất ngờ khiến cung leo núi bị hủy, du khách linh hoạt tìm thấy phòng tranh và quán trà yên bình.',
      },
    ],
  },
  'Set 3': {
    1: [
      {
        en: 'Daily stretching keeps my shoulders relaxed at home.',
        vi: 'Giãn cơ hằng ngày giúp vai tôi thư giãn khi ở nhà.',
      },
      {
        en: 'Drink enough water after finishing your evening workout.',
        vi: 'Hãy uống đủ nước sau khi hoàn thành buổi tập buổi tối.',
      },
      {
        en: 'Reading paper books helps me fall asleep faster.',
        vi: 'Đọc sách giấy giúp tôi đi vào giấc ngủ nhanh hơn.',
      },
      {
        en: 'Warm sunlight fills our small balcony every morning.',
        vi: 'Ánh nắng ấm áp tràn ngập ban công nhỏ mỗi buổi sáng.',
      },
    ],
    3: [
      {
        en: 'Healthy habits grow steadily when you practice small steps daily.',
        vi: 'Thói quen lành mạnh lớn dần khi bạn duy trì từng bước nhỏ mỗi ngày.',
      },
      {
        en: 'Turn off bright screens thirty minutes before going to sleep.',
        vi: 'Hãy tắt màn hình sáng chói ba mươi phút trước khi đi ngủ.',
      },
      {
        en: 'Writing three gratitude lines every night improves your weekly mood.',
        vi: 'Viết ba dòng biết ơn mỗi tối giúp cải thiện tâm trạng cả tuần.',
      },
      {
        en: 'Community parks bring neighbors together for brisk Saturday morning walks.',
        vi: 'Công viên khu phố gắn kết hàng xóm trong những buổi đi bộ nhanh sáng thứ Bảy.',
      },
    ],
    5: [
      {
        en: 'Because home cooking uses fresher ingredients, meals feel lighter and healthier.',
        vi: 'Vì nấu ăn tại nhà dùng nguyên liệu tươi hơn, bữa ăn trở nên nhẹ bụng và lành mạnh hơn.',
      },
      {
        en: 'Whenever work stress rises quickly, deep breathing slows down racing thoughts.',
        vi: 'Mỗi khi căng thẳng công việc tăng nhanh, hít thở sâu giúp làm dịu dòng suy nghĩ.',
      },
      {
        en: 'Even short afternoon walks outdoors refresh your focus for complex reading.',
        vi: 'Ngay cả những chuyến đi bộ ngắn ngoài trời buổi chiều cũng làm mới sự tập trung.',
      },
      {
        en: 'Until you track sleep hours honestly, late-night habits remain hard to spot.',
        vi: 'Cho đến khi bạn theo dõi giờ ngủ trung thực, thói quen thức khuya vẫn khó nhận ra.',
      },
    ],
    7: [
      {
        en: 'Preparing balanced lunches on Sunday evening prevents rushed fast-food choices during busy weekdays.',
        vi: 'Chuẩn bị bữa trưa cân bằng vào tối Chủ nhật giúp tránh chọn đồ ăn nhanh vội vã trong tuần bận rộn.',
      },
      {
        en: 'Learning a musical instrument slowly trains patience while giving tired minds a joyful creative outlet.',
        vi: 'Học một nhạc cụ từ tốn rèn tính kiên nhẫn và mang lại lối thoát sáng tạo vui tươi cho trí óc.',
      },
      {
        en: 'Keeping phones outside the bedroom protects deep rest and makes early mornings noticeably calmer.',
        vi: 'Để điện thoại ngoài phòng ngủ bảo vệ giấc ngủ sâu và giúp buổi sáng sớm thư thái rõ rệt.',
      },
      {
        en: 'When friends commit to cycling together twice weekly, staying active feels effortless instead of like a chore.',
        vi: 'Khi bạn bè hẹn đạp xe cùng nhau hai lần mỗi tuần, việc vận động trở nên nhẹ nhàng thay vì gánh nặng.',
      },
    ],
  },
};

interface RedPreviewSeed {
  chunk: BilingualPair;
  wordTypeText: BilingualPair;
  pos: 'Noun' | 'Verb' | 'Adjective' | 'Adverb';
  logic: BilingualPair;
  fancy: BilingualPair;
}

const RED_PREVIEW_BANK: Record<TestSetId, RedPreviewSeed[]> = {
  'Set 1': [
    {
      chunk: { en: 'kick off the week', vi: 'khởi động tuần mới' },
      wordTypeText: { en: 'align', vi: 'đồng bộ' },
      pos: 'Verb',
      logic: { en: 'so that', vi: 'để mà' },
      fancy: { en: 'hit the ground running', vi: 'bắt nhịp ngay lập tức' },
    },
    {
      chunk: { en: 'meet a tight deadline', vi: 'kịp hạn chót gấp' },
      wordTypeText: { en: 'priority', vi: 'ưu tiên' },
      pos: 'Noun',
      logic: { en: 'even though', vi: 'mặc dù' },
      fancy: { en: 'keep things on track', vi: 'giữ mọi thứ đúng tiến độ' },
    },
    {
      chunk: { en: 'speak up clearly', vi: 'nói rõ quan điểm' },
      wordTypeText: { en: 'constructive', vi: 'mang tính xây dựng' },
      pos: 'Adjective',
      logic: { en: 'therefore', vi: 'vì vậy' },
      fancy: { en: 'on the same page', vi: 'cùng chung tiếng nói' },
    },
  ],
  'Set 2': [
    {
      chunk: { en: 'catch an early train', vi: 'bắt chuyến tàu sớm' },
      wordTypeText: { en: 'itinerary', vi: 'lịch trình' },
      pos: 'Noun',
      logic: { en: 'because', vi: 'bởi vì' },
      fancy: { en: 'off the beaten path', vi: 'khám phá lối đi ít người biết' },
    },
    {
      chunk: { en: 'try street food', vi: 'thử món ăn đường phố' },
      wordTypeText: { en: 'wander', vi: 'dạo quanh' },
      pos: 'Verb',
      logic: { en: 'while', vi: 'trong khi' },
      fancy: { en: 'soak up the atmosphere', vi: 'tận hưởng trọn vẹn không khí' },
    },
    {
      chunk: { en: 'pack light bags', vi: 'xếp hành lý gọn nhẹ' },
      wordTypeText: { en: 'smoothly', vi: 'suôn sẻ' },
      pos: 'Adverb',
      logic: { en: 'otherwise', vi: 'nếu không thì' },
      fancy: { en: 'travel without a hitch', vi: 'đi lại trơn tru không trở ngại' },
    },
  ],
  'Set 3': [
    {
      chunk: { en: 'build a daily habit', vi: 'xây thói quen hằng ngày' },
      wordTypeText: { en: 'consistency', vi: 'sự đều đặn' },
      pos: 'Noun',
      logic: { en: 'since', vi: 'vì' },
      fancy: { en: 'recharge your batteries', vi: 'nạp lại năng lượng' },
    },
    {
      chunk: { en: 'unplug after dinner', vi: 'ngắt kết nối sau bữa tối' },
      wordTypeText: { en: 'mindful', vi: 'chú tâm' },
      pos: 'Adjective',
      logic: { en: 'however', vi: 'tuy nhiên' },
      fancy: { en: 'wind down naturally', vi: 'thư giãn một cách tự nhiên' },
    },
    {
      chunk: { en: 'stay active outdoors', vi: 'năng vận động ngoài trời' },
      wordTypeText: { en: 'steadily', vi: 'đều đặn' },
      pos: 'Adverb',
      logic: { en: 'as a result', vi: 'kết quả là' },
      fancy: { en: 'feel in top shape', vi: 'cảm thấy sung sức nhất' },
    },
  ],
};

function formatUid(
  setId: TestSetId,
  moduleKey: TestModuleKey,
  level: number,
  orderInLevel: number
): string {
  const s = SET_INDEX[setId];
  const mod = MODULE_SHORT_CODES[moduleKey];
  const lvl = String(level).padStart(2, '0');
  const ord = String(orderInLevel).padStart(3, '0');
  return `S${s}-${mod}-L${lvl}-${ord}`;
}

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

function buildGreenPreviewItems(
  setId: TestSetId,
  level: number
): TestItem[] {
  const spec = getTestLevelSpec(level);
  const pkgId = buildPreviewPackageId('green_test', setId);
  const pairs = GREEN_PREVIEW_BANK[setId][spec.cvrOhm];
  const modeShift = (spec.mode - 1) % pairs.length;

  return pairs.map((_, idx) => {
    const orderInLevel = idx + 1;
    const pair = pairs[(idx + modeShift) % pairs.length];
    const sentenceEn = pair.en;
    const sentenceVi = pair.vi;
    const itemUid = formatUid(setId, 'green_test', spec.level, orderInLevel);

    return {
      id: `preview-item-${itemUid.toLowerCase()}`,
      packageId: pkgId,
      setId,
      moduleKey: 'green_test',
      itemUid,
      mode: spec.mode,
      level: spec.level,
      orderInLevel,
      cvrOhm: spec.cvrOhm,
      cciA: spec.cciA,
      promptLanguage: spec.language,
      promptTextForTts: spec.language === 'en' ? sentenceEn : sentenceVi,
      sentenceEn,
      sentenceVi,
      pauseBetweenHintsSec: 0,
      audioUrl: undefined,
    };
  });
}

export function getPreviewTestItems(
  moduleKey: TestModuleKey,
  setId: TestSetId,
  level: number
): TestItem[] {
  const spec = getTestLevelSpec(level);

  if (moduleKey === 'green_test') {
    return buildGreenPreviewItems(setId, spec.level);
  }

  if (moduleKey === 'blue_test') {
    const pkgId = buildPreviewPackageId('blue_test', setId);
    const greenItems = buildGreenPreviewItems(setId, spec.level);
    return greenItems.map((greenItem) => {
      const itemUid = formatUid(
        setId,
        'blue_test',
        spec.level,
        greenItem.orderInLevel
      );
      return {
        ...greenItem,
        id: `preview-item-${itemUid.toLowerCase()}`,
        packageId: pkgId,
        moduleKey: 'blue_test',
        itemUid,
        sourceGreenItemUid: greenItem.itemUid,
      };
    });
  }

  // red_test: 3 items per level, exact hintCount (1..4), clean Hint 2 spoken text + separate detail
  const pkgId = buildPreviewPackageId('red_test', setId);
  const seeds = RED_PREVIEW_BANK[setId];
  const lang = spec.language;
  const otherLang: 'en' | 'vi' = lang === 'en' ? 'vi' : 'en';
  const hintCount = spec.redHintCount;
  const pauseBetweenHintsSec = hintCount >= 2 ? 1.0 : 0.0;

  return seeds.map((_, idx) => {
    const orderInLevel = idx + 1;
    const seed = seeds[(idx + (spec.mode - 1)) % seeds.length];
    const itemUid = formatUid(setId, 'red_test', spec.level, orderInLevel);

    const allHints: RedHintItem[] = [
      {
        slot: 1,
        category: 'Chunks',
        text: seed.chunk[lang],
        translation: seed.chunk[otherLang],
      },
      {
        slot: 2,
        category: 'Word types',
        detail: seed.pos,
        text: stripPosPrefix(seed.wordTypeText[lang]),
        translation: seed.wordTypeText[otherLang],
      },
      {
        slot: 3,
        category: 'Logic word',
        text: seed.logic[lang],
        translation: seed.logic[otherLang],
      },
      {
        slot: 4,
        category: 'Fancy word',
        text: seed.fancy[lang],
        translation: seed.fancy[otherLang],
      },
    ];

    const hints = allHints.slice(0, hintCount);
    const promptTextForTts = hints
      .map((h) => h.text)
      .join(pauseBetweenHintsSec > 0 ? ' [PAUSE 1.0s] ' : ' ');

    return {
      id: `preview-item-${itemUid.toLowerCase()}`,
      packageId: pkgId,
      setId,
      moduleKey: 'red_test',
      itemUid,
      mode: spec.mode,
      level: spec.level,
      orderInLevel,
      cvrOhm: spec.cvrOhm,
      cciA: spec.cciA,
      promptLanguage: lang,
      promptTextForTts,
      hintCount,
      hints,
      pauseBetweenHintsSec,
      audioUrl: undefined,
    };
  });
}
