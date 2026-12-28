import { FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import { DatePickerModal } from './components/DatePickerModal';
import { ReminderBanner } from './components/ReminderBanner';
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
  playGentleReminderChime,
} from './reminders/reminderService';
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
import { MemoTask, TaskScheduleInput } from './types/task';
import { getDateHeaderInfo, getTodayKey, shiftDateKey } from './utils/date';
import './styles/notebook.css';

export function App() {
  const [selectedDate, setSelectedDate] = useState<string>(() => getTodayKey());
  const [tasks, setTasks] = useState<MemoTask[]>(() => loadTasks());

  // 底部新建栏状态
  const [draftTitle, setDraftTitle] = useState('');
  const [isTimePanelOpen, setIsTimePanelOpen] = useState(false);
  const [draftStartTime, setDraftStartTime] = useState('');
  const [draftEndTime, setDraftEndTime] = useState('');
  const [draftRemindAtStart, setDraftRemindAtStart] = useState(false);
  const [composerError, setComposerError] = useState<string | null>(null);

  // 弹窗与提醒状态
  const [editingTask, setEditingTask] = useState<MemoTask | null>(null);
  const [isCalendarOpen, setIsCalendarOpen] = useState(false);
  const [activeReminder, setActiveReminder] = useState<MemoTask | null>(null);
  const [nativePerm, setNativePerm] = useState<NativePermissionOverview>({
    isNative: false,
    displayGranted: true,
    exactAlarmGranted: true,
  });
  const notifiedKeysRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    saveTasks(tasks);
    void syncAndroidReminders(tasks).catch(() => undefined);
  }, [tasks]);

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

  // 每秒检查一次是否到达提醒时间（网页预览用；后续接入安卓原生后台通知）
  useEffect(() => {
    const checkReminders = () => {
      const dueTasks = findDueReminders(tasks, new Date(), notifiedKeysRef.current);
      if (dueTasks.length === 0) return;

      for (const item of dueTasks) {
        notifiedKeysRef.current.add(getReminderInstanceKey(item));
      }

      const firstDue = dueTasks[0];
      setActiveReminder(firstDue);
      playGentleReminderChime();
    };

    checkReminders();
    const timerId = window.setInterval(checkReminders, 1000);
    return () => window.clearInterval(timerId);
  }, [tasks]);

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
    } else if (!hadStart) {
      // 选了开始时间后默认开启提醒，用户也可一键切到「不提醒」
      setDraftRemindAtStart(true);
    }
  };

  const resetDraftSchedule = () => {
    setDraftStartTime('');
    setDraftEndTime('');
    setDraftRemindAtStart(false);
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
    setTasks((prev) =>
      prev.map((task) =>
        task.id === taskId ? { ...task, completed: true } : task
      )
    );
    setActiveReminder(null);
  };

  const handleEnableAndroidNotifications = async () => {
    try {
      const nextStatus = await requestAndroidNotificationPermissions();
      setNativePerm(nextStatus);
      if (nextStatus.displayGranted) {
        await syncAndroidReminders(tasks);
      }
    } catch {
      // 忽略系统设置取消
    }
  };

  const needsAndroidPermission =
    nativePerm.isNative && (!nativePerm.displayGranted || !nativePerm.exactAlarmGranted);

  return (
    <div className="app-stage">
      <main className="notebook-shell" aria-label="每日备忘录笔记本">
        {/* 仿微信顶部到点提醒横幅 */}
        {activeReminder && (
          <ReminderBanner
            task={activeReminder}
            onComplete={handleCompleteFromBanner}
            onDismiss={() => setActiveReminder(null)}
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

            {!dateInfo.isToday ? (
              <button
                type="button"
                className="back-today-btn"
                onClick={() => handleDateChange(getTodayKey())}
              >
                回到今天
              </button>
            ) : (
              <span className="year-caption">{dateInfo.yearText}</span>
            )}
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
                在下方写下你要做的事，还可以选填时间范围和开启到点提醒。
              </p>
            </div>
          ) : (
            <ul className="task-list">
              {dayTasks.map((task) => {
                const timeRangeText = formatTimeRange(task.startTime, task.endTime);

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
                        title="点击修改计划、时间或提醒"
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

        {/* 底部快速记事栏（含可选时间与提醒展开面板） */}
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
                    className={`seg-btn ${draftStartTime && draftRemindAtStart ? 'is-active' : ''}`}
                    disabled={!draftStartTime}
                    onClick={() => setDraftRemindAtStart(true)}
                    aria-pressed={Boolean(draftStartTime && draftRemindAtStart)}
                  >
                    开始时提醒
                  </button>
                  <button
                    type="button"
                    className={`seg-btn ${!draftStartTime || !draftRemindAtStart ? 'is-active' : ''}`}
                    onClick={() => setDraftRemindAtStart(false)}
                    aria-pressed={!draftStartTime || !draftRemindAtStart}
                  >
                    不提醒
                  </button>
                </div>
              </div>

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
                  {draftTimeSummary} · {draftRemindAtStart ? '开始时提醒' : '不提醒'}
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
            onSave={handleSaveTaskEdit}
            onClose={() => setEditingTask(null)}
          />
        )}
      </main>
    </div>
  );
}

export default App;
