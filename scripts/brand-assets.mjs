import sharp from 'sharp';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';

const COLORS = {
  bg: '#0B110D',
  bg2: '#12251A',
  gold: '#D8B45A',
  goldLight: '#F3D98D',
  goldDark: '#8E6E2B',
  cream: '#F6F5EE',
  green: '#39D878',
  dark: '#07100B',
};

const SHIELD = 'M512 108 L828 202 L828 508 C828 694 666 844 512 914 C358 844 196 694 196 508 L196 202 Z';
const SHIELD_INNER = 'M512 142 L800 225 L800 510 C800 676 650 812 512 876 C374 812 224 676 224 510 L224 225 Z';

function polar(cx, cy, r, angleDeg) {
  const a = (angleDeg * Math.PI) / 180;
  return [cx + r * Math.cos(a), cy + r * Math.sin(a)];
}

function polygonPoints(cx, cy, r, sides, rotationDeg) {
  return Array.from({ length: sides }, (_, i) => {
    const [x, y] = polar(cx, cy, r, rotationDeg + (360 / sides) * i);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  }).join(' ');
}

function ballMarkup() {
  const cx = 512;
  const cy = 452;
  const r = 118;
  const patches = [];
  const seams = [];
  for (let i = 0; i < 5; i++) {
    const angle = -90 + i * 72;
    const [ox, oy] = polar(cx, cy, 92, angle + 36);
    patches.push(`<polygon points="${polygonPoints(ox, oy, 31, 5, angle + 18)}" fill="${COLORS.dark}" opacity="0.92"/>`);
    const [sx, sy] = polar(cx, cy, 40, angle);
    seams.push(`<line x1="${sx.toFixed(1)}" y1="${sy.toFixed(1)}" x2="${ox.toFixed(1)}" y2="${oy.toFixed(1)}" stroke="${COLORS.dark}" stroke-width="7" opacity="0.8"/>`);
  }
  return `
    <g>
      <circle cx="${cx}" cy="${cy}" r="${r + 10}" fill="${COLORS.dark}" opacity="0.55"/>
      <circle cx="${cx}" cy="${cy}" r="${r}" fill="url(#ballGrad)" stroke="${COLORS.goldLight}" stroke-width="5"/>
      <g clip-path="url(#ballClip)">
        ${patches.join('')}
        ${seams.join('')}
        <polygon points="${polygonPoints(cx, cy, 42, 5, -90)}" fill="${COLORS.dark}"/>
        <polygon points="${polygonPoints(cx, cy, 28, 5, -90)}" fill="${COLORS.bg2}" opacity="0.72"/>
      </g>
      <circle cx="${cx - 36}" cy="${cy - 48}" r="15" fill="#FFFFFF" opacity="0.28"/>
    </g>`;
}

function starMarkup(cx, cy, outer, inner) {
  const points = [];
  for (let i = 0; i < 10; i++) {
    const [x, y] = polar(cx, cy, i % 2 === 0 ? outer : inner, -90 + i * 36);
    points.push(`${x.toFixed(1)},${y.toFixed(1)}`);
  }
  return `<polygon points="${points.join(' ')}" fill="url(#goldGrad)"/>`;
}

function crestMarkup() {
  return `
    <g>
      <path d="${SHIELD}" fill="url(#goldGrad)" stroke="${COLORS.goldDark}" stroke-width="5"/>
      <path d="${SHIELD_INNER}" fill="url(#shieldGrad)"/>
      <g clip-path="url(#innerClip)">
        <rect x="180" y="100" width="664" height="820" fill="url(#diamondPattern)" opacity="0.9"/>
        <rect x="180" y="100" width="664" height="820" fill="url(#greenGlow)" opacity="0.65"/>
      </g>
      <path d="${SHIELD_INNER}" fill="none" stroke="${COLORS.gold}" stroke-width="4" opacity="0.55"/>
      ${starMarkup(512, 252, 30, 13)}
      <polygon points="${polygonPoints(432, 255, 10, 4, 0)}" fill="${COLORS.gold}" opacity="0.8"/>
      <polygon points="${polygonPoints(592, 255, 10, 4, 0)}" fill="${COLORS.gold}" opacity="0.8"/>
      ${ballMarkup()}
      <rect x="326" y="646" width="372" height="92" rx="22" fill="${COLORS.dark}" stroke="url(#goldGrad)" stroke-width="6"/>
      <g fill="none" stroke="url(#goldGrad)" stroke-width="13" stroke-linecap="round" stroke-linejoin="round">
        <path d="M428 672 V712 M428 672 H443 C460 672 460 691 443 691 H428 M443 691 C462 691 462 712 443 712 H428"/>
        <path d="M482 672 V699 C482 714 506 714 506 699 V672"/>
        <path d="M532 712 V672 H562 M532 691 H555"/>
        <path d="M602 679 C593 668 562 671 562 692 C562 713 593 716 602 705"/>
      </g>
      <polygon points="512,856 526,876 512,896 498,876" fill="url(#goldGrad)"/>
    </g>`;
}

