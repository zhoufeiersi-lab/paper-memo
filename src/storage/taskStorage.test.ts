import { describe, expect, it } from 'vitest';
import { buildUpcomingAndroidNotifications } from '../reminders/nativeNotifications';
import { findDueReminders } from '../reminders/reminderService';
import {
  loadCustomSounds,
  loadSoundSettings,
  resolveEffectiveSoundId,
  saveCustomSounds,
  saveSoundSettings,
} from './soundStorage';
import {
  addTask,
  deleteTask,
  getTasksForDate,
  loadTasks,
  saveTasks,
  StorageLike,
  toggleTask,
} from './taskStorage';

function createMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    },
  };
}

describe('本地备忘录核心读写与提醒体验', () => {
  it('写进不同日期的计划（含时间范围与提醒开关）并打勾后，重新打开可以完整读出来', () => {
    const storage = createMemoryStorage();

    // 1. 写进带时间范围（开启提醒 / 关闭提醒）和不带时间的计划
    let tasks = loadTasks(storage);
    tasks = addTask(tasks, '2026-12-28', '买牛奶和鸡蛋');
    tasks = addTask(tasks, '2026-12-28', '下午写周报', {
      startTime: '14:00',
      endTime: '15:30',
      remindAtStart: true,
    });
    tasks = addTask(tasks, '2026-12-28', '晚上散步', {
      startTime: '19:30',
      endTime: '20:00',
      remindAtStart: false,
    });
    tasks = addTask(tasks, '2026-12-29', '整理年底报销单');

    // 2. 把第一件事打勾划掉
    tasks = toggleTask(tasks, tasks[0].id);
    saveTasks(tasks, storage);

    // 3. 模拟关闭再打开：从本地存储重新读取
    const reloaded = loadTasks(storage);
    const todayList = getTasksForDate(reloaded, '2026-12-28');
    const tomorrowList = getTasksForDate(reloaded, '2026-12-29');

    expect(todayList).toHaveLength(3);
    expect(todayList[0].title).toBe('买牛奶和鸡蛋');
    expect(todayList[0].completed).toBe(true);

    expect(todayList[1].title).toBe('下午写周报');
    expect(todayList[1].startTime).toBe('14:00');
    expect(todayList[1].endTime).toBe('15:30');
    expect(todayList[1].remindAtStart).toBe(true);

    expect(todayList[2].title).toBe('晚上散步');
    expect(todayList[2].startTime).toBe('19:30');
    expect(todayList[2].endTime).toBe('20:00');
    expect(todayList[2].remindAtStart).toBe(false);

    expect(tomorrowList).toHaveLength(1);
    expect(tomorrowList[0].title).toBe('整理年底报销单');

    // 4. 删除一条任务后再读，确认已删除
    const afterDelete = deleteTask(reloaded, todayList[0].id);
    saveTasks(afterDelete, storage);
    expect(getTasksForDate(loadTasks(storage), '2026-12-28')).toHaveLength(2);
  });

  it('到达开始时间时，只提醒“开启提醒且未完成”的任务，关掉提醒或已打勾的不会打扰', () => {
    let tasks = addTask([], '2026-12-28', '开项目对齐会', {
      startTime: '14:00',
      endTime: '15:00',
      remindAtStart: true,
    });
    tasks = addTask(tasks, '2026-12-28', '自己看会儿书（不提醒）', {
      startTime: '14:00',
      endTime: '15:00',
      remindAtStart: false,
    });

    const at1400 = new Date(2026, 11, 28, 14, 0, 5);
    const due = findDueReminders(tasks, at1400, new Set());
    expect(due).toHaveLength(1);
    expect(due[0].title).toBe('开项目对齐会');

    // 把任务打勾划掉后，不再触发提醒
    const completedTasks = toggleTask(tasks, due[0].id);
    expect(findDueReminders(completedTasks, at1400, new Set())).toHaveLength(0);
  });

  it('为安卓后台通知排期时，只排入“未来时间 + 开启提醒 + 未完成”的任务', () => {
    let tasks = addTask([], '2026-12-28', '下午两点开会', {
      startTime: '14:00',
      endTime: '15:00',
      remindAtStart: true,
    });
    tasks = addTask(tasks, '2026-12-28', '下午三点看书（不提醒）', {
      startTime: '15:00',
      endTime: '16:00',
      remindAtStart: false,
    });
    tasks = addTask(tasks, '2026-12-28', '早上九点已过去', {
      startTime: '09:00',
      remindAtStart: true,
    });

    const noonMs = new Date(2026, 11, 28, 12, 0, 0).getTime();
    const customSounds = [
      {
        id: 'custom:recording-meeting',
        name: '开会语音提醒',
        source: 'recording' as const,
        mimeType: 'audio/mp4',
        androidChannelId: 'paper_memo_custom_recording_meeting',
        androidUri: 'content://media/external/audio/media/99',
        createdAt: 1000,
      },
    ];
    // 给第一条任务设置局部录音，第二条走全局默认
    tasks[0] = { ...tasks[0], soundId: 'custom:recording-meeting' };
    tasks = addTask(tasks, '2026-12-28', '晚上复盘（走全局铃声）', {
      startTime: '20:00',
      remindAtStart: true,
    });

    const scheduled = buildUpcomingAndroidNotifications(
      tasks,
      noonMs,
      'builtin:windbell',
      customSounds
    );

    expect(scheduled).toHaveLength(2);
    expect(scheduled[0].body).toContain('下午两点开会');
    expect(scheduled[0].channelId).toBe('paper_memo_custom_recording_meeting');
    expect(scheduled[1].body).toContain('晚上复盘');
    expect(scheduled[1].channelId).toBe('paper_memo_sound_windbell');
  });

  it('提醒声音支持全局默认与局部覆盖（局部优先级最高），且刷新后配置保留', () => {
    const storage = createMemoryStorage();

    // 1. 保存全局默认铃声与自定义录音元数据
    const customSounds = [
      {
        id: 'custom:recording-abc123',
        name: '记得按时吃药',
        source: 'recording' as const,
        mimeType: 'audio/webm',
        durationSec: 4,
        createdAt: 1000,
      },
    ];
    saveSoundSettings({ defaultSoundId: 'builtin:windbell' }, storage);
    saveCustomSounds(customSounds, storage);

    // 2. 新建两条任务：一条跟随全局，一条局部单独绑定自定义录音
    let tasks = addTask([], '2026-12-28', '普通会议', {
      startTime: '10:00',
      remindAtStart: true,
    });
    tasks = addTask(tasks, '2026-12-28', '吃药提醒', {
      startTime: '12:00',
      remindAtStart: true,
      soundId: 'custom:recording-abc123',
    });
    saveTasks(tasks, storage);

    // 3. 重新读取并校验优先级：局部 > 全局
    const reloadedSettings = loadSoundSettings(storage);
    const reloadedSounds = loadCustomSounds(storage);
    const reloadedTasks = loadTasks(storage);

    expect(reloadedSettings.defaultSoundId).toBe('builtin:windbell');
    expect(reloadedSounds).toHaveLength(1);

    const normalEffective = resolveEffectiveSoundId(
      reloadedTasks[0].soundId,
      reloadedSettings.defaultSoundId,
      reloadedSounds
    );
    const customEffective = resolveEffectiveSoundId(
      reloadedTasks[1].soundId,
      reloadedSettings.defaultSoundId,
      reloadedSounds
    );

    expect(normalEffective).toBe('builtin:windbell');
    expect(customEffective).toBe('custom:recording-abc123');

    // 4. 若该录音被删除，任务自动安全回退到全局默认声音
    const fallbackEffective = resolveEffectiveSoundId(
      reloadedTasks[1].soundId,
      reloadedSettings.defaultSoundId,
      []
    );
    expect(fallbackEffective).toBe('builtin:windbell');
  });
});
