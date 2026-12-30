import {
  BUILTIN_SOUNDS,
  CustomSoundMeta,
  DEFAULT_SOUND_ID,
  isBuiltInSoundId,
  SoundSettings,
} from '../types/sound';
import { StorageLike } from './taskStorage';

export const SOUND_SETTINGS_KEY = 'paper_memo_sound_settings_v1';
export const CUSTOM_SOUNDS_KEY = 'paper_memo_custom_sounds_v1';

const AUDIO_DB_NAME = 'paper_memo_audio_db';
const AUDIO_STORE_NAME = 'audio_blobs';
const AUDIO_DB_VERSION = 1;

function getDefaultStorage(): StorageLike | null {
  if (typeof window === 'undefined' || !window.localStorage) {
    return null;
  }
  return window.localStorage;
}

export function loadSoundSettings(
  storage: StorageLike | null = getDefaultStorage()
): SoundSettings {
  if (!storage) return { defaultSoundId: DEFAULT_SOUND_ID, updatedAt: 0 };
  try {
    const raw = storage.getItem(SOUND_SETTINGS_KEY);
    if (!raw) return { defaultSoundId: DEFAULT_SOUND_ID, updatedAt: 0 };
    const parsed = JSON.parse(raw) as Partial<SoundSettings>;
    if (typeof parsed.defaultSoundId === 'string' && parsed.defaultSoundId.trim()) {
      const updatedAt =
        typeof parsed.updatedAt === 'number' && Number.isFinite(parsed.updatedAt)
          ? Math.floor(parsed.updatedAt)
          : 0;
      return { defaultSoundId: parsed.defaultSoundId, updatedAt };
    }
    return { defaultSoundId: DEFAULT_SOUND_ID, updatedAt: 0 };
  } catch {
    return { defaultSoundId: DEFAULT_SOUND_ID, updatedAt: 0 };
  }
}

export function saveSoundSettings(
  settings: SoundSettings,
  storage: StorageLike | null = getDefaultStorage()
): void {
  if (!storage) return;
  storage.setItem(SOUND_SETTINGS_KEY, JSON.stringify(settings));
}

function isValidCustomSound(item: unknown): item is CustomSoundMeta {
  if (!item || typeof item !== 'object') return false;
  const candidate = item as Record<string, unknown>;
  return (
    typeof candidate.id === 'string' &&
    typeof candidate.name === 'string' &&
    (candidate.source === 'recording' || candidate.source === 'file') &&
    typeof candidate.mimeType === 'string' &&
    typeof candidate.createdAt === 'number'
  );
}

export function loadCustomSounds(
  storage: StorageLike | null = getDefaultStorage()
): CustomSoundMeta[] {
  if (!storage) return [];
  try {
    const raw = storage.getItem(CUSTOM_SOUNDS_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isValidCustomSound);
  } catch {
    return [];
  }
}

export function saveCustomSounds(
  sounds: CustomSoundMeta[],
  storage: StorageLike | null = getDefaultStorage()
): void {
  if (!storage) return;
  storage.setItem(CUSTOM_SOUNDS_KEY, JSON.stringify(sounds));
}

/**
 * 解析任务最终生效的提醒声音 ID：
 * 优先级：任务局部 soundId > 全局 defaultSoundId > 内置清脆叮咚
 */
export function resolveEffectiveSoundId(
  taskSoundId: string | undefined,
  defaultSoundId: string,
  customSounds: ReadonlyArray<Pick<CustomSoundMeta, 'id'>>
): string {
  const customIds = new Set(customSounds.map((s) => s.id));
  const isAvailable = (id?: string): id is string =>
    Boolean(id && (isBuiltInSoundId(id) || customIds.has(id)));

  if (isAvailable(taskSoundId)) {
    return taskSoundId;
  }
  if (isAvailable(defaultSoundId)) {
    return defaultSoundId;
  }
  return DEFAULT_SOUND_ID;
}

export function getSoundDisplayName(
  soundId: string,
  customSounds: ReadonlyArray<Pick<CustomSoundMeta, 'id' | 'name'>>
): string {
  const builtin = BUILTIN_SOUNDS.find((item) => item.id === soundId);
  if (builtin) return builtin.name;
  const custom = customSounds.find((item) => item.id === soundId);
  if (custom) return custom.name;
  return '清脆叮咚';
}

export function createCustomSoundId(source: 'recording' | 'file'): string {
  const suffix =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().slice(0, 8)
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  return `custom:${source}-${suffix}`;
}

function openAudioDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('当前环境不支持本地音频数据库'));
      return;
    }

    const request = indexedDB.open(AUDIO_DB_NAME, AUDIO_DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(AUDIO_STORE_NAME)) {
        db.createObjectStore(AUDIO_STORE_NAME);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('打开音频库失败'));
  });
}

export async function saveAudioBlob(soundId: string, blob: Blob): Promise<void> {
  const db = await openAudioDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(AUDIO_STORE_NAME, 'readwrite');
    tx.objectStore(AUDIO_STORE_NAME).put(blob, soundId);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error ?? new Error('保存音频失败'));
    };
  });
}

export async function getAudioBlob(soundId: string): Promise<Blob | null> {
  const db = await openAudioDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(AUDIO_STORE_NAME, 'readonly');
    const req = tx.objectStore(AUDIO_STORE_NAME).get(soundId);
    req.onsuccess = () => {
      db.close();
      resolve(req.result instanceof Blob ? req.result : null);
    };
    req.onerror = () => {
      db.close();
      reject(req.error ?? new Error('读取音频失败'));
    };
  });
}

export async function deleteAudioBlob(soundId: string): Promise<void> {
  try {
    const db = await openAudioDatabase();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(AUDIO_STORE_NAME, 'readwrite');
      tx.objectStore(AUDIO_STORE_NAME).delete(soundId);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        reject(tx.error ?? new Error('删除音频失败'));
      };
    });
  } catch {
    // 忽略不存在或不支持 IndexedDB 的环境
  }
}
