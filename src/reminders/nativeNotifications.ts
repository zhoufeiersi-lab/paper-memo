import { Capacitor, type PluginListenerHandle } from '@capacitor/core';
import {
  LocalNotifications,
  type LocalNotificationSchema,
} from '@capacitor/local-notifications';
import { resolveEffectiveSoundId } from '../storage/soundStorage';
import { formatTimeRange } from '../storage/taskStorage';
import { CustomSoundMeta, DEFAULT_SOUND_ID } from '../types/sound';
import { MemoTask } from '../types/task';
import { parseDateKey } from '../utils/date';
import { CustomSound } from './customSoundPlugin';

const REMINDER_ACTION_TYPE_ID = 'PAPER_MEMO_REMINDER_ACTIONS';
const COMPLETE_ACTION_ID = 'COMPLETE_TASK';

export const BUILTIN_ANDROID_CHANNELS: Record<
  string,
  { channelId: string; name: string; description: string; sound?: string }
> = {
  'builtin:chime': {
    channelId: 'paper_memo_sound_chime',
    name: '计划提醒 · 清脆叮咚',
    description: '到达计划开始时间时播放清脆叮咚并弹出横幅',
    sound: 'memo_chime.wav',
  },
  'builtin:system': {
    channelId: 'paper_memo_sound_system',
    name: '计划提醒 · 系统默认音',
    description: '跟随手机默认通知提示音弹出横幅',
  },
  'builtin:windbell': {
    channelId: 'paper_memo_sound_windbell',
    name: '计划提醒 · 温柔风铃',
    description: '到达计划开始时间时播放温柔风铃并弹出横幅',
    sound: 'memo_windbell.wav',
  },
  'builtin:marimba': {
    channelId: 'paper_memo_sound_marimba',
    name: '计划提醒 · 木琴轻敲',
    description: '到达计划开始时间时播放木琴轻敲并弹出横幅',
    sound: 'memo_marimba.wav',
  },
  'builtin:triad': {
    channelId: 'paper_memo_sound_triad',
    name: '计划提醒 · 活力三连音',
    description: '到达计划开始时间时播放活力三连音并弹出横幅',
    sound: 'memo_triad.wav',
  },
  'builtin:silent': {
    channelId: 'paper_memo_sound_silent',
    name: '计划提醒 · 仅震动静音',
    description: '仅弹窗与震动，不播放提示音',
  },
};

export interface NativePermissionOverview {
  isNative: boolean;
  displayGranted: boolean;
  exactAlarmGranted: boolean;
}

export function isNativeAndroid(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
}

/**
 * 将任务字符串 ID 映射为稳定的正 32 位整数（Android Notification ID 要求）
 */
