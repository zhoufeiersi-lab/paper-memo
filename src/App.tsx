import { FormEvent, useEffect, useMemo, useState } from 'react';
import { DatePickerModal } from './components/DatePickerModal';
import {
  addTask,
  deleteTask,
  getTasksForDate,
  loadTasks,
  saveTasks,
  toggleTask,
  updateTaskTitle,
} from './storage/taskStorage';
import { MemoTask } from './types/task';
import { getDateHeaderInfo, getTodayKey, shiftDateKey } from './utils/date';
import './styles/notebook.css';

export function App() {
  const [selectedDate, setSelectedDate] = useState<string>(() => getTodayKey());
  const [tasks, setTasks] = useState<MemoTask[]>(() => loadTasks());
  const [draftTitle, setDraftTitle] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState('');
  const [isCalendarOpen, setIsCalendarOpen] = useState(false);

  useEffect(() => {
    saveTasks(tasks);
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

  const handleAddTask = (e: FormEvent) => {
    e.preventDefault();
    if (!draftTitle.trim()) return;
    setTasks((prev) => addTask(prev, selectedDate, draftTitle));
    setDraftTitle('');
  };

  const handleStartEdit = (task: MemoTask) => {
    setEditingId(task.id);
    setEditingTitle(task.title);
  };

  const handleSaveEdit = (e: FormEvent, taskId: string) => {
    e.preventDefault();
    if (editingTitle.trim()) {
      setTasks((prev) => updateTaskTitle(prev, taskId, editingTitle));
    }
    setEditingId(null);
    setEditingTitle('');
  };

  const handleDateChange = (nextDate: string) => {
    if (!nextDate) return;
    setSelectedDate(nextDate);
    setEditingId(null);
  };

  return (
    <div className="app-stage">
      <main className="notebook-shell" aria-label="每日备忘录笔记本">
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
        </header>

        {/* 纸质横线清单主体 */}
        <section className="notebook-paper" aria-label="当日计划清单">
          {dayTasks.length === 0 ? (
            <div className="empty-paper-state">
              <p className="empty-paper-title">
                {dateInfo.isToday ? '今天还没有写下计划' : `${dateInfo.monthDayText} 还没有计划`}
              </p>
              <p className="empty-paper-desc">
                在下方写下你要做的事，完成后点左边的方框就能打勾划掉。
              </p>
            </div>
          ) : (
            <ul className="task-list">
              {dayTasks.map((task) => {
                const isEditing = editingId === task.id;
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
                      {isEditing ? (
                        <form
                          className="inline-edit-form"
                          onSubmit={(e) => handleSaveEdit(e, task.id)}
                        >
                          <input
                            type="text"
                            className="inline-edit-input"
                            value={editingTitle}
                            onChange={(e) => setEditingTitle(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Escape') {
                                setEditingId(null);
                                setEditingTitle('');
                              }
                            }}
                            autoFocus
                          />
                          <button type="submit" className="inline-save-btn">
                            保存
                          </button>
                        </form>
                      ) : (
                        <button
                          type="button"
                          className="task-title-btn"
                          onClick={() => handleStartEdit(task)}
                          title="点击修改这条计划"
                        >
                          {task.title}
                        </button>
                      )}
                    </div>

                    {!isEditing && (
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
                    )}
                  </li>
                );
              })}
            </ul>
          )}
          <div className="paper-filler" aria-hidden="true" />
        </section>

        {/* 底部快速记事栏 */}
        <footer className="composer-bar">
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
      </main>
    </div>
  );
}

export default App;
