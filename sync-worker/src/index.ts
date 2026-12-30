export interface Env {
  DB: D1Database;
  SYNC_TOKEN?: string;
}

export interface SyncTaskRecord {
  id: string;
  date: string;
  title: string;
  completed: boolean;
  startTime?: string;
  endTime?: string;
  remindAtStart?: boolean;
  soundId?: string;
  createdAt: number;
  updatedAt: number;
  deletedAt: number | null;
}

export interface SyncSettingsRecord {
  defaultSoundId: string;
  updatedAt: number;
}

interface SyncRequestBody {
  since?: unknown;
  tasks?: unknown;
  settings?: unknown;
}

interface TaskRow {
  id: string;
  date: string;
  title: string;
  completed: number;
  start_time: string | null;
  end_time: string | null;
  remind_at_start: number;
  sound_id: string | null;
  created_at: number;
  updated_at: number;
  deleted_at: number | null;
  server_updated_at: number;
}

interface SettingsRow {
  default_sound_id: string;
  updated_at: number;
  server_updated_at: number;
}

const SINGLE_USER_ID = 'owner';
const MAX_BODY_BYTES = 1_048_576; // 1 MB
const MAX_TASKS_PER_SYNC = 500;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const TIME_PATTERN = /^([01]\d|2[0-3]):([0-5]\d)$/;

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  'Access-Control-Max-Age': '86400',
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...CORS_HEADERS,
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

async function timingSafeTokenEqual(provided: string, expected: string): Promise<boolean> {
  const encoder = new TextEncoder();
  const [providedHash, expectedHash] = await Promise.all([
    crypto.subtle.digest('SHA-256', encoder.encode(provided)),
    crypto.subtle.digest('SHA-256', encoder.encode(expected)),
  ]);
  return crypto.subtle.timingSafeEqual(providedHash, expectedHash);
}

/**
 * 鉴权解析：首版单人模式验证 SYNC_TOKEN 并映射到固定 userId ('owner')；
 * 未来扩展多人登录时，只需在此函数补充账号 Session/JWT 校验并返回对应 userId。
 */
async function resolveAuthenticatedUser(
  request: Request,
  env: Env
): Promise<{ ok: true; userId: string } | { ok: false; status: number; error: string }> {
  const expectedToken = env.SYNC_TOKEN?.trim();
  if (!expectedToken) {
    console.error(JSON.stringify({ event: 'missing_sync_token_secret' }));
    return { ok: false, status: 503, error: 'Sync service is not configured' };
  }

  const authHeader = request.headers.get('Authorization') ?? '';
  if (!authHeader.startsWith('Bearer ')) {
    return { ok: false, status: 401, error: 'Unauthorized' };
  }

  const providedToken = authHeader.slice('Bearer '.length).trim();
  if (!providedToken) {
    return { ok: false, status: 401, error: 'Unauthorized' };
  }

  const valid = await timingSafeTokenEqual(providedToken, expectedToken);
  if (!valid) {
    return { ok: false, status: 401, error: 'Unauthorized' };
  }

  return { ok: true, userId: SINGLE_USER_ID };
}

function parseSinceValue(raw: unknown): number {
  if (typeof raw === 'number' && Number.isFinite(raw) && raw >= 0) {
    return Math.floor(raw);
  }
  if (typeof raw === 'string' && raw.trim() !== '') {
    const parsed = Number(raw);
    if (Number.isFinite(parsed) && parsed >= 0) {
      return Math.floor(parsed);
    }
  }
  return 0;
}

function normalizeTime(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return TIME_PATTERN.test(trimmed) ? trimmed : null;
}