function defs() {
  return `
  <defs>
    <linearGradient id="bgGrad" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="${COLORS.bg}"/>
      <stop offset="0.55" stop-color="#0E1A13"/>
      <stop offset="1" stop-color="#14271B"/>
    </linearGradient>
    <radialGradient id="bgGlow" cx="0.5" cy="0.45" r="0.58">
      <stop offset="0" stop-color="#D8B45A" stop-opacity="0.20"/>
      <stop offset="0.55" stop-color="#1E4A2E" stop-opacity="0.18"/>
      <stop offset="1" stop-color="#0B110D" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="goldGrad" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="${COLORS.goldLight}"/>
      <stop offset="0.45" stop-color="${COLORS.gold}"/>
      <stop offset="1" stop-color="${COLORS.goldDark}"/>
    </linearGradient>
    <linearGradient id="shieldGrad" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#173322"/>
      <stop offset="0.55" stop-color="#0D1B13"/>
      <stop offset="1" stop-color="#07100B"/>
    </linearGradient>
    <radialGradient id="greenGlow" cx="0.5" cy="0.72" r="0.6">
      <stop offset="0" stop-color="#39D878" stop-opacity="0.18"/>
      <stop offset="1" stop-color="#39D878" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="ballGrad" cx="0.36" cy="0.3" r="0.85">
      <stop offset="0" stop-color="#FFFFFF"/>
      <stop offset="0.5" stop-color="${COLORS.cream}"/>
      <stop offset="1" stop-color="#D8B45A"/>
    </radialGradient>
    <pattern id="bgPattern" width="72" height="72" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
      <rect width="72" height="72" fill="none"/>
      <path d="M0 0 H72 V72 H0 Z" fill="none" stroke="${COLORS.gold}" stroke-width="2" opacity="0.16"/>
      <path d="M36 0 V72 M0 36 H72" stroke="${COLORS.gold}" stroke-width="1" opacity="0.10"/>
    </pattern>
    <pattern id="diamondPattern" width="58" height="58" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
      <rect width="58" height="58" fill="none"/>
      <rect x="4" y="4" width="50" height="50" fill="none" stroke="${COLORS.gold}" stroke-width="3" opacity="0.55"/>
      <rect x="18" y="18" width="22" height="22" fill="${COLORS.gold}" opacity="0.22"/>
    </pattern>
    <clipPath id="innerClip"><path d="${SHIELD_INNER}"/></clipPath>
    <clipPath id="ballClip"><circle cx="512" cy="452" r="118"/></clipPath>
    <clipPath id="shieldClip"><path d="${SHIELD}"/></clipPath>
  </defs>`;
}

function iconSvg() {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">
    ${defs()}
    <rect width="1024" height="1024" fill="url(#bgGrad)"/>
    <rect width="1024" height="1024" fill="url(#bgPattern)"/>
    <rect width="1024" height="1024" fill="url(#bgGlow)"/>
    <circle cx="512" cy="512" r="452" fill="none" stroke="${COLORS.gold}" stroke-width="3" opacity="0.22"/>
    <circle cx="512" cy="512" r="424" fill="none" stroke="${COLORS.gold}" stroke-width="1.5" opacity="0.16"/>
    ${crestMarkup()}
  </svg>`;
}

function transparentCrestSvg({ scale = 0.82, mono = false } = {}) {
  const offset = ((1 - scale) * 1024) / 2;
  if (mono) {
    return `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">
      ${defs()}
      <g transform="translate(${offset} ${offset}) scale(${scale})">
        <path d="${SHIELD}" fill="${COLORS.cream}"/>
        <path d="${SHIELD_INNER}" fill="none" stroke="${COLORS.bg}" stroke-width="16"/>
        <circle cx="512" cy="452" r="108" fill="${COLORS.bg}"/>
        <polygon points="${polygonPoints(512, 452, 46, 5, -90)}" fill="${COLORS.cream}"/>
        ${starMarkup(512, 252, 30, 13).replace('url(#goldGrad)', COLORS.bg)}
        <polygon points="512,856 526,876 512,896 498,876" fill="${COLORS.bg}"/>
      </g>
    </svg>`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">
    ${defs()}
    <g transform="translate(${offset} ${offset}) scale(${scale})">
      ${crestMarkup()}
    </g>
  </svg>`;
}

const outDir = path.resolve('assets');
await mkdir(outDir, { recursive: true });

await sharp(Buffer.from(iconSvg())).png().resize(1024, 1024).toFile(path.join(outDir, 'icon.png'));
await sharp(Buffer.from(transparentCrestSvg({ scale: 0.78 }))).png().resize(1024, 1024).toFile(path.join(outDir, 'adaptive-icon.png'));
await sharp(Buffer.from(transparentCrestSvg({ scale: 0.82, mono: true }))).png().resize(1024, 1024).toFile(path.join(outDir, 'monochrome-icon.png'));
await sharp(Buffer.from(transparentCrestSvg({ scale: 0.86 }))).png().resize(1024, 1024).toFile(path.join(outDir, 'splash-icon.png'));
await sharp(Buffer.from(iconSvg())).png().resize(64, 64).toFile(path.join(outDir, 'favicon.png'));

// A wide dark splash background with subtle gold geometry for web and store use.
const splashBg = `<svg xmlns="http://www.w3.org/2000/svg" width="1284" height="2778" viewBox="0 0 1284 2778">
  ${defs()}
  <rect width="1284" height="2778" fill="url(#bgGrad)"/>
  <rect width="1284" height="2778" fill="url(#bgPattern)"/>
  <rect width="1284" height="2778" fill="url(#bgGlow)"/>
</svg>`;
await sharp(Buffer.from(splashBg)).png().resize(1284, 2778).toFile(path.join(outDir, 'splash-background.png'));

console.log('Brand assets generated in assets/.');
