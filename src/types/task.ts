export interface MemoTask {
  id: string;
  /** 本地日期 YYYY-MM-DD */
  date: string;
  /** 具体任务内容 */
  title: string;
  /** 是否已完成（打勾划掉） */
  completed: boolean;
  /** 可选开始时间 HH:mm（例如 "14:00"） */
  startTime?: string;
  /** 可选结束时间 HH:mm（例如 "15:00"） */
  endTime?: string;
  /** 是否在开始时间弹出提醒（true = 开始时提醒，false = 不提醒） */
  remindAtStart?: boolean;
  /** 局部单独设置的提醒声音 ID；为空时跟随全局默认声音（局部优先级高于全局） */
  soundId?: string;
  /** 创建时间戳（毫秒） */
  createdAt: number;
  /** 最后修改时间戳（毫秒，用于跨设备合并冲突） */
  updatedAt: number;
  /** 软删除时间戳（毫秒）；非空表示已删除墓碑，同步到其他设备后用于隐藏/移除 */
  deletedAt?: number | null;
}

export interface TaskScheduleInput {
  startTime?: string;
  endTime?: string;
  remindAtStart?: boolean;
  soundId?: string;
}
