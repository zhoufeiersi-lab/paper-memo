import { FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import { DatePickerModal } from './components/DatePickerModal';
import { ReminderBanner } from './components/ReminderBanner';
import { SoundSelectorRow } from './components/SoundSelectorRow';
import { SoundSettingsModal } from './components/SoundSettingsModal';
import { TaskEditorModal } from './components/TaskEditorModal';
import {
  checkAndroidNotificationPermissions,
  initAndroidNotificationChannel,
  listenAndroidNotificationActions,
  NativePermissionOverview,
  requestAndroidNotificationPermissions,
  syncAndroidReminders,
} from './reminders/nativeNotifications';
import {
  findDueReminders,
  getReminderInstanceKey,
} from './reminders/reminderService';
import { playSoundById, stopActiveSound } from './reminders/soundPlayer';
import {
  getSoundDisplayName,
  loadCustomSounds,
  loadSoundSettings,
  resolveEffectiveSoundId,
  saveCustomSounds,
  saveSoundSettings,
} from './storage/soundStorage';
import {
  addTask,
  deleteTask,
  formatTimeRange,
  getTasksForDate,
  loadTasks,
  saveTasks,
  toggleTask,
  updateTask,
  validateTimeRange,
} from './storage/taskStorage';
import { CustomSoundMeta, DEFAULT_SOUND_ID, SoundSettings } from './types/sound';
import { MemoTask, TaskScheduleInput } from './types/task';
import { getDateHeaderInfo, getTodayKey, shiftDateKey } from './utils/date';
import './styles/notebook.css';

export function App() {
  const [selectedDate, setSelectedDate] = useState<string>(() => getTodayKey());
  const [tasks, setTasks] = useState<MemoTask[]>(() => loadTasks());
  const [soundSettings, setSoundSettings] = useState<SoundSettings>(() =>
    loadSoundSettings()
  );
  const [customSounds, setCustomSounds] = useState<CustomSoundMeta[]>(() =>
    loadCustomSounds()
  );

  // 底部新建栏状态
  const [draftTitle, setDraftTitle] = useState('');
  const [isTimePanelOpen, setIsTimePanelOpen] = useState(false);
  const [draftStartTime, setDraftStartTime] = useState('');
  const [draftEndTime, setDraftEndTime] = useState('');
  const [draftRemindAtStart, setDraftRemindAtStart] = useState(false);
  const [draftSoundId, setDraftSoundId] = useState<string | undefined>(undefined);
  const [composerError, setComposerError] = useState<string | null>(null);

  // 弹窗与提醒状态
  const [editingTask, setEditingTask] = useState<MemoTask | null>(null);
  const [isCalendarOpen, setIsCalendarOpen] = useState(false);
  const [isSoundModalOpen, setIsSoundModalOpen] = useState(false);
  const [activeReminder, setActiveReminder] = useState<MemoTask | null>(null);
  const [nativePerm, setNativePerm] = useState<NativePermissionOverview>({
    isNative: false,
    displayGranted: true,
    exactAlarmGranted: true,
  });
  const notifiedKeysRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    saveTasks(tasks);
  }, [tasks]);

  useEffect(() => {
    saveSoundSettings(soundSettings);
  }, [soundSettings]);

  useEffect(() => {
    saveCustomSounds(customSounds);
  }, [customSounds]);

  useEffect(() => {
    void syncAndroidReminders(
      tasks,
      soundSettings.defaultSoundId,
      customSounds
    ).catch(() => undefined);
  }, [tasks, soundSettings.defaultSoundId, customSounds]);

  // 安卓端初始化系统通知渠道、权限检查与通知快捷完成监听
  useEffect(() => {
    let active = true;
    let actionListenerCleanup: (() => void) | null = null;

    const setupNative = async () => {
      try {
        await initAndroidNotificationChannel();
        const status = await checkAndroidNotificationPermissions();
        if (active) {
          setNativePerm(status);
        }
        const handle = await listenAndroidNotificationActions((taskId) => {
          setTasks((prev) =>
            prev.map((task) =>
              task.id === taskId ? { ...task, completed: true } : task
            )
          );
        });
        if (handle) {
          actionListenerCleanup = () => {
            void handle.remove();
          };
        }
      } catch {
        // 网页预览或无权限时静默降级
      }
    };

    void setupNative();
    return () => {
      active = false;
      actionListenerCleanup?.();
    };
  }, []);

  // 每秒检查一次是否到达提醒时间，并按「局部 > 全局」优先级播放对应声音
  useEffect(() => {
    const checkReminders = () => {
      const dueTasks = findDueReminders(tasks, new Date(), notifiedKeysRef.current);
      if (dueTasks.length === 0) return;

      for (const item of dueTasks) {
        notifiedKeysRef.current.add(getReminderInstanceKey(item));
      }

      const firstDue = dueTasks[0];
      setActiveReminder(firstDue);

      const effectiveSoundId = resolveEffectiveSoundId(
        firstDue.soundId,
        soundSettings.defaultSoundId,
        customSounds
      );
      void playSoundById(effectiveSoundId, undefined, customSounds);
    };

    checkReminders();
    const timerId = window.setInterval(checkReminders, 1000);
    return () => window.clearInterval(timerId);
  }, [tasks, soundSettings.defaultSoundId, customSounds]);

  const dateInfo = useMemo(() => getDateHeaderInfo(selectedDate), [selectedDate]);
  const dayTasks = useMemo(
    () => getTasksForDate(tasks, selectedDate),
    [tasks, selectedDate]
  );
  const taskDates = useMemo(() => new Set(tasks.map((t) => t.date)), [tasks]);

  const completedCount = useMemo(
    () => dayTasks.filter((item) => item.completed).length,
    [dayTasks]
  );

  const draftTimeSummary = useMemo(
    () => formatTimeRange(draftStartTime, draftEndTime),
    [draftStartTime, draftEndTime]
  );

  const handleDraftStartChange = (nextStart: string) => {
    const hadStart = Boolean(draftStartTime);
    setDraftStartTime(nextStart);
    setComposerError(null);
    if (!nextStart) {
      setDraftEndTime('');
      setDraftRemindAtStart(false);
      setDraftSoundId(undefined);
    } else if (!hadStart) {
      setDraftRemindAtStart(true);
    }
  };

  const resetDraftSchedule = () => {
    setDraftStartTime('');
    setDraftEndTime('');
    setDraftRemindAtStart(false);
    setDraftSoundId(undefined);
    setComposerError(null);
  };

  const handleAddTask = (e: FormEvent) => {
    e.preventDefault();
    if (!draftTitle.trim()) return;

    const timeErr = validateTimeRange(draftStartTime, draftEndTime);
    if (timeErr) {
      setComposerError(timeErr);
      setIsTimePanelOpen(true);
      return;
    }

    setTasks((prev) =>
      addTask(prev, selectedDate, draftTitle, {
        startTime: draftStartTime || undefined,
        endTime: draftEndTime || undefined,
        remindAtStart: Boolean(draftStartTime && draftRemindAtStart),
        soundId: draftStartTime && draftRemindAtStart ? draftSoundId : undefined,
      })
    );
    setDraftTitle('');
    resetDraftSchedule();
    setIsTimePanelOpen(false);
  };

  const handleSaveTaskEdit = (
    taskId: string,
    title: string,
    schedule: TaskScheduleInput
  ) => {
    setTasks((prev) => updateTask(prev, taskId, title, schedule));
  };

  const handleDateChange = (nextDate: string) => {
    if (!nextDate) return;
    setSelectedDate(nextDate);
    setEditingTask(null);
  };

  const handleCompleteFromBanner = (taskId: string) => {
    stopActiveSound();
    setTasks((prev) =>
      prev.map((task) =>
        task.id === taskId ? { ...task, completed: true } : task
      )
    );
    setActiveReminder(null);
  };

  const handleDismissBanner = () => {
    stopActiveSound();
    setActiveReminder(null);
  };

  const handleAddCustomSound = (meta: CustomSoundMeta) => {
    setCustomSounds((prev) => [meta, ...prev]);
  };

  const handleDeleteCustomSound = (soundId: string) => {
    setCustomSounds((prev) => prev.filter((item) => item.id !== soundId));
    setSoundSettings((prev) =>
      prev.defaultSoundId === soundId
        ? { defaultSoundId: DEFAULT_SOUND_ID }
        : prev
    );
    setTasks((prev) =>
      prev.map((task) =>
        task.soundId === soundId ? { ...task, soundId: undefined } : task
      )
    );
    setDraftSoundId((prev) => (prev === soundId ? undefined : prev));
  };

  const handleEnableAndroidNotifications = async () => {
    try {
      const nextStatus = await requestAndroidNotificationPermissions();
      setNativePerm(nextStatus);
      if (nextStatus.displayGranted) {
        await syncAndroidReminders(
          tasks,
          soundSettings.defaultSoundId,
          customSounds
        );
      }
    } catch {
      // 忽略系统设置取消
    }
  };

  const needsAndroidPermission =
    nativePerm.isNative && (!nativePerm.displayGranted || !nativePerm.exactAlarmGranted);

  const isDraftReminderOn = Boolean(draftStartTime && draftRemindAtStart);

  return (
    <div className="app-stage">
      <main className="notebook-shell" aria-label="每日备忘录笔记本">
        {/* 仿微信顶部到点提醒横幅 */}
        {activeReminder && (
          <ReminderBanner
            task={activeReminder}
            onComplete={handleCompleteFromBanner}
            onDismiss={handleDismissBanner}
          />
        )}

        {/* 顶部日期页眉 */}
        <header className="notebook-header">
          <div className="date-nav-row">
            <button
              type="button"
              className="nav-arrow-btn"
              onClick={() => handleDateChange(shiftDateKey(selectedDate, -1))}
              aria-label="前一天"
              title="前一天"
            >
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M15 18l-6-6 6-6" />
              </svg>
            </button>

            <button
              type="button"
              className="date-picker-trigger"
              onClick={() => setIsCalendarOpen(true)}
              title="点击选择任意日期"
              aria-label="点击选择任意日期"
            >
              <div className="date-main-line">
                <span className="date-title">{dateInfo.monthDayText}</span>
                {dateInfo.relativeTag && (
                  <span className="date-relative-tag">{dateInfo.relativeTag}</span>
                )}
              </div>
              <div className="date-sub-line">
                <span>{dateInfo.weekdayText}</span>
                <span>· 点此选日期 ▾</span>
              </div>
            </button>

            <button
              type="button"
              className="nav-arrow-btn"
              onClick={() => handleDateChange(shiftDateKey(selectedDate, 1))}
              aria-label="后一天"
              title="后一天"
            >
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M9 18l6-6-6-6" />
              </svg>
            </button>
          </div>

          <div className="header-meta-row">
            <div className="progress-summary">
              {dayTasks.length === 0 ? (
                <span>本页暂无计划</span>
              ) : (
                <span>
                  共 {dayTasks.length} 项 · 已划掉 <strong>{completedCount}</strong> 项
                </span>
              )}
            </div>

            <div className="header-right-actions">
              {!dateInfo.isToday && (
                <button
                  type="button"
                  className="back-today-btn"
                  onClick={() => handleDateChange(getTodayKey())}
                >
                  回到今天
                </button>
              )}
              <button
                type="button"
                className="sound-header-btn"
                onClick={() => setIsSoundModalOpen(true)}
                title="设置全局提醒铃声、录音或选择歌曲"
                aria-label="提醒声音设置"
              >
                <svg
                  width="14"
                  height="14"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M9 18V5l12-2v13" />
                  <circle cx="6" cy="18" r="3" />
                  <circle cx="18" cy="16" r="3" />
                </svg>
                <span>声音</span>
              </button>
            </div>
          </div>

          {needsAndroidPermission && (
            <div className="android-perm-bar">
              <span className="android-perm-text">
                {!nativePerm.displayGranted
                  ? '开启通知权限，锁屏/退后台也能像微信一样弹窗提醒'
                  : '开启“闹钟和提醒”权限，确保按点准时弹窗'}
              </span>
              <button
                type="button"
                className="android-perm-btn"
                onClick={handleEnableAndroidNotifications}
              >
                去开启
              </button>
            </div>
          )}
        </header>

        {/* 纸质横线清单主体 */}
        <section className="notebook-paper" aria-label="当日计划清单">
          {dayTasks.length === 0 ? (
            <div className="empty-paper-state">
              <p className="empty-paper-title">
                {dateInfo.isToday ? '今天还没有写下计划' : `${dateInfo.monthDayText} 还没有计划`}
              </p>
              <p className="empty-paper-desc">
                在下方写下你要做的事，还可以选填时间范围、开启提醒或录一段专属提醒语音。
              </p>
            </div>
          ) : (
            <ul className="task-list">
              {dayTasks.map((task) => {
                const timeRangeText = formatTimeRange(task.startTime, task.endTime);
                const localSoundName =
                  task.remindAtStart && task.soundId
                    ? getSoundDisplayName(task.soundId, customSounds)
                    : null;

                return (
                  <li
                    key={task.id}
                    className={`task-row ${task.completed ? 'is-completed' : ''}`}
                  >
                    <button
                      type="button"
                      className="check-btn"
                      onClick={() => setTasks((prev) => toggleTask(prev, task.id))}
                      aria-label={task.completed ? `取消完成：${task.title}` : `标记完成：${task.title}`}
                      aria-pressed={task.completed}
                    >
                      <span className="check-box">
                        {task.completed && (
                          <svg
                            width="15"
                            height="15"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="#ffffff"
                            strokeWidth="3.2"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          >
                            <polyline points="20 6 9 17 4 12" />
                          </svg>
                        )}
                      </span>
                    </button>

                    <div className="task-content-wrap">
                      <button
                        type="button"
                        className="task-title-btn"
                        onClick={() => setEditingTask(task)}
                        title="点击修改计划、时间或提醒声音"
                      >
                        <span className="task-title-text">{task.title}</span>
                        {timeRangeText && (
                          <span className="task-meta-line">
                            <span className="task-time-chip">{timeRangeText}</span>
                            {task.remindAtStart ? (
                              <span className="task-remind-chip is-on">开始时提醒</span>
                            ) : (
                              <span className="task-remind-chip is-off">不提醒</span>
                            )}
                            {localSoundName && (
                              <span className="task-sound-chip">
                                ♪ {localSoundName}
                              </span>
                            )}
                          </span>
                        )}
                      </button>
                    </div>

                    <button
                      type="button"
                      className="delete-btn"
                      onClick={() => setTasks((prev) => deleteTask(prev, task.id))}
                      aria-label={`删除：${task.title}`}
                      title="删除"
                    >
                      <svg
                        width="18"
                        height="18"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      >
                        <line x1="18" y1="6" x2="6" y2="18" />
                        <line x1="6" y1="6" x2="18" y2="18" />
                      </svg>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          <div className="paper-filler" aria-hidden="true" />
        </section>

        {/* 底部快速记事栏（含可选时间、提醒开关与局部声音设置） */}
        <footer className="composer-bar">
          {isTimePanelOpen && (
            <div className="composer-time-panel" aria-label="设置时间范围与提醒">
              <div className="time-panel-top">
                <span className="time-panel-heading">时间范围（选填）</span>
                {(draftStartTime || draftEndTime) && (
                  <button
                    type="button"
                    className="clear-time-btn"
                    onClick={resetDraftSchedule}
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
                    value={draftStartTime}
                    onChange={(e) => handleDraftStartChange(e.target.value)}
                    aria-label="新建任务开始时间"
                  />
                </label>
                <span className="time-range-sep">至</span>
                <label className="time-input-box">
                  <span className="time-input-caption">结束（选填）</span>
                  <input
                    type="time"
                    className="native-time-input"
                    value={draftEndTime}
                    disabled={!draftStartTime}
                    onChange={(e) => {
                      setDraftEndTime(e.target.value);
                      setComposerError(null);
                    }}
                    aria-label="新建任务结束时间"
                  />
                </label>
              </div>

              <div className="time-panel-remind-row">
                <span className="time-panel-heading">提醒方式</span>
                <div className="reminder-segmented is-compact" role="radiogroup" aria-label="新建任务提醒方式">
                  <button
                    type="button"
                    className={`seg-btn ${isDraftReminderOn ? 'is-active' : ''}`}
                    disabled={!draftStartTime}
                    onClick={() => setDraftRemindAtStart(true)}
                    aria-pressed={isDraftReminderOn}
                  >
                    开始时提醒
                  </button>
                  <button
                    type="button"
                    className={`seg-btn ${!isDraftReminderOn ? 'is-active' : ''}`}
                    onClick={() => setDraftRemindAtStart(false)}
                    aria-pressed={!isDraftReminderOn}
                  >
                    不提醒
                  </button>
                </div>
              </div>

              {isDraftReminderOn && (
                <SoundSelectorRow
                  value={draftSoundId}
                  defaultSoundId={soundSettings.defaultSoundId}
                  customSounds={customSounds}
                  labelId="composer-sound-label"
                  onChange={setDraftSoundId}
                  onOpenSoundManager={() => setIsSoundModalOpen(true)}
                />
              )}

              {composerError && <p className="form-error-hint">{composerError}</p>}
            </div>
          )}

          <div className="composer-toolbar">
            <button
              type="button"
              className={`time-toggle-pill ${isTimePanelOpen || draftTimeSummary ? 'is-highlighted' : ''}`}
              onClick={() => setIsTimePanelOpen((open) => !open)}
              aria-expanded={isTimePanelOpen}
            >
              <svg
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <circle cx="12" cy="12" r="9" />
                <polyline points="12 7 12 12 15 14" />
              </svg>
              {draftTimeSummary ? (
                <span>
                  {draftTimeSummary} ·{' '}
                  {draftRemindAtStart
                    ? draftSoundId
                      ? `专属：${getSoundDisplayName(draftSoundId, customSounds)}`
                      : '开始时提醒'
                    : '不提醒'}
                </span>
              ) : (
                <span>{isTimePanelOpen ? '收起时间设置' : '设时间 / 提醒（可选）'}</span>
              )}
            </button>
          </div>

          <form className="composer-form" onSubmit={handleAddTask}>
            <input
              type="text"
              className="composer-input"
              value={draftTitle}
              onChange={(e) => setDraftTitle(e.target.value)}
              placeholder={
                dateInfo.isToday
                  ? '写下今天要做的事...'
                  : `写下 ${dateInfo.monthDayText} 要做的事...`
              }
              aria-label="新增计划内容"
            />
            <button
              type="submit"
              className="composer-submit-btn"
              disabled={!draftTitle.trim()}
            >
              记下来
            </button>
          </form>
        </footer>

        {isCalendarOpen && (
          <DatePickerModal
            selectedDate={selectedDate}
            taskDates={taskDates}
            onSelectDate={handleDateChange}
            onClose={() => setIsCalendarOpen(false)}
          />
        )}

        {editingTask && (
          <TaskEditorModal
            task={editingTask}
            defaultSoundId={soundSettings.defaultSoundId}
            customSounds={customSounds}
            onSave={handleSaveTaskEdit}
            onOpenSoundManager={() => setIsSoundModalOpen(true)}
            onClose={() => setEditingTask(null)}
          />
        )}

        {isSoundModalOpen && (
          <SoundSettingsModal
            defaultSoundId={soundSettings.defaultSoundId}
            customSounds={customSounds}
            onChangeDefaultSound={(nextId) =>
              setSoundSettings({ defaultSoundId: nextId })
            }
            onAddCustomSound={handleAddCustomSound}
            onDeleteCustomSound={handleDeleteCustomSound}
            onClose={() => setIsSoundModalOpen(false)}
          />
        )}
      </main>
    </div>
  );
}

export default App;
