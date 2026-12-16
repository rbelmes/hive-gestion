// Graba los cuadros de la portada (8 s, 30 fps) y los codifica con ffmpeg.
// Uso: NODE_PATH=$(npm root -g) node tools/video/rec.mjs   (requiere Playwright y ffmpeg)
import { createRequire } from 'module';
import { execSync } from 'child_process';
import { mkdirSync, rmSync } from 'fs';
import { fileURLToPath } from 'url';
import path from 'path';
const { chromium } = createRequire(import.meta.url)((process.env.NODE_PATH ? process.env.NODE_PATH + '/' : '') + 'playwright');
const here = path.dirname(fileURLToPath(import.meta.url)), root = path.resolve(here, '../..');
const FPS = 30, T = 8, N = FPS * T, frames = '/tmp/izadi-frames';
rmSync(frames, { recursive: true, force: true }); mkdirSync(frames, { recursive: true });
const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 1920, height: 1080 } });
await p.goto('file://' + here + '/anim.html');
for (let i = 0; i < N; i++) { await p.evaluate((t) => draw(t), i * T / N); await p.locator('#c').screenshot({ path: `${frames}/f${String(i).padStart(3, '0')}.png` }); }
await b.close();
const m = root + '/media';
execSync(`ffmpeg -y -loglevel error -framerate ${FPS} -i ${frames}/f%03d.png -c:v libx264 -preset slow -crf 22 -pix_fmt yuv420p -movflags +faststart -an ${m}/portada-1080.mp4`);
execSync(`ffmpeg -y -loglevel error -framerate ${FPS} -i ${frames}/f%03d.png -vf scale=1280:720 -c:v libx264 -preset slow -crf 24 -pix_fmt yuv420p -movflags +faststart -an ${m}/portada-720.mp4`);
execSync(`ffmpeg -y -loglevel error -i ${frames}/f000.png -vf scale=1280:720 -q:v 4 ${m}/poster.jpg`);
console.log('ok', m);
