export type CourseSlot = {
  id: string;
  /** 1 = 周一 … 7 = 周日 */
  day: number;
  /** 节次，1-12 */
  start: number;
  end: number;
  /** 上课周次，如 [1,2,…,16] */
  weeks: number[];
  room?: string;
};

export type Course = {
  id: string;
  name: string;
  teacher?: string;
  room?: string;
  colorIndex: number;
  slots: CourseSlot[];
  note?: string;
};

/** 归档的学期：切走/新建学期时，把当时的课表和作息一起存下来 */
export type SemesterArchive = {
  id: string;
  termName: string;
  termStart: string;
  totalWeeks: number;
  courses: Course[];
  archivedAt: number;
};

export type FocusSession = {
  id: string;
  tag: string;
  /** 毫秒时间戳 */
  startedAt: number;
  endedAt: number;
  plannedMinutes: number;
  minutes: number;
  completed: boolean;
};

export type HapticPreset = 'off' | 'soft' | 'standard' | 'crisp';
export type MotionPreset = 'lively' | 'standard' | 'calm' | 'off';

export type AppSettings = {
  theme: 'system' | 'light' | 'dark';
  /** 触感反馈预设：关闭 / 轻柔 / 标准 / 清脆（默认 standard） */
  hapticPreset?: HapticPreset;
  /** 过渡动效风格预设：灵动 / 标准 / 克制 / 关闭（默认 standard） */
  motionPreset?: MotionPreset;
  termStart: string; // YYYY-MM-DD，第 1 教学周的周一
  totalWeeks: number;
  termName: string;
  demoSeeded: boolean;
  /** 所在校区（空闲教室、课表默认按这个走） */
  campus: Campus;
  /** 专业，用来推断校区 */
  major?: string;
  /** 校区是怎么定下来的 */
  campusSource?: 'major' | 'timetable' | 'manual';
  /** 学生姓名（从教务页面里认出来的，或手动填） */
  userName?: string;
  /** 是否允许 App 静默检查更新（默认允许；关掉后只在你手动点「检查更新」时联网） */
  autoUpdateCheck?: boolean;
  /** 上课前要不要发本地提醒（默认关，用户自己开） */
  classReminder?: boolean;
  /** 提前多少分钟提醒：5 / 10 / 15 / 20 / 30 */
  classReminderLead?: number;
  /** 平时课表是否显示「非本周」虚线课程卡片（默认 true；纯考试周会自动隐藏） */
  showOffWeek?: boolean;
  /** 每日专注目标（分钟，默认 60） */
  focusDailyGoal?: number;
};

export type Campus = '雅安' | '成都' | '都江堰';

export type User = {
  studentId: string;
  name: string;
  campus: Campus;
  /** 专业（可空）。填了就能按专业自动推断校区 */
  major?: string;
  /** 校区是怎么定的：自动推断 / 手动改过 */
  campusSource?: 'major' | 'timetable' | 'manual';
};

export type CampusKind = 'electricity' | 'ecard' | 'classroom';

export type ElectricitySnapshot = {
  dorm: string;
  balance: number;
  dailyUsage: { date: string; kwh: number }[];
  updatedAt: number;
};

export type EcardSnapshot = {
  balance: number;
  todaySpent: number;
  monthSpent: number;
  transactions: { id: string; time: number; place: string; amount: number }[];
  updatedAt: number;
};

export type ClassroomRow = {
  room: string;
  building: string;
  capacity: number;
  /** 被占用的节次 */
  busy: number[];
};


