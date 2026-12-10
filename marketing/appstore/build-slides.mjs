#!/usr/bin/env node
// Renders the App Store screenshot set from slides.json.
//
// Output: 6 PNGs at 1320x2868, which is the 6.9 inch iPhone size Apple
// requires. One set at that size covers every iPhone, because Apple scales
// down but will not scale up.
//
// THE LOOK (1.1, Dec 2026). The app's own aurora: black with soft yellow
// light top left and orange light on the right, the same as the screens in
// the phone, so the caption, the frame and the app read as one picture.
// Sentence-case headlines in Sora, one grey line under each. No accent word:
// the yellow in the app carries the colour.
//
// HOW THE DEVICE IMAGE WORKS. Each slide uses screenshots/<n>.png, a real
// 1320x2868 capture from the iPhone 17 Pro Max simulator (see README for how
// they're made). If the file is missing the slide still renders, with a
// labelled placeholder naming the screen to capture. A slide with a
// placeholder in it must never be uploaded: Apple requires the actual app.
//
// Usage:  node marketing/appstore/build-slides.mjs
// Needs:  Google Chrome (headless screenshot), no npm dependencies.

import { readFileSync, writeFileSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT = join(HERE, 'out');
const SHOTS = join(HERE, 'screenshots');
const TMP = join(OUT, '.html');

const WIDTH = 1320;
const HEIGHT = 2868;

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

const YELLOW = '#FACC15';

// The phone: the capture at SCREEN_W wide inside a BEZEL-wide frame, sitting
// BOTTOM px above the bottom edge. Everything above it is the caption's.
const SCREEN_W = 940;
const BEZEL = 16;
const SCREEN_H = Math.round((SCREEN_W * HEIGHT) / WIDTH);
const BOTTOM = 130;
const DEVICE_TOP = HEIGHT - BOTTOM - (SCREEN_H + BEZEL * 2);

function escapeHtml(s) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function slideHtml(slide, shotPath) {
  const device = shotPath
    ? `<img class="shot" src="file://${shotPath}" alt="">`
    : `<div class="placeholder">
         <div class="ph-label">Screenshot ${slide.n}</div>
         <div class="ph-screen">${escapeHtml(slide.app_screen)}</div>
         <div class="ph-note">Capture at ${WIDTH}x${HEIGHT} on the iPhone 17 Pro Max simulator,<br>save as screenshots/${slide.n}.png and run this again.</div>
       </div>`;

  return `<!doctype html>
<html><head><meta charset="utf-8">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Sora:wght@400;600;700;800&display=swap" rel="stylesheet">
<style>
  * { margin: 0; padding: 0; box-sizing: border-box; }
  html, body {
    width: ${WIDTH}px; height: ${HEIGHT}px; overflow: hidden;
    font-family: Sora, -apple-system, BlinkMacSystemFont, "Helvetica Neue", sans-serif;
    -webkit-font-smoothing: antialiased;
    background-color: #000;
    /* The app's aurora (globals.css), scaled to the canvas. */
    background-image:
      radial-gradient(95% 34% at 0% 4%, rgba(250,204,21,.36), rgba(250,204,21,.14) 40%, rgba(250,204,21,.04) 65%, transparent 85%),
      radial-gradient(80% 30% at 108% 52%, rgba(255,112,40,.30), rgba(255,112,40,.10) 45%, transparent 80%),
      radial-gradient(90% 22% at 0% 100%, rgba(250,204,21,.20), rgba(250,204,21,.05) 50%, transparent 80%);
    background-repeat: no-repeat;
  }
  .caption {
    position: absolute; top: 0; left: 90px; right: 90px; height: ${DEVICE_TOP}px;
    display: flex; flex-direction: column; justify-content: center; align-items: center;
    text-align: center; padding-bottom: 10px;
  }
  h1 {
    font-size: 104px; line-height: 1.04; font-weight: 700;
    letter-spacing: -0.035em; color: #fff; text-wrap: balance;
  }
  p.sub {
    margin-top: 34px; font-size: 42px; line-height: 1.36; max-width: 1040px;
    font-weight: 400; color: #a1a1aa; letter-spacing: -0.01em; text-wrap: balance;
  }
  .device {
    position: absolute; left: 50%; top: ${DEVICE_TOP}px; transform: translateX(-50%);
    width: ${SCREEN_W + BEZEL * 2}px;
    padding: ${BEZEL}px;
    border-radius: 112px;
    background: #141416;
    box-shadow:
      inset 0 0 0 2px rgba(255,255,255,0.10),
      0 0 0 2px #000,
      0 50px 140px rgba(0,0,0,0.75);
  }
  .screen { border-radius: 96px; overflow: hidden; background: #000; height: ${SCREEN_H}px; }
  .shot { width: 100%; height: 100%; display: block; }
  .placeholder {
    width: 100%; height: 100%; padding: 140px 70px;
    display: flex; flex-direction: column; align-items: center; gap: 34px; text-align: center;
    background: repeating-linear-gradient(45deg, #0d0d10 0 28px, #121216 28px 56px);
  }
  .ph-label { font-size: 32px; font-weight: 700; color: ${YELLOW}; }
  .ph-screen { font-size: 36px; font-weight: 600; color: #e4e4e7; line-height: 1.4; }
  .ph-note { font-size: 24px; color: #71717a; line-height: 1.6; }
</style></head>
<body>
  <div class="caption">
    <h1>${escapeHtml(slide.headline)}</h1>
    ${slide.subhead ? `<p class="sub">${escapeHtml(slide.subhead)}</p>` : ''}
  </div>
  <div class="device"><div class="screen">${device}</div></div>
</body></html>`;
}

// --- main ------------------------------------------------------------------

const data = JSON.parse(readFileSync(join(HERE, 'slides.json'), 'utf8'));

mkdirSync(OUT, { recursive: true });
mkdirSync(TMP, { recursive: true });
mkdirSync(SHOTS, { recursive: true });

const missing = [];

for (const slide of data.slides) {
  const shot = join(SHOTS, `${slide.n}.png`);
  const hasShot = existsSync(shot);
  if (!hasShot) missing.push(slide.n);

  const htmlPath = join(TMP, `slide-${slide.n}.html`);
  writeFileSync(htmlPath, slideHtml(slide, hasShot ? shot : null));

  execFileSync(
    CHROME,
    [
      '--headless',
      '--disable-gpu',
      '--hide-scrollbars',
      '--force-device-scale-factor=1',
      '--allow-file-access-from-files',
      `--window-size=${WIDTH},${HEIGHT}`,
      `--screenshot=${join(OUT, `slide-${slide.n}.png`)}`,
      '--virtual-time-budget=4000',
      `file://${htmlPath}`,
    ],
    { stdio: 'ignore' },
  );

  console.log(`slide ${slide.n}  ${hasShot ? 'real screenshot' : 'PLACEHOLDER'}  ${slide.headline}`);
}

rmSync(TMP, { recursive: true, force: true });

console.log(`\n${data.slides.length} slides written to marketing/appstore/out/`);
if (missing.length) {
  console.log(`NOT upload-ready: slides ${missing.join(', ')} still have placeholders.`);
} else {
  console.log('All slides use real captures. Upload-ready.');
}
