import { formatTimeRange } from '../storage/taskStorage';
import { MemoTask } from '../types/task';

interface ReminderBannerProps {
  task: MemoTask;
  onComplete: (taskId: string) => void;
  onDismiss: () => void;
}

export function ReminderBanner({ task, onComplete, onDismiss }: ReminderBannerProps) {
  const timeText = formatTimeRange(task.startTime, task.endTime);

  return (
    <div className="reminder-banner-wrap" role="alert" aria-live="assertive">
      <div className="reminder-banner-card">
        <div className="reminder-banner-top">
          <span className="reminder-app-badge" aria-hidden="true">
            <svg
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="#ffffff"
              strokeWidth="2.8"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <polyline points="20 6 9 17 4 12" />
            </svg>
          </span>
          <span className="reminder-app-name">纸笺计划</span>
          <span className="reminder-now-tag">刚刚 · 到点提醒</span>
        </div>

        <div className="reminder-banner-body">
          <p className="reminder-task-title">该去做：{task.title}</p>
          {timeText && <p className="reminder-task-time">计划时间：{timeText}</p>}
        </div>

        <div className="reminder-banner-actions">
          <button
            type="button"
            className="reminder-complete-btn"
            onClick={() => onComplete(task.id)}
          >
            ✓ 已完成并划掉
          </button>
          <button
            type="button"
            className="reminder-dismiss-btn"
            onClick={onDismiss}
          >
            知道了
          </button>
        </div>
      </div>
    </div>
  );
}
