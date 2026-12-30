import { formatTimeRange } from '../storage/taskStorage';
import { MemoTask } from '../types/task';

interface DesktopNotificationPayload {
  title: string;
  body: string;
  useSystemSound: boolean;
}

interface PaperMemoDesktopBridge {
  isDesktop: boolean;
  platform: string;
  showReminderNotification: (payload: DesktopNotificationPayload) => Promise<boolean>;
  onSyncNow: (callback: () => void) => () => void;
}

declare global {
  interface Window {
    paperMemoDesktop?: PaperMemoDesktopBridge;
  }
}

export function isElectronDesktop(): boolean {
  return typeof window !== 'undefined' && Boolean(window.paperMemoDesktop?.isDesktop);
}

export async function showDesktopReminderNotification(
  task: MemoTask,
  effectiveSoundId: string
): Promise<boolean> {
  if (!isElectronDesktop() || !window.paperMemoDesktop) return false;
  const rangeText = formatTimeRange(task.startTime, task.endTime);
  const body = rangeText
    ? `该去做：${task.title}（${rangeText}）`
    : `该去做：${task.title}`;

  try {
    return await window.paperMemoDesktop.showReminderNotification({
      title: '纸笺计划 · 到点提醒',
      body,
      useSystemSound: effectiveSoundId === 'builtin:system',
    });
  } catch {
    return false;
  }
}

export function listenDesktopSyncNow(onSyncNow: () => void): () => void {
  if (!isElectronDesktop() || !window.paperMemoDesktop) {
    return () => {};
  }
  return window.paperMemoDesktop.onSyncNow(onSyncNow);
}
