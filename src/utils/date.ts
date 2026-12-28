const WEEKDAYS = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'];

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function formatDateKey(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

export function getTodayKey(): string {
  return formatDateKey(new Date());
}

export function parseDateKey(dateKey: string): Date {
  const [y, m, d] = dateKey.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

export function shiftDateKey(dateKey: string, deltaDays: number): string {
  const date = parseDateKey(dateKey);
  date.setDate(date.getDate() + deltaDays);
  return formatDateKey(date);
}

export interface DateHeaderInfo {
  yearText: string;
  monthDayText: string;
  weekdayText: string;
  relativeTag: string | null;
  isToday: boolean;
}

export function getDateHeaderInfo(dateKey: string, todayKey: string = getTodayKey()): DateHeaderInfo {
  const date = parseDateKey(dateKey);
  const today = parseDateKey(todayKey);
  const diffDays = Math.round((date.getTime() - today.getTime()) / (24 * 60 * 60 * 1000));

  let relativeTag: string | null = null;
  if (diffDays === 0) relativeTag = '今天';
  else if (diffDays === -1) relativeTag = '昨天';
  else if (diffDays === 1) relativeTag = '明天';

  return {
    yearText: `${date.getFullYear()}年`,
    monthDayText: `${date.getMonth() + 1}月${date.getDate()}日`,
    weekdayText: WEEKDAYS[date.getDay()],
    relativeTag,
    isToday: diffDays === 0,
  };
}
