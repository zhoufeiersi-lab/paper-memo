import fs from 'node:fs';
import path from 'node:path';

const rootDir = process.cwd();
const androidDir = path.join(rootDir, 'android');
const manifestPath = path.join(androidDir, 'app', 'src', 'main', 'AndroidManifest.xml');
const stringsPath = path.join(androidDir, 'app', 'src', 'main', 'res', 'values', 'strings.xml');

if (!fs.existsSync(manifestPath)) {
  console.error('找不到 android/app/src/main/AndroidManifest.xml，请先执行 npx cap add android');
  process.exit(1);
}

// 1. 注入安卓系统通知与精确闹钟所需权限
const requiredPermissions = [
  'android.permission.POST_NOTIFICATIONS',
  'android.permission.SCHEDULE_EXACT_ALARM',
  'android.permission.RECEIVE_BOOT_COMPLETED',
  'android.permission.WAKE_LOCK',
  'android.permission.VIBRATE',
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
  console.log(`已写入 ${missingLines.length} 项安卓提醒权限到 AndroidManifest.xml`);
} else {
  console.log('AndroidManifest.xml 已包含全部所需权限');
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
