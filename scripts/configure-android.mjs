import fs from 'node:fs';
import path from 'node:path';

const rootDir = process.cwd();
const androidDir = path.join(rootDir, 'android');
const manifestPath = path.join(androidDir, 'app', 'src', 'main', 'AndroidManifest.xml');
const stringsPath = path.join(androidDir, 'app', 'src', 'main', 'res', 'values', 'strings.xml');
const rawDir = path.join(androidDir, 'app', 'src', 'main', 'res', 'raw');
const javaPkgDir = path.join(
  androidDir,
  'app',
  'src',
  'main',
  'java',
  'com',
  'zhoufeiersi',
  'papermemo'
);

if (!fs.existsSync(manifestPath)) {
  console.error('找不到 android/app/src/main/AndroidManifest.xml，请先执行 npx cap add android');
  process.exit(1);
}

// 1. 注入安卓系统通知、精确闹钟与麦克风录音所需权限
const requiredPermissions = [
  'android.permission.POST_NOTIFICATIONS',
  'android.permission.SCHEDULE_EXACT_ALARM',
  'android.permission.RECEIVE_BOOT_COMPLETED',
  'android.permission.WAKE_LOCK',
  'android.permission.VIBRATE',
  'android.permission.RECORD_AUDIO',
  'android.permission.MODIFY_AUDIO_SETTINGS',
];

let manifest = fs.readFileSync(manifestPath, 'utf8');
const missingLines = requiredPermissions
  .filter((perm) => !manifest.includes(perm))
  .map((perm) => `    <uses-permission android:name="${perm}" />`);

if (missingLines.length > 0) {
  manifest = manifest.replace(
    '</manifest>',
    `${missingLines.join('\n')}\n</manifest>`
  );
  fs.writeFileSync(manifestPath, manifest, 'utf8');
  console.log(`已写入 ${missingLines.length} 项安卓提醒与录音权限到 AndroidManifest.xml`);
}

// 2. 确保应用显示名称为中文「纸笺计划」
if (fs.existsSync(stringsPath)) {
  let stringsXml = fs.readFileSync(stringsPath, 'utf8');
  stringsXml = stringsXml
    .replace(/<string name="app_name">[^<]*<\/string>/, '<string name="app_name">纸笺计划</string>')
    .replace(
      /<string name="title_activity_main">[^<]*<\/string>/,
      '<string name="title_activity_main">纸笺计划</string>'
    );
  fs.writeFileSync(stringsPath, stringsXml, 'utf8');
  console.log('已确认 strings.xml 应用名称为「纸笺计划」');
}

// 3. 构建期用纯代码合成内置提示音 WAV（零音频文件进 Git）
function synthesizeWavBuffer(notes) {
  const sampleRate = 44100;
  const totalSec = Math.max(...notes.map((n) => n.start + n.duration)) + 0.12;
  const numSamples = Math.ceil(totalSec * sampleRate);
  const pcm = new Int16Array(numSamples);

  for (const note of notes) {
    const startIdx = Math.floor(note.start * sampleRate);
    const len = Math.floor(note.duration * sampleRate);
    const attack = Math.max(1, Math.floor(0.015 * sampleRate));

    for (let i = 0; i < len && startIdx + i < numSamples; i++) {
      const t = i / sampleRate;
      const env =
        i < attack
          ? i / attack
          : Math.pow(1 - (i - attack) / Math.max(1, len - attack), 1.8);
      const phase = 2 * Math.PI * note.freq * t;
      const wave =
        note.wave === 'triangle'
          ? (2 / Math.PI) * Math.asin(Math.sin(phase))
          : Math.sin(phase) * 0.85 + Math.sin(phase * 2) * 0.15;
      const sample = wave * env * (note.amp ?? 0.55) * 32767;
      const idx = startIdx + i;
      pcm[idx] = Math.max(-32767, Math.min(32767, pcm[idx] + Math.round(sample)));
    }
  }

  const dataByteLength = pcm.length * 2;
  const buf = Buffer.alloc(44 + dataByteLength);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + dataByteLength, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16); // PCM chunk size
  buf.writeUInt16LE(1, 20); // AudioFormat = PCM
  buf.writeUInt16LE(1, 22); // Mono
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 2, 28); // ByteRate
  buf.writeUInt16LE(2, 32); // BlockAlign
  buf.writeUInt16LE(16, 34); // BitsPerSample
  buf.write('data', 36);
  buf.writeUInt32LE(dataByteLength, 40);

  for (let i = 0; i < pcm.length; i++) {
    buf.writeInt16LE(pcm[i], 44 + i * 2);
  }
  return buf;
}

fs.mkdirSync(rawDir, { recursive: true });
const builtInTones = {
  'memo_chime.wav': [
    { freq: 659.25, start: 0, duration: 0.2, wave: 'sine', amp: 0.55 },
    { freq: 880, start: 0.2, duration: 0.36, wave: 'sine', amp: 0.55 },
  ],
  'memo_windbell.wav': [
    { freq: 783.99, start: 0, duration: 0.26, wave: 'sine', amp: 0.48 },
    { freq: 987.77, start: 0.17, duration: 0.28, wave: 'sine', amp: 0.48 },
    { freq: 1174.66, start: 0.36, duration: 0.46, wave: 'sine', amp: 0.5 },
  ],
  'memo_marimba.wav': [
    { freq: 523.25, start: 0, duration: 0.14, wave: 'triangle', amp: 0.6 },
    { freq: 659.25, start: 0.15, duration: 0.14, wave: 'triangle', amp: 0.6 },
    { freq: 783.99, start: 0.3, duration: 0.24, wave: 'triangle', amp: 0.6 },
  ],
  'memo_triad.wav': [
    { freq: 659.25, start: 0, duration: 0.14, wave: 'sine', amp: 0.55 },
    { freq: 830.61, start: 0.14, duration: 0.14, wave: 'sine', amp: 0.55 },
    { freq: 987.77, start: 0.28, duration: 0.16, wave: 'sine', amp: 0.55 },
    { freq: 1318.51, start: 0.45, duration: 0.36, wave: 'sine', amp: 0.6 },
  ],
};

for (const [fileName, notes] of Object.entries(builtInTones)) {
  fs.writeFileSync(path.join(rawDir, fileName), synthesizeWavBuffer(notes));
}
console.log(`已构建期合成 ${Object.keys(builtInTones).length} 个内置提示音到 res/raw/`);

// 4. 注入原生 CustomSoundPlugin 并在 MainActivity 注册
const pluginTemplatePath = path.join(rootDir, 'android-templates', 'CustomSoundPlugin.java');
if (fs.existsSync(pluginTemplatePath) && fs.existsSync(javaPkgDir)) {
  fs.copyFileSync(pluginTemplatePath, path.join(javaPkgDir, 'CustomSoundPlugin.java'));
  const mainActivityPath = path.join(javaPkgDir, 'MainActivity.java');
  if (fs.existsSync(mainActivityPath)) {
    const mainActivityContent = `package com.zhoufeiersi.papermemo;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(CustomSoundPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
`;
    fs.writeFileSync(mainActivityPath, mainActivityContent, 'utf8');
    console.log('已注入 CustomSoundPlugin 并注册到 MainActivity.java');
  }
}
