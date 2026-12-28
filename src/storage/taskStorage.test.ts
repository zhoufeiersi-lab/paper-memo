import { describe, expect, it } from 'vitest';
import { buildUpcomingAndroidNotifications } from '../reminders/nativeNotifications';
import { findDueReminders } from '../reminders/reminderService';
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
    const scheduled = buildUpcomingAndroidNotifications(tasks, noonMs);

    expect(scheduled).toHaveLength(1);
    expect(scheduled[0].body).toContain('下午两点开会');
    expect(scheduled[0].body).toContain('14:00 - 15:00');
  });
});
