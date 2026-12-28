export interface MemoTask {
  id: string;
  /** 本地日期 YYYY-MM-DD */
  date: string;
  /** 具体任务内容 */
  title: string;
  /** 是否已完成（打勾划掉） */
  completed: boolean;
  /** 创建时间戳（毫秒） */
  createdAt: number;
}
