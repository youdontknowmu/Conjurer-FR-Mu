// Scryfall client (browser side). Scryfall asks for 50-100 ms between requests.
import type { ScryCard } from './conjurer';
import { SUBTYPES, autoText, tokenName, isToken, englishTokenName, type Translation } from './translate';

const API = 'https://api.scryfall.com';
let last = 0;

async function get(path: string): Promise<any | null> {
  const wait = last + 110 - Date.now();
  if (wait > 0) await new Promise(r => setTimeout(r, wait));
  last = Date.now();
  const r = await fetch(API + path, { headers: { Accept: 'application/json' } });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(`Scryfall ${r.status}`);
  return r.json();
}

async function searchAll(q: string, extra = '', maxPages = 3): Promise<ScryCard[]> {
  let page = await get(`/cards/search?q=${encodeURIComponent(q)}${extra}`);
  const out: ScryCard[] = [];
  let n = 0;
  while (page) {
    out.push(...(page.data || []));
    if (!page.has_more || ++n >= maxPages) break;
    const next = String(page.next_page).replace(API, '');
    page = await get(next);
  }
  return out;
}

/** Tokens with that exact name (all of them: several tokens can share a name), newest first. */
async function tokensNamed(name: string): Promise<ScryCard[]> {
  const q = '&unique=prints&order=released&dir=desc&include_extras=true';
  return searchAll(`(t:token or layout:double_faced_token or t:emblem) !"${name}" lang:en`, q, 3);
}

/** Find a card from a decklist line (English or French name). Returns an English printing (any). */
export async function resolveCard(line: DeckLine): Promise<ScryCard | null> {
  const n = line.name.trim();
  if (line.set && line.num) {
    const c = await get(`/cards/${encodeURIComponent(line.set)}/${encodeURIComponent(line.num)}`).catch(() => null);
    // the number may be wrong in a hand-written list: the name decides (no name for "tMH3 5")
    const same = !n || [c?.name, ...(c?.card_faces || []).map((f: ScryCard) => f.name)].some(x => String(x || '').toLowerCase() === n.toLowerCase());
    if (c && c.lang === 'en' && (line.token || same)) return c;
  }
  if (!n) return null;
  if (line.token) {
    const en = englishTokenName(n);
    const hit = (await tokensNamed(en))[0] || (await searchAll(`t:token name:"${en}" lang:en`, '&unique=prints&include_extras=true', 1))[0];
    if (hit) return hit;
    const fr = (await searchAll(`t:token "${n}"`, '&include_multilingual=true&include_extras=true&unique=prints', 1)).find(c => String(c.printed_name || '').toLowerCase() === n.toLowerCase());
    return fr ? (await tokensNamed(fr.name))[0] || null : null;
  }
  const exact = await get(`/cards/named?exact=${encodeURIComponent(n)}`);
  if (exact) return exact;
  const fuzzy = await get(`/cards/named?fuzzy=${encodeURIComponent(n)}`);
  if (fuzzy) return fuzzy;
  // French (or other language) name: search printed names
  const ml = await searchAll(`"${n}"`, '&include_multilingual=true&unique=prints', 1);
  const hit = ml.find(c => (c.printed_name || '').toLowerCase() === n.toLowerCase()) || ml[0];
  if (!hit) return null;
  const en = await searchAll(`oracleid:${hit.oracle_id} lang:en`, '&unique=prints&order=released&dir=desc', 1);
  return en[0] || null;
}

/** All English printings with an art crop, newest first (tokens: every token with that name). */
export async function englishPrints(card: ScryCard): Promise<ScryCard[]> {
  const all = isToken(card) ? await tokensNamed(card.name)
    : await searchAll(`oracleid:${card.oracle_id} lang:en`, '&unique=prints&order=released&dir=desc&include_extras=true', 4);
  const ok = all.filter(c => c.image_uris?.art_crop || c.card_faces?.[0]?.image_uris?.art_crop);
  return ok.some(c => c.id === card.id) || card.lang !== 'en' ? ok : [card, ...ok];
}

/** French printing: same set and number if it exists, else the newest French printing. */
/** French name of a card as printed ("A // B" for split cards), or '' when the print has none. */
const frName = (c: ScryCard): string =>
  c?.printed_name || (c?.card_faces || []).map((f: ScryCard) => f.printed_name).filter(Boolean).join(' // ') || '';

/** French name of an English subtype, read from a French card that has only that subtype (cached). */
const SUB_KEY = 'cfr.subtypes';
async function frenchSubtype(sub: string): Promise<string | null> {
  if (SUBTYPES[sub]) return SUBTYPES[sub];
  let cache: Record<string, string> = {};
  try { cache = JSON.parse(localStorage.getItem(SUB_KEY) || '{}'); } catch (_) {}
  if (cache[sub]) return cache[sub];
  const list = await searchAll(`t:"${sub}" lang:fr`, '&include_multilingual=true&unique=prints', 2).catch(() => [] as ScryCard[]);
  for (const c of list) {
    for (const f of (c.card_faces?.length ? c.card_faces : [c])) {
      const subs = String(f.type_line || '').split(/\s+\u2014\s+/)[1]?.trim().split(/\s+/) || [];
      const frSub = String(f.printed_type_line || '').split(/\s*[:\u2014]\s*/)[1]?.trim();
      if (subs.length === 1 && subs[0] === sub && frSub && !/\bet\b/.test(frSub)) {
        cache[sub] = frSub.toLowerCase();
        try { localStorage.setItem(SUB_KEY, JSON.stringify(cache)); } catch (_) {}
        return cache[sub];
      }
    }
  }
  return null;
}

