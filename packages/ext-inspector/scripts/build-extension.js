#!/usr/bin/env node
'use strict';

// Builds the DevTools extension in ./extension:
//   extension/dist/panel.js   bundled panel UI (esbuild)
//   extension/icons/*.png     generated icons
//   extension/manifest.json   version synced from package.json
// and, with --zip, ext-inspector-extension-<version>.zip for the Chrome Web Store.
//
//   npm run build:extension          # then load ./extension unpacked in chrome://extensions
//   npm run build:extension -- --zip

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const ROOT = path.resolve(__dirname, '..');
const EXT = path.join(ROOT, 'extension');
const pkg = require(path.join(ROOT, 'package.json'));

// ---------------------------------------------------------------- icons
// A crosshair (the picker symbol) on a blue rounded square, drawn per pixel
// with simple supersampling, encoded as PNG with zlib (no image dependencies).
function crc32(buf) {
  let c;
  const table = crc32.table || (crc32.table = Array.from({ length: 256 }, (_, n) => {
    c = n;
    for (let k = 0; k < 8; k++) { c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; }
    return c >>> 0;
  }));
  let crc = 0xffffffff;
  for (const b of buf) { crc = table[(crc ^ b) & 0xff] ^ (crc >>> 8); }
  return (crc ^ 0xffffffff) >>> 0;
}

function png(size, pixel) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    for (let x = 0; x < size; x++) {
      const [r, g, b, a] = pixel(x, y, size);
      raw.set([r, g, b, a], y * (size * 4 + 1) + 1 + x * 4);
    }
  }
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; ihdr[9] = 6; // 8-bit RGBA
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

function iconPixel(px, py, size) {
  const S = 4; // supersampling
  let bg = 0;
  let fg = 0;
  for (let sy = 0; sy < S; sy++) {
    for (let sx = 0; sx < S; sx++) {
      const x = (px + (sx + 0.5) / S) / size * 2 - 1; // -1..1
      const y = (py + (sy + 0.5) / S) / size * 2 - 1;
      const r = 0.38; // rounded square corner radius
      const qx = Math.max(Math.abs(x) - (1 - r), 0);
      const qy = Math.max(Math.abs(y) - (1 - r), 0);
      if (Math.hypot(qx, qy) <= r) { bg++; } else { continue; }
      const d = Math.hypot(x, y);
      const w = size <= 16 ? 0.16 : 0.11;
      const ring = Math.abs(d - 0.48) < w / 2;
      const cross = (Math.abs(x) < w / 2 && Math.abs(y) < 0.78 && Math.abs(y) > 0.2) ||
        (Math.abs(y) < w / 2 && Math.abs(x) < 0.78 && Math.abs(x) > 0.2);
      if (ring || cross) { fg++; }
    }
  }
  const n = S * S;
  if (!bg) { return [0, 0, 0, 0]; }
  const t = fg / bg; // white over blue
  const blue = [31, 111, 235];
  return [0, 1, 2].map(i => Math.round(blue[i] + (255 - blue[i]) * t)).concat(Math.round(255 * bg / n));
}

function writeIcons() {
  fs.mkdirSync(path.join(EXT, 'icons'), { recursive: true });
  [16, 48, 128].forEach(size => fs.writeFileSync(path.join(EXT, 'icons', `icon${size}.png`), png(size, iconPixel)));
}

// ---------------------------------------------------------------- zip
// Minimal stored+deflated zip writer (enough for the Web Store upload).
function zipDir(dir, outFile) {
  const files = [];
  (function walk(rel) {
    fs.readdirSync(path.join(dir, rel), { withFileTypes: true }).forEach(e => {
      const r = path.posix.join(rel, e.name);
      if (e.isDirectory()) { walk(r); } else { files.push(r); }
    });
  })('');
  const locals = [];
  const centrals = [];
  let offset = 0;
  files.sort().forEach(name => {
    const data = fs.readFileSync(path.join(dir, name));
    const comp = zlib.deflateRawSync(data);
    const nameBuf = Buffer.from(name);
    const crc = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(8, 8);
    local.writeUInt32LE(crc, 14); local.writeUInt32LE(comp.length, 18); local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    locals.push(local, nameBuf, comp);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(20, 4); central.writeUInt16LE(20, 6); central.writeUInt16LE(8, 10);
    central.writeUInt32LE(crc, 16); central.writeUInt32LE(comp.length, 20); central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(nameBuf.length, 28); central.writeUInt32LE(offset, 42);
    centrals.push(central, nameBuf);
    offset += 30 + nameBuf.length + comp.length;
  });
  const cd = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16);
  fs.writeFileSync(outFile, Buffer.concat([...locals, cd, end]));
  return files.length;
}

// ---------------------------------------------------------------- build
async function main() {
  const esbuild = require('esbuild');
  await esbuild.build({
    entryPoints: [path.join(ROOT, 'src/extension/panel-entry.js')],
    outfile: path.join(EXT, 'dist/panel.js'),
    bundle: true,
    format: 'iife',
    target: ['chrome110'],
    minify: true,
    legalComments: 'eof',
    logLevel: 'warning'
  });
  writeIcons();

  const manifestPath = path.join(EXT, 'manifest.json');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  if (manifest.version !== pkg.version) {
    manifest.version = pkg.version;
    fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n');
  }
  console.log(`extension built in ${path.relative(process.cwd(), EXT) || '.'} (v${manifest.version})`);

  if (process.argv.includes('--zip')) {
    const out = path.join(ROOT, `ext-inspector-extension-${manifest.version}.zip`);
    const n = zipDir(EXT, out);
    console.log(`zipped ${n} files -> ${path.relative(process.cwd(), out)}`);
  }
}

main().catch(e => { console.error(e); process.exit(1); });
