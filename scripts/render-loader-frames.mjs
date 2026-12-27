// Prerenders the boot-loader rotation frames with Three.js WebGL2
// (scripts/loader-frames-three.html: real extruded metallic PBR logo,
// neutral studio lights, real scanned metal PBR texture (ambientCG
// Metal009 CC0), seamless, no backglow, horizontal rotation, no shadow, no AI
// generation) and embeds the animated WebP into
// scripts/generate-loader.mjs so Vercel builds stay browser-free.
// The app ships only the image — faster than the Three.js runtime
// (Shifat 2026-12-21 21:29 Dhaka).
//
// Usage: npm run loader:render   (needs python3 + Pillow for WebP)
// Needs: devDependency `three` + a Chromium binary (CHROME_PATH env,
// or a Playwright headless-shell / system Chrome found automatically).
import { spawn, spawnSync } from 'node:child_process';
import { createServer } from 'node:http';
import { existsSync, readFileSync, readdirSync, writeFileSync, mkdirSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import { homedir } from 'node:os';
import { createHash } from 'node:crypto';

const root = new URL('..', import.meta.url).pathname.replace(/\/$/, '');
const shots = join(root, '..', 'starfall-ux-shots', 'loader-frames');
mkdirSync(shots, { recursive: true });
const pngPath = join(shots, 'sheet.png');
const webpPath = join(root, 'public', 'loader.webp');
const staticPath = join(root, 'public', 'loader-static.webp');

function findChrome() {
  if (process.env.CHROME_PATH && existsSync(process.env.CHROME_PATH)) return process.env.CHROME_PATH;
  const pw = join(homedir(), '.cache', 'ms-playwright');
  if (existsSync(pw)) {
    for (const dir of readdirSync(pw).sort().reverse()) {
      const shell = join(pw, dir, 'chrome-headless-shell-linux64', 'chrome-headless-shell');
      if (existsSync(shell)) return shell;
      const chrome = join(pw, dir, 'chrome-linux', 'chrome');
      if (existsSync(chrome)) return chrome;
    }
  }
  for (const p of ['/opt/meta-chromium/chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/google-chrome']) {
    if (existsSync(p)) return p;
  }
  throw new Error('No Chromium found. Set CHROME_PATH to a Chrome/Chromium binary.');
}

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.css': 'text/css' };
const server = createServer((req, res) => {
  const path = normalize(join(root, decodeURIComponent(new URL(req.url, 'http://x').pathname)));
  if (!path.startsWith(root) || !existsSync(path)) { res.writeHead(404).end(); return; }
  res.writeHead(200, { 'content-type': MIME[extname(path)] || 'application/octet-stream' });
  res.end(readFileSync(path));
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const url = `http://127.0.0.1:${server.address().port}/scripts/loader-frames-three.html`;
const chrome = findChrome();
const shot = await new Promise((resolve) => {
  const child = spawn(chrome, [
    '--headless', '--no-sandbox', '--disable-dev-shm-usage',
    '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
    '--hide-scrollbars', '--force-device-scale-factor=1',
    '--default-background-color=00000000',
    '--window-size=1536,1536', '--virtual-time-budget=15000',
    `--screenshot=${pngPath}`, url,
  ], { timeout: 90000 });
  let stderr = '';
  child.stderr.on('data', (d) => { stderr += d; });
  child.on('close', (status) => resolve({ status, stderr }));
  child.on('error', (err) => resolve({ status: 1, stderr: String(err) }));
});
server.close();
if (shot.status !== 0 || !existsSync(pngPath)) {
  throw new Error(`Screenshot failed: ${shot.stderr?.slice(0, 500)}`);
}

// PNG sheet -> animated WebP (36 frames, 83ms each = 3s loop, alpha
// kept, quality 85) + reduced-motion still (frame 34).
const py = spawnSync('python3', ['-c', `
from PIL import Image
im = Image.open(${JSON.stringify(pngPath)}).convert('RGBA')
frames = [im.crop((c*256, r*256, (c+1)*256, (r+1)*256)) for r in range(6) for c in range(6)]
frames[0].save(${JSON.stringify(webpPath)}, 'WEBP', save_all=True, append_images=frames[1:], duration=83, loop=0, quality=85, method=6)
frames[34].save(${JSON.stringify(staticPath)}, 'WEBP', quality=85, method=6)
`], { encoding: 'utf8' });
if (py.status !== 0) throw new Error(`WebP encode failed: ${py.stderr?.slice(0, 500)}`);

const webp = readFileSync(webpPath);
const stat = readFileSync(staticPath);
const md5 = createHash('md5').update(webp).digest('hex');
const staticMd5 = createHash('md5').update(stat).digest('hex');
const wrap = (buf) => buf.toString('base64').match(/.{1,100}/g).map((s) => `  "${s}"`).join(' +\n');
writeFileSync(join(root, 'scripts', 'generate-loader.mjs'), `// Generates public/loader.webp (animated WebP, 36 frames, 3s loop) and
// public/loader-static.webp (reduced-motion still) at build time so the
// repo stays text-only, same pattern as generate-og.mjs. Design: real 3D
// extruded neutral metallic Starfall logo (real scanned PBR texture,
// ambientCG Metal009 CC0, neutral studio lights, seamless, no backglow),
// rendered with Three.js on WebGL2 — the app ships only the animated
// image, no Three.js runtime and no CSS sprite stepping on the load path
// (Shifat 2026-12-21 22:00 Dhaka: animated WebP; versioned URL in
// index.html/sw.js so a stale cached sheet can never mask a new loader).
// Source: scripts/loader-frames-three.html; re-render with
// \`npm run loader:render\` (embeds the rasters here so Vercel builds
// never need a browser, and re-stamps the ?v= hashes).
// Animated md5: ${md5}
// Static md5: ${staticMd5}
import { writeFileSync } from 'node:fs';

const LOADER_WEBP_BASE64 =
${wrap(webp)};

const LOADER_STATIC_WEBP_BASE64 =
${wrap(stat)};

writeFileSync(new URL('../public/loader.webp', import.meta.url), Buffer.from(LOADER_WEBP_BASE64, 'base64'));
writeFileSync(new URL('../public/loader-static.webp', import.meta.url), Buffer.from(LOADER_STATIC_WEBP_BASE64, 'base64'));
`);

// Re-stamp the versioned loader URLs so caches always fetch the new art.
for (const rel of ['index.html', 'public/sw.js', 'src/components/AuthGate.tsx']) {
  const p = join(root, rel);
  const text = readFileSync(p, 'utf8')
    .replace(/\/loader\.webp\?v=[a-f0-9]+/g, `/loader.webp?v=${md5.slice(0, 8)}`)
    .replace(/\/loader-static\.webp\?v=[a-f0-9]+/g, `/loader-static.webp?v=${staticMd5.slice(0, 8)}`);
  writeFileSync(p, text);
}
console.log(`loader.webp animated WebP rendered via Three.js WebGL2: ${webp.length} bytes, md5 ${md5}; static ${stat.length} bytes, md5 ${staticMd5}`);
