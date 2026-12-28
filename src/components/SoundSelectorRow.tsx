import { useState } from 'react';
import { playSoundById, stopActiveSound } from '../reminders/soundPlayer';
import { getSoundDisplayName, resolveEffectiveSoundId } from '../storage/soundStorage';
import { BUILTIN_SOUNDS, CustomSoundMeta } from '../types/sound';

interface SoundSelectorRowProps {
  /** 当前任务局部选定的声音 ID；空字符串/undefined 表示跟随全局默认 */
  value?: string;
  defaultSoundId: string;
  customSounds: CustomSoundMeta[];
  disabled?: boolean;
  labelId?: string;
  onChange: (nextSoundId: string | undefined) => void;
  onOpenSoundManager: () => void;
}

export function SoundSelectorRow({
  value,
  defaultSoundId,
  customSounds,
  disabled,
  labelId,
  onChange,
  onOpenSoundManager,
}: SoundSelectorRowProps) {
  const [isPlaying, setIsPlaying] = useState(false);

  const defaultName = getSoundDisplayName(defaultSoundId, customSounds);
  const effectiveId = resolveEffectiveSoundId(value, defaultSoundId, customSounds);

  const handlePreview = async () => {
    if (isPlaying) {
      stopActiveSound();
      setIsPlaying(false);
      return;
    }
    setIsPlaying(true);
    await playSoundById(effectiveId, () => setIsPlaying(false), customSounds);
  };

  return (
    <div className="task-sound-picker">
      <div className="task-sound-top">
        <span className="time-panel-heading" id={labelId}>
          提醒声音（局部优先）
        </span>
        <button
          type="button"
          className="sound-manage-link"
          onClick={onOpenSoundManager}
        >
          + 录音 / 选歌
        </button>
      </div>

      <div className="task-sound-controls">
        <select
          className="sound-select-input"
          value={value ?? ''}
          disabled={disabled}
          aria-labelledby={labelId}
          aria-label="选择本条任务的提醒声音"
          onChange={(e) => {
            const next = e.target.value;
            onChange(next ? next : undefined);
          }}
        >
          <option value="">跟随全局默认（{defaultName}）</option>
          {customSounds.length > 0 && (
            <optgroup label="我的录音与歌曲">
              {customSounds.map((sound) => (
                <option key={sound.id} value={sound.id}>
                  [{sound.source === 'recording' ? '录音' : '歌曲'}] {sound.name}
                </option>
              ))}
            </optgroup>
          )}
          <optgroup label="内置铃声">
            {BUILTIN_SOUNDS.map((sound) => (
              <option key={sound.id} value={sound.id}>
                {sound.name}
              </option>
            ))}
          </optgroup>
        </select>

        <button
          type="button"
          className="sound-mini-btn"
          disabled={disabled || effectiveId === 'builtin:silent'}
          onClick={handlePreview}
        >
          {isPlaying ? '停止' : '试听'}
        </button>
      </div>
    </div>
  );
}
