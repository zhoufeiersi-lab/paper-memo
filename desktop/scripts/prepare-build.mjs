import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const desktopDir = path.resolve(__dirname, '..');
const rootDir = path.resolve(desktopDir, '..');
const rootDistDir = path.join(rootDir, 'dist');
const targetDistDir = path.join(desktopDir, 'renderer-dist');

// 1. 构建最新前端产物（与安卓端共用同一套 src/）
console.log('正在构建前端页面产物...');
execSync('npm run build', { cwd: rootDir, stdio: 'inherit' });

if (!fs.existsSync(path.join(rootDistDir, 'index.html'))) {
  throw new Error('找不到前端构建产物 dist/index.html');
}

// 2. 复制到 desktop/renderer-dist/ 供 Electron 打包
fs.rmSync(targetDistDir, { recursive: true, force: true });
fs.cpSync(rootDistDir, targetDistDir, { recursive: true });
console.log('已同步前端构建产物到 desktop/renderer-dist/');

// 3. 生成构建期桌面图标
execSync('node scripts/generate-icon.mjs', { cwd: desktopDir, stdio: 'inherit' });