function parseTaskRecord(item: unknown): SyncTaskRecord | null {
  if (!item || typeof item !== 'object') return null;
  const raw = item as Record<string, unknown>;

  if (typeof raw.id !== 'string') return null;
  const id = raw.id.trim();
  if (!id || id.length > 128) return null;

  if (typeof raw.date !== 'string' || !DATE_PATTERN.test(raw.date)) return null;

  if (typeof raw.title !== 'string') return null;
  const title = raw.title.trim();
  if (title.length > 500) return null;

  if (typeof raw.completed !== 'boolean') return null;

  const createdAt =
    typeof raw.createdAt === 'number' && Number.isFinite(raw.createdAt)
      ? Math.floor(raw.createdAt)
      : null;
  const updatedAt =
    typeof raw.updatedAt === 'number' && Number.isFinite(raw.updatedAt)
      ? Math.floor(raw.updatedAt)
      : createdAt;
  if (createdAt === null || updatedAt === null) return null;

  let deletedAt: number | null = null;
  if (raw.deletedAt !== undefined && raw.deletedAt !== null) {
    if (typeof raw.deletedAt !== 'number' || !Number.isFinite(raw.deletedAt)) {
      return null;
    }
    deletedAt = Math.floor(raw.deletedAt);
  }

  // 非删除态任务标题不能为空
  if (deletedAt === null && !title) return null;

  const startTime = normalizeTime(raw.startTime);
  const endTime = startTime ? normalizeTime(raw.endTime) : null;
  const remindAtStart = Boolean(startTime && raw.remindAtStart === true);
  const rawSoundId = typeof raw.soundId === 'string' ? raw.soundId.trim() : '';
  const soundId =
    remindAtStart && rawSoundId && rawSoundId.length <= 128 ? rawSoundId : undefined;

  return {
    id,
    date: raw.date,
    title,
    completed: raw.completed,
    ...(startTime ? { startTime } : {}),
    ...(endTime ? { endTime } : {}),
    ...(startTime ? { remindAtStart } : {}),
    ...(soundId ? { soundId } : {}),
    createdAt,
    updatedAt,
    deletedAt,
  };
}

function parseSettingsRecord(raw: unknown): SyncSettingsRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const candidate = raw as Record<string, unknown>;
  if (typeof candidate.defaultSoundId !== 'string') return null;
  const defaultSoundId = candidate.defaultSoundId.trim();
  if (!defaultSoundId || defaultSoundId.length > 128) return null;

  if (typeof candidate.updatedAt !== 'number' || !Number.isFinite(candidate.updatedAt)) {
    return null;
  }

  return {
    defaultSoundId,
    updatedAt: Math.floor(candidate.updatedAt),
  };
}

function mapTaskRow(row: TaskRow): SyncTaskRecord {
  const startTime = row.start_time ?? undefined;
  const endTime = startTime && row.end_time ? row.end_time : undefined;
  const remindAtStart = startTime ? row.remind_at_start === 1 : undefined;
  const soundId = remindAtStart && row.sound_id ? row.sound_id : undefined;

  return {
    id: row.id,
    date: row.date,
    title: row.title,
    completed: row.completed === 1,
    ...(startTime ? { startTime } : {}),
    ...(endTime ? { endTime } : {}),
    ...(startTime ? { remindAtStart } : {}),
    ...(soundId ? { soundId } : {}),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    deletedAt: row.deleted_at ?? null,
  };
}

async function handleHealth(env: Env): Promise<Response> {
  const row = await env.DB.prepare('SELECT 1 AS ok').first<{ ok: number }>();
  return jsonResponse({
    ok: row?.ok === 1,
    service: 'paper-memo-sync',
    database: row?.ok === 1 ? 'connected' : 'error',
    serverTime: Date.now(),
  });
}

