import { MemoTask } from '../types/task';
import { formatDateKey } from '../utils/date';

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function formatCurrentTimeKey(now: Date): string {
  return `${pad2(now.getHours())}:${pad2(now.getMinutes())}`;
}

export function getReminderInstanceKey(task: MemoTask): string {
  return `${task.id}@${task.date}T${task.startTime ?? ''}`;
}

/**
 * 找出在当前这一分钟应当弹出提醒、且尚未完成、尚未提醒过的任务。
 */
export function findDueReminders(
  tasks: MemoTask[],
  now: Date,
  notifiedKeys: ReadonlySet<string>
): MemoTask[] {
  const dateKey = formatDateKey(now);
  const timeKey = formatCurrentTimeKey(now);

  return tasks.filter((task) => {
    if (task.deletedAt || task.completed) return false;
    if (!task.remindAtStart || !task.startTime) return false;
    if (task.date !== dateKey || task.startTime !== timeKey) return false;
    return !notifiedKeys.has(getReminderInstanceKey(task));
  });
}

/**
 * 使用 Web Audio 合成轻柔的两声提示音（无需外部音频文件）。
 */
export function playGentleReminderChime(): void {
  if (typeof window === 'undefined') return;
  const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return;

  try {
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    const notes = [
      { freq: 659.25, start: 0, duration: 0.16 }, // E5
      { freq: 880, start: 0.18, duration: 0.28 }, // A5
    ];

    for (const note of notes) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(note.freq, now + note.start);

      gain.gain.setValueAtTime(0.001, now + note.start);
      gain.gain.exponentialRampToValueAtTime(0.16, now + note.start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + note.start + note.duration);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + note.start);
      osc.stop(now + note.start + note.duration + 0.02);
    }

    window.setTimeout(() => {
      void ctx.close().catch(() => undefined);
    }, 800);
  } catch {
    // 浏览器未交互解锁音频时静默忽略，横幅弹窗依然正常弹出
  }
}