export function hashTaskIdToNotificationId(taskId: string): number {
  let hash = 2166136261;
  for (let i = 0; i < taskId.length; i++) {
    hash ^= taskId.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const positive = Math.abs(hash) % 2147483000;
  return positive === 0 ? 1 : positive;
}

/**
 * 解析任务开始时间为本地 Date；若无效则返回 null
 */
export function parseTaskStartDate(task: MemoTask): Date | null {
  if (!task.startTime) return null;
  const parts = task.startTime.split(':').map(Number);
  if (parts.length !== 2 || Number.isNaN(parts[0]) || Number.isNaN(parts[1])) {
    return null;
  }
  const date = parseDateKey(task.date);
  date.setHours(parts[0], parts[1], 0, 0);
  return date;
}

/**
 * 按「局部任务声音 > 全局默认声音」解析安卓系统通知渠道 ID
 */
export function resolveAndroidChannelId(
  task: Pick<MemoTask, 'soundId'>,
  defaultSoundId: string = DEFAULT_SOUND_ID,
  customSounds: ReadonlyArray<CustomSoundMeta> = []
): string {
  const effectiveSoundId = resolveEffectiveSoundId(
    task.soundId,
    defaultSoundId,
    customSounds
  );

  const builtIn = BUILTIN_ANDROID_CHANNELS[effectiveSoundId];
  if (builtIn) {
    return builtIn.channelId;
  }

  const custom = customSounds.find((item) => item.id === effectiveSoundId);
  if (custom?.androidChannelId) {
    return custom.androidChannelId;
  }

  return BUILTIN_ANDROID_CHANNELS[DEFAULT_SOUND_ID].channelId;
}

/**
 * 构建即将触发的安卓本地通知列表（纯函数，便于验证核心调度逻辑）
 */
export function buildUpcomingAndroidNotifications(
  tasks: MemoTask[],
  nowMs: number = Date.now(),
  defaultSoundId: string = DEFAULT_SOUND_ID,
  customSounds: ReadonlyArray<CustomSoundMeta> = []
): LocalNotificationSchema[] {
  const result: LocalNotificationSchema[] = [];

  for (const task of tasks) {
    if (task.deletedAt || task.completed || !task.remindAtStart || !task.startTime) continue;
    const triggerAt = parseTaskStartDate(task);
    if (!triggerAt || triggerAt.getTime() <= nowMs) continue;

    const rangeText = formatTimeRange(task.startTime, task.endTime);
    const body = rangeText
      ? `该去做：${task.title}（${rangeText}）`
      : `该去做：${task.title}`;
    const channelId = resolveAndroidChannelId(task, defaultSoundId, customSounds);

    result.push({
      id: hashTaskIdToNotificationId(task.id),
      title: '纸笺计划 · 到点提醒',
      body,
      channelId,
      actionTypeId: REMINDER_ACTION_TYPE_ID,
      autoCancel: true,
      foreground: true,
      isExactNotification: true,
      extra: {
        taskId: task.id,
      },
      schedule: {
        at: triggerAt,
        allowWhileIdle: true,
      },
    });
  }

  return result;
}

/**
 * 初始化 6 个高优先级内置铃声渠道（含静音震动渠道）与通知快捷按钮
 */
export async function initAndroidNotificationChannel(): Promise<void> {
  if (!isNativeAndroid()) return;

  for (const [soundId, cfg] of Object.entries(BUILTIN_ANDROID_CHANNELS)) {
    if (soundId === 'builtin:silent') {
      await CustomSound.ensureSilentChannel();
      continue;
    }

    await LocalNotifications.createChannel({
      id: cfg.channelId,
      name: cfg.name,
      description: cfg.description,
      importance: 4, // Android IMPORTANCE_HIGH：横幅弹窗 + 提示音 + 震动
      visibility: 1, // Android VISIBILITY_PUBLIC：锁屏可见
      vibration: true,
      lights: true,
      lightColor: '#2F694C',
      ...(cfg.sound ? { sound: cfg.sound } : {}),
    });
  }

  await LocalNotifications.registerActionTypes({
    types: [
      {
        id: REMINDER_ACTION_TYPE_ID,
        actions: [
          {
            id: COMPLETE_ACTION_ID,
            title: '✓ 已完成并划掉',
          },
        ],
      },
    ],
  });
}

export async function checkAndroidNotificationPermissions(): Promise<NativePermissionOverview> {
  if (!isNativeAndroid()) {
    return { isNative: false, displayGranted: true, exactAlarmGranted: true };
  }

  const display = await LocalNotifications.checkPermissions();
  const exact = await LocalNotifications.checkExactNotificationSetting();
  return {
    isNative: true,
    displayGranted: display.display === 'granted',
    exactAlarmGranted: exact.exact_alarm === 'granted',
  };
}

export async function requestAndroidNotificationPermissions(): Promise<NativePermissionOverview> {
  if (!isNativeAndroid()) {
    return { isNative: false, displayGranted: true, exactAlarmGranted: true };
  }

  const display = await LocalNotifications.requestPermissions();
  let exact = await LocalNotifications.checkExactNotificationSetting();
  if (display.display === 'granted' && exact.exact_alarm !== 'granted') {
    exact = await LocalNotifications.changeExactNotificationSetting();
  }

  return {
    isNative: true,
    displayGranted: display.display === 'granted',
    exactAlarmGranted: exact.exact_alarm === 'granted',
  };
}

/**
 * 将所有未来需要提醒的未完成任务同步到安卓系统闹钟队列（带各自对应的声音渠道）
 */
export async function syncAndroidReminders(
  tasks: MemoTask[],
  defaultSoundId: string = DEFAULT_SOUND_ID,
  customSounds: ReadonlyArray<CustomSoundMeta> = []
): Promise<void> {
  if (!isNativeAndroid()) return;

  const perm = await LocalNotifications.checkPermissions();
  if (perm.display !== 'granted') {
    return;
  }

  await LocalNotifications.cancelAll();
  const notifications = buildUpcomingAndroidNotifications(
    tasks,
    Date.now(),
    defaultSoundId,
    customSounds
  );
  if (notifications.length > 0) {
    await LocalNotifications.schedule({ notifications });
  }
}

/**
 * 监听用户在系统通知上点击“已完成并划掉”按钮
 */
export async function listenAndroidNotificationActions(
  onCompleteTask: (taskId: string) => void
): Promise<PluginListenerHandle | null> {
  if (!isNativeAndroid()) return null;

  return LocalNotifications.addListener(
    'localNotificationActionPerformed',
    (event) => {
      const taskId = event.notification?.extra?.taskId;
      if (event.actionId === COMPLETE_ACTION_ID && typeof taskId === 'string') {
        onCompleteTask(taskId);
      }
    }
  );
}
