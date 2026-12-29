// Conjurer FR Mu: local server.
//  - /app/          the tool (Vite + React)
//  - /cc.html       Card Conjurer creator, embedded by the tool (same origin, so the tool can drive it)
//  - everything else under / : Card Conjurer files, downloaded on demand from GitHub and cached in ./cc-cache
//  - /api/...       Scryfall images through the server (same origin: no tainted canvas), SCMUI Library, save
import svgPathBounds from 'svg-path-bounds';
import express from 'express';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Folder of this file: the repository in development; out/ in the desktop app (bundled as CommonJS,
// where __dirname exists and import.meta does not)
const APP_DIR: string = typeof __dirname !== 'undefined' ? __dirname : path.dirname(fileURLToPath(import.meta.url));
// Built interface (vite build): ./dist in the repository, ../dist next to out/ in the desktop app
const STATIC_DIR = fs.existsSync(path.join(APP_DIR, 'dist', 'index.html')) ? path.join(APP_DIR, 'dist') : path.join(APP_DIR, '..', 'dist');
// Writable data (Card Conjurer cache, settings): the repository, or the app's user data folder (set by Electron)
const DATA_DIR = process.env.CFR_DATA_DIR || APP_DIR;
const PORT = Number(process.env.PORT || 4300);
const isProd = process.env.NODE_ENV === 'production';

// Card Conjurer source: Investigamer/cardconjurer (local-use repository), pinned commit
const CC_REPO = 'Investigamer/cardconjurer';
const CC_REF = process.env.CC_REF || '2fcddba8966156d484cedf54d8214996748dd5e1';
const CC_CACHE = path.join(DATA_DIR, 'cc-cache');
// Optional: a full local clone of Card Conjurer, used before the cache / GitHub
const CC_LOCAL_DIR = process.env.CC_LOCAL_DIR || '';
const CONFIG_FILE = path.join(DATA_DIR, 'config.json');

const app = express();
app.use(express.json({ limit: '80mb' }));

// ---------------------------------------------------------------- config (chosen SCMUI library)

const readConfig = (): any => { try { return JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8')); } catch { return {}; } };
const writeConfig = (c: any) => fs.writeFileSync(CONFIG_FILE, JSON.stringify(c, null, 2));

const libraryCandidates = () => {
  const list: { label: string; path: string }[] = [];
  const appData = process.env.APPDATA || (process.platform === 'win32' ? path.join(os.homedir(), 'AppData', 'Roaming') : '');
  if (appData) list.push({ label: 'SCMUI installé', path: path.join(appData, 'SCMUI', 'src', 'Library', 'front') });
  list.push({ label: 'SCMUI en développement', path: path.join('C:\\Dev\\SCM-UI_MU', 'src', 'Library', 'front') });
  if (process.env.SCMUI_LIBRARY) list.push({ label: 'SCMUI_LIBRARY', path: process.env.SCMUI_LIBRARY });
  const custom = readConfig().libraryPath;
  if (custom && !list.some(l => l.path === custom)) list.push({ label: 'Personnalisé', path: custom });
  return list.map(l => ({ ...l, exists: fs.existsSync(l.path) || fs.existsSync(path.dirname(l.path)) }));
};

app.get('/api/library', (_req, res) => {
  const candidates = libraryCandidates();
  const chosen = readConfig().libraryPath || candidates.find(c => c.exists)?.path || '';
  res.json({ candidates, chosen });
});

app.post('/api/library', (req, res) => {
  const p = String(req.body?.path || '').trim();
  if (!p) return res.status(400).json({ error: 'Chemin vide' });
  writeConfig({ ...readConfig(), libraryPath: p });
  res.json({ ok: true, chosen: p });
});

// Save a rendered card (PNG data URL) into the SCMUI library (front)
// Save Scryfall's own image of the French print as is (original frame), same naming rules as /api/save
app.post('/api/save-remote', async (req, res) => {
  const url = String(req.body?.url || '');
  if (!/^https:\/\/cards\.scryfall\.io\//.test(url)) return res.status(400).json({ error: 'URL non autorisée' });
  try {
    const r = await fetch(url, { headers: { 'User-Agent': 'ConjurerFRMu/1.0' } });
    if (!r.ok) throw new Error(`Scryfall : ${r.status}`);
    const buf = Buffer.from(await r.arrayBuffer());
    const mime = url.includes('.png') ? 'image/png' : 'image/jpeg';
    req.body.dataUrl = `data:${mime};base64,${buf.toString('base64')}`;
    return saveHandler(req, res);
  } catch (e: any) {
    res.status(502).json({ error: e?.message || String(e) });
  }
});

const saveHandler = (req: express.Request, res: express.Response) => {
  try {
    const frontDir = readConfig().libraryPath || libraryCandidates().find(c => c.exists)?.path;
    if (!frontDir) return res.status(400).json({ error: 'Aucune Library SCMUI trouvée : choisis le dossier dans l’en-tête.' });
    const m = /^data:image\/(png|jpeg);base64,(.+)$/.exec(String(req.body?.dataUrl || ''));
    if (!m) return res.status(400).json({ error: 'Image invalide' });
    const ext = m[1] === 'jpeg' ? 'jpg' : 'png';
    // SCM pairs a back with its front by file name: Library/double_sided/<same name as in front>
    let dir = frontDir;
    if (req.body?.folder === 'double_sided') {
      if (path.basename(frontDir).toLowerCase() !== 'front') {
        return res.status(400).json({ error: 'La Library choisie ne se termine pas par « front » : impossible de placer le verso dans double_sided.' });
      }
      dir = path.join(path.dirname(frontDir), 'double_sided');
    }
    const base = String(req.body?.filename || 'carte').replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 150) || 'carte';
    fs.mkdirSync(dir, { recursive: true });
    let name = base;
    if (fs.existsSync(path.join(dir, `${name}.${ext}`)) && !req.body?.overwrite) {
      let i = 2;
      while (fs.existsSync(path.join(dir, `${base} ${i}.${ext}`))) i++;
      name = `${base} ${i}`;
    }
    const file = path.join(dir, `${name}.${ext}`);
    fs.writeFileSync(file, Buffer.from(m[2], 'base64'));
    res.json({ ok: true, path: file, name });
  } catch (e: any) {
    res.status(500).json({ error: e?.message || String(e) });
  }
};
app.post('/api/save', saveHandler);

// ---------------------------------------------------------------- the user's work (list + changes, translations)

const STORES = new Set(['session', 'translations']);
app.get('/api/store/:name', (req, res) => {
  if (!STORES.has(req.params.name)) return res.status(404).end();
  const file = path.join(DATA_DIR, `${req.params.name}.json`);
  try { res.json(JSON.parse(fs.readFileSync(file, 'utf8'))); } catch { res.json(null); }
});
app.put('/api/store/:name', (req, res) => {
  if (!STORES.has(req.params.name)) return res.status(404).end();
  const file = path.join(DATA_DIR, `${req.params.name}.json`);
  try {
    // written aside then renamed: a crash never leaves half a file
    fs.writeFileSync(file + '.part', JSON.stringify(req.body));
    fs.renameSync(file + '.part', file);
    res.json({ ok: true });
  } catch (e: any) { res.status(500).json({ error: e?.message || String(e) }); }
});

// ---------------------------------------------------------------- Scryfall images (same origin)

const IMG_CACHE = path.join(CC_CACHE, '_images');
app.get('/api/img', async (req, res) => {
  const url = String(req.query.url || '');
  if (!/^https:\/\/(cards|svgs)\.scryfall\.io\//.test(url)) return res.status(400).end();
  try {
    const key = url.replace(/^https:\/\//, '').replace(/[^a-zA-Z0-9._-]+/g, '_').slice(-180);
    const file = path.join(IMG_CACHE, key);
    if (!fs.existsSync(file)) {
      const r = await fetch(url, { headers: { 'User-Agent': 'ConjurerFRMu/1.0' } });
      if (!r.ok) return res.status(r.status).end();
      fs.mkdirSync(IMG_CACHE, { recursive: true });
      fs.writeFileSync(file, Buffer.from(await r.arrayBuffer()));
    }
    res.type(url.includes('.svg') ? 'image/svg+xml' : url.includes('.png') ? 'image/png' : 'image/jpeg');
    res.sendFile(file);
  } catch (e: any) {
    res.status(502).send(e?.message || String(e));
  }
});

// ---------------------------------------------------------------- AI upscale of the art (Upscayl)

// The art from Scryfall is small (art crop ~626 px wide): enlarged ×4 by a real AI model before going
// into the card, it prints far better than Card Conjurer's plain resize. Art only (no text), so a single
// model: UltraMix Balanced, the art model of the Zone upscale preset.
const ART_MODEL = 'ultramix-balanced-4x';
const HD_CACHE = () => path.join(CC_CACHE, '_hd');
interface Upscayl { bin: string; models: string }
const findUpscayl = (): Upscayl | null => {
  const local = process.env.LOCALAPPDATA || '', pf = process.env.ProgramFiles || 'C:\\Program Files';
  const dirs = [
    ...(process.env.CFR_RESOURCES ? [path.join(process.env.CFR_RESOURCES, 'upscayl')] : []), // copy bundled with this app
    path.join(APP_DIR, 'upscayl'), path.join(APP_DIR, '..', 'upscayl'), path.join(process.cwd(), 'upscayl'),
    // SCMUI-MU installed (mu.7+ ships the same engine), or in development
    path.join(local, 'Programs', 'SCMUI', 'resources', 'upscayl'), path.join(pf, 'SCMUI', 'resources', 'upscayl'),
    'C:\\Dev\\SCM-UI_MU\\upscayl',
    // Upscayl itself
    path.join(local, 'Programs', 'Upscayl', 'resources'), path.join(local, 'Programs', 'upscayl', 'resources'),
    path.join(pf, 'Upscayl', 'resources'),
    ...(process.env.UPSCAYL_RESOURCES ? [process.env.UPSCAYL_RESOURCES] : []),
  ];
  for (const d of dirs) {
    const bin = path.join(d, 'bin', process.platform === 'win32' ? 'upscayl-bin.exe' : 'upscayl-bin');
    const models = path.join(d, 'models');
    if (fs.existsSync(bin) && fs.existsSync(path.join(models, `${ART_MODEL}.param`))) return { bin, models };
  }
  return null;
};
let upscaylCache: { at: number; v: Upscayl | null } | null = null;
const upscayl = () => {
  if (!upscaylCache || Date.now() - upscaylCache.at > 30000) upscaylCache = { at: Date.now(), v: findUpscayl() };
  return upscaylCache.v;
};

/** Original image from Scryfall, through the local cache. */
const cachedImage = async (url: string): Promise<string> => {
  const key = url.replace(/^https:\/\//, '').replace(/[^a-zA-Z0-9._-]+/g, '_').slice(-180);
  const file = path.join(IMG_CACHE, key);
  if (!fs.existsSync(file)) {
    const r = await fetch(url, { headers: { 'User-Agent': 'ConjurerFRMu/1.0' } });
    if (!r.ok) throw Object.assign(new Error(`Scryfall : ${r.status}`), { status: r.status });
    fs.mkdirSync(IMG_CACHE, { recursive: true });
    fs.writeFileSync(file, Buffer.from(await r.arrayBuffer()));
  }
  return file;
};

// one upscale at a time (the GPU is shared), same image asked twice: same job
let hdQueue: Promise<unknown> = Promise.resolve();
const hdJobs = new Map<string, Promise<string>>();
const upscaleArt = (src: string, key: string): Promise<string> => {
  const out = path.join(HD_CACHE(), `${key}.png`);
  if (fs.existsSync(out)) return Promise.resolve(out);
  if (hdJobs.has(key)) return hdJobs.get(key)!;
  const job = hdQueue.then(() => new Promise<string>((resolve, reject) => {
    const u = upscayl();
    if (!u) return reject(new Error('Upscayl introuvable'));
    fs.mkdirSync(HD_CACHE(), { recursive: true });
    const tmp = out + '.part.png';
    const p = spawn(u.bin, ['-i', src, '-o', tmp, '-m', u.models, '-n', ART_MODEL, '-s', '4', '-f', 'png'], { windowsHide: true });
    let err = '';
    p.stderr.on('data', d => { err += d.toString(); });
    const timer = setTimeout(() => p.kill(), 600000);
    p.on('error', e => { clearTimeout(timer); reject(e); });
    p.on('close', code => {
      clearTimeout(timer);
      if (code === 0 && fs.existsSync(tmp)) { fs.renameSync(tmp, out); resolve(out); }
      else reject(new Error(`upscayl-bin (${code}) : ${err.trim().slice(-300)}`));
    });
  }));
  hdQueue = job.catch(() => null);
  hdJobs.set(key, job);
  job.finally(() => hdJobs.delete(key));
  return job;
};

app.get('/api/upscayl', (_req, res) => {
  const u = upscayl();
  res.json({ available: !!u, model: ART_MODEL, path: u?.bin || null });
});

// Art enlarged ×4 by AI (cached); the original when the engine is missing or fails (header X-Art: ai|original)
app.get('/api/art-hd', async (req, res) => {
  const url = String(req.query.url || '');
  if (!/^https:\/\/cards\.scryfall\.io\//.test(url)) return res.status(400).end();
  let src: string;
  try { src = await cachedImage(url); } catch (e: any) { return res.status(e?.status || 502).send(e?.message || String(e)); }
  const key = path.basename(src).replace(/\.(jpe?g|png)$/i, '') + `_${ART_MODEL}`;
  try {
    const hd = await upscaleArt(src, key);
    res.set('X-Art', 'ai').type('image/png').sendFile(hd);
  } catch (e: any) {
    console.error('[art-hd]', e?.message || e);
    res.set('X-Art', 'original').set('X-Art-Error', encodeURIComponent(String(e?.message || e).slice(0, 200)))
      .type(url.includes('.png') ? 'image/png' : 'image/jpeg').sendFile(src);
  }
});

// ---------------------------------------------------------------- Card Conjurer, on demand

// Set symbols newer than the pinned Card Conjurer: Scryfall's set icon, drawn like Card Conjurer's own symbols
// (thick black outline, rarity gradient; commons black with a white outline).
const SYMBOL_STYLE = 'cfr-symbol-v3';
const RARITY_STOPS: Record<string, string[]> = {
  u: ['#536e78', '#99aebc', '#d9eaf3', '#99aebc', '#536e78'],
  r: ['#8b723c', '#d2bb7b', '#ebd491', '#d2bb7b', '#8b723c'],
  m: ['#bf331c', '#d3641c', '#f4a51f', '#d3641c', '#bf331c'],
  s: ['#4b1d5e', '#7d3f98', '#b27cc8', '#7d3f98', '#4b1d5e'],
};
const setIconCache = new Map<string, string>();
/** Icon URL of a set: Scryfall's set record (promos, Lists and the like point to their parent's icon). */
const setIconUrl = async (set: string): Promise<string> => {
  if (setIconCache.has(set)) return setIconCache.get(set)!;
  let url = `https://svgs.scryfall.io/sets/${set}.svg`;
  try {
    const r = await fetch(`https://api.scryfall.com/sets/${set}`, { headers: { 'User-Agent': 'ConjurerFRMu/1.0', Accept: 'application/json' } });
    if (r.ok) {
      const j: any = await r.json();
      if (j.icon_svg_uri) url = String(j.icon_svg_uri).split('?')[0];
    }
  } catch (_) {}
  setIconCache.set(set, url);
  return url;
};
/** Bounding box of the drawing itself (Scryfall icons sit in a square with margins; Card Conjurer
 *  fits the whole image in the symbol box, so margins make the symbol small and off-place). */
const drawingBounds = (svg: string): [number, number, number, number] | null => {
  if (/\stransform\s*=/.test(svg)) return null;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const add = (a: number, b: number, c: number, d: number) => {
    if (![a, b, c, d].every(Number.isFinite)) return;
    x0 = Math.min(x0, a); y0 = Math.min(y0, b); x1 = Math.max(x1, c); y1 = Math.max(y1, d);
  };
  const attr = (tag: string, n: string) => parseFloat(new RegExp(`\\s${n}\\s*=\\s*"([-\\d.e]+)`, 'i').exec(tag)?.[1] || 'NaN');
  try {
    for (const m of svg.matchAll(/<path\b[^>]*\sd\s*=\s*"([^"]+)"/gi)) {
      const [a, b, c, d] = svgPathBounds(m[1]);
      add(a, b, c, d);
    }
    for (const m of svg.matchAll(/<(polygon|polyline)\b[^>]*\spoints\s*=\s*"([^"]+)"/gi)) {
      const n = m[2].trim().split(/[\s,]+/).map(Number);
      for (let i = 0; i + 1 < n.length; i += 2) add(n[i], n[i + 1], n[i], n[i + 1]);
    }
    for (const m of svg.matchAll(/<(circle|ellipse)\b[^>]*>/gi)) {
      const cx = attr(m[0], 'cx') || 0, cy = attr(m[0], 'cy') || 0;
      const rx = attr(m[0], m[1] === 'circle' ? 'r' : 'rx'), ry = attr(m[0], m[1] === 'circle' ? 'r' : 'ry');
      add(cx - rx, cy - ry, cx + rx, cy + ry);
    }
    for (const m of svg.matchAll(/<rect\b[^>]*>/gi)) {
      const rx = attr(m[0], 'x') || 0, ry = attr(m[0], 'y') || 0;
      add(rx, ry, rx + attr(m[0], 'width'), ry + attr(m[0], 'height'));
    }
  } catch { return null; }
  return x1 > x0 && y1 > y0 ? [x0, y0, x1 - x0, y1 - y0] : null;
};

export const styleSetSymbol = (svg: string, rarity: string): string => {
  const vbm = /viewBox\s*=\s*"([^"]+)"/i.exec(svg);
  let [x, y, w, h] = vbm ? vbm[1].trim().split(/[\s,]+/).map(Number) : [0, 0, 0, 0];
  if (!w || !h) {
    w = parseFloat(/\swidth\s*=\s*"([\d.]+)/i.exec(svg)?.[1] || '32');
    h = parseFloat(/\sheight\s*=\s*"([\d.]+)/i.exec(svg)?.[1] || '32');
    x = 0; y = 0;
  }
  const tight = drawingBounds(svg);
  if (tight) [x, y, w, h] = tight;
  const inner = svg
    .replace(/<\?xml[\s\S]*?\?>/g, '').replace(/<!--[\s\S]*?-->/g, '')
    .replace(/^[\s\S]*?<svg\b[^>]*>/i, '').replace(/<\/svg>\s*$/i, '')
    .replace(/\s(fill|stroke|stroke-width)\s*=\s*"[^"]*"/gi, '')
    .replace(/(fill|stroke|stroke-width)\s*:[^;"]*;?/gi, '');
  const sw = Math.max(w, h) * 0.05; // visible outline, as on Card Conjurer's symbols
  const pad = sw * 1.2;
  const stops = RARITY_STOPS[rarity];
  const grad = stops
    ? `<defs><linearGradient id="rg" gradientUnits="userSpaceOnUse" x1="${x}" y1="0" x2="${x + w}" y2="0">${stops
        .map((c, i) => `<stop offset="${[0, 0.3, 0.5, 0.7, 1][i]}" stop-color="${c}"/>`).join('')}</linearGradient></defs>`
    : '';
  const fill = stops ? 'url(#rg)' : '#000';
  const outline = stops ? '#000' : '#fff';
  const W = 600, H = Math.round(600 * (h + 2 * pad) / (w + 2 * pad));
  return `<svg xmlns="http://www.w3.org/2000/svg" data-style="${SYMBOL_STYLE}" width="${W}" height="${H}" viewBox="${x - pad} ${y - pad} ${w + 2 * pad} ${h + 2 * pad}">${grad}`
    + `<g fill="${fill}" stroke="${outline}" stroke-width="${sw * 2}" stroke-linejoin="round" paint-order="stroke">${inner}</g></svg>`;
};
const setSymbolFallback = async (set: string, rarity: string): Promise<Buffer | null> => {
  try {
    const r = await fetch(await setIconUrl(set), { headers: { 'User-Agent': 'ConjurerFRMu/1.0' } });
    if (!r.ok) return null;
    return Buffer.from(styleSetSymbol(await r.text(), rarity), 'utf8');
  } catch { return null; }
};

const inflight = new Map<string, Promise<boolean>>();
const fetchCcFile = (rel: string, dest: string): Promise<boolean> => {
  if (inflight.has(rel)) return inflight.get(rel)!;
  const p = (async () => {
    const url = `https://raw.githubusercontent.com/${CC_REPO}/${CC_REF}/${rel.split('/').map(encodeURIComponent).join('/')}`;
    const r = await fetch(url, { headers: { 'User-Agent': 'ConjurerFRMu/1.0' } });
    if (!r.ok) return false;
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    const tmp = dest + '.part';
    fs.writeFileSync(tmp, Buffer.from(await r.arrayBuffer()));
    fs.renameSync(tmp, dest);
    return true;
  })().finally(() => inflight.delete(rel));
  inflight.set(rel, p);
  return p;
};

/** Small patches to Card Conjurer's code, applied when serving it.
 *  writeText: remember the size the text was finally drawn at (it shrinks text to fit its box). */
const CC_PATCHES: Record<string, [string, string][]> = {
  'js/creator-23.js': [[
    '//should manage vertical centering here',
    'textObject.__fitPx = startingTextSize + parseInt(textObject.fontSize || \'0\'); //should manage vertical centering here',
  ], [
    // symbols are placed without checking the line width: a word followed by " {0}" or " {C}." now counts
    // the symbol (and the punctuation after it) and goes to the next line with them
    'if (wordToWrite && lineContext.measureText(wordToWrite).width + currentX >= textWidth && textArcRadius == 0) {',
    'var __extra = 0; if (wordToWrite && wordToWrite != \' \' && !textOneLine) { var __k = __wi; '
      + 'if (splitText[__k + 1] == \' \' && /^\\{[0-9wubrgcxsteqp\\/]+\\}$/i.test(splitText[__k + 2] || \'\')) { '
      + '__extra = lineContext.measureText(\' \').width + textSize * 0.86; var __p = splitText[__k + 3]; '
      + 'if (__p && /^[.,;:\u00bb)]+/.test(__p)) __extra += lineContext.measureText(__p.match(/^[.,;:\u00bb)]+/)[0]).width; } } '
      + 'if (wordToWrite && lineContext.measureText(wordToWrite).width + __extra + currentX >= textWidth && textArcRadius == 0) {',
  ], [
    // position of the current word (splitText.indexOf(word) finds the first word with the same text)
    'innerloop: for (word of splitText) {',
    'var __wi = -1; innerloop: for (word of splitText) { __wi++;',
  ]],
};
const sendCc = (file: string, rel: string, res: express.Response) => {
  const patches = CC_PATCHES[rel];
  if (!patches) return res.sendFile(file);
  let txt = fs.readFileSync(file, 'utf8');
  for (const [from, to] of patches) txt = txt.replace(from, to);
  res.set('Cache-Control', 'no-cache').type('application/javascript').send(txt);
};

const serveCc = async (rel: string, res: express.Response) => {
  // our own flat colour layers (tints of two-colour borderless rules boxes)
  const tint = /^img\/frames\/cfrTint\/([0-9a-f]{6})\.svg$/i.exec(rel);
  if (tint) return res.type('image/svg+xml').send(`<svg xmlns="http://www.w3.org/2000/svg" width="2010" height="2814"><rect width="2010" height="2814" fill="#${tint[1]}"/></svg>`);
  // our own mask: fade from transparent (left) to opaque (right), for two-colour borderless rules boxes
  if (rel === 'img/frames/cfrFadeRight.svg') {
    return res.type('image/svg+xml').send(`<svg xmlns="http://www.w3.org/2000/svg" width="2010" height="2814"><defs><linearGradient id="f" x1="0" x2="1" y1="0" y2="0">`
      + `<stop offset="0.3" stop-color="#fff" stop-opacity="0"/><stop offset="0.7" stop-color="#fff" stop-opacity="1"/></linearGradient></defs>`
      + `<rect width="2010" height="2814" fill="url(#f)"/></svg>`);
  }
  if (rel.includes('..')) return res.status(400).end();
  if (CC_LOCAL_DIR) {
    const local = path.join(CC_LOCAL_DIR, rel);
    if (fs.existsSync(local) && fs.statSync(local).isFile()) return sendCc(local, rel, res);
  }
  const cached = path.join(CC_CACHE, rel);
  const sym = /^img\/setSymbols\/official\/([a-z0-9]+)-([a-z])\.svg$/i.exec(rel);
  // symbols made by an older version of the fallback: redo them
  if (sym && fs.existsSync(cached)) {
    const head = fs.readFileSync(cached, 'utf8').slice(0, 400);
    if (head.includes('<style>*{fill:') || (head.includes('cfr-symbol-') && !head.includes(SYMBOL_STYLE))) fs.rmSync(cached);
  }
  if (fs.existsSync(cached)) return sendCc(cached, rel, res);
  try {
    if (await fetchCcFile(rel, cached)) return sendCc(cached, rel, res);
  } catch (_) {}
  if (sym) {
    const svg = await setSymbolFallback(sym[1].toLowerCase(), sym[2].toLowerCase());
    if (svg) {
      fs.mkdirSync(path.dirname(cached), { recursive: true });
      fs.writeFileSync(cached, svg);
      return res.type('image/svg+xml').send(svg);
    }
  }
  res.status(404).end();
};

// Card Conjurer creator page for embedding: its own index.html, creator opened at load, chrome hidden
app.get('/cc.html', async (_req, res) => {
  const cached = path.join(CC_CACHE, 'index.html');
  const local = CC_LOCAL_DIR ? path.join(CC_LOCAL_DIR, 'index.html') : '';
  if (!(local && fs.existsSync(local)) && !fs.existsSync(cached)) {
    try { await fetchCcFile('index.html', cached); } catch (_) {}
  }
  const src = local && fs.existsSync(local) ? local : cached;
  if (!fs.existsSync(src)) return res.status(502).send('Card Conjurer indisponible (pas de connexion à GitHub ?)');
  let html = fs.readFileSync(src, 'utf8');
  html = html.replace('</head>', `<style>
    header, .hamburger, .circle, .menu, .background { display: none !important; }
    body { background: #0a0a0e !important; }
  </style></head>`);
  html = html.replace('</body>', `<script>
    window.__ccReady = false;
    document.addEventListener('DOMContentLoaded', () => setTimeout(() => htmx.trigger(document.body, 'doCreate'), 30));
  </script></body>`);
  res.type('html').send(html);
});

// ---------------------------------------------------------------- app + Card Conjurer routes

async function start() {
  if (isProd) {
    app.use('/app', express.static(STATIC_DIR));
    app.get('/app/*', (_req, res) => res.sendFile(path.join(STATIC_DIR, 'index.html')));
  } else {
    const { createServer } = await import('vite');
    const vite = await createServer({ server: { middlewareMode: true }, appType: 'spa', base: '/app/' });
    // only the tool's own requests go to Vite (it would also answer Card Conjurer's /js/... scripts)
    app.use((req, res, next) => (req.url.startsWith('/app') ? vite.middlewares(req, res, next) : next()));
  }
  app.get('/', (_req, res) => res.redirect('/app/'));
  app.get(/^\/(?!api\/|app\/).+/, (req, res) => {
    const rel = decodeURIComponent(req.path.replace(/^\/+/, ''));
    serveCc(rel, res);
  });
  const onReady = () => console.log(`Conjurer FR Mu : http://localhost:${PORT}/app/ CFR_READY`);
  // desktop app: local only
  if (isProd) app.listen(PORT, '127.0.0.1', onReady); else app.listen(PORT, onReady);
}
start();
