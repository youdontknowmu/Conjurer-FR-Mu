// Downloads the Upscayl engine bundled with SCMUI into ./upscayl:
//   upscayl/bin/upscayl-bin(.exe)  (+ its DLLs)   from github.com/upscayl/upscayl-ncnn releases (AGPL-3.0)
//   upscayl/models/<model>.param/.bin             from github.com/upscayl/upscayl (resources/models)
// Used by the Windows build (GitHub Actions) and locally before `npm run dev`:
//   npm run fetch-upscayl
// Versions are pinned so every build ships the same engine. Override with env vars if needed:
//   UPSCAYL_BIN_TAG, UPSCAYL_MODELS_REF, UPSCAYL_PLATFORM (windows | linux | macos)
// (Copied from SCM-UI_MU.) Zone upscale there needs ultrasharp-4x (text) and ultramix-balanced-4x (illustration detail): identical
// weights to 4x-UltraSharp.pth and 4x-UltraMix_Balanced.pth (checked layer by layer, 16/12/2026).
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';

const BIN_TAG = process.env.UPSCAYL_BIN_TAG || '20251207-174704';
const MODELS_REF = process.env.UPSCAYL_MODELS_REF || 'a00d55fee90e0f9435d5eaa86e76700df8199af8';
// Conjurer FR only enlarges art: the illustration model of the Zone upscale preset
const MODELS = ['ultramix-balanced-4x'];
const platform = process.env.UPSCAYL_PLATFORM
  || (process.platform === 'win32' ? 'windows' : process.platform === 'darwin' ? 'macos' : 'linux');

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..');
const dest = path.join(root, 'upscayl');
const binDir = path.join(dest, 'bin');
const modelsDir = path.join(dest, 'models');
const exeName = platform === 'windows' ? 'upscayl-bin.exe' : 'upscayl-bin';

const headers = { 'User-Agent': 'SCMUI-fetch-upscayl' };
// The token is only for the GitHub API (rate limit); raw/download hosts answer 404 to foreign tokens
const apiHeaders = { ...headers, Accept: 'application/vnd.github+json' };
if (process.env.GITHUB_TOKEN) apiHeaders.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;

async function download(url, file) {
  const res = await fetch(url, { headers, redirect: 'follow' });
  if (!res.ok) throw new Error(`${res.status} ${res.statusText} for ${url}`);
  const buf = Buffer.from(await res.arrayBuffer());
  fs.writeFileSync(file, buf);
  return buf.length;
}

function findFile(dir, name) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { const r = findFile(p, name); if (r) return r; }
    else if (e.name === name) return p;
  }
  return null;
}

async function fetchBin() {
  if (fs.existsSync(path.join(binDir, exeName))) {
    console.log(`[fetch-upscayl] ${exeName} already present`);
    return;
  }
  const relUrl = `https://api.github.com/repos/upscayl/upscayl-ncnn/releases/tags/${BIN_TAG}`;
  let res = await fetch(relUrl, { headers: apiHeaders });
  if (res.status === 401 || res.status === 403) res = await fetch(relUrl, { headers });   // bad token: public API without it
  const rel = await res.json();
  if (!rel.assets) throw new Error(`release ${BIN_TAG} not found: ${JSON.stringify(rel).slice(0, 200)}`);
  const re = platform === 'windows' ? /win/i : platform === 'macos' ? /mac|darwin|osx/i : /linux|ubuntu/i;
  const asset = rel.assets.find(a => re.test(a.name) && a.name.toLowerCase().endsWith('.zip'));
  if (!asset) throw new Error(`no ${platform} zip in release ${BIN_TAG}: ${rel.assets.map(a => a.name).join(', ')}`);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'upscayl-bin-'));
  const zip = path.join(tmp, asset.name);
  const n = await download(asset.browser_download_url, zip);
  console.log(`[fetch-upscayl] ${asset.name} (${(n / 1e6).toFixed(1)} MB)`);
  const out = path.join(tmp, 'x');
  fs.mkdirSync(out);
  if (process.platform === 'win32') {
    // Windows' own bsdtar reads zip files (Git's GNU tar, often first in PATH on CI, does not);
    // Expand-Archive can break when PowerShell 5 picks up PowerShell 7's Archive module (GitHub runners).
    const sysTar = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe');
    try {
      execFileSync(sysTar, ['-xf', zip, '-C', out], { stdio: 'inherit' });
    } catch (e) {
      console.log(`[fetch-upscayl] tar failed (${e.message}), trying .NET ZipFile`);
      execFileSync('powershell', ['-NoProfile', '-Command',
        `Add-Type -AssemblyName System.IO.Compression.FileSystem; [System.IO.Compression.ZipFile]::ExtractToDirectory('${zip}', '${out}')`], { stdio: 'inherit' });
    }
  } else {
    execFileSync('unzip', ['-q', zip, '-d', out], { stdio: 'inherit' });
  }
  const exe = findFile(out, exeName);
  if (!exe) throw new Error(`${exeName} not found in ${asset.name}`);
  fs.mkdirSync(binDir, { recursive: true });
  for (const f of fs.readdirSync(path.dirname(exe))) {          // the exe and the files next to it (DLLs)
    const p = path.join(path.dirname(exe), f);
    if (fs.statSync(p).isFile()) fs.copyFileSync(p, path.join(binDir, f));
  }
  if (platform !== 'windows') fs.chmodSync(path.join(binDir, exeName), 0o755);
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log(`[fetch-upscayl] ${exeName} -> ${binDir}`);
}

async function fetchModels() {
  fs.mkdirSync(modelsDir, { recursive: true });
  for (const m of MODELS) {
    for (const ext of ['param', 'bin']) {
      const file = path.join(modelsDir, `${m}.${ext}`);
      if (fs.existsSync(file) && fs.statSync(file).size > 0) continue;
      const n = await download(`https://raw.githubusercontent.com/upscayl/upscayl/${MODELS_REF}/resources/models/${m}.${ext}`, file);
      console.log(`[fetch-upscayl] ${m}.${ext} (${(n / 1e6).toFixed(1)} MB)`);
    }
  }
}

fs.mkdirSync(dest, { recursive: true });
fs.writeFileSync(path.join(dest, 'SOURCES.txt'),
  `upscayl-bin: https://github.com/upscayl/upscayl-ncnn release ${BIN_TAG} (AGPL-3.0)\n` +
  `models (${MODELS.join(', ')}): https://github.com/upscayl/upscayl/tree/${MODELS_REF}/resources/models\n` +
  `  ultrasharp-4x = 4x-UltraSharp by Kim2091, ultramix-balanced-4x = 4x-UltraMix_Balanced by Kim2091 (openmodeldb.info)\n`);
try {
  await fetchModels();
  await fetchBin();
  console.log('[fetch-upscayl] done');
} catch (e) {
  console.error(`[fetch-upscayl] failed: ${e.message}`);
  process.exit(1);
}
