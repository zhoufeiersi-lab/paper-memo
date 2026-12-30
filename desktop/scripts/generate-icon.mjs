import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const outDir = path.resolve(__dirname, '..', 'build-assets');
fs.mkdirSync(outDir, { recursive: true });

// 预计算 IEEE CRC-32 查找表
const crcTable = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) {
    c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  crcTable[n] = c >>> 0;
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function encodePng(width, height, rgba) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0; // filter: None
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }

  const compressed = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    signature,
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', compressed),
    makeChunk('IEND', Buffer.alloc(0)),
  ]);
}

function distToSegment(px, py, ax, ay, bx, by) {
  const abx = bx - ax;
  const aby = by - ay;
  const lenSq = abx * abx + aby * aby;
  if (lenSq === 0) return Math.hypot(px - ax, py - ay);
  const t = Math.max(0, Math.min(1, ((px - ax) * abx + (py - ay) * aby) / lenSq));
  return Math.hypot(px - (ax + t * abx), py - (ay + t * aby));
}

function blendPixel(buf, idx, r, g, b, alpha) {
  const a = Math.max(0, Math.min(1, alpha));
  if (a <= 0) return;
  const dstA = buf[idx + 3] / 255;
  const outA = a + dstA * (1 - a);
  if (outA <= 0) return;
  buf[idx] = Math.round((r * a + buf[idx] * dstA * (1 - a)) / outA);
  buf[idx + 1] = Math.round((g * a + buf[idx + 1] * dstA * (1 - a)) / outA);
  buf[idx + 2] = Math.round((b * a + buf[idx + 2] * dstA * (1 - a)) / outA);
  buf[idx + 3] = Math.round(outA * 255);
}

/**
 * 纯代码绘制「纸笺计划」暖纸笔记本 + 墨绿对勾图标（零图片文件进 Git）
 */
function renderNotebookIcon(size) {
  const rgba = Buffer.alloc(size * size * 4);
  const margin = size * 0.08;
  const left = margin;
  const top = margin;
  const right = size - margin;
  const bottom = size - margin;
  const radius = size * 0.18;
  const headerBottom = top + (bottom - top) * 0.24;
  const borderWidth = Math.max(1.2, size * 0.025);

  const checkThickness = Math.max(1.8, size * 0.078);
  const p1 = { x: size * 0.28, y: size * 0.59 };
  const p2 = { x: size * 0.44, y: size * 0.74 };
  const p3 = { x: size * 0.74, y: size * 0.42 };

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const px = x + 0.5;
      const py = y + 0.5;
      const idx = (y * size + x) * 4;

      // 圆角矩形有符号距离（负值在内部）
      const cx = Math.max(left + radius, Math.min(right - radius, px));
      const cy = Math.max(top + radius, Math.min(bottom - radius, py));
      const sdf = Math.hypot(px - cx, py - cy) - radius;

      if (sdf < 1) {
        const coverage = Math.max(0, Math.min(1, 0.5 - sdf));
        // 纸面底色 #FAF6ED
        let r = 250;
        let g = 246;
        let b = 237;

        // 顶部陶土棕装订眉条 #B85638
        if (py < headerBottom) {
          r = 184;
          g = 86;
          b = 56;
        } else {
          // 两条纸页浅横线 #E5DAC4
          const line1Y = top + (bottom - top) * 0.52;
          const line2Y = top + (bottom - top) * 0.74;
          const lineHalf = Math.max(0.7, size * 0.012);
          if (
            px > left + size * 0.09 &&
            px < right - size * 0.09 &&
            (Math.abs(py - line1Y) < lineHalf || Math.abs(py - line2Y) < lineHalf)
          ) {
            r = 229;
            g = 218;
            b = 196;
          }
        }

        // 外边框微描边 #CBBBA0
        if (sdf > -borderWidth) {
          r = py < headerBottom ? 156 : 203;
          g = py < headerBottom ? 70 : 187;
          b = py < headerBottom ? 44 : 160;
        }

        blendPixel(rgba, idx, r, g, b, coverage);

        // 墨绿色对勾 #2F694C
        const d1 = distToSegment(px, py, p1.x, p1.y, p2.x, p2.y);
        const d2 = distToSegment(px, py, p2.x, p2.y, p3.x, p3.y);
        const checkDist = Math.min(d1, d2) - checkThickness * 0.5;
        if (checkDist < 1) {
          const checkAlpha = Math.max(0, Math.min(1, 0.5 - checkDist)) * coverage;
          blendPixel(rgba, idx, 47, 105, 76, checkAlpha);
        }
      }
    }
  }

  return encodePng(size, size, rgba);
}

function encodeIco(entries) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // icon type
  header.writeUInt16LE(entries.length, 4);

  const dirSize = 16 * entries.length;
  let offset = 6 + dirSize;
  const dirBuffers = [];

  for (const entry of entries) {
    const dir = Buffer.alloc(16);
    dir[0] = entry.size >= 256 ? 0 : entry.size;
    dir[1] = entry.size >= 256 ? 0 : entry.size;
    dir[2] = 0;
    dir[3] = 0;
    dir.writeUInt16LE(1, 4); // planes
    dir.writeUInt16LE(32, 6); // bits per pixel
    dir.writeUInt32LE(entry.png.length, 8);
    dir.writeUInt32LE(offset, 12);
    dirBuffers.push(dir);
    offset += entry.png.length;
  }

  return Buffer.concat([header, ...dirBuffers, ...entries.map((e) => e.png)]);
}

const png256 = renderNotebookIcon(256);
const png64 = renderNotebookIcon(64);
const png48 = renderNotebookIcon(48);
const png32 = renderNotebookIcon(32);
const png16 = renderNotebookIcon(16);

fs.writeFileSync(path.join(outDir, 'icon.png'), png256);
fs.writeFileSync(path.join(outDir, 'tray.png'), png32);
fs.writeFileSync(
  path.join(outDir, 'icon.ico'),
  encodeIco([
    { size: 256, png: png256 },
    { size: 64, png: png64 },
    { size: 48, png: png48 },
    { size: 32, png: png32 },
    { size: 16, png: png16 },
  ])
);

console.log('已生成桌面端构建期图标（icon.png / tray.png / icon.ico，不进 Git）');
