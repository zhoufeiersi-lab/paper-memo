import { type PluginListenerHandle } from '@capacitor/core';
import { getAudioBlob } from '../storage/soundStorage';
import { BuiltInSoundId, CustomSoundMeta, isBuiltInSoundId } from '../types/sound';
import { CustomSound } from './customSoundPlugin';
import { isNativeAndroid } from './nativeNotifications';

interface ToneStep {
  freq: number;
  start: number;
  duration: number;
  type?: OscillatorType;
  gain?: number;
}

const BUILTIN_MELODIES: Record<Exclude<BuiltInSoundId, 'builtin:silent'>, ToneStep[]> = {
  'builtin:chime': [
    { freq: 659.25, start: 0, duration: 0.17, type: 'sine', gain: 0.18 }, // E5
    { freq: 880, start: 0.19, duration: 0.3, type: 'sine', gain: 0.18 }, // A5
  ],
  'builtin:system': [
    { freq: 587.33, start: 0, duration: 0.14, type: 'triangle', gain: 0.16 }, // D5
    { freq: 783.99, start: 0.15, duration: 0.24, type: 'triangle', gain: 0.16 }, // G5
  ],
  'builtin:windbell': [
    { freq: 783.99, start: 0, duration: 0.24, type: 'sine', gain: 0.14 }, // G5
    { freq: 987.77, start: 0.16, duration: 0.26, type: 'sine', gain: 0.14 }, // B5
    { freq: 1174.66, start: 0.34, duration: 0.42, type: 'sine', gain: 0.15 }, // D6
  ],
  'builtin:marimba': [
    { freq: 523.25, start: 0, duration: 0.11, type: 'triangle', gain: 0.2 }, // C5
    { freq: 659.25, start: 0.13, duration: 0.11, type: 'triangle', gain: 0.2 }, // E5
    { freq: 783.99, start: 0.26, duration: 0.18, type: 'triangle', gain: 0.2 }, // G5
  ],
  'builtin:triad': [
    { freq: 659.25, start: 0, duration: 0.12, type: 'sine', gain: 0.18 }, // E5
    { freq: 830.61, start: 0.13, duration: 0.12, type: 'sine', gain: 0.18 }, // G#5
    { freq: 987.77, start: 0.26, duration: 0.14, type: 'sine', gain: 0.18 }, // B5
    { freq: 1318.51, start: 0.42, duration: 0.32, type: 'sine', gain: 0.2 }, // E6
  ],
};

let activeAudioEl: HTMLAudioElement | null = null;
let activeObjectUrl: string | null = null;
let activeToneTimer: number | null = null;
let activeNativeEndedHandle: PluginListenerHandle | null = null;

export function stopActiveSound(): void {
  if (activeToneTimer !== null && typeof window !== 'undefined') {
    window.clearTimeout(activeToneTimer);
    activeToneTimer = null;
  }

  if (activeAudioEl) {
    activeAudioEl.pause();
    activeAudioEl.currentTime = 0;
    activeAudioEl = null;
  }

  if (activeObjectUrl) {
    URL.revokeObjectURL(activeObjectUrl);
    activeObjectUrl = null;
  }

  if (activeNativeEndedHandle) {
    void activeNativeEndedHandle.remove().catch(() => undefined);
    activeNativeEndedHandle = null;
  }

  if (isNativeAndroid()) {
    void CustomSound.stopAudio().catch(() => undefined);
  }
}

export function playBuiltInSound(
  soundId: BuiltInSoundId,
  onEnded?: () => void
): void {
  stopActiveSound();

  if (soundId === 'builtin:silent') {
    onEnded?.();
    return;
  }

  if (typeof window === 'undefined') {
    onEnded?.();
    return;
  }

  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;
  if (!AudioCtx) {
    onEnded?.();
    return;
  }

  try {
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const notes = BUILTIN_MELODIES[soundId] ?? BUILTIN_MELODIES['builtin:chime'];
    let maxEnd = 0;

    for (const note of notes) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = note.type ?? 'sine';
      osc.frequency.setValueAtTime(note.freq, now + note.start);

      const peak = note.gain ?? 0.16;
      gain.gain.setValueAtTime(0.001, now + note.start);
      gain.gain.exponentialRampToValueAtTime(peak, now + note.start + 0.018);
      gain.gain.exponentialRampToValueAtTime(0.001, now + note.start + note.duration);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + note.start);
      osc.stop(now + note.start + note.duration + 0.03);

      maxEnd = Math.max(maxEnd, note.start + note.duration);
    }

    activeToneTimer = window.setTimeout(() => {
      activeToneTimer = null;
      void ctx.close().catch(() => undefined);
      onEnded?.();
    }, Math.ceil((maxEnd + 0.12) * 1000));
  } catch {
    onEnded?.();
  }
}

/**
 * 播放任意提醒声音（内置合成音；安卓端优先通过原生 MediaPlayer 播放 MediaStore 录音/歌曲；网页端读 IndexedDB）
 */
export async function playSoundById(
  soundId: string,
  onEnded?: () => void,
  customSounds: ReadonlyArray<CustomSoundMeta> = []
): Promise<boolean> {
  stopActiveSound();

  if (isBuiltInSoundId(soundId)) {
    playBuiltInSound(soundId, onEnded);
    return true;
  }

  const meta = customSounds.find((item) => item.id === soundId);
  if (isNativeAndroid() && meta?.androidUri) {
    try {
      const handle = await CustomSound.addListener('audioEnded', () => {
        if (activeNativeEndedHandle === handle) {
          void handle.remove().catch(() => undefined);
          activeNativeEndedHandle = null;
        }
        onEnded?.();
      });
      activeNativeEndedHandle = handle;
      await CustomSound.playUri({ contentUri: meta.androidUri });
      return true;
    } catch {
      stopActiveSound();
      onEnded?.();
      return false;
    }
  }

  try {
    const blob = await getAudioBlob(soundId);
    if (!blob) {
      playBuiltInSound('builtin:chime', onEnded);
      return false;
    }

    const url = URL.createObjectURL(blob);
    const audio = new Audio(url);
    activeAudioEl = audio;
    activeObjectUrl = url;

    const cleanup = () => {
      if (activeAudioEl === audio) {
        activeAudioEl = null;
      }
      if (activeObjectUrl === url) {
        URL.revokeObjectURL(url);
        activeObjectUrl = null;
      }
      onEnded?.();
    };

    audio.onended = cleanup;
    audio.onerror = cleanup;
    await audio.play();
    return true;
  } catch {
    stopActiveSound();
    onEnded?.();
    return false;
  }
}
