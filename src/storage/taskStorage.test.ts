import { describe, expect, it } from 'vitest';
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

describe('本地备忘录核心读写体验', () => {
  it('写进不同日期的计划并打勾后，重新打开可以完整读出来', () => {
    const storage = createMemoryStorage();

    // 1. 写进今天和明天的计划
    let tasks = loadTasks(storage);
    tasks = addTask(tasks, '2026-12-28', '买牛奶和鸡蛋');
    tasks = addTask(tasks, '2026-12-28', '晚上跑步 30 分钟');
    tasks = addTask(tasks, '2026-12-29', '整理年底报销单');

    // 2. 把第一件事打勾划掉
    tasks = toggleTask(tasks, tasks[0].id);
    saveTasks(tasks, storage);

    // 3. 模拟关闭再打开：从本地存储重新读取
    const reloaded = loadTasks(storage);
    const todayList = getTasksForDate(reloaded, '2026-12-28');
    const tomorrowList = getTasksForDate(reloaded, '2026-12-29');

    expect(todayList).toHaveLength(2);
    expect(todayList[0].title).toBe('买牛奶和鸡蛋');
    expect(todayList[0].completed).toBe(true);
    expect(todayList[1].title).toBe('晚上跑步 30 分钟');
    expect(todayList[1].completed).toBe(false);

    expect(tomorrowList).toHaveLength(1);
    expect(tomorrowList[0].title).toBe('整理年底报销单');

    // 4. 删除一条任务后再读，确认已删除
    const afterDelete = deleteTask(reloaded, todayList[1].id);
    saveTasks(afterDelete, storage);
    expect(getTasksForDate(loadTasks(storage), '2026-12-28')).toHaveLength(1);
  });
});
