export type EventTimingState =
  | 'tonight_before'
  | 'today'
  | 'tomorrow'
  | 'scheduled'
  | 'tba';

export interface EventScheduleInfo {
  state: EventTimingState;
  label: string;
  dateKey: string;
  sortOrder: number;
  isHappeningOrSoon: boolean;
}

const WEEKDAY_NAMES = [
  'sunday',
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday',
];

function toLocalYmd(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function parseFlexibleEventDate(rawDate: unknown, now = new Date()): Date | null {
  const s = String(rawDate || '').trim();
  if (!s) return null;
  const lower = s.toLowerCase();

  if (/\b(today|tonight|happening today|ongoing|now)\b/.test(lower)) {
    return new Date(now.getFullYear(), now.getMonth(), now.getDate(), 9, 0, 0);
  }
  if (/\btomorrow\b/.test(lower)) {
    return new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 9, 0, 0);
  }

  // ISO YYYY-MM-DD (optionally followed by text or time)
  const isoMatch = s.match(/(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (isoMatch) {
    const [, y, m, d] = isoMatch;
    const dt = new Date(Number(y), Number(m) - 1, Number(d), 9, 0, 0);
    if (!Number.isNaN(dt.getTime())) return dt;
  }

  // DD-MM-YYYY or DD/MM/YYYY
  const dmyMatch = s.match(/\b(\d{1,2})[-/](\d{1,2})[-/](\d{4})\b/);
  if (dmyMatch) {
    const [, d, m, y] = dmyMatch;
    const dt = new Date(Number(y), Number(m) - 1, Number(d), 9, 0, 0);
    if (!Number.isNaN(dt.getTime())) return dt;
  }

  if (/\d/.test(s)) {
    const parsed = Date.parse(s);
    if (Number.isFinite(parsed)) {
      const dt = new Date(parsed);
      return new Date(dt.getFullYear(), dt.getMonth(), dt.getDate(), 9, 0, 0);
    }
  }

  // Match weekday names like "Tuesday" or "Every Tuesday"
  for (let idx = 0; idx < WEEKDAY_NAMES.length; idx++) {
    const name = WEEKDAY_NAMES[idx];
    if (new RegExp(`\\b${name}\\b`, 'i').test(lower)) {
      const todayDow = now.getDay();
      const delta = (idx - todayDow + 7) % 7;
      return new Date(now.getFullYear(), now.getMonth(), now.getDate() + delta, 9, 0, 0);
    }
  }

  return null;
}

export function classifyEventSchedule(
  ev: { date?: string; time?: string } | null | undefined,
  now = new Date()
): EventScheduleInfo {
  const rawDate = String(ev?.date || '').trim();
  const lower = rawDate.toLowerCase();

  if (
    !rawDate ||
    (/\b(tba|upcoming|announced)\b/.test(lower) &&
      !/\d|today|tomorrow|weekend|sunday|monday|tuesday|wednesday|thursday|friday|saturday/i.test(lower))
  ) {
    return {
      state: 'tba',
      label: rawDate || 'Date TBA',
      dateKey: 'tba',
      sortOrder: 4,
      isHappeningOrSoon: false,
    };
  }

  const localHour = now.getHours();

  if (/\bweekend\b/.test(lower)) {
    const day = now.getDay(); // 0=Sun, 5=Fri, 6=Sat
    const todayKey = toLocalYmd(now);
    if (day === 0 || day === 6) {
      return {
        state: 'today',
        label: 'Happening Today · Weekend Drive',
        dateKey: `weekend-${todayKey}`,
        sortOrder: 0,
        isHappeningOrSoon: true,
      };
    }
    if (day === 5 && localHour >= 18) {
      return {
        state: 'tonight_before',
        label: 'Tomorrow · Night-Before Reminder',
        dateKey: `weekend-${todayKey}`,
        sortOrder: 1,
        isHappeningOrSoon: true,
      };
    }
  }

  const parsed = parseFlexibleEventDate(rawDate, now);
  if (!parsed) {
    return {
      state: 'scheduled',
      label: rawDate,
      dateKey: rawDate,
      sortOrder: 3,
      isHappeningOrSoon: false,
    };
  }

  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfEventDay = new Date(parsed.getFullYear(), parsed.getMonth(), parsed.getDate()).getTime();
  const dayDiff = Math.round((startOfEventDay - startOfToday) / (1000 * 60 * 60 * 24));
  const dateKey = toLocalYmd(parsed);

  if (dayDiff === 0) {
    return {
      state: 'today',
      label: 'Happening Today',
      dateKey,
      sortOrder: 0,
      isHappeningOrSoon: true,
    };
  }
  if (dayDiff === 1) {
    if (localHour >= 18) {
      return {
        state: 'tonight_before',
        label: 'Tomorrow · Night-Before Reminder',
        dateKey,
        sortOrder: 1,
        isHappeningOrSoon: true,
      };
    }
    return {
      state: 'tomorrow',
      label: 'Tomorrow',
      dateKey,
      sortOrder: 2,
      isHappeningOrSoon: false,
    };
  }
  if (dayDiff > 1) {
    return {
      state: 'scheduled',
      label: rawDate,
      dateKey,
      sortOrder: 3,
      isHappeningOrSoon: false,
    };
  }

  return {
    state: 'scheduled',
    label: rawDate,
    dateKey,
    sortOrder: 5,
    isHappeningOrSoon: false,
  };
}

export interface RegisteredEventWithSchedule {
  registration: any;
  event: any | null;
  schedule: EventScheduleInfo;
  signature: string;
}

export function getActiveRegisteredEvents(
  registrations: any[],
  events: any[],
  now = new Date()
): RegisteredEventWithSchedule[] {
  if (!Array.isArray(registrations) || registrations.length === 0) return [];
  const safeEvents = Array.isArray(events) ? events : [];

  const items = registrations
    .filter((reg) => reg && reg.status !== 'cancelled')
    .map((reg) => {
      const matched =
        safeEvents.find(
          (ev) =>
            String(ev?.id) === String(reg.event_id) ||
            (ev?.title && reg.event_title && ev.title.toLowerCase() === String(reg.event_title).toLowerCase())
        ) || null;
      const schedule = classifyEventSchedule(matched, now);
      const signature = String(reg.id || '');
      return {
        registration: reg,
        event: matched,
        schedule,
        signature,
      };
    });

  return items.sort((a, b) => a.schedule.sortOrder - b.schedule.sortOrder);
}
