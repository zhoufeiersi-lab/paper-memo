import { describe, expect, it } from 'vitest';
import {
  addTask,
  deleteTask,
  getTasksForDate,
  toggleTask,
  updateTask,
} from '../storage/taskStorage';
import { SoundSettings } from '../types/sound';
import { MemoTask } from '../types/task';
import {
  applySyncExchange,
  exchangeCloudSync,
  mergeTasks,
} from './syncService';
import { createDefaultSyncMeta, SyncConfig } from './syncStorage';

/**
 * 内存云端替身：模拟线上 Cloudflare D1 的增量读写与 LWW 合并语义，
 * 用来直接验证“手机写入 -> 电脑读出 -> 电脑删改 -> 手机同步”这一核心用户体验。
 */
function createMockCloudFetch(expectedToken: string) {
  const tasksMap = new Map<string, MemoTask & { serverUpdatedAt: number }>();
  let storedSettings: (SoundSettings & { serverUpdatedAt: number }) | null = null;
  let serverClock = 1_700_000_000_000;

  return (async (_input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const auth =
      init?.headers && !Array.isArray(init.headers)
        ? (init.headers as Record<string, string>).Authorization
        : '';
    if (auth !== `Bearer ${expectedToken}`) {
      return new Response(JSON.stringify({ ok: false, error: 'Unauthorized' }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const body = init?.body ? JSON.parse(String(init.body)) : {};
    const since = typeof body.since === 'number' ? body.since : 0;
    serverClock += 1000;
    const now = serverClock;

    if (Array.isArray(body.tasks)) {
      for (const incoming of body.tasks as MemoTask[]) {
        const existing = tasksMap.get(incoming.id);
        const shouldReplace =
          !existing ||
          incoming.updatedAt > existing.updatedAt ||
          (incoming.updatedAt === existing.updatedAt &&
            Boolean(incoming.deletedAt) &&
            !existing.deletedAt);
        if (shouldReplace) {
          tasksMap.set(incoming.id, { ...incoming, serverUpdatedAt: now });
        }
      }
    }

    if (body.settings && typeof body.settings.updatedAt === 'number') {
      if (!storedSettings || body.settings.updatedAt > (storedSettings.updatedAt ?? 0)) {
        storedSettings = {
          defaultSoundId: body.settings.defaultSoundId,
          updatedAt: body.settings.updatedAt,
          serverUpdatedAt: now,
        };
      }
    }

    const returnedTasks = Array.from(tasksMap.values())
      .filter((t) => t.serverUpdatedAt > since)
      .map(({ serverUpdatedAt: _s, ...task }) => task);

    const returnedSettings =
      storedSettings && storedSettings.serverUpdatedAt > since
        ? {
            defaultSoundId: storedSettings.defaultSoundId,
            updatedAt: storedSettings.updatedAt,
          }
        : null;

    return new Response(
      JSON.stringify({
        ok: true,
        userId: 'owner',
        serverTime: now,
        tasks: returnedTasks,
        settings: returnedSettings,
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  }) as typeof fetch;
}

describe('跨设备云同步核心体验', () => {
  it('手机写任务并改全局铃声后，电脑能同步读出；电脑打勾/删除后，手机也能同步生效', async () => {
    const cloudFetch = createMockCloudFetch('pm_secret_token');
    const config: SyncConfig = {
      apiUrl: 'https://memo-api.zhoufeiersi.uk',
      token: 'pm_secret_token',
      enabled: true,
    };

    // 1. 手机端新建两条计划并设置全局默认铃声
    let phoneTasks = addTask([], '2026-12-30', '去超市买菜', {
      startTime: '18:00',
      endTime: '18:30',
      remindAtStart: true,
    });
    phoneTasks = addTask(phoneTasks, '2026-12-30', '整理发票');
    let phoneSettings: SoundSettings = {
      defaultSoundId: 'builtin:windbell',
      updatedAt: Date.now(),
    };
    let phoneMeta = {
      ...createDefaultSyncMeta(),
      dirtyTaskIds: phoneTasks.map((t) => t.id),
      dirtySettings: true,
    };

    const phonePush = await exchangeCloudSync({
      config,
      meta: phoneMeta,
      localTasks: phoneTasks,
      localSettings: phoneSettings,
      fetchImpl: cloudFetch,
    });
    expect(phonePush.ok).toBe(true);
    if (!phonePush.ok) return;

    const phoneAfterPush = applySyncExchange({
      latestTasks: phoneTasks,
      latestSettings: phoneSettings,
      latestMeta: phoneMeta,
      exchange: phonePush,
    });
    phoneTasks = phoneAfterPush.tasks;
    phoneSettings = phoneAfterPush.settings;
    phoneMeta = phoneAfterPush.meta;
    expect(phoneMeta.dirtyTaskIds).toHaveLength(0);

    // 2. 全新电脑端首次同步：完整读出手机的任务和全局铃声
    let pcTasks: MemoTask[] = [];
    let pcSettings: SoundSettings = { defaultSoundId: 'builtin:chime', updatedAt: 0 };
    let pcMeta = createDefaultSyncMeta();

    const pcFirstPull = await exchangeCloudSync({
      config,
      meta: pcMeta,
      localTasks: pcTasks,
      localSettings: pcSettings,
      fetchImpl: cloudFetch,
    });
    expect(pcFirstPull.ok).toBe(true);
    if (!pcFirstPull.ok) return;

    const pcAfterPull = applySyncExchange({
      latestTasks: pcTasks,
      latestSettings: pcSettings,
      latestMeta: pcMeta,
      exchange: pcFirstPull,
    });
    pcTasks = pcAfterPull.tasks;
    pcSettings = pcAfterPull.settings;
    pcMeta = pcAfterPull.meta;

    const pcVisible = getTasksForDate(pcTasks, '2026-12-30');
    expect(pcVisible).toHaveLength(2);
    expect(pcVisible[0].title).toBe('去超市买菜');
    expect(pcVisible[0].startTime).toBe('18:00');
    expect(pcSettings.defaultSoundId).toBe('builtin:windbell');

    // 3. 电脑端把第一条打勾划掉、删掉第二条并推上云
    const firstId = pcVisible[0].id;
    const secondId = pcVisible[1].id;
    pcTasks = toggleTask(pcTasks, firstId);
    pcTasks = deleteTask(pcTasks, secondId);
    pcMeta = { ...pcMeta, dirtyTaskIds: [firstId, secondId] };

    const pcPush = await exchangeCloudSync({
      config,
      meta: pcMeta,
      localTasks: pcTasks,
      localSettings: pcSettings,
      fetchImpl: cloudFetch,
    });
    expect(pcPush.ok).toBe(true);

    // 4. 手机端再次同步：看到第一条已打勾，第二条已消失
    const phonePull = await exchangeCloudSync({
      config,
      meta: phoneMeta,
      localTasks: phoneTasks,
      localSettings: phoneSettings,
      fetchImpl: cloudFetch,
    });
    expect(phonePull.ok).toBe(true);
    if (!phonePull.ok) return;

    const phoneFinal = applySyncExchange({
      latestTasks: phoneTasks,
      latestSettings: phoneSettings,
      latestMeta: phoneMeta,
      exchange: phonePull,
    });
    const phoneVisible = getTasksForDate(phoneFinal.tasks, '2026-12-30');
    expect(phoneVisible).toHaveLength(1);
    expect(phoneVisible[0].title).toBe('去超市买菜');
    expect(phoneVisible[0].completed).toBe(true);
  });

  it('双端离线同时改动同一条任务时，较晚的修改胜出且不会被旧版本覆盖', () => {
    const initial = addTask([], '2026-12-30', '原计划');
    const olderEdit = updateTask(initial, initial[0].id, '较早修改');
    const newerEdit = updateTask(olderEdit, initial[0].id, '较晚修改');

    const mergedOnOlderDevice = mergeTasks(olderEdit, newerEdit);
    const mergedOnNewerDevice = mergeTasks(newerEdit, olderEdit);

    expect(mergedOnOlderDevice[0].title).toBe('较晚修改');
    expect(mergedOnNewerDevice[0].title).toBe('较晚修改');
  });
});
