-- 纸笺计划云端同步数据库初始化
-- 设计说明：全表内置 user_id，首版单人默认使用 'owner'，未来扩展多人账号体系无需改动表结构。

CREATE TABLE IF NOT EXISTS tasks (
  user_id TEXT NOT NULL,
  id TEXT NOT NULL,
  date TEXT NOT NULL,
  title TEXT NOT NULL,
  completed INTEGER NOT NULL DEFAULT 0,
  start_time TEXT,
  end_time TEXT,
  remind_at_start INTEGER NOT NULL DEFAULT 0,
  sound_id TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted_at INTEGER,
  server_updated_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, id)
);

CREATE INDEX IF NOT EXISTS idx_tasks_user_server_updated
  ON tasks (user_id, server_updated_at);

CREATE INDEX IF NOT EXISTS idx_tasks_user_date
  ON tasks (user_id, date);

CREATE TABLE IF NOT EXISTS user_settings (
  user_id TEXT PRIMARY KEY,
  default_sound_id TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  server_updated_at INTEGER NOT NULL
);
