import { StorageLike } from '../storage/taskStorage';

export const SYNC_CONFIG_KEY = 'paper_memo_sync_config_v1';
export const SYNC_META_KEY = 'paper_memo_sync_meta_v1';

const ENV_API_URL =
  typeof import.meta !== 'undefined' &&
  typeof import.meta.env?.VITE_SYNC_API_URL === 'string'
    ? import.meta.env.VITE_SYNC_API_URL
    : '';

export const DEFAULT_SYNC_API_URL = normalizeApiUrl(
  ENV_API_URL || 'https://memo-api.zhoufeiersi.uk'
);

export interface SyncConfig {
  apiUrl: string;
  token: string;
  enabled: boolean;
}

export interface SyncMeta {
  /** 上次同步完成时的云端时间戳；0 代表尚未完成首次全量同步 */
  lastServerTime: number;
  /** 上次同步成功的本机时间戳（毫秒） */
  lastSyncedAt: number | null;
  /** 本机尚未确认推送到云端的任务 ID 列表 */
  dirtyTaskIds: string[];
  /** 本机全局默认声音设置是否有未推送变更 */
  dirtySettings: boolean;
}

function getDefaultStorage(): StorageLike | null {
  if (typeof window === 'undefined' || !window.localStorage) {
    return null;
  }
  return window.localStorage;
}

export function normalizeApiUrl(raw: string): string {
  return raw.trim().replace(/\/+$/, '');
}

export function createDefaultSyncConfig(): SyncConfig {
  return {
    apiUrl: DEFAULT_SYNC_API_URL,
    token: '',
    enabled: false,
  };
}

export function createDefaultSyncMeta(): SyncMeta {
  return {
    lastServerTime: 0,
    lastSyncedAt: null,
    dirtyTaskIds: [],
    dirtySettings: false,
  };
}

export function loadSyncConfig(
  storage: StorageLike | null = getDefaultStorage()
): SyncConfig {
  const fallback = createDefaultSyncConfig();
  if (!storage) return fallback;
  try {
    const raw = storage.getItem(SYNC_CONFIG_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<SyncConfig>;
    const apiUrl =
      typeof parsed.apiUrl === 'string' && parsed.apiUrl.trim()
        ? normalizeApiUrl(parsed.apiUrl)
        : fallback.apiUrl;
    const token = typeof parsed.token === 'string' ? parsed.token.trim() : '';
    const enabled = Boolean(parsed.enabled && token);
    return { apiUrl, token, enabled };
  } catch {
    return fallback;
  }
}

export function saveSyncConfig(
  config: SyncConfig,
  storage: StorageLike | null = getDefaultStorage()
): void {
  if (!storage) return;
  const normalized: SyncConfig = {
    apiUrl: normalizeApiUrl(config.apiUrl) || DEFAULT_SYNC_API_URL,
    token: config.token.trim(),
    enabled: Boolean(config.enabled && config.token.trim()),
  };
  storage.setItem(SYNC_CONFIG_KEY, JSON.stringify(normalized));
}

export function loadSyncMeta(
  storage: StorageLike | null = getDefaultStorage()
): SyncMeta {
  const fallback = createDefaultSyncMeta();
  if (!storage) return fallback;
  try {
    const raw = storage.getItem(SYNC_META_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<SyncMeta>;
    const lastServerTime =
      typeof parsed.lastServerTime === 'number' &&
      Number.isFinite(parsed.lastServerTime) &&
      parsed.lastServerTime >= 0
        ? Math.floor(parsed.lastServerTime)
        : 0;
    const lastSyncedAt =
      typeof parsed.lastSyncedAt === 'number' && Number.isFinite(parsed.lastSyncedAt)
        ? Math.floor(parsed.lastSyncedAt)
        : null;
    const dirtyTaskIds = Array.isArray(parsed.dirtyTaskIds)
      ? Array.from(
          new Set(
            parsed.dirtyTaskIds.filter((id): id is string => typeof id === 'string' && Boolean(id))
          )
        )
      : [];
    const dirtySettings = Boolean(parsed.dirtySettings);
    return { lastServerTime, lastSyncedAt, dirtyTaskIds, dirtySettings };
  } catch {
    return fallback;
  }
}

export function saveSyncMeta(
  meta: SyncMeta,
  storage: StorageLike | null = getDefaultStorage()
): void {
  if (!storage) return;
  storage.setItem(SYNC_META_KEY, JSON.stringify(meta));
}
