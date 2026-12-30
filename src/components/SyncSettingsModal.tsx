import { FormEvent, useEffect, useState } from 'react';
import { isValidSyncUrl, testSyncConnection } from '../sync/syncService';
import { DEFAULT_SYNC_API_URL, normalizeApiUrl, SyncConfig } from '../sync/syncStorage';

export type SyncRunStatus = 'idle' | 'syncing' | 'synced' | 'error';

interface SyncSettingsModalProps {
  config: SyncConfig;
  status: SyncRunStatus;
  lastSyncedAt: number | null;
  pendingCount: number;
  errorMessage: string | null;
  onSaveConfig: (nextConfig: SyncConfig) => void;
  onSyncNow: () => void;
  onClose: () => void;
}

function formatSyncTime(timestamp: number | null): string {
  if (!timestamp) return '尚未同步';
  const diffSec = Math.floor((Date.now() - timestamp) / 1000);
  if (diffSec < 15) return '刚刚';
  if (diffSec < 60) return `${diffSec} 秒前`;
  const date = new Date(timestamp);
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  const now = new Date();
  if (
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate()
  ) {
    return `今天 ${hh}:${mm}`;
  }
  return `${date.getMonth() + 1}月${date.getDate()}日 ${hh}:${mm}`;
}

export function SyncSettingsModal({
  config,
  status,
  lastSyncedAt,
  pendingCount,
  errorMessage,
  onSaveConfig,
  onSyncNow,
  onClose,
}: SyncSettingsModalProps) {
  const [apiUrl, setApiUrl] = useState(config.apiUrl || DEFAULT_SYNC_API_URL);
  const [token, setToken] = useState(config.token);
  const [showToken, setShowToken] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(
    Boolean(config.apiUrl && normalizeApiUrl(config.apiUrl) !== DEFAULT_SYNC_API_URL)
  );
  const [testing, setTesting] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  const handleTest = async () => {
    setFeedback(null);
    setTesting(true);
    try {
      const result = await testSyncConnection(apiUrl, token);
      setFeedback({ ok: result.ok, text: result.message });
    } finally {
      setTesting(false);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    const cleanUrl = normalizeApiUrl(apiUrl) || DEFAULT_SYNC_API_URL;
    const cleanToken = token.trim();

    if (!isValidSyncUrl(cleanUrl)) {
      setFeedback({ ok: false, text: '云端地址格式不正确，需要以 https:// 开头' });
      setShowAdvanced(true);
      return;
    }
    if (!cleanToken) {
      setFeedback({ ok: false, text: '请先填写个人同步口令' });
      return;
    }

    onSaveConfig({
      apiUrl: cleanUrl,
      token: cleanToken,
      enabled: true,
    });
    onClose();
  };

  const handlePauseSync = () => {
    onSaveConfig({
      apiUrl: normalizeApiUrl(apiUrl) || DEFAULT_SYNC_API_URL,
      token: token.trim(),
      enabled: false,
    });
    setFeedback({ ok: true, text: '已暂停自动云同步，已有任务仍安全保存在本机' });
  };

  const handleClearToken = () => {
    setToken('');
    onSaveConfig({
      apiUrl: normalizeApiUrl(apiUrl) || DEFAULT_SYNC_API_URL,
      token: '',
      enabled: false,
    });
    setFeedback({ ok: true, text: '已清除本机同步口令，本机与云端已有任务不受影响' });
  };

  const statusHeadline = !config.enabled
    ? '尚未开启自动云同步'
    : status === 'syncing'
      ? '正在与云端同步...'
      : status === 'error'
        ? '暂时未连上云端'
        : '已开启自动云同步';

  const statusDotClass = !config.enabled
    ? 'is-off'
    : status === 'syncing'
      ? 'is-syncing'
      : status === 'error'
        ? 'is-error'
        : 'is-ok';

  return (
    <div
      className="calendar-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="云端同步设置"
      onClick={onClose}
    >
      <form
        className="editor-sheet sync-sheet"
        onClick={(e) => e.stopPropagation()}
        onSubmit={handleSubmit}
      >
        <div className="editor-header">
          <h2 className="editor-title">云端同步</h2>
          <button
            type="button"
            className="editor-close-icon"
            onClick={onClose}
            aria-label="关闭云同步设置"
          >
            ×
          </button>
        </div>

        <div className="sync-status-card">
          <div className="sync-status-main">
            <div className="sync-status-title-line">
              <span className={`sync-status-dot ${statusDotClass}`} aria-hidden="true" />
              <span className="sync-status-title">{statusHeadline}</span>
            </div>
            <p className="sync-status-meta">
              {config.enabled
                ? `上次同步：${formatSyncTime(lastSyncedAt)}${
                    pendingCount > 0 ? ` · 待推送 ${pendingCount} 项` : ''
                  }`
                : '填一次个人同步口令，手机与电脑的任务和全局铃声即可自动互通。'}
            </p>
            {config.enabled && errorMessage && (
              <p className="sync-status-error">{errorMessage}</p>
            )}
          </div>

          {config.enabled && (
            <button
              type="button"
              className="sync-now-btn"
              disabled={status === 'syncing'}
              onClick={onSyncNow}
            >
              {status === 'syncing' ? '同步中' : '立即同步'}
            </button>
          )}
        </div>

        <div className="editor-field">
          <div className="editor-label-row">
            <label className="editor-label" htmlFor="sync-token-input">
              个人同步口令
            </label>
            <button
              type="button"
              className="sync-inline-link"
              onClick={() => setShowToken((prev) => !prev)}
            >
              {showToken ? '隐藏口令' : '显示口令'}
            </button>
          </div>
          <input
            id="sync-token-input"
            type={showToken ? 'text' : 'password'}
            className="editor-text-input"
            value={token}
            onChange={(e) => {
              setToken(e.target.value);
              setFeedback(null);
            }}
            placeholder="粘贴你的个人同步口令（如 pm_...）"
            autoComplete="off"
            spellCheck={false}
          />
          <p className="editor-hint">
            先保存在本机、联网自动同步；自定义录音与本地歌曲仅留在各自设备本地。
          </p>
        </div>

        <div className="sync-advanced-wrap">
          <button
            type="button"
            className="sync-advanced-toggle"
            onClick={() => setShowAdvanced((open) => !open)}
            aria-expanded={showAdvanced}
          >
            <span>云端服务地址（已默认填好）</span>
            <span>{showAdvanced ? '收起 ▴' : '展开 ▾'}</span>
          </button>

          {showAdvanced && (
            <div className="sync-advanced-body">
              <input
                type="url"
                className="editor-text-input sync-url-input"
                value={apiUrl}
                onChange={(e) => {
                  setApiUrl(e.target.value);
                  setFeedback(null);
                }}
                placeholder={DEFAULT_SYNC_API_URL}
                aria-label="云端同步服务地址"
              />
              {normalizeApiUrl(apiUrl) !== DEFAULT_SYNC_API_URL && (
                <button
                  type="button"
                  className="sync-inline-link"
                  onClick={() => setApiUrl(DEFAULT_SYNC_API_URL)}
                >
                  恢复默认地址
                </button>
              )}
            </div>
          )}
        </div>

        {feedback && (
          <p className={`sync-feedback-banner ${feedback.ok ? 'is-ok' : 'is-error'}`}>
            {feedback.text}
          </p>
        )}

        <div className="editor-actions sync-actions-row">
          <button
            type="button"
            className="sync-secondary-btn"
            disabled={testing}
            onClick={() => void handleTest()}
          >
            {testing ? '测试中...' : '测试连接'}
          </button>
          <button type="submit" className="editor-save-btn">
            {config.enabled ? '保存并同步' : '开启自动同步'}
          </button>
        </div>

        {(config.enabled || config.token) && (
          <div className="sync-danger-footer">
            {config.enabled && (
              <button type="button" className="sync-text-action" onClick={handlePauseSync}>
                暂停自动同步
              </button>
            )}
            <button type="button" className="sync-text-action is-muted" onClick={handleClearToken}>
              清除本机口令
            </button>
          </div>
        )}
      </form>
    </div>
  );
}
