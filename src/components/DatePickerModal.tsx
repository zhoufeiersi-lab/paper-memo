import { useEffect, useMemo, useState } from 'react';
import { formatDateKey, getTodayKey, parseDateKey } from '../utils/date';

const CALENDAR_WEEKDAYS = ['一', '二', '三', '四', '五', '六', '日'];

interface DatePickerModalProps {
  selectedDate: string;
  taskDates: Set<string>;
  onSelectDate: (dateKey: string) => void;
  onClose: () => void;
}

interface CalendarCell {
  dateKey: string;
  dayNumber: number;
  inCurrentMonth: boolean;
}

function buildMonthCells(year: number, monthIndex: number): CalendarCell[] {
  const firstDay = new Date(year, monthIndex, 1);
  // 周一为 0，周日为 6
  const startOffset = (firstDay.getDay() + 6) % 7;
  const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();
  const totalCells = Math.ceil((startOffset + daysInMonth) / 7) * 7;

  const cells: CalendarCell[] = [];
  for (let i = 0; i < totalCells; i++) {
    const cellDate = new Date(year, monthIndex, 1 - startOffset + i);
    cells.push({
      dateKey: formatDateKey(cellDate),
      dayNumber: cellDate.getDate(),
      inCurrentMonth: cellDate.getMonth() === monthIndex,
    });
  }
  return cells;
}

export function DatePickerModal({
  selectedDate,
  taskDates,
  onSelectDate,
  onClose,
}: DatePickerModalProps) {
  const initialDate = parseDateKey(selectedDate);
  const [viewYear, setViewYear] = useState(initialDate.getFullYear());
  const [viewMonth, setViewMonth] = useState(initialDate.getMonth());
  const todayKey = getTodayKey();

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  const cells = useMemo(
    () => buildMonthCells(viewYear, viewMonth),
    [viewYear, viewMonth]
  );

  const shiftMonth = (delta: number) => {
    const next = new Date(viewYear, viewMonth + delta, 1);
    setViewYear(next.getFullYear());
    setViewMonth(next.getMonth());
  };

  const handlePick = (dateKey: string) => {
    onSelectDate(dateKey);
    onClose();
  };

  return (
    <div
      className="calendar-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="选择任意日期"
      onClick={onClose}
    >
      <div className="calendar-sheet" onClick={(e) => e.stopPropagation()}>
        <div className="calendar-header">
          <div className="calendar-nav-group">
            <button
              type="button"
              className="calendar-nav-btn"
              onClick={() => setViewYear((y) => y - 1)}
              aria-label="上一年"
              title="上一年"
            >
              «
            </button>
            <button
              type="button"
              className="calendar-nav-btn"
              onClick={() => shiftMonth(-1)}
              aria-label="上个月"
              title="上个月"
            >
              ‹
            </button>
          </div>

          <div className="calendar-month-label">
            {viewYear}年 {viewMonth + 1}月
          </div>

          <div className="calendar-nav-group">
            <button
              type="button"
              className="calendar-nav-btn"
              onClick={() => shiftMonth(1)}
              aria-label="下个月"
              title="下个月"
            >
              ›
            </button>
            <button
              type="button"
              className="calendar-nav-btn"
              onClick={() => setViewYear((y) => y + 1)}
              aria-label="下一年"
              title="下一年"
            >
              »
            </button>
          </div>
        </div>

        <div className="calendar-weekdays">
          {CALENDAR_WEEKDAYS.map((day) => (
            <span key={day} className="calendar-weekday">
              {day}
            </span>
          ))}
        </div>

        <div className="calendar-grid">
          {cells.map((cell) => {
            const isSelected = cell.dateKey === selectedDate;
            const isToday = cell.dateKey === todayKey;
            const hasTasks = taskDates.has(cell.dateKey);

            return (
              <button
                key={cell.dateKey}
                type="button"
                className={[
                  'calendar-day-btn',
                  !cell.inCurrentMonth ? 'is-outside' : '',
                  isToday ? 'is-today' : '',
                  isSelected ? 'is-selected' : '',
                ]
                  .filter(Boolean)
                  .join(' ')}
                onClick={() => handlePick(cell.dateKey)}
                aria-label={cell.dateKey}
                aria-pressed={isSelected}
              >
                <span className="calendar-day-num">{cell.dayNumber}</span>
                {hasTasks && <span className="calendar-task-dot" aria-hidden="true" />}
              </button>
            );
          })}
        </div>

        <div className="calendar-footer">
          <button
            type="button"
            className="calendar-today-btn"
            onClick={() => handlePick(todayKey)}
          >
            回到今天
          </button>
          <button
            type="button"
            className="calendar-close-btn"
            onClick={onClose}
          >
            关闭
          </button>
        </div>
      </div>
    </div>
  );
}
