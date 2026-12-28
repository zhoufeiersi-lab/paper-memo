import { FormEvent, useEffect, useState } from 'react';
import { validateTimeRange } from '../storage/taskStorage';
import { CustomSoundMeta } from '../types/sound';
import { MemoTask, TaskScheduleInput } from '../types/task';
import { SoundSelectorRow } from './SoundSelectorRow';

interface TaskEditorModalProps {
  task: MemoTask;
  defaultSoundId: string;
  customSounds: CustomSoundMeta[];
  onSave: (taskId: string, title: string, schedule: TaskScheduleInput) => void;
  onOpenSoundManager: () => void;
  onClose: () => void;
}

export function TaskEditorModal({
  task,
  defaultSoundId,
  customSounds,
  onSave,
  onOpenSoundManager,
  onClose,
}: TaskEditorModalProps) {
  const [title, setTitle] = useState(task.title);
  const [startTime, setStartTime] = useState(task.startTime ?? '');
  const [endTime, setEndTime] = useState(task.endTime ?? '');
  const [remindAtStart, setRemindAtStart] = useState(Boolean(task.remindAtStart));
  const [soundId, setSoundId] = useState<string | undefined>(task.soundId);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  const handleStartTimeChange = (nextStart: string) => {
    const hadStart = Boolean(startTime);
    setStartTime(nextStart);
    setErrorMsg(null);
    if (!nextStart) {
      setEndTime('');
      setRemindAtStart(false);
      setSoundId(undefined);
    } else if (!hadStart) {
      setRemindAtStart(true);
    }
  };

  const handleClearTime = () => {
    setStartTime('');
    setEndTime('');
    setRemindAtStart(false);
    setSoundId(undefined);
    setErrorMsg(null);
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      setErrorMsg('请输入任务内容');
      return;
    }
    const timeErr = validateTimeRange(startTime, endTime);
    if (timeErr) {
      setErrorMsg(timeErr);
      return;
    }

    onSave(task.id, title, {
      startTime: startTime || undefined,
      endTime: endTime || undefined,
      remindAtStart: Boolean(startTime && remindAtStart),
      soundId: startTime && remindAtStart ? soundId : undefined,
    });
    onClose();
  };

  const isReminderEnabled = Boolean(startTime && remindAtStart);

  return (
    <div
      className="calendar-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="编辑计划"
      onClick={onClose}
    >
      <form
        className="editor-sheet"
        onClick={(e) => e.stopPropagation()}
        onSubmit={handleSubmit}
      >
        <div className="editor-header">
          <h2 className="editor-title">修改计划</h2>
          <button
            type="button"
            className="editor-close-icon"
            onClick={onClose}
            aria-label="关闭编辑"
          >
            ×
          </button>
        </div>

        <label className="editor-field">
          <span className="editor-label">任务内容</span>
          <input
            type="text"
            className="editor-text-input"
            value={title}
            onChange={(e) => {
              setTitle(e.target.value);
              setErrorMsg(null);
            }}
            placeholder="写下具体要做的事"
            autoFocus
          />
        </label>

        <div className="editor-field">
          <div className="editor-label-row">
            <span className="editor-label">时间范围（可选）</span>
            {(startTime || endTime) && (
              <button
                type="button"
                className="clear-time-btn"
                onClick={handleClearTime}
              >
                清除时间
              </button>
            )}
          </div>

          <div className="time-range-inputs">
            <label className="time-input-box">
              <span className="time-input-caption">开始</span>
              <input
                type="time"
                className="native-time-input"
                value={startTime}
                onChange={(e) => handleStartTimeChange(e.target.value)}
                aria-label="开始时间"
              />
            </label>
            <span className="time-range-sep">至</span>
            <label className="time-input-box">
              <span className="time-input-caption">结束（选填）</span>
              <input
                type="time"
                className="native-time-input"
                value={endTime}
                disabled={!startTime}
                onChange={(e) => {
                  setEndTime(e.target.value);
                  setErrorMsg(null);
                }}
                aria-label="结束时间"
              />
            </label>
          </div>
        </div>

        <div className="editor-field">
          <span className="editor-label">到点提醒</span>
          <div className="reminder-segmented" role="radiogroup" aria-label="提醒方式">
            <button
              type="button"
              className={`seg-btn ${isReminderEnabled ? 'is-active' : ''}`}
              disabled={!startTime}
              onClick={() => setRemindAtStart(true)}
              aria-pressed={isReminderEnabled}
            >
              开始时提醒
            </button>
            <button
              type="button"
              className={`seg-btn ${!isReminderEnabled ? 'is-active' : ''}`}
              onClick={() => setRemindAtStart(false)}
              aria-pressed={!isReminderEnabled}
            >
              不提醒
            </button>
          </div>
          {!startTime && (
            <p className="editor-hint">选好「开始时间」后，就可以开启到点提醒。</p>
          )}
        </div>

        {isReminderEnabled && (
          <SoundSelectorRow
            value={soundId}
            defaultSoundId={defaultSoundId}
            customSounds={customSounds}
            labelId="editor-sound-label"
            onChange={setSoundId}
            onOpenSoundManager={onOpenSoundManager}
          />
        )}

        {errorMsg && <p className="form-error-hint">{errorMsg}</p>}

        <div className="editor-actions">
          <button type="button" className="calendar-close-btn" onClick={onClose}>
            取消
          </button>
          <button type="submit" className="editor-save-btn">
            保存修改
          </button>
        </div>
      </form>
    </div>
  );
}
