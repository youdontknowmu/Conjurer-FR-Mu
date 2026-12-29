// Rebuilds the tricky cards for real (Card Conjurer in a browser), with Scryfall played by cards.json.
//   npm run test:cards            needs Chromium once: npx playwright install chromium
//   KEEP=1 npm run test:cards     keeps the images in test-results/
// Card Conjurer's files come from CC_LOCAL_DIR, ./cc-cache or GitHub.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chromium, type Page } from 'playwright';

const ROOT = path.join(import.meta.dirname, '..');
const CARDS: Record<string, { en: any[]; fr: any[] }> = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, 'cards.json'), 'utf8'));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cfr-test-'));
const front = path.join(tmp, 'Library', 'front'), back = path.join(tmp, 'Library', 'double_sided');
fs.mkdirSync(front, { recursive: true });
const cache = path.join(ROOT, 'cc-cache');
fs.mkdirSync(cache, { recursive: true });
try { fs.symlinkSync(cache, path.join(tmp, 'cc-cache'), 'junction'); } catch (_) {}
const PORT = 4390, URL0 = `http://127.0.0.1:${PORT}/app/`;
const server = spawn(process.execPath, ['--import', 'tsx', 'server.ts'], {
  cwd: ROOT, stdio: ['ignore', 'pipe', 'inherit'],
  env: { ...process.env, PORT: String(PORT), CFR_DATA_DIR: tmp, SCMUI_LIBRARY: front, NODE_ENV: 'development' },
});
let failed = 0;
const step = async (name: string, f: () => Promise<void>) => {
  const t = Date.now();
  try { await f(); console.log(`ok    ${name} (${Math.round((Date.now() - t) / 1000)} s)`); }
  catch (e: any) { failed++; console.log(`ÉCHEC ${name}\n      ${String(e?.message || e).split('\n').slice(0, 12).join('\n      ')}`); }
};
const idle = async (page: Page) => {
  await page.waitForTimeout(400);
  await page.waitForFunction(() => !document.querySelector('.animate-spin') && !/Arrêter après cette carte/.test(document.body.innerText), null, { timeout: 900000, polling: 300 });
  await page.waitForTimeout(400);
};
/** Text boxes of the card Card Conjurer holds. */
const card = (page: Page) => page.evaluate(() => {
  const w = (document.querySelector('iframe') as HTMLIFrameElement).contentWindow as any;
  return Object.fromEntries(Object.entries<any>(w.card.text).map(([k, t]) => [k, { text: t.text, fontSize: t.fontSize, y: t.y, pt: (t.__fitPx || 0) / (2814 / 88 * 0.3528) }]));
}) as Promise<Record<string, { text: string; fontSize: any; y: number; pt: number }>>;
const open = async (page: Page, name: RegExp) => { await page.locator('[data-card]', { hasText: name }).first().click(); await idle(page); };
const status = (page: Page, name: RegExp) => page.locator('[data-card]', { hasText: name }).first().getAttribute('data-status');

