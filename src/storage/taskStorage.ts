import { MemoTask, TaskScheduleInput } from '../types/task';

export const STORAGE_KEY = 'paper_memo_tasks_v1';

export type StorageLike = Pick<Storage, 'getItem' | 'setItem'>;

const TIME_PATTERN = /^([01]\d|2[0-3]):([0-5]\d)$/;

function getDefaultStorage(): StorageLike | null {
  if (typeof window === 'undefined' || !window.localStorage) {
    return null;
  }
  return window.localStorage;
}

export function nextTimestamp(previous?: number): number {
  const now = Date.now();
  return typeof previous === 'number' && Number.isFinite(previous)
    ? Math.max(now, Math.floor(previous) + 1)
    : now;
}

export function normalizeTimeValue(value?: string): string | undefined {
  if (!value) return undefined;
  const trimmed = value.trim();
  return TIME_PATTERN.test(trimmed) ? trimmed : undefined;
}

export function validateTimeRange(startTime?: string, endTime?: string): string | null {
  const start = normalizeTimeValue(startTime);
  const end = normalizeTimeValue(endTime);
  if (end && !start) {
    return '请先选择开始时间';
  }
  if (start && end && end <= start) {
    return '结束时间需要晚于开始时间';
  }
  return null;
}

export function formatTimeRange(startTime?: string, endTime?: string): string | null {
  const start = normalizeTimeValue(startTime);
  const end = normalizeTimeValue(endTime);
  if (!start) return null;
  return end ? `${start} - ${end}` : start;
}

function normalizeSchedule(schedule?: TaskScheduleInput): TaskScheduleInput {
  const startTime = normalizeTimeValue(schedule?.startTime);
  const endTime = startTime ? normalizeTimeValue(schedule?.endTime) : undefined;
  const remindAtStart = Boolean(startTime && schedule?.remindAtStart);
  const rawSoundId = typeof schedule?.soundId === 'string' ? schedule.soundId.trim() : '';
  const soundId = remindAtStart && rawSoundId ? rawSoundId : undefined;
  return {
    ...(startTime ? { startTime } : {}),
    ...(endTime ? { endTime } : {}),
    ...(startTime ? { remindAtStart } : {}),
    ...(soundId ? { soundId } : {}),
  };
}

function isValidTask(item: unknown): item is MemoTask {
  if (!item || typeof item !== 'object') return false;
  const candidate = item as Record<string, unknown>;
  return (
    typeof candidate.id === 'string' &&
    typeof candidate.date === 'string' &&
    typeof candidate.title === 'string' &&
    typeof candidate.completed === 'boolean' &&
    typeof candidate.createdAt === 'number'
  );
}

export function sanitizeTask(item: MemoTask): MemoTask {
  const schedule = normalizeSchedule({
    startTime: typeof item.startTime === 'string' ? item.startTime : undefined,
    endTime: typeof item.endTime === 'string' ? item.endTime : undefined,
    remindAtStart: typeof item.remindAtStart === 'boolean' ? item.remindAtStart : false,
    soundId: typeof item.soundId === 'string' ? item.soundId : undefined,
  });

  const createdAt = Number.isFinite(item.createdAt) ? Math.floor(item.createdAt) : Date.now();
  const updatedAt =
    typeof item.updatedAt === 'number' && Number.isFinite(item.updatedAt)
      ? Math.floor(item.updatedAt)
      : createdAt;
  const deletedAt =
    typeof item.deletedAt === 'number' && Number.isFinite(item.deletedAt)
      ? Math.floor(item.deletedAt)
      : null;

  return {
    id: item.id,
    date: item.date,
    title: item.title,
    completed: item.completed,
    createdAt,
    updatedAt,
    deletedAt,
    ...schedule,
  };
}

export function isTaskDeleted(task: Pick<MemoTask, 'deletedAt'>): boolean {
  return typeof task.deletedAt === 'number' && Number.isFinite(task.deletedAt);
}

export function getActiveTasks(tasks: MemoTask[]): MemoTask[] {
  return tasks.filter((task) => !isTaskDeleted(task));
}

export function loadTasks(storage: StorageLike | null = getDefaultStorage()): MemoTask[] {
  if (!storage) return [];
  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isValidTask).map(sanitizeTask);
  } catch {
    return [];
  }
}

export function saveTasks(tasks: MemoTask[], storage: StorageLike | null = getDefaultStorage()): void {
  if (!storage) return;
  storage.setItem(STORAGE_KEY, JSON.stringify(tasks));
}

export function createTask(
  date: string,
  rawTitle: string,
  schedule?: TaskScheduleInput
): MemoTask {
  const title = rawTitle.trim();
  const id =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
  const now = Date.now();

  return {
    id,
    date,
    title,
    completed: false,
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
    ...normalizeSchedule(schedule),
  };
}

export function getTasksForDate(tasks: MemoTask[], dateKey: string): MemoTask[] {
  return tasks.filter((task) => !isTaskDeleted(task) && task.date === dateKey);
}

export function addTask(
  tasks: MemoTask[],
  dateKey: string,
  rawTitle: string,
  schedule?: TaskScheduleInput
): MemoTask[] {
  const title = rawTitle.trim();
  if (!title) return tasks;
  return [...tasks, createTask(dateKey, title, schedule)];
}

export function toggleTask(tasks: MemoTask[], taskId: string): MemoTask[] {
  return tasks.map((task) =>
    task.id === taskId
      ? {
          ...task,
          completed: !task.completed,
          updatedAt: nextTimestamp(task.updatedAt),
        }
      : task
  );
}

export function completeTask(tasks: MemoTask[], taskId: string): MemoTask[] {
  return tasks.map((task) =>
    task.id === taskId && !task.completed
      ? {
          ...task,
          completed: true,
          updatedAt: nextTimestamp(task.updatedAt),
        }
      : task
  );
}

export function updateTask(
  tasks: MemoTask[],
  taskId: string,
  rawTitle: string,
  schedule?: TaskScheduleInput
): MemoTask[] {
  const title = rawTitle.trim();
  if (!title) return tasks;
  const cleanSchedule = normalizeSchedule(schedule);
  return tasks.map((task) => {
    if (task.id !== taskId) return task;
    return {
      id: task.id,
      date: task.date,
      title,
      completed: task.completed,
      createdAt: task.createdAt,
      updatedAt: nextTimestamp(task.updatedAt),
      deletedAt: task.deletedAt ?? null,
      ...cleanSchedule,
    };
  });
}

export function deleteTask(tasks: MemoTask[], taskId: string): MemoTask[] {
  return tasks.map((task) => {
    if (task.id !== taskId || isTaskDeleted(task)) return task;
    const ts = nextTimestamp(task.updatedAt);
    return {
      ...task,
      deletedAt: ts,
      updatedAt: ts,
    };
  });
}

export function clearSoundFromTasks(tasks: MemoTask[], soundId: string): MemoTask[] {
  return tasks.map((task) =>
    task.soundId === soundId
      ? {
          ...task,
          soundId: undefined,
          updatedAt: nextTimestamp(task.updatedAt),
        }
      : task
  );
}