async function handleSyncGet(request: Request, env: Env, userId: string): Promise<Response> {
  const url = new URL(request.url);
  const since = parseSinceValue(url.searchParams.get('since'));
  const now = Date.now();

  const [tasksRes, settingsRes] = await env.DB.batch([
    env.DB.prepare(
      `SELECT id, date, title, completed, start_time, end_time, remind_at_start, sound_id,
              created_at, updated_at, deleted_at, server_updated_at
       FROM tasks
       WHERE user_id = ? AND server_updated_at > ?
       ORDER BY server_updated_at ASC, created_at ASC`
    ).bind(userId, since),
    env.DB.prepare(
      `SELECT default_sound_id, updated_at, server_updated_at
       FROM user_settings
       WHERE user_id = ? AND server_updated_at > ?`
    ).bind(userId, since),
  ]);

  const taskRows = (tasksRes.results ?? []) as unknown as TaskRow[];
  const settingsRows = (settingsRes.results ?? []) as unknown as SettingsRow[];

  let serverTime = now;
  for (const row of taskRows) {
    if (row.server_updated_at > serverTime) serverTime = row.server_updated_at;
  }
  const settingsRow = settingsRows[0];
  if (settingsRow && settingsRow.server_updated_at > serverTime) {
    serverTime = settingsRow.server_updated_at;
  }

  console.log(
    JSON.stringify({
      event: 'sync_get',
      userId,
      since,
      returnedTasks: taskRows.length,
      hasSettings: Boolean(settingsRow),
    })
  );

  return jsonResponse({
    ok: true,
    userId,
    serverTime,
    tasks: taskRows.map(mapTaskRow),
    settings: settingsRow
      ? {
          defaultSoundId: settingsRow.default_sound_id,
          updatedAt: settingsRow.updated_at,
        }
      : null,
  });
}

