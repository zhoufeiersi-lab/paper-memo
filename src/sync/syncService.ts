import { sanitizeTask } from '../storage/taskStorage';
import { SoundSettings } from '../types/sound';
import { MemoTask } from '../types/task';
import { normalizeApiUrl, SyncConfig, SyncMeta } from './syncStorage';

export interface SyncServerResponse {
  ok: boolean;
  userId?: string;
  serverTime?: number;
  tasks?: MemoTask[];
  settings?: SoundSettings | null;
  error?: string;
}

export interface SyncExchangeSuccess {
  ok: true;
  serverTime: number;
  remoteTasks: MemoTask[];
  remoteSettings: SoundSettings | null;
  pushedTaskVersions: Map<string, number>;
  pushedSettingsUpdatedAt: number | null;
}

export interface SyncExchangeFailure {
  ok: false;
  authFailed: boolean;
  error: string;
}

export type SyncExchangeResult = SyncExchangeSuccess | SyncExchangeFailure;

export interface ConnectionTestResult {
  ok: boolean;
  message: string;
}

const SYNC_TIMEOUT_MS = 10_000;
const MAX_PUSH_BATCH = 200;
const CURSOR_OVERLAP_MS = 1_000;

export function isValidSyncUrl(raw: string): boolean {
  try {
    const parsed = new URL(normalizeApiUrl(raw));
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function shouldRemoteTaskWin(local: MemoTask, remote: MemoTask): boolean {
  if (remote.updatedAt > local.updatedAt) return true;
  if (remote.updatedAt < local.updatedAt) return false;
  return Boolean(remote.deletedAt && !local.deletedAt);
}

/**
 * 合并本机与云端任务：按 updatedAt 较新者胜出（同毫秒时删除优先，与服务端 SQL 规则一致）。
 */
export function mergeTasks(
  localTasks: ReadonlyArray<MemoTask>,
  remoteTasks: ReadonlyArray<MemoTask>
): MemoTask[] {
  const byId = new Map<string, MemoTask>();

  for (const task of localTasks) {
    byId.set(task.id, sanitizeTask(task));
  }

  for (const rawRemote of remoteTasks) {
    const remote = sanitizeTask(rawRemote);
    const existing = byId.get(remote.id);
    if (!existing || shouldRemoteTaskWin(existing, remote)) {
      byId.set(remote.id, remote);
    }
  }

  return Array.from(byId.values()).sort((a, b) => {
    if (a.createdAt !== b.createdAt) return a.createdAt - b.createdAt;
    return a.id.localeCompare(b.id);
  });
}

export function mergeSoundSettings(
  local: SoundSettings,
  remote: SoundSettings | null
): SoundSettings {
  if (!remote || typeof remote.defaultSoundId !== 'string' || !remote.defaultSoundId.trim()) {
    return local;
  }
  const localUpdatedAt = local.updatedAt ?? 0;
  const remoteUpdatedAt = remote.updatedAt ?? 0;
  if (remoteUpdatedAt > localUpdatedAt) {
    return {
      defaultSoundId: remote.defaultSoundId,
      updatedAt: remoteUpdatedAt,
    };
  }
  return local;
}

async function fetchJsonWithTimeout(
  url: string,
  init: RequestInit,
  fetchImpl: typeof fetch = fetch
): Promise<{ status: number; data: SyncServerResponse | null }> {
  const controller = new AbortController();
  const timer = globalThis.setTimeout(() => controller.abort(), SYNC_TIMEOUT_MS);
  try {
    const response = await fetchImpl(url, {
      ...init,
      signal: controller.signal,
    });
    let data: SyncServerResponse | null = null;
    try {
      data = (await response.json()) as SyncServerResponse;
    } catch {
      data = null;
    }
    return { status: response.status, data };
  } finally {
    globalThis.clearTimeout(timer);
  }
}

function toFriendlyNetworkError(error: unknown): string {
  if (error instanceof DOMException && error.name === 'AbortError') {
    return '连接云端超时，数据已安全保存在本机，稍后会自动重试';
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return '当前处于离线状态，数据已保存在本机，联网后自动同步';
  }
  return '暂时连不上云端服务，数据已保存在本机，稍后会自动重试';
}

/**
 * 测试同步地址可达性与个人口令是否正确（不会改动云端数据）。
 */
export async function testSyncConnection(
  rawApiUrl: string,
  rawToken: string,
  fetchImpl: typeof fetch = fetch
): Promise<ConnectionTestResult> {
  const apiUrl = normalizeApiUrl(rawApiUrl);
  const token = rawToken.trim();

  if (!isValidSyncUrl(apiUrl)) {
    return { ok: false, message: '云端地址格式不正确，需要以 https:// 开头' };
  }
  if (!token) {
    return { ok: false, message: '请先输入个人同步口令' };
  }

  try {
    const health = await fetchJsonWithTimeout(
      `${apiUrl}/api/health`,
      { method: 'GET' },
      fetchImpl
    );
    if (health.status !== 200 || !health.data?.ok) {
      return { ok: false, message: '云端服务状态异常，请确认地址是否正确' };
    }

    const authCheck = await fetchJsonWithTimeout(
      `${apiUrl}/api/sync?since=9999999999999`,
      {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${token}`,
        },
      },
      fetchImpl
    );

    if (authCheck.status === 401) {
      return { ok: false, message: '同步口令不正确，请核对后再试' };
    }
    if (authCheck.status === 503) {
      return { ok: false, message: '云端尚未配置 SYNC_TOKEN 密钥' };
    }
    if (authCheck.status !== 200 || !authCheck.data?.ok) {
      return {
        ok: false,
        message: authCheck.data?.error || `云端返回异常（${authCheck.status}）`,
      };
    }

    return { ok: true, message: '连接正常，口令校验通过' };
  } catch (error) {
    return { ok: false, message: toFriendlyNetworkError(error) };
  }
}

/**
 * 执行一次双向同步（先推送本机待同步变更，再拉取云端增量变更）。
 * 首次同步（lastServerTime === 0）会自动分批推送本机全部任务并全量拉取云端任务。
 */
export async function exchangeCloudSync(params: {
  config: SyncConfig;
  meta: SyncMeta;
  localTasks: ReadonlyArray<MemoTask>;
  localSettings: SoundSettings;
  fetchImpl?: typeof fetch;
}): Promise<SyncExchangeResult> {
  const { config, meta, localTasks, localSettings, fetchImpl = fetch } = params;
  const apiUrl = normalizeApiUrl(config.apiUrl);
  const token = config.token.trim();

  if (!config.enabled || !token || !isValidSyncUrl(apiUrl)) {
    return { ok: false, authFailed: false, error: '云同步尚未开启' };
  }

  const isInitialSync = meta.lastServerTime === 0;
  const dirtySet = new Set(meta.dirtyTaskIds);
  const tasksToPush = isInitialSync
    ? localTasks.map(sanitizeTask)
    : localTasks.filter((task) => dirtySet.has(task.id)).map(sanitizeTask);

  const settingsUpdatedAt = localSettings.updatedAt ?? 0;
  const settingsToPush =
    (isInitialSync && settingsUpdatedAt > 0) || (meta.dirtySettings && settingsUpdatedAt > 0)
      ? {
          defaultSoundId: localSettings.defaultSoundId,
          updatedAt: settingsUpdatedAt,
        }
      : null;

  const pushedTaskVersions = new Map<string, number>();
  for (const task of tasksToPush) {
    pushedTaskVersions.set(task.id, task.updatedAt);
  }
  const pushedSettingsUpdatedAt = settingsToPush ? settingsToPush.updatedAt : null;

  const since = isInitialSync
    ? 0
    : Math.max(0, meta.lastServerTime - CURSOR_OVERLAP_MS);

  // 分批推送，避免首次全量上传超过单次接口上限
  const batches: MemoTask[][] = [];
  if (tasksToPush.length === 0) {
    batches.push([]);
  } else {
    for (let i = 0; i < tasksToPush.length; i += MAX_PUSH_BATCH) {
      batches.push(tasksToPush.slice(i, i + MAX_PUSH_BATCH));
    }
  }

  const accumulatedRemoteTasks: MemoTask[] = [];
  let latestRemoteSettings: SoundSettings | null = null;
  let latestServerTime = meta.lastServerTime;

  try {
    for (let idx = 0; idx < batches.length; idx++) {
      const isLastBatch = idx === batches.length - 1;
      const payload = {
        since: isLastBatch ? since : 9_999_999_999_999,
        tasks: batches[idx],
        ...(idx === 0 && settingsToPush ? { settings: settingsToPush } : {}),
      };

      const { status, data } = await fetchJsonWithTimeout(
        `${apiUrl}/api/sync`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify(payload),
        },
        fetchImpl
      );

      if (status === 401) {
        return {
          ok: false,
          authFailed: true,
          error: '同步口令不正确，请点击「云同步」重新核对',
        };
      }
      if (status !== 200 || !data?.ok) {
        return {
          ok: false,
          authFailed: false,
          error: data?.error || `同步失败（状态码 ${status}）`,
        };
      }

      if (typeof data.serverTime === 'number' && data.serverTime > latestServerTime) {
        latestServerTime = data.serverTime;
      }
      if (isLastBatch) {
        if (Array.isArray(data.tasks)) {
          accumulatedRemoteTasks.push(...data.tasks);
        }
        if (data.settings) {
          latestRemoteSettings = data.settings;
        }
      }
    }

    return {
      ok: true,
      serverTime: latestServerTime || Date.now(),
      remoteTasks: accumulatedRemoteTasks,
      remoteSettings: latestRemoteSettings,
      pushedTaskVersions,
      pushedSettingsUpdatedAt,
    };
  } catch (error) {
    return {
      ok: false,
      authFailed: false,
      error: toFriendlyNetworkError(error),
    };
  }
}

/**
 * 将一次成功的云同步结果安全合并到当前最新本机状态中：
 * 若在网络请求期间用户又编辑了某条任务，保留用户新编辑且维持其 dirty 状态以便下次补推。
 */
export function applySyncExchange(params: {
  latestTasks: ReadonlyArray<MemoTask>;
  latestSettings: SoundSettings;
  latestMeta: SyncMeta;
  exchange: SyncExchangeSuccess;
  nowMs?: number;
}): {
  tasks: MemoTask[];
  settings: SoundSettings;
  meta: SyncMeta;
} {
  const { latestTasks, latestSettings, latestMeta, exchange, nowMs = Date.now() } = params;
  const mergedTasks = mergeTasks(latestTasks, exchange.remoteTasks);
  const mergedSettings = mergeSoundSettings(latestSettings, exchange.remoteSettings);

  const latestTaskById = new Map(latestTasks.map((task) => [task.id, task]));
  const remainingDirtyIds = latestMeta.dirtyTaskIds.filter((id) => {
    const pushedVersion = exchange.pushedTaskVersions.get(id);
    if (pushedVersion === undefined) return true;
    const current = latestTaskById.get(id);
    return current !== undefined && current.updatedAt > pushedVersion;
  });

  const currentSettingsUpdatedAt = latestSettings.updatedAt ?? 0;
  const remainingDirtySettings =
    latestMeta.dirtySettings &&
    (exchange.pushedSettingsUpdatedAt === null ||
      currentSettingsUpdatedAt > exchange.pushedSettingsUpdatedAt);

  return {
    tasks: mergedTasks,
    settings: mergedSettings,
    meta: {
      lastServerTime: Math.max(latestMeta.lastServerTime, exchange.serverTime),
      lastSyncedAt: nowMs,
      dirtyTaskIds: remainingDirtyIds,
      dirtySettings: remainingDirtySettings,
    },
  };
}
