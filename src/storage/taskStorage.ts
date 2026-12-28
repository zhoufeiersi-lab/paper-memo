import { MemoTask } from '../types/task';

export const STORAGE_KEY = 'paper_memo_tasks_v1';

export type StorageLike = Pick<Storage, 'getItem' | 'setItem'>;

function getDefaultStorage(): StorageLike | null {
  if (typeof window === 'undefined' || !window.localStorage) {
    return null;
  }
  return window.localStorage;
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

export function loadTasks(storage: StorageLike | null = getDefaultStorage()): MemoTask[] {
  if (!storage) return [];
  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isValidTask);
  } catch {
    return [];
  }
}

export function saveTasks(tasks: MemoTask[], storage: StorageLike | null = getDefaultStorage()): void {
  if (!storage) return;
  storage.setItem(STORAGE_KEY, JSON.stringify(tasks));
}

export function createTask(date: string, rawTitle: string): MemoTask {
  const title = rawTitle.trim();
  const id =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;

  return {
    id,
    date,
    title,
    completed: false,
    createdAt: Date.now(),
  };
}

export function getTasksForDate(tasks: MemoTask[], dateKey: string): MemoTask[] {
  return tasks.filter((task) => task.date === dateKey);
}

export function addTask(tasks: MemoTask[], dateKey: string, rawTitle: string): MemoTask[] {
  const title = rawTitle.trim();
  if (!title) return tasks;
  return [...tasks, createTask(dateKey, title)];
}

export function toggleTask(tasks: MemoTask[], taskId: string): MemoTask[] {
  return tasks.map((task) =>
    task.id === taskId ? { ...task, completed: !task.completed } : task
  );
}

export function updateTaskTitle(tasks: MemoTask[], taskId: string, rawTitle: string): MemoTask[] {
  const title = rawTitle.trim();
  if (!title) return tasks;
  return tasks.map((task) => (task.id === taskId ? { ...task, title } : task));
}

export function deleteTask(tasks: MemoTask[], taskId: string): MemoTask[] {
  return tasks.filter((task) => task.id !== taskId);
}
