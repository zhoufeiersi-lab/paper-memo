import { ChangeEvent, useEffect, useRef, useState } from 'react';
import { CustomSound } from '../reminders/customSoundPlugin';
import { isNativeAndroid } from '../reminders/nativeNotifications';
import { playSoundById, stopActiveSound } from '../reminders/soundPlayer';
import {
  createCustomSoundId,
  deleteAudioBlob,
  saveAudioBlob,
} from '../storage/soundStorage';
import { BUILTIN_SOUNDS, CustomSoundMeta } from '../types/sound';

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(reader.error ?? new Error('读取文件失败'));
    reader.readAsDataURL(blob);
  });
}

interface SoundSettingsModalProps {
  defaultSoundId: string;
  customSounds: CustomSoundMeta[];
  onChangeDefaultSound: (soundId: string) => void;
  onAddCustomSound: (meta: CustomSoundMeta) => void;
  onDeleteCustomSound: (soundId: string) => void;
  onClose: () => void;
}

function formatDuration(sec?: number): string {
  if (!sec || sec <= 0) return '';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

function stripFileExtension(fileName: string): string {
  const idx = fileName.lastIndexOf('.');
  return idx > 0 ? fileName.slice(0, idx) : fileName;
}

function defaultRecordingName(): string {
  const now = new Date();
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  return `我的录音 ${hh}:${mm}`;
}

function pickSupportedRecorderMime(): string {
  if (typeof MediaRecorder === 'undefined') return '';
  const candidates = [
    'audio/mp4',
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/ogg;codecs=opus',
  ];
  for (const mime of candidates) {
    if (MediaRecorder.isTypeSupported(mime)) return mime;
  }
  return '';
}

export function SoundSettingsModal({
  defaultSoundId,
  customSounds,
  onChangeDefaultSound,
  onAddCustomSound,
  onDeleteCustomSound,
  onClose,
}: SoundSettingsModalProps) {
  const [playingId, setPlayingId] = useState<string | null>(null);
  const [isRecording, setIsRecording] = useState(false);
  const [recordingSec, setRecordingSec] = useState(0);
  const [recordingName, setRecordingName] = useState('');
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);
  const startedAtRef = useRef<number>(0);
  const cancelRecordingRef = useRef(false);
  const recordingNameRef = useRef('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    recordingNameRef.current = recordingName;
  }, [recordingName]);

  const cleanupRecorderResources = () => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    recorderRef.current = null;
    chunksRef.current = [];
  };

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        stopActiveSound();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      stopActiveSound();
      if (isNativeAndroid()) {
        void CustomSound.cancelRecording().catch(() => undefined);
      } else if (recorderRef.current && recorderRef.current.state !== 'inactive') {
        cancelRecordingRef.current = true;
        recorderRef.current.stop();
      }
      cleanupRecorderResources();
    };
  }, [onClose]);

  const handleTogglePreview = async (soundId: string) => {
    setErrorMsg(null);
    if (playingId === soundId) {
      stopActiveSound();
      setPlayingId(null);
      return;
    }
    setPlayingId(soundId);
    const ok = await playSoundById(
      soundId,
      () => {
        setPlayingId((current) => (current === soundId ? null : current));
      },
      customSounds
    );
    if (!ok) {
      setPlayingId(null);
      setErrorMsg('无法播放这条音频，可能已被移除或浏览器不支持该格式');
    }
  };

  const handleStartRecording = async () => {
    setErrorMsg(null);
    setStatusMsg(null);
    stopActiveSound();
    setPlayingId(null);

    if (isNativeAndroid()) {
      try {
        await CustomSound.startRecording();
        startedAtRef.current = Date.now();
        setRecordingSec(0);
        setRecordingName(defaultRecordingName());
        setIsRecording(true);
        timerRef.current = window.setInterval(() => {
          setRecordingSec(Math.floor((Date.now() - startedAtRef.current) / 1000));
        }, 250);
      } catch (err) {
        cleanupRecorderResources();
        setIsRecording(false);
        setErrorMsg(
          err instanceof Error && err.message
            ? err.message
            : '未获取到麦克风权限，请在手机设置里允许录音'
        );
      }
      return;
    }

    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getUserMedia !== 'function' ||
      typeof MediaRecorder === 'undefined'
    ) {
      setErrorMsg('当前环境不支持直接录音，请允许麦克风权限或选择本地音频文件');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = pickSupportedRecorderMime();
      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);

      streamRef.current = stream;
      recorderRef.current = recorder;
      chunksRef.current = [];
      cancelRecordingRef.current = false;
      startedAtRef.current = Date.now();
      setRecordingSec(0);
      setRecordingName(defaultRecordingName());

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          chunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = async () => {
        const wasCanceled = cancelRecordingRef.current;
        const durationSec = Math.max(
          1,
          Math.round((Date.now() - startedAtRef.current) / 1000)
        );
        const finalType = recorder.mimeType || mimeType || 'audio/webm';
        const blob = new Blob(chunksRef.current, { type: finalType });
        const customName = recordingNameRef.current.trim() || defaultRecordingName();
        cleanupRecorderResources();
        setIsRecording(false);

        if (wasCanceled || blob.size === 0) return;

        try {
          const soundId = createCustomSoundId('recording');
          await saveAudioBlob(soundId, blob);
          onAddCustomSound({
            id: soundId,
            name: customName,
            source: 'recording',
            mimeType: finalType,
            durationSec,
            createdAt: Date.now(),
          });
          setStatusMsg(`已保存录音「${customName}」，可试听或设为全局/单条任务铃声`);
        } catch {
          setErrorMsg('保存录音失败，请检查设备剩余空间');
        }
      };

      recorder.start();
      setIsRecording(true);
      timerRef.current = window.setInterval(() => {
        setRecordingSec(Math.floor((Date.now() - startedAtRef.current) / 1000));
      }, 250);
    } catch {
      cleanupRecorderResources();
      setIsRecording(false);
      setErrorMsg('未获取到麦克风权限，请在浏览器或手机设置里允许使用麦克风');
    }
  };

  const handleStopRecording = async () => {
    if (isNativeAndroid()) {
      const customName = recordingNameRef.current.trim() || defaultRecordingName();
      const soundId = createCustomSoundId('recording');
      cleanupRecorderResources();
      setIsRecording(false);
      try {
        const res = await CustomSound.stopRecording({ soundId, name: customName });
        onAddCustomSound({
          id: soundId,
          name: customName,
          source: 'recording',
          mimeType: 'audio/mp4',
          durationSec: res.durationSec,
          androidUri: res.contentUri,
          androidChannelId: res.channelId,
          createdAt: Date.now(),
        });
        setStatusMsg(`已保存录音「${customName}」，锁屏或退后台也能播放这段语音提醒`);
      } catch (err) {
        setErrorMsg(
          err instanceof Error && err.message
            ? err.message
            : '保存录音失败，请重试（建议至少录满 1 秒）'
        );
      }
      return;
    }

    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      cancelRecordingRef.current = false;
      recorderRef.current.stop();
    }
  };

  const handleCancelRecording = () => {
    if (isNativeAndroid()) {
      cleanupRecorderResources();
      setIsRecording(false);
      void CustomSound.cancelRecording().catch(() => undefined);
      return;
    }

    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      cancelRecordingRef.current = true;
      recorderRef.current.stop();
    } else {
      cleanupRecorderResources();
      setIsRecording(false);
    }
  };

  const handleImportAudioFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setErrorMsg(null);
    setStatusMsg(null);

    if (file.size > 30 * 1024 * 1024) {
      setErrorMsg('音频文件超过 30MB，建议选择短一点的歌曲或铃声');
      return;
    }

    try {
      const soundId = createCustomSoundId('file');
      const displayName = stripFileExtension(file.name) || '本地歌曲';
      const mimeType = file.type || 'audio/mpeg';
      let androidUri: string | undefined;
      let androidChannelId: string | undefined;

      if (isNativeAndroid()) {
        const base64Data = await blobToBase64(file);
        const registered = await CustomSound.registerCustomSound({
          soundId,
          name: displayName,
          mimeType,
          base64Data,
        });
        androidUri = registered.contentUri;
        androidChannelId = registered.channelId;
      } else {
        await saveAudioBlob(soundId, file);
      }

      onAddCustomSound({
        id: soundId,
        name: displayName,
        source: 'file',
        mimeType,
        ...(androidUri ? { androidUri } : {}),
        ...(androidChannelId ? { androidChannelId } : {}),
        createdAt: Date.now(),
      });
      setStatusMsg(`已添加「${displayName}」，可试听、设为全局默认或给单条任务使用`);
    } catch {
      setErrorMsg('导入歌曲失败，请换一个音频文件再试');
    }
  };

  const handleDeleteCustom = async (sound: CustomSoundMeta) => {
    if (playingId === sound.id) {
      stopActiveSound();
      setPlayingId(null);
    }
    if (isNativeAndroid() && (sound.androidChannelId || sound.androidUri)) {
      await CustomSound.removeCustomSound({
        channelId: sound.androidChannelId,
        contentUri: sound.androidUri,
      }).catch(() => undefined);
    }
    await deleteAudioBlob(sound.id);
    onDeleteCustomSound(sound.id);
    setStatusMsg(`已删除「${sound.name}」`);
  };

  return (
    <div
      className="calendar-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="提醒声音管理"
      onClick={() => {
        stopActiveSound();
        onClose();
      }}
    >
      <div className="sound-sheet" onClick={(e) => e.stopPropagation()}>
        <div className="editor-header">
          <h2 className="editor-title">提醒声音设置</h2>
          <button
            type="button"
            className="editor-close-icon"
            onClick={() => {
              stopActiveSound();
              onClose();
            }}
            aria-label="关闭声音设置"
          >
            ×
          </button>
        </div>

        <p className="sound-intro">
          这里设置<strong>全局默认铃声</strong>；单条任务也可单独选专属录音或歌曲（<strong>局部设置优先</strong>）。
        </p>

        {/* 录音与导入歌曲快捷操作区 */}
        <div className="sound-create-section">
          {isRecording ? (
            <div className="recording-live-box">
              <div className="recording-live-top">
                <span className="recording-dot" aria-hidden="true" />
                <span className="recording-timer">
                  录音中 {formatDuration(recordingSec || 1)}
                </span>
              </div>
              <input
                type="text"
                className="recording-name-input"
                value={recordingName}
                onChange={(e) => setRecordingName(e.target.value)}
                placeholder="给这段录音起个名字（如：记得喝水）"
                aria-label="录音名称"
              />
              <div className="recording-live-actions">
                <button
                  type="button"
                  className="calendar-close-btn"
                  onClick={handleCancelRecording}
                >
                  取消
                </button>
                <button
                  type="button"
                  className="recording-stop-btn"
                  onClick={handleStopRecording}
                >
                  停止并保存
                </button>
              </div>
            </div>
          ) : (
            <div className="sound-action-grid">
              <button
                type="button"
                className="sound-action-btn is-record"
                onClick={handleStartRecording}
              >
                <span className="sound-action-title">自己录音</span>
                <span className="sound-action-sub">说任何话当提醒</span>
              </button>

              <button
                type="button"
                className="sound-action-btn is-import"
                onClick={() => fileInputRef.current?.click()}
              >
                <span className="sound-action-title">选本地歌曲</span>
                <span className="sound-action-sub">支持 MP3 / M4A / WAV</span>
              </button>

              <input
                ref={fileInputRef}
                type="file"
                accept="audio/*"
                className="sr-only-input"
                onChange={handleImportAudioFile}
                aria-label="选择本地歌曲或音频文件"
              />
            </div>
          )}

          {statusMsg && <p className="sound-status-hint">{statusMsg}</p>}
          {errorMsg && <p className="form-error-hint">{errorMsg}</p>}
        </div>

        <div className="sound-scroll-body">
          {/* 我的录音与歌曲 */}
          <div className="sound-group">
            <h3 className="sound-group-title">
              我的录音与歌曲（{customSounds.length}）
            </h3>
            {customSounds.length === 0 ? (
              <p className="sound-empty-tip">
                还没有添加自定义录音或歌曲，点上方按钮即可录制或导入。
              </p>
            ) : (
              <ul className="sound-list">
                {customSounds.map((sound) => {
                  const isDefault = defaultSoundId === sound.id;
                  const isPlaying = playingId === sound.id;
                  return (
                    <li
                      key={sound.id}
                      className={`sound-row ${isDefault ? 'is-default' : ''}`}
                    >
                      <div className="sound-row-info">
                        <div className="sound-row-name-line">
                          <span className={`sound-source-tag is-${sound.source}`}>
                            {sound.source === 'recording' ? '录音' : '歌曲'}
                          </span>
                          <span className="sound-row-name">{sound.name}</span>
                        </div>
                        {sound.durationSec ? (
                          <span className="sound-row-desc">
                            时长 {formatDuration(sound.durationSec)}
                          </span>
                        ) : null}
                      </div>

                      <div className="sound-row-actions">
                        <button
                          type="button"
                          className="sound-mini-btn"
                          onClick={() => handleTogglePreview(sound.id)}
                        >
                          {isPlaying ? '停止' : '试听'}
                        </button>
                        <button
                          type="button"
                          className={`sound-default-btn ${isDefault ? 'is-selected' : ''}`}
                          onClick={() => onChangeDefaultSound(sound.id)}
                          aria-pressed={isDefault}
                        >
                          {isDefault ? '默认' : '设默认'}
                        </button>
                        <button
                          type="button"
                          className="sound-del-btn"
                          onClick={() => handleDeleteCustom(sound)}
                          aria-label={`删除声音：${sound.name}`}
                          title="删除"
                        >
                          ×
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          {/* 内置提醒铃声 */}
          <div className="sound-group">
            <h3 className="sound-group-title">内置提醒铃声</h3>
            <ul className="sound-list">
              {BUILTIN_SOUNDS.map((sound) => {
                const isDefault = defaultSoundId === sound.id;
                const isPlaying = playingId === sound.id;
                return (
                  <li
                    key={sound.id}
                    className={`sound-row ${isDefault ? 'is-default' : ''}`}
                  >
                    <div className="sound-row-info">
                      <span className="sound-row-name">{sound.name}</span>
                      <span className="sound-row-desc">{sound.description}</span>
                    </div>

                    <div className="sound-row-actions">
                      {sound.id !== 'builtin:silent' && (
                        <button
                          type="button"
                          className="sound-mini-btn"
                          onClick={() => handleTogglePreview(sound.id)}
                        >
                          {isPlaying ? '停止' : '试听'}
                        </button>
                      )}
                      <button
                        type="button"
                        className={`sound-default-btn ${isDefault ? 'is-selected' : ''}`}
                        onClick={() => onChangeDefaultSound(sound.id)}
                        aria-pressed={isDefault}
                      >
                        {isDefault ? '默认' : '设默认'}
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
        </div>
      </div>
    </div>
  );
}
