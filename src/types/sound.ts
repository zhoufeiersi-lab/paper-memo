export type BuiltInSoundId =
  | 'builtin:system'
  | 'builtin:chime'
  | 'builtin:windbell'
  | 'builtin:marimba'
  | 'builtin:triad'
  | 'builtin:silent';

export interface BuiltInSoundOption {
  id: BuiltInSoundId;
  name: string;
  description: string;
}

export const BUILTIN_SOUNDS: BuiltInSoundOption[] = [
  {
    id: 'builtin:chime',
    name: '清脆叮咚',
    description: '轻柔清亮的双音提示',
  },
  {
    id: 'builtin:system',
    name: '系统默认音',
    description: '跟随手机默认通知提示音',
  },
  {
    id: 'builtin:windbell',
    name: '温柔风铃',
    description: '舒缓清透的三音风铃',
  },
  {
    id: 'builtin:marimba',
    name: '木琴轻敲',
    description: '温暖干脆的木质敲击声',
  },
  {
    id: 'builtin:triad',
    name: '活力三连音',
    description: '上扬醒目，不容易错过',
  },
  {
    id: 'builtin:silent',
    name: '仅震动静音',
    description: '弹窗与震动，不播放声音',
  },
];

export const DEFAULT_SOUND_ID: BuiltInSoundId = 'builtin:chime';

export interface CustomSoundMeta {
  id: string;
  name: string;
  source: 'recording' | 'file';
  mimeType: string;
  durationSec?: number;
  /** 安卓原生 MediaStore URI（下一步接入原生后台播放使用） */
  androidUri?: string;
  /** 安卓原生动态通知渠道 ID（下一步接入原生后台播放使用） */
  androidChannelId?: string;
  createdAt: number;
}

export interface SoundSettings {
  defaultSoundId: string;
  /** 最后修改时间戳（毫秒）；0 表示默认初始态，避免新设备覆盖云端设置 */
  updatedAt?: number;
}

export function isBuiltInSoundId(id: string): id is BuiltInSoundId {
  return BUILTIN_SOUNDS.some((item) => item.id === id);
}