async function handleSyncPost(request: Request, env: Env, userId: string): Promise<Response> {
  const contentLength = Number(request.headers.get('Content-Length') ?? '0');
  if (Number.isFinite(contentLength) && contentLength > MAX_BODY_BYTES) {
    return jsonResponse({ ok: false, error: 'Payload too large' }, 413);
  }

  const rawText = await request.text();
  if (new TextEncoder().encode(rawText).byteLength > MAX_BODY_BYTES) {
    return jsonResponse({ ok: false, error: 'Payload too large' }, 413);
  }

  let body: SyncRequestBody;
  try {
    body = rawText.trim() ? (JSON.parse(rawText) as SyncRequestBody) : {};
  } catch {
    return jsonResponse({ ok: false, error: 'Invalid JSON body' }, 400);
  }

  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return jsonResponse({ ok: false, error: 'Request body must be a JSON object' }, 400);
  }

  const since = parseSinceValue(body.since);

  const incomingTasks: SyncTaskRecord[] = [];
  if (body.tasks !== undefined) {
    if (!Array.isArray(body.tasks)) {
      return jsonResponse({ ok: false, error: 'tasks must be an array' }, 400);
    }
    if (body.tasks.length > MAX_TASKS_PER_SYNC) {
      return jsonResponse(
        { ok: false, error: `At most ${MAX_TASKS_PER_SYNC} tasks per sync request` },
        400
      );
    }
    for (let i = 0; i < body.tasks.length; i++) {
      const parsed = parseTaskRecord(body.tasks[i]);
      if (!parsed) {
        return jsonResponse({ ok: false, error: `Invalid task at index ${i}` }, 400);
      }
      incomingTasks.push(parsed);
    }
  }

  let incomingSettings: SyncSettingsRecord | null = null;
  if (body.settings !== undefined && body.settings !== null) {
    incomingSettings = parseSettingsRecord(body.settings);
    if (!incomingSettings) {
      return jsonResponse({ ok: false, error: 'Invalid settings payload' }, 400);
    }
  }

  const now = Date.now();
  const statements: D1PreparedStatement[] = [];

  const upsertTaskStmt = env.DB.prepare(
    `INSERT INTO tasks (
       user_id, id, date, title, completed,
       start_time, end_time, remind_at_start, sound_id,
       created_at, updated_at, deleted_at, server_updated_at
     )
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(user_id, id) DO UPDATE SET
       date = excluded.date,
       title = excluded.title,
       completed = excluded.completed,
       start_time = excluded.start_time,
       end_time = excluded.end_time,
       remind_at_start = excluded.remind_at_start,
       sound_id = excluded.sound_id,
       updated_at = excluded.updated_at,
       deleted_at = excluded.deleted_at,
       server_updated_at = excluded.server_updated_at
     WHERE excluded.updated_at > tasks.updated_at
        OR (excluded.updated_at = tasks.updated_at AND excluded.deleted_at IS NOT NULL AND tasks.deleted_at IS NULL)`
  );

  for (const task of incomingTasks) {
    statements.push(
      upsertTaskStmt.bind(
        userId,
        task.id,
        task.date,
        task.title,
        task.completed ? 1 : 0,
        task.startTime ?? null,
        task.endTime ?? null,
        task.remindAtStart ? 1 : 0,
        task.soundId ?? null,
        task.createdAt,
        task.updatedAt,
        task.deletedAt,
        now
      )
    );
  }

  if (incomingSettings) {
    statements.push(
      env.DB.prepare(
        `INSERT INTO user_settings (user_id, default_sound_id, updated_at, server_updated_at)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(user_id) DO UPDATE SET
           default_sound_id = excluded.default_sound_id,
           updated_at = excluded.updated_at,
           server_updated_at = excluded.server_updated_at
         WHERE excluded.updated_at > user_settings.updated_at`
      ).bind(userId, incomingSettings.defaultSoundId, incomingSettings.updatedAt, now)
    );
  }

  const pullTasksIndex = statements.length;
  statements.push(
    env.DB.prepare(
      `SELECT id, date, title, completed, start_time, end_time, remind_at_start, sound_id,
              created_at, updated_at, deleted_at, server_updated_at
       FROM tasks
       WHERE user_id = ? AND server_updated_at > ?
       ORDER BY server_updated_at ASC, created_at ASC`
    ).bind(userId, since)
  );

  const pullSettingsIndex = statements.length;
  statements.push(
    env.DB.prepare(
      `SELECT default_sound_id, updated_at, server_updated_at
       FROM user_settings
       WHERE user_id = ? AND server_updated_at > ?`
    ).bind(userId, since)
  );

  const results = await env.DB.batch(statements);
  const taskRows = (results[pullTasksIndex]?.results ?? []) as unknown as TaskRow[];
  const settingsRows = (results[pullSettingsIndex]?.results ?? []) as unknown as SettingsRow[];

  let serverTime = now;
  for (const row of taskRows) {
    if (row.server_updated_at > serverTime) serverTime = row.server_updated_at;
  }
  const settingsRow = settingsRows[0];
  if (settingsRow && settingsRow.server_updated_at > serverTime) {
    serverTime = settingsRow.server_updated_at;
  }

  console.log(
    JSON.stringify({
      event: 'sync_post',
      userId,
      since,
      pushedTasks: incomingTasks.length,
      pushedSettings: Boolean(incomingSettings),
      returnedTasks: taskRows.length,
      hasSettings: Boolean(settingsRow),
    })
  );

  return jsonResponse({
    ok: true,
    userId,
    serverTime,
    tasks: taskRows.map(mapTaskRow),
    settings: settingsRow
      ? {
          defaultSoundId: settingsRow.default_sound_id,
          updatedAt: settingsRow.updated_at,
        }
      : null,
  });
}

export default {
  async fetch(request: Request, env: Env, _ctx: ExecutionContext): Promise<Response> {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    const url = new URL(request.url);

    try {
      if (url.pathname === '/api/health' && request.method === 'GET') {
        return await handleHealth(env);
      }

      if (url.pathname === '/api/sync') {
        const auth = await resolveAuthenticatedUser(request, env);
        if (!auth.ok) {
          return jsonResponse({ ok: false, error: auth.error }, auth.status);
        }

        if (request.method === 'GET') {
          return await handleSyncGet(request, env, auth.userId);
        }
        if (request.method === 'POST') {
          return await handleSyncPost(request, env, auth.userId);
        }
        return jsonResponse({ ok: false, error: 'Method not allowed' }, 405);
      }

      return jsonResponse({ ok: false, error: 'Not found' }, 404);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.error(
        JSON.stringify({
          event: 'unhandled_error',
          method: request.method,
          path: url.pathname,
          error: message,
        })
      );
      return jsonResponse({ ok: false, error: 'Internal server error' }, 500);
    }
  },
} satisfies ExportedHandler<Env>;
