package com.zhoufeiersi.papermemo;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.media.AudioAttributes;
import android.media.MediaPlayer;
import android.media.MediaRecorder;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.OutputStream;

@CapacitorPlugin(
    name = "CustomSound",
    permissions = {
        @Permission(alias = "microphone", strings = { Manifest.permission.RECORD_AUDIO })
    }
)
public class CustomSoundPlugin extends Plugin {

    private MediaRecorder activeRecorder;
    private File activeTempFile;
    private long recordingStartMs = 0L;
    private MediaPlayer activePlayer;

    @PluginMethod
    public void ensureSilentChannel(PluginCall call) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationManager nm = (NotificationManager) getContext().getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) {
                NotificationChannel channel = new NotificationChannel(
                    "paper_memo_sound_silent",
                    "仅震动静音提醒",
                    NotificationManager.IMPORTANCE_HIGH
                );
                channel.setDescription("仅弹窗与震动，不播放提示音");
                channel.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
                channel.enableVibration(true);
                channel.setSound(null, null);
                nm.createNotificationChannel(channel);
            }
        }
        JSObject ret = new JSObject();
        ret.put("ok", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void startRecording(PluginCall call) {
        if (getPermissionState("microphone") != PermissionState.GRANTED) {
            requestPermissionForAlias("microphone", call, "micPermissionCallback");
            return;
        }
        beginRecordingInternal(call);
    }

    @PermissionCallback
    private void micPermissionCallback(PluginCall call) {
        if (getPermissionState("microphone") == PermissionState.GRANTED) {
            beginRecordingInternal(call);
        } else {
            call.reject("未授予麦克风权限，无法录音");
        }
    }

    private void beginRecordingInternal(PluginCall call) {
        releaseRecorder(true);
        try {
            File tempFile = new File(getContext().getCacheDir(), "memo_rec_" + System.currentTimeMillis() + ".m4a");
            MediaRecorder recorder = Build.VERSION.SDK_INT >= Build.VERSION_CODES.S
                ? new MediaRecorder(getContext())
                : createLegacyRecorder();

            recorder.setAudioSource(MediaRecorder.AudioSource.MIC);
            recorder.setOutputFormat(MediaRecorder.OutputFormat.MPEG_4);
            recorder.setAudioEncoder(MediaRecorder.AudioEncoder.AAC);
            recorder.setAudioSamplingRate(44100);
            recorder.setAudioEncodingBitRate(96000);
            recorder.setOutputFile(tempFile.getAbsolutePath());
            recorder.prepare();
            recorder.start();

            activeRecorder = recorder;
            activeTempFile = tempFile;
            recordingStartMs = System.currentTimeMillis();

            JSObject ret = new JSObject();
            ret.put("started", true);
            call.resolve(ret);
        } catch (Exception ex) {
            releaseRecorder(true);
            call.reject("启动录音失败：" + ex.getMessage(), ex);
        }
    }

    @SuppressWarnings("deprecation")
    private MediaRecorder createLegacyRecorder() {
        return new MediaRecorder();
    }

    @PluginMethod
    public void cancelRecording(PluginCall call) {
        releaseRecorder(true);
        JSObject ret = new JSObject();
        ret.put("canceled", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void stopRecording(PluginCall call) {
        String soundId = call.getString("soundId", "custom_rec_" + System.currentTimeMillis());
        String name = call.getString("name", "我的提醒录音");

        if (activeRecorder == null || activeTempFile == null) {
            call.reject("当前没有正在进行的录音");
            return;
        }

        File recordedFile = activeTempFile;
        long elapsedMs = Math.max(1000L, System.currentTimeMillis() - recordingStartMs);
        int durationSec = (int) Math.max(1L, Math.round(elapsedMs / 1000.0));

        try {
            activeRecorder.stop();
        } catch (Exception ex) {
            releaseRecorder(true);
            call.reject("录音时间太短或停止失败", ex);
            return;
        }

        releaseRecorder(false);

        try {
            byte[] bytes = readFileBytes(recordedFile);
            if (recordedFile.exists()) {
                recordedFile.delete();
            }
            if (bytes.length == 0) {
                call.reject("录音内容为空");
                return;
            }

            String channelId = buildChannelId(soundId);
            Uri mediaUri = insertIntoMediaStore(
                "paper_memo_" + sanitizeFilePart(soundId) + ".m4a",
                "audio/mp4",
                bytes
            );
            if (mediaUri == null) {
                call.reject("写入手机媒体库失败");
                return;
            }

            createSoundChannel(channelId, "自定义提醒：" + name, mediaUri);

            JSObject ret = new JSObject();
            ret.put("channelId", channelId);
            ret.put("contentUri", mediaUri.toString());
            ret.put("durationSec", durationSec);
            call.resolve(ret);
        } catch (Exception ex) {
            if (recordedFile.exists()) {
                recordedFile.delete();
            }
            call.reject("保存录音失败：" + ex.getMessage(), ex);
        }
    }

    @PluginMethod
    public void registerCustomSound(PluginCall call) {
        String soundId = call.getString("soundId");
        String name = call.getString("name", "本地歌曲");
        String mimeType = call.getString("mimeType", "audio/mpeg");
        String base64Data = call.getString("base64Data");

        if (soundId == null || base64Data == null || base64Data.isEmpty()) {
            call.reject("缺少音频数据");
            return;
        }

        try {
            byte[] bytes = Base64.decode(base64Data, Base64.DEFAULT);
            String ext = guessExtension(mimeType);
            String channelId = buildChannelId(soundId);
            Uri mediaUri = insertIntoMediaStore(
                "paper_memo_" + sanitizeFilePart(soundId) + "." + ext,
                normalizeMimeType(mimeType),
                bytes
            );
            if (mediaUri == null) {
                call.reject("无法写入手机音频库");
                return;
            }

            createSoundChannel(channelId, "自定义提醒：" + name, mediaUri);

            JSObject ret = new JSObject();
            ret.put("channelId", channelId);
            ret.put("contentUri", mediaUri.toString());
            call.resolve(ret);
        } catch (Exception ex) {
            call.reject("注册自定义铃声失败：" + ex.getMessage(), ex);
        }
    }

    @PluginMethod
    public void removeCustomSound(PluginCall call) {
        String channelId = call.getString("channelId");
        String contentUri = call.getString("contentUri");

        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && channelId != null && !channelId.isEmpty()) {
                NotificationManager nm = (NotificationManager) getContext().getSystemService(Context.NOTIFICATION_SERVICE);
                if (nm != null) {
                    nm.deleteNotificationChannel(channelId);
                }
            }
            if (contentUri != null && !contentUri.isEmpty()) {
                getContext().getContentResolver().delete(Uri.parse(contentUri), null, null);
            }
        } catch (Exception ignored) {
            // 忽略已删除或不存在的资源
        }

        JSObject ret = new JSObject();
        ret.put("removed", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void playUri(PluginCall call) {
        String contentUri = call.getString("contentUri");
        if (contentUri == null || contentUri.isEmpty()) {
            call.reject("缺少音频地址");
            return;
        }

        stopPlayerInternal();
        try {
            MediaPlayer player = new MediaPlayer();
            player.setAudioAttributes(
                new AudioAttributes.Builder()
                    .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
                    .setUsage(AudioAttributes.USAGE_MEDIA)
                    .build()
            );
            player.setDataSource(getContext(), Uri.parse(contentUri));
            player.setOnCompletionListener(mp -> {
                stopPlayerInternal();
                JSObject payload = new JSObject();
                payload.put("contentUri", contentUri);
                notifyListeners("audioEnded", payload);
            });
            player.setOnErrorListener((mp, what, extra) -> {
                stopPlayerInternal();
                JSObject payload = new JSObject();
                payload.put("contentUri", contentUri);
                notifyListeners("audioEnded", payload);
                return true;
            });
            player.prepare();
            player.start();
            activePlayer = player;

            JSObject ret = new JSObject();
            ret.put("playing", true);
            call.resolve(ret);
        } catch (Exception ex) {
            stopPlayerInternal();
            call.reject("播放音频失败：" + ex.getMessage(), ex);
        }
    }

    @PluginMethod
    public void stopAudio(PluginCall call) {
        stopPlayerInternal();
        JSObject ret = new JSObject();
        ret.put("stopped", true);
        call.resolve(ret);
    }

    private void stopPlayerInternal() {
        if (activePlayer != null) {
            try {
                if (activePlayer.isPlaying()) {
                    activePlayer.stop();
                }
            } catch (Exception ignored) {
            }
            try {
                activePlayer.release();
            } catch (Exception ignored) {
            }
            activePlayer = null;
        }
    }

    private void releaseRecorder(boolean deleteTemp) {
        if (activeRecorder != null) {
            try {
                activeRecorder.release();
            } catch (Exception ignored) {
            }
            activeRecorder = null;
        }
        if (deleteTemp && activeTempFile != null && activeTempFile.exists()) {
            activeTempFile.delete();
        }
        activeTempFile = null;
    }

    private byte[] readFileBytes(File file) throws IOException {
        byte[] buffer = new byte[(int) file.length()];
        try (FileInputStream fis = new FileInputStream(file)) {
            int offset = 0;
            while (offset < buffer.length) {
                int read = fis.read(buffer, offset, buffer.length - offset);
                if (read <= 0) break;
                offset += read;
            }
        }
        return buffer;
    }

    private Uri insertIntoMediaStore(String displayName, String mimeType, byte[] data) throws IOException {
        ContentResolver resolver = getContext().getContentResolver();
        Uri collection = Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q
            ? MediaStore.Audio.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY)
            : MediaStore.Audio.Media.EXTERNAL_CONTENT_URI;

        ContentValues values = new ContentValues();
        values.put(MediaStore.Audio.Media.DISPLAY_NAME, displayName);
        values.put(MediaStore.Audio.Media.MIME_TYPE, mimeType);
        values.put(MediaStore.Audio.Media.IS_NOTIFICATION, 1);
        values.put(MediaStore.Audio.Media.IS_ALARM, 1);

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            values.put(MediaStore.Audio.Media.RELATIVE_PATH, Environment.DIRECTORY_NOTIFICATIONS + "/PaperMemo");
            values.put(MediaStore.Audio.Media.IS_PENDING, 1);
        }

        Uri uri = resolver.insert(collection, values);
        if (uri == null) return null;

        try (OutputStream out = resolver.openOutputStream(uri)) {
            if (out == null) {
                resolver.delete(uri, null, null);
                return null;
            }
            out.write(data);
            out.flush();
        } catch (IOException ex) {
            resolver.delete(uri, null, null);
            throw ex;
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            ContentValues doneValues = new ContentValues();
            doneValues.put(MediaStore.Audio.Media.IS_PENDING, 0);
            resolver.update(uri, doneValues, null, null);
        }

        return uri;
    }

    private void createSoundChannel(String channelId, String channelName, Uri soundUri) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;

        NotificationManager nm = (NotificationManager) getContext().getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;

        AudioAttributes audioAttributes = new AudioAttributes.Builder()
            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
            .setUsage(AudioAttributes.USAGE_NOTIFICATION)
            .build();

        NotificationChannel channel = new NotificationChannel(
            channelId,
            channelName,
            NotificationManager.IMPORTANCE_HIGH
        );
        channel.setDescription("使用你录制的语音或所选歌曲进行到点提醒");
        channel.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        channel.enableVibration(true);
        channel.enableLights(true);
        channel.setSound(soundUri, audioAttributes);
        nm.createNotificationChannel(channel);
    }

    private String buildChannelId(String soundId) {
        return "paper_memo_custom_" + sanitizeFilePart(soundId);
    }

    private String sanitizeFilePart(String raw) {
        return raw.replaceAll("[^a-zA-Z0-9_]", "_");
    }

    private String normalizeMimeType(String mimeType) {
        if (mimeType == null || mimeType.trim().isEmpty()) return "audio/mpeg";
        int semi = mimeType.indexOf(';');
        return semi > 0 ? mimeType.substring(0, semi).trim() : mimeType.trim();
    }

    private String guessExtension(String mimeType) {
        String lower = normalizeMimeType(mimeType).toLowerCase();
        if (lower.contains("mp4") || lower.contains("m4a") || lower.contains("aac")) return "m4a";
        if (lower.contains("wav")) return "wav";
        if (lower.contains("ogg")) return "ogg";
        if (lower.contains("flac")) return "flac";
        return "mp3";
    }

    @Override
    protected void handleOnDestroy() {
        releaseRecorder(true);
        stopPlayerInternal();
        super.handleOnDestroy();
    }
}