async function main() {
  await new Promise<void>((ok, no) => {
    const t = setTimeout(() => no(new Error('serveur non démarré')), 60000);
    server.stdout!.on('data', d => { if (String(d).includes('CFR_READY')) { clearTimeout(t); ok(); } });
  });
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
  const page = await browser.newPage({ viewport: { width: 1700, height: 1250 } });
  const errors: string[] = [];
  // errors of the tool itself (/app/) fail the run; Card Conjurer's own (page loading, frame switches) are listed
  const foreign = new Set<string>();
  page.on('pageerror', e => { const m = String(e.message).slice(0, 200); if (/\/app\//.test(String(e.stack))) errors.push(m); else foreign.add(m); });
  page.on('dialog', d => d.accept());
  // a picture for every card
  await page.setContent('<canvas width="745" height="1040"></canvas>');
  const art = Buffer.from((await page.evaluate(() => {
    const c = document.querySelector('canvas')!, g = c.getContext('2d')!, k = g.createLinearGradient(0, 0, 745, 1040);
    k.addColorStop(0, '#356'); k.addColorStop(.5, '#c96'); k.addColorStop(1, '#253');
    g.fillStyle = k; g.fillRect(0, 0, 745, 1040);
    for (let i = 0; i < 14; i++) { g.strokeStyle = `hsl(${i * 25} 60% 60%)`; g.lineWidth = 6; g.beginPath(); g.arc(372, 520, 30 + i * 40, 0, 7); g.stroke(); }
    return c.toDataURL('image/jpeg', .9);
  })).split(',')[1], 'base64');
  await page.context().route(u => u.protocol === 'https:', async r => {
    const u = decodeURIComponent(r.request().url().replace(/\+/g, ' '));
    const json = (o: any) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(o) });
    if (!u.startsWith('https://api.scryfall.com')) return r.abort();
    for (const [name, c] of Object.entries(CARDS)) {
      const e = c.en[0];
      if (u.includes(`/cards/${e.set}/${e.collector_number}/fr`)) { const f = c.fr.find(x => x.set === e.set && x.collector_number === e.collector_number); return f ? json(f) : r.fulfill({ status: 404, body: '{}' }); }
      if (u.endsWith(`/cards/${e.set}/${e.collector_number}`)) return json(e);
      if (u.includes('/cards/named') && u.includes(`=${name}`)) return json(e);
      if (u.includes('/cards/search') && u.includes(`oracleid:${e.oracle_id} `)) return json({ data: u.includes('lang:fr') ? c.fr : c.en, has_more: false });
      if (u.includes('/cards/search') && u.includes(`!"${e.name}"`)) return json({ data: c.en, has_more: false });
    }
    return r.fulfill({ status: 404, body: '{}' });
  });
  await page.route('**/api/img?*', r => r.fulfill({ status: 200, contentType: 'image/jpeg', body: art }));
  await page.route('**/api/upscayl', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{"available":false}' }));

  await page.goto(URL0);
  await page.waitForSelector('text=Card Conjurer prêt', { timeout: 300000 });

  await step('préparer toute la liste', async () => {
    const lines = Object.entries(CARDS).map(([n, c]) => (c.en[0].layout.includes('token') ? (n.includes('//') ? 'tCMM 7' : `jeton ${n}`) : `1 ${n}`));
    await page.fill('textarea', lines.join('\n'));
    await page.click('text=Ajouter (Ctrl+Entrée)');
    await idle(page);
    await page.click('text=Préparer toute la liste');
    await idle(page);
    const all = await page.locator('[data-card]').evaluateAll(l => l.map(e => ({ s: e.getAttribute('data-status'), t: (e as HTMLElement).innerText.replace(/\s+/g, ' ').trim(), why: e.getAttribute('title') })));
    for (const x of all) console.log(`      ${x.s} | ${x.t}${x.why ? ` | ${x.why}` : ''}`);
    assert.equal(all.length, Object.keys(CARDS).length);
    assert.deepEqual(all.filter(x => !['ready', 'review'].includes(x.s!)), []);
  });
  await step('rien n’est enregistré sans un clic', async () => {
    assert.deepEqual(fs.readdirSync(front), []);
    assert.ok(!fs.existsSync(back));
    // Ravager comes after a split card: it used to fail
    for (const n of [/Ragavan/, /Emry/, /Ravageur/]) assert.equal(await status(page, n), 'ready');
  });
  await step('recto puis verso enregistrés au clic, sous le même nom', async () => {
    await open(page, /Fouineur/);
    await page.click('text=Enregistrer le recto'); await page.waitForTimeout(1500); await idle(page);
    assert.equal(fs.readdirSync(front).length, 1);
    await page.click('text=Enregistrer le verso'); await page.waitForTimeout(1500); await idle(page);
    assert.deepEqual(fs.readdirSync(back), fs.readdirSync(front));
    assert.equal(await status(page, /Fouineur/), 'saved');
  });
  await step('cartes à vérifier gardées de côté', async () => {
    assert.equal(await status(page, /Lantern/), 'review');
    assert.equal(await status(page, /Rhinocéros/), 'review');
  });
  const expectText = (name: RegExp, want: Record<string, RegExp>) => step(`texte : ${name.source}`, async () => {
    await open(page, name);
    const t = await card(page);
    for (const [k, re] of Object.entries(want)) assert.match(String(t[k]?.text ?? ''), re, k);
    if (process.env.KEEP) {
      fs.mkdirSync(path.join(ROOT, 'test-results'), { recursive: true });
      const src = await page.locator('img[alt="Aperçu"]').getAttribute('src');
      fs.writeFileSync(path.join(ROOT, 'test-results', `${name.source.replace(/\W+/g, '_')}.png`), Buffer.from(src!.split(',')[1], 'base64'));
    }
  });
  await expectText(/Loki/, { type: /^Créature légendaire : /, rules: /même/ });
  await expectText(/Emry/, { rules: /^Affinité/, pt: /1\/2/ });
  await expectText(/Rhinocéros/, { title: /^Rhinocéros$/, type: /^Créature-jeton : rhinocéros$/, rules: /^Piétinement$/, pt: /4\/4/ });
  await expectText(/Trésor/, { title: /^Trésor$/, type: /^Artefact-jeton : trésor$/, rules: /sacrifiez ce jeton/ });
  await expectText(/Humain et soldat/, { title: /^Humain et soldat$/, pt: /1\/1/ });
  await expectText(/Gobelin/, { title: /Gobelin|Indice/ });
  await expectText(/Chandra/, { ability0: /./ });

  await step('retouches gardées en changeant de carte, puis après fermeture', async () => {
    await open(page, /Loki/);
    for (let i = 0; i < 3; i++) { await page.click('button[title="Descendre la force/endurance"]'); await page.waitForTimeout(700); }
    await page.locator('span', { hasText: /^Titre$/ }).first().locator('xpath=..').locator('button[title="½ pt plus petit"]').click();
    await page.waitForTimeout(900);
    const before = await card(page);
    await open(page, /Emry/);
    await open(page, /Loki/);
    const again = await card(page);
    assert.deepEqual(again, before);
    await page.waitForTimeout(1500);
    await page.reload();
    await page.waitForSelector('text=Card Conjurer prêt', { timeout: 300000 });
    await idle(page);
    assert.equal(await page.locator('[data-card]').count(), Object.keys(CARDS).length);
    assert.deepEqual(await card(page), before);
  });
  await step('Refaire efface les retouches', async () => {
    const before = await card(page);
    await page.click('text=Refaire'); await idle(page);
    assert.notEqual((await card(page)).pt.y, before.pt.y);
  });
  await step('traduction collée depuis Claude', async () => {
    await open(page, /Lantern/);
    await page.locator('main >> text=Traduire avec Claude').click();
    await page.fill('[aria-label="Réponse de Claude"]', '```json\n[{"id":"lan","faces":[{"name":"Archiviste à la lanterne","type":"Créature : humain et sorcier","text":"Quand l’Archiviste à la lanterne arrive sur le champ de bataille, regardez les trois cartes du dessus de votre bibliothèque.\\n{T} : Piochez une carte."}]}]\n```');
    await page.click('text=Utiliser cette traduction');
    await idle(page);
    const t = await card(page);
    assert.equal(t.title.text, 'Archiviste à la lanterne');
    assert.match(t.rules.text, /Piochez une carte/);
    assert.equal(await page.locator('text=Aucun texte français chez Scryfall').count(), 0);
  });
  await step('réenregistrer remplace le fichier', async () => {
    await open(page, /Emry/);
    await page.click('text=Enregistrer dans SCMUI'); await page.waitForTimeout(2500); await idle(page);
    await open(page, /Emry/);
    const n = fs.readdirSync(front).length;
    assert.ok(fs.readdirSync(front).some(f => f.startsWith('Emry')));
    await page.click('text=Enregistrer dans SCMUI'); await page.waitForTimeout(2500); await idle(page);
    assert.equal(fs.readdirSync(front).length, n);
  });
  await step('aucune erreur de Conjurer FR', async () => assert.deepEqual([...new Set(errors)], []));
  for (const m of foreign) console.log(`      (Card Conjurer, sans gravité) ${m}`);
  if (process.env.KEEP) { fs.mkdirSync(path.join(ROOT, 'test-results'), { recursive: true }); await page.screenshot({ path: path.join(ROOT, 'test-results', 'interface.png') }); }
  await browser.close();
}
main().catch(e => { failed++; console.error(e); }).finally(() => {
  server.kill();
  try { fs.unlinkSync(path.join(tmp, 'cc-cache')); fs.rmSync(tmp, { recursive: true, force: true }); } catch (_) {}
  console.log(failed ? `\n${failed} échec(s)` : '\nTout est bon');
  process.exit(failed ? 1 : 0);
});
