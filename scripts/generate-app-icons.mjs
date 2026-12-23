import { writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const assets = join(root, 'assets');

const BG = '#0B0F14';
const SURFACE = '#151B24';
const TEAL = '#2DD4BF';

/** Full app icon (opaque). */
function iconSvg(size) {
  const s = size;
  const pad = s * 0.18;
  const stroke = Math.max(8, Math.round(s * 0.055));
  const cornerLen = s * 0.14;
  const cardW = s * 0.42;
  const cardH = s * 0.3;
  const cardX = (s - cardW) / 2;
  const cardY = (s - cardH) / 2;
  const cardR = s * 0.045;
  const stripeY = cardY + cardH * 0.28;
  const stripeH = Math.max(4, s * 0.028);

  const corners = [
    // TL
    `M ${pad} ${pad + cornerLen} V ${pad} H ${pad + cornerLen}`,
    // TR
    `M ${s - pad - cornerLen} ${pad} H ${s - pad} V ${pad + cornerLen}`,
    // BL
    `M ${pad} ${s - pad - cornerLen} V ${s - pad} H ${pad + cornerLen}`,
    // BR
    `M ${s - pad - cornerLen} ${s - pad} H ${s - pad} V ${s - pad - cornerLen}`,
  ].join(' ');

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${s}" height="${s}" viewBox="0 0 ${s} ${s}">
  <rect width="${s}" height="${s}" fill="${BG}"/>
  <path d="${corners}" fill="none" stroke="${TEAL}" stroke-width="${stroke}" stroke-linecap="round" stroke-linejoin="round"/>
  <rect x="${cardX}" y="${cardY}" width="${cardW}" height="${cardH}" rx="${cardR}" ry="${cardR}" fill="${SURFACE}" stroke="${TEAL}" stroke-width="${Math.max(4, stroke * 0.45)}"/>
  <rect x="${cardX + cardW * 0.12}" y="${stripeY}" width="${cardW * 0.76}" height="${stripeH}" rx="${stripeH / 2}" fill="${TEAL}" opacity="0.85"/>
</svg>`;
}

/** Adaptive foreground: mark on transparent, content in ~66% safe zone. */
function foregroundSvg(size) {
  const s = size;
  const pad = s * 0.22;
  const stroke = Math.max(8, Math.round(s * 0.05));
  const cornerLen = s * 0.12;
  const cardW = s * 0.36;
  const cardH = s * 0.26;
  const cardX = (s - cardW) / 2;
  const cardY = (s - cardH) / 2;
  const cardR = s * 0.04;
  const stripeY = cardY + cardH * 0.28;
  const stripeH = Math.max(4, s * 0.024);

  const corners = [
    `M ${pad} ${pad + cornerLen} V ${pad} H ${pad + cornerLen}`,
    `M ${s - pad - cornerLen} ${pad} H ${s - pad} V ${pad + cornerLen}`,
    `M ${pad} ${s - pad - cornerLen} V ${s - pad} H ${pad + cornerLen}`,
    `M ${s - pad - cornerLen} ${s - pad} H ${s - pad} V ${s - pad - cornerLen}`,
  ].join(' ');

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${s}" height="${s}" viewBox="0 0 ${s} ${s}">
  <path d="${corners}" fill="none" stroke="${TEAL}" stroke-width="${stroke}" stroke-linecap="round" stroke-linejoin="round"/>
  <rect x="${cardX}" y="${cardY}" width="${cardW}" height="${cardH}" rx="${cardR}" ry="${cardR}" fill="${SURFACE}" stroke="${TEAL}" stroke-width="${Math.max(4, stroke * 0.45)}"/>
  <rect x="${cardX + cardW * 0.12}" y="${stripeY}" width="${cardW * 0.76}" height="${stripeH}" rx="${stripeH / 2}" fill="${TEAL}" opacity="0.9"/>
</svg>`;
}

/** Themed monochrome: white silhouette on transparent. */
function monoSvg(size) {
  const s = size;
  const pad = s * 0.22;
  const stroke = Math.max(10, Math.round(s * 0.055));
  const cornerLen = s * 0.12;
  const cardW = s * 0.36;
  const cardH = s * 0.26;
  const cardX = (s - cardW) / 2;
  const cardY = (s - cardH) / 2;
  const cardR = s * 0.04;
  const stripeY = cardY + cardH * 0.28;
  const stripeH = Math.max(5, s * 0.028);
  const ink = '#FFFFFF';

  const corners = [
    `M ${pad} ${pad + cornerLen} V ${pad} H ${pad + cornerLen}`,
    `M ${s - pad - cornerLen} ${pad} H ${s - pad} V ${pad + cornerLen}`,
    `M ${pad} ${s - pad - cornerLen} V ${s - pad} H ${pad + cornerLen}`,
    `M ${s - pad - cornerLen} ${s - pad} H ${s - pad} V ${s - pad - cornerLen}`,
  ].join(' ');

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${s}" height="${s}" viewBox="0 0 ${s} ${s}">
  <path d="${corners}" fill="none" stroke="${ink}" stroke-width="${stroke}" stroke-linecap="round" stroke-linejoin="round"/>
  <rect x="${cardX}" y="${cardY}" width="${cardW}" height="${cardH}" rx="${cardR}" ry="${cardR}" fill="none" stroke="${ink}" stroke-width="${Math.max(5, stroke * 0.5)}"/>
  <rect x="${cardX + cardW * 0.12}" y="${stripeY}" width="${cardW * 0.76}" height="${stripeH}" rx="${stripeH / 2}" fill="${ink}"/>
</svg>`;
}

function backgroundSvg(size) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
  <rect width="${size}" height="${size}" fill="${BG}"/>
</svg>`;
}

async function writePng(name, svg, size) {
  const out = join(assets, name);
  await sharp(Buffer.from(svg)).resize(size, size).png().toFile(out);
  console.log('wrote', name, size);
}

await writePng('icon.png', iconSvg(1024), 1024);
await writePng('android-icon-foreground.png', foregroundSvg(1024), 1024);
await writePng('android-icon-background.png', backgroundSvg(1024), 1024);
await writePng('android-icon-monochrome.png', monoSvg(1024), 1024);
await writePng('splash-icon.png', foregroundSvg(512), 512);
await writePng('favicon.png', iconSvg(48), 48);

writeFileSync(join(assets, 'icon-source.svg'), iconSvg(1024));
console.log('done');