/** French type line rebuilt from the English one (card types translated, subtypes looked up). */
export async function rebuildFrenchTypeLine(typeLine: string, frenchTypes: (t: string) => string): Promise<{ line: string; complete: boolean }> {
  const [main, sub] = String(typeLine).split(/\s+\u2014\s+/);
  const head = frenchTypes(main);
  if (!sub) return { line: head, complete: true };
  // emblems and planeswalkers: the "subtype" is a character's name
  if (/\b(Emblem|Planeswalker)\b/.test(main)) return { line: `${head} : ${sub.trim()}`, complete: true };
  const subs = sub.trim().split(/\s+/);
  const fr = await Promise.all(subs.map(frenchSubtype));
  return { line: `${head} : ${subs.map((s, i) => fr[i] || s).join(' et ')}`, complete: fr.every(Boolean) };
}

/** French version of a card: a French printing completed from the others, the user's own translation when there
 *  is one, else what the small dictionary can translate. Never null: a card that was never printed in French
 *  keeps its English text (__englishText), to be translated.
 *  Flags on the result: __noFrench (no French printing), __englishText (rules text still in English),
 *  __auto (some text comes from the dictionary), __translated (the user's translation). */
export async function frenchFor(en: ScryCard, mine?: Translation): Promise<{ fr: ScryCard; sameSet: boolean }> {
  const same = await get(`/cards/${encodeURIComponent(en.set)}/${encodeURIComponent(en.collector_number)}/fr`);
  let all: ScryCard[] | null = null;
  const prints = async () => all ??= await searchAll(`oracleid:${en.oracle_id} lang:fr`, '&unique=prints&order=released&dir=desc&include_multilingual=true', 1);
  let fr: ScryCard | null = null, sameSet = false;
  if (same && (same.printed_name || same.card_faces?.[0]?.printed_name || same.printed_text || same.card_faces?.[0]?.printed_text)) { fr = same; sameSet = true; }
  else {
    const list = await prints();
    fr = list.find(c => c.printed_text || c.card_faces?.[0]?.printed_text) || list[0] || null;
  }
  // some French prints keep the English name (or none per half): names taken from another French print
  const english = (n: string) => !n || n.toLowerCase().replace(/\s+/g, ' ') === String(en.name || '').toLowerCase().replace(/\s+/g, ' ');
  if (fr && english(frName(fr))) {
    const named = (await prints()).find(c => !english(frName(c)));
    if (named) {
      fr = {
        ...fr,
        printed_name: named.printed_name || frName(named),
        card_faces: fr.card_faces?.map((f: ScryCard, i: number) => ({ ...f, printed_name: named.card_faces?.[i]?.printed_name || frName(named).split(/\s*\/\/\s*/)[i] || f.printed_name })),
      };
    }
  }
  // old French prints are sometimes incomplete at Scryfall (no type line, or no text): filled from another
  // French print that has them
  const faces = (c: ScryCard) => (c?.card_faces?.length ? c.card_faces : [c]);
  const enFaces = faces(en);
  if (fr && faces(fr).length !== enFaces.length) fr = null; // another layout: unusable
  const norm = (x: any) => String(x || '').replace(/\s+/g, ' ').trim().toLowerCase();
  // Scryfall sometimes fills a French print's text with the English one
  const EN_WORDS = new Set(['the', 'you', 'your', 'when', 'whenever', 'this', 'card', 'target', 'each', 'of', 'to', 'and', 'may', 'it', 'its', 'cast', 'control']);
  const englishText = (t: any, i: number) => {
    if (!String(enFaces[i]?.oracle_text || '').trim()) return false; // no rules text at all
    if (t === undefined || t === null) return true;
    const n = norm(t);
    if (!n) return false;
    if (n === norm(enFaces[i]?.oracle_text)) return true;
    const words = n.split(/[^a-z\u00e0-\u00ff']+/).filter(Boolean);
    return words.length > 6 && words.filter(w => EN_WORDS.has(w)).length / words.length > 0.18;
  };
  const englishType = (t: any, i: number) => !t || norm(t) === norm(enFaces[i]?.type_line);
  const lacks = (c: ScryCard) => faces(c).some((f: ScryCard, i: number) => englishType(f.printed_type_line, i) || englishText(f.printed_text, i));
  if (fr && lacks(fr)) {
    const donor = (await prints()).find(c => c.id !== fr!.id && !lacks(c) && faces(c).length === faces(fr!).length);
    if (donor) {
      const fill = (f: ScryCard, d: ScryCard, i: number) => ({
        ...f,
        printed_type_line: englishType(f.printed_type_line, i) ? d.printed_type_line : f.printed_type_line,
        printed_text: englishText(f.printed_text, i) ? d.printed_text : f.printed_text,
        printed_name: f.printed_name || d.printed_name,
      });
      fr = fr.card_faces?.length
        ? { ...fr, card_faces: fr.card_faces.map((f: ScryCard, i: number) => fill(f, donor.card_faces[i], i)) }
        : fill(fr, donor, 0);
    }
  }
  // never printed in French: the English card, without what must not stay in English
  if (!fr) {
    const bare = (f: ScryCard) => { const { printed_name, printed_type_line, printed_text, flavor_text, ...rest } = f; return rest; };
    fr = { ...bare(en), lang: 'fr', __noFrench: true, ...(en.card_faces ? { card_faces: en.card_faces.map(bare) } : {}) };
    sameSet = false;
  }
  const out: ScryCard = { ...fr, ...(fr.card_faces ? { card_faces: fr.card_faces.map((f: ScryCard) => ({ ...f })) } : {}) };
  for (const [i, f] of faces(out).entries()) {
    const m = mine?.faces[i], e = enFaces[i];
    if (englishText(f.printed_text, i)) delete f.printed_text;
    if (englishType(f.printed_type_line, i)) delete f.printed_type_line;
    if (m) {
      out.__translated = true;
      if (m.name) f.printed_name = m.name;
      if (m.type) f.printed_type_line = m.type;
      if (m.text !== undefined) f.printed_text = m.text;
      if (m.flavor) f.flavor_text = m.flavor;
      continue;
    }
    const wanted = String(e.oracle_text || '').trim();
    if (wanted && f.printed_text === undefined) {
      const auto = autoText(wanted);
      if (auto) { f.printed_text = auto; out.__auto = true; }
      else out.__englishText = true;
    }
    if (isToken(en) && (!f.printed_name || norm(f.printed_name) === norm(e.name))) {
      const subs = String(e.type_line || '').split(/\s+\u2014\s+/)[1]?.trim().split(/\s+/) || [];
      const known: Record<string, string | undefined> = {};
      for (const x of subs) known[x] = (await frenchSubtype(x)) || undefined;
      const name = tokenName(e, x => known[x]);
      if (name) { f.printed_name = name; if (!mine) out.__auto = true; }
    }
  }
  // two-part names on the card itself (adventures, split cards)
  if (mine && out.card_faces) out.printed_name = out.card_faces.map((f: ScryCard) => f.printed_name || f.name).join(' // ');
  return { fr: out, sameSet };
}

/** Default English printing: the decklist's set/number, else the newest regular-looking printing. */
export function defaultPrint(prints: ScryCard[], wantSet?: string, wantNum?: string): ScryCard | undefined {
  if (wantSet) {
    const m = prints.find(c => c.set === wantSet.toLowerCase() && (!wantNum || c.collector_number === wantNum));
    if (m) return m;
  }
  const plain = prints.find(c => c.border_color === 'black' && c.frame === '2015' && !(c.frame_effects || []).some((e: string) => ['showcase', 'extendedart', 'inverted', 'etched'].includes(e)) && !c.full_art && !c.promo);
  return plain || prints[0];
}

export interface DeckLine { name: string; qty: number; set?: string; num?: string; token?: boolean }

/** "4 Lightning Bolt", "1x Sol Ring (LEA) 270", "1 Hired Claw (BLB) 140 *F*", or a bare name.
 *  Tokens: "jeton Trésor", "token Rhino", "t:rhino", "1 Treasure (TMH3) 5" or "tMH3 5". */
export function parseDecklist(text: string): DeckLine[] {
  const out: DeckLine[] = [];
  for (const raw of text.split(/\r?\n/)) {
    let line = raw.trim();
    if (!line || /^(\/\/|#|deck|sideboard|commander|companion|maybeboard)\b/i.test(line)) continue;
    line = line.replace(/\s+\*[A-Z]+\*\s*$/, '').replace(/\s+#\S+.*$/, '');
    let qty = 1;
    const q = /^(\d+)\s*x?\s+(.+)$/i.exec(line);
    if (q) { qty = parseInt(q[1], 10); line = q[2]; }
    let set: string | undefined, num: string | undefined, token: boolean | undefined;
    const code = /^([tT][A-Z0-9]{3,4})\s+#?(\d+[a-z]?)$/.exec(line);
    if (code) { out.push({ name: '', qty, set: code[1].toLowerCase(), num: code[2], token: true }); continue; }
    const tk = /^(?:(?:jetons?|tokens?)\s*:?\s+|(?:t|jeton|token)\s*:\s*)(.+)$/i.exec(line);
    if (tk) { token = true; line = tk[1]; }
    const s = /^(.+?)\s+\(([A-Za-z0-9]{2,6})\)(?:\s+([^\s]+))?\s*$/.exec(line);
    if (s) { line = s[1]; set = s[2].toLowerCase(); num = s[3]; }
    // token sets: "T" + the set code (4 characters or more)
    if (set && num && /^t[a-z0-9]{3,4}$/.test(set)) token = true;
    out.push({ name: line.trim(), qty, set, num, ...(token ? { token } : {}) });
  }
  return out;
}
