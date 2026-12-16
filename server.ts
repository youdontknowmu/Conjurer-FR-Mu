// Conjurer FR Mu: local server.
//  - /app/          the tool (Vite + React)
//  - /cc.html       Card Conjurer creator, embedded by the tool (same origin, so the tool can drive it)
//  - everything else under / : Card Conjurer files, downloaded on demand from GitHub and cached in ./cc-cache
//  - /api/...       Scryfall images through the server (same origin: no tainted canvas), SCMUI Library, save
import express from 'express';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 4300);
const isProd = process.env.NODE_ENV === 'production';

// Card Conjurer source: Investigamer/cardconjurer (local-use repository), pinned commit
const CC_REPO = 'Investigamer/cardconjurer';
const CC_REF = process.env.CC_REF || '2fcddba8966156d484cedf54d8214996748dd5e1';
const CC_CACHE = path.join(__dirname, 'cc-cache');
// Optional: a full local clone of Card Conjurer, used before the cache / GitHub
const CC_LOCAL_DIR = process.env.CC_LOCAL_DIR || '';
const CONFIG_FILE = path.join(__dirname, 'config.json');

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
app.post('/api/save', (req, res) => {
  try {
    const frontDir = readConfig().libraryPath || libraryCandidates().find(c => c.exists)?.path;
    if (!frontDir) return res.status(400).json({ error: 'Aucune Library SCMUI trouvée : choisis le dossier dans l’en-tête.' });
    const m = /^data:image\/png;base64,(.+)$/.exec(String(req.body?.dataUrl || ''));
    if (!m) return res.status(400).json({ error: 'Image invalide' });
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
    if (fs.existsSync(path.join(dir, `${name}.png`)) && !req.body?.overwrite) {
      let i = 2;
      while (fs.existsSync(path.join(dir, `${base} ${i}.png`))) i++;
      name = `${base} ${i}`;
    }
    const file = path.join(dir, `${name}.png`);
    fs.writeFileSync(file, Buffer.from(m[1], 'base64'));
    res.json({ ok: true, path: file, name });
  } catch (e: any) {
    res.status(500).json({ error: e?.message || String(e) });
  }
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

// ---------------------------------------------------------------- Card Conjurer, on demand

const RARITY_FILL: Record<string, string> = { c: '#1a1718', u: '#707883', r: '#a58e4a', m: '#bf4427', s: '#652978', t: '#1a1718' };

// Set symbols newer than the pinned Card Conjurer: Scryfall's set icon, coloured by rarity
const setSymbolFallback = async (set: string, rarity: string): Promise<Buffer | null> => {
  try {
    const r = await fetch(`https://svgs.scryfall.io/sets/${set}.svg`, { headers: { 'User-Agent': 'ConjurerFRMu/1.0' } });
    if (!r.ok) return null;
    let svg = await r.text();
    const fill = RARITY_FILL[rarity] || '#1a1718';
    // colour every shape, with the thin white outline of official symbols
    svg = svg.replace(/<svg([^>]*)>/, `<svg$1><style>*{fill:${fill} !important;stroke:#fff;stroke-width:0.6px;paint-order:stroke}</style>`);
    return Buffer.from(svg, 'utf8');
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

const serveCc = async (rel: string, res: express.Response) => {
  if (rel.includes('..')) return res.status(400).end();
  if (CC_LOCAL_DIR) {
    const local = path.join(CC_LOCAL_DIR, rel);
    if (fs.existsSync(local) && fs.statSync(local).isFile()) return res.sendFile(local);
  }
  const cached = path.join(CC_CACHE, rel);
  if (fs.existsSync(cached)) return res.sendFile(cached);
  try {
    if (await fetchCcFile(rel, cached)) return res.sendFile(cached);
  } catch (_) {}
  const sym = /^img\/setSymbols\/official\/([a-z0-9]+)-([a-z])\.svg$/i.exec(rel);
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
    app.use('/app', express.static(path.join(__dirname, 'dist')));
    app.get('/app/*', (_req, res) => res.sendFile(path.join(__dirname, 'dist', 'index.html')));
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
  app.listen(PORT, () => console.log(`Conjurer FR Mu : http://localhost:${PORT}/app/`));
}
start();
