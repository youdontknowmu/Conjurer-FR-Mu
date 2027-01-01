// Drives the embedded Card Conjurer (same origin iframe /cc.html): French text, English art,
// the frame matching the chosen print, and the fixes Antoine used to make by hand.

export type ScryCard = any;

export const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

const imgUrl = (url: string) => `/api/img?url=${encodeURIComponent(url)}`;

export const frontFace = (c: ScryCard) => (c?.card_faces && !c.image_uris ? c.card_faces[0] : c);
export const artCropOf = (c: ScryCard, face = 0): string | undefined =>
  c?.card_faces?.[face]?.image_uris?.art_crop || c?.image_uris?.art_crop || c?.card_faces?.[0]?.image_uris?.art_crop;
export const smallOf = (c: ScryCard): string | undefined => c?.image_uris?.small || c?.card_faces?.[0]?.image_uris?.small;
export const normalOf = (c: ScryCard): string | undefined => c?.image_uris?.normal || c?.card_faces?.[0]?.image_uris?.normal;

/** How the card is rebuilt. */
export type Layout = 'normal' | 'adventure' | 'modal' | 'transform' | 'split' | 'token' | 'frontOnly';
export function layoutOf(c: ScryCard): Layout {
  switch (c?.layout) {
    case 'adventure': return 'adventure';
    case 'modal_dfc': return 'modal';
    case 'transform': return 'transform';
    case 'split': return 'split';
    case 'token': case 'emblem': case 'double_faced_token': return 'token';
    case 'flip': case 'reversible_card': return 'frontOnly';
    default: return 'normal';
  }
}
/** Scryfall's own image of a (French) print, highest quality first. */
export const pngOf = (c: ScryCard, face = 0): string | undefined =>
  c?.card_faces?.[face]?.image_uris?.png || c?.image_uris?.png || c?.card_faces?.[face]?.image_uris?.large;
/** The French print has its own real scan (not an English placeholder). */
export const hasRealFrenchScan = (fr: ScryCard) => fr?.lang === 'fr' && fr.image_status !== 'placeholder' && fr.image_status !== 'missing';
export const isDoubleFaced = (c: ScryCard) => ['modal', 'transform'].includes(layoutOf(c)) || c?.layout === 'double_faced_token';

/** Face i of a card (the card itself when it has no faces). */
export const faceOf = (c: ScryCard, i: number): ScryCard => {
  if (!c?.card_faces) return c;
  const f = c.card_faces[i] || c.card_faces[0];
  // adventure faces: Scryfall may keep power/toughness on the card only
  if (i === 0 && f.power === undefined && c.power !== undefined) return { ...f, power: c.power, toughness: c.toughness };
  return f;
};

// ---------------------------------------------------------------- frame for a print

export interface FrameChoice { pack: string; label: string; warning?: string }

const specialOf = (c: ScryCard) =>
  (c.frame_effects || []).find((e: string) => ['showcase', 'inverted', 'shatteredglass', 'textless'].includes(e))
  || (c.promo_types || []).find((p: string) => ['boosterfun', 'poster'].includes(p));

/** Borderless prints whose boxes are not where ours are. 'inverted' and 'boosterfun' say nothing about the shape:
 *  nearly all recent borderless prints have them. */
const otherShape = (c: ScryCard) =>
  (c.frame_effects || []).some((e: string) => ['showcase', 'shatteredglass', 'textless', 'etched'].includes(e))
  || (c.promo_types || []).includes('poster') || c.frame !== '2015';

/** Card types with their own Card Conjurer frame (and text layout). */
export type Special = 'planeswalker' | 'saga' | 'battle' | 'split' | 'fuse' | null;
export function specialKind(c: ScryCard, face = 0): Special {
  const layout = layoutOf(c);
  if (layout === 'token') return null;
  if (layout === 'split') return (c.keywords || []).includes('Fuse') ? 'fuse' : 'split';
  const t = String(faceOf(c, face).type_line || '');
  if (/\bBattle\b/.test(t)) return 'battle';
  if (layout !== 'normal') return null;
  if (/\bPlaneswalker\b/.test(t)) return 'planeswalker';
  if (/\bSaga\b/.test(t)) return 'saga';
  return null;
}
const SPECIAL_FRAME: Record<string, FrameChoice> = {
  planeswalker: { pack: 'PlaneswalkerRegular', label: 'Planeswalker' },
  saga: { pack: 'SagaRegular', label: 'Saga' },
  split: { pack: 'Split', label: 'Split' },
  fuse: { pack: 'Fuse', label: 'Split (fusion)' },
};

/** Token frame: without a text box when there is no rules text, else a box sized for the text. */
export function tokenPack(c: ScryCard, face = 0, text?: string): string {
  if (c.layout === 'emblem') return 'Emblem';
  const t = String(text ?? faceOf(c, face).oracle_text ?? '').trim();
  if (!t) return c.border_color === 'borderless' ? 'TokenTextlessBorderless' : 'TokenTextless-1';
  return t.length > 210 || t.split('\n').length > 4 ? 'TokenTall-1' : 'TokenRegular-1';
}

/** Card Conjurer auto-frame pack matching a Scryfall print. */
export function frameFor(c: ScryCard): FrameChoice {
  const effects: string[] = c.frame_effects || [];
  const layout = layoutOf(c);
  if (layout === 'token') {
    const pack = tokenPack(c), odd = specialOf(c);
    const plainBox = c.border_color === 'borderless' && pack !== 'TokenTextlessBorderless';
    return { pack, label: c.layout === 'emblem' ? 'Emblème' : /Textless/.test(pack) ? 'Jeton sans texte' : 'Jeton',
      warning: odd || plainBox ? `Cadre ${odd || 'borderless'} non reproduit pour ce jeton : cadre de jeton standard utilisé` : undefined };
  }
  const kind = specialKind(c);
  if (kind && SPECIAL_FRAME[kind]) {
    const odd = c.border_color === 'borderless' ? 'borderless' : effects.includes('extendedart') ? 'extended art' : specialOf(c);
    return { ...SPECIAL_FRAME[kind], warning: odd ? `Cadre ${odd} non reproduit pour ce type de carte : cadre standard utilisé` : undefined };
  }
  if ((layout === 'modal' || layout === 'transform') && c.border_color === 'borderless') {
    return { pack: 'Borderless', label: layout === 'modal' ? 'Borderless double face modale' : 'Borderless transformation' };
  }
  if (layout === 'adventure' || layout === 'modal' || layout === 'transform') {
    const pack = layout === 'adventure' ? 'Adventure' : layout === 'modal' ? 'ModalRegular' : 'M15Transform';
    const label = layout === 'adventure' ? 'Aventure' : layout === 'modal' ? 'Double face modale' : 'Transformation';
    const odd = c.border_color === 'borderless' ? 'borderless' : effects.includes('extendedart') ? 'extended art' : specialOf(c);
    return { pack, label, warning: odd ? `Cadre ${odd} non reproduit pour ce type de carte : cadre standard utilisé` : undefined };
  }
  if (c.border_color === 'borderless') {
    const special = specialOf(c);
    return { pack: 'Borderless', label: special ? `Borderless ${special}` : 'Borderless',
      warning: special ? `Cadre ${special} de l’extension non reproductible : borderless générique utilisé` : undefined };
  }
  if (effects.includes('extendedart')) return { pack: 'M15BoxTopper', label: 'Extended Art' };
  if (c.frame === '1993' || c.frame === '1997') return { pack: 'Seventh', label: 'Ancien cadre (7e)' };
  if (c.frame === '2003') return { pack: '8th', label: 'Cadre moderne (8e)' };
  if (effects.includes('etched')) return { pack: 'Etched', label: 'Etched' };
  if (c.full_art && !(c.type_line || '').includes('Basic')) return { pack: 'FullArtNew', label: 'Full art' };
  const special = specialOf(c);
  return {
    pack: 'M15Regular-1', label: 'Standard',
    warning: special ? `Cadre spécial (${special}) non reproductible : cadre standard utilisé` : undefined,
  };
}

// ---------------------------------------------------------------- frame layers (adventure, DFC)

const WUBRG = ['W', 'U', 'B', 'R', 'G'];
const BASIC_TYPES: [string, string][] = [['Plains', 'W'], ['Island', 'U'], ['Swamp', 'B'], ['Mountain', 'R'], ['Forest', 'G']];
const LETTER_NAME: Record<string, string> = { W: 'White', U: 'Blue', B: 'Black', R: 'Red', G: 'Green', M: 'Multicolored', A: 'Artifact', L: 'Land' };

/** Colours of an English face, the way the frame shows them (lands: the mana they add). */
function faceColors(f: ScryCard): string[] {
  const type = f.type_line || '';
  if (/\bLand\b/.test(type)) {
    const t = f.oracle_text || '';
    const cols = WUBRG.filter(c => new RegExp(`Add[^.\\n]*\\{${c}\\}`).test(t));
    for (const [n, c] of BASIC_TYPES) if ((type.includes(n) || new RegExp(`\\b${n}\\b`).test(t)) && !cols.includes(c)) cols.push(c);
    if (/any color|any one color|any combination of colors/.test(t)) return [...WUBRG];
    return WUBRG.filter(c => cols.includes(c));
  }
  if (Array.isArray(f.colors) && f.colors.length) return WUBRG.filter(c => f.colors.includes(c));
  const cost = String(f.mana_cost || '').toUpperCase();
  return WUBRG.filter(c => cost.includes(c));
}

/** One of the letters the adventure / DFC frame images exist for (W U B R G M A L). */
const packLetter = (x?: string) => {
  if (!x) return 'A';
  x = x.toUpperCase();
  if (x.length === 2 && x.endsWith('L')) return 'L';
  if (x === 'C' || x === 'V') return 'A';
  return LETTER_NAME[x] ? x : 'A';
};

/** Printed size: the card canvas is 2814 px for 88 mm, 1 pt = 0.3528 mm. */
const PX_PER_PT = 2814 / 88 * 0.3528;
/** Below this the text prints badly (real cards: about 9 pt, adventure pages about 7 pt). */
export const MIN_TEXT_PT = 6.5;
/** Under this, lines are tightened automatically to get a bigger text. */
const COMFORT_PT = 7;
/** Size step of the +/- buttons: half a point. */
const FONT_STEP_PX = Math.round(PX_PER_PT / 2);
const SIZE_LABELS: Record<string, string> = { rules: 'Texte', rules2: 'Texte (droite)', ability0: 'Capacité 1', ability1: 'Capacité 2', ability2: 'Capacité 3', ability3: 'Capacité 4' };
const REMINDER = / ?\{i\}\([^)]*\)\{\/i\}/g;

const PT_BOUNDS = { x: 0.7573, y: 0.8848, width: 0.188, height: 0.0733 };
const CROWN_BOUNDS = { height: 0.1667, width: 0.9454, x: 0.0274, y: 0.0191 };
const CROWN_COVER = { name: 'Legend Crown Border Cover', src: '/img/black.png', masks: [], bounds: { height: 0.0177, width: 0.9214, x: 0.0394, y: 0.0277 } };

/** Transform icons by Scryfall frame effect: [front, back]. */
const TRANSFORM_ICONS: [string, string, string][] = [
  ['sunmoondfc', 'sun.svg', 'moon.svg'],
  ['compasslanddfc', 'compass.svg', 'land.svg'],
  ['originpwdfc', 'spark.svg', 'planeswalker.svg'],
  ['mooneldrazidfc', 'fullmoon.svg', 'emrakul.svg'],
  ['fandfc', 'fanClosed.svg', 'fanOpen.svg'],
];

/** First part of a type line ("Créature — Humain" -> "Créature"). */
const mainType = (t: string) => String(t || '').split(/\s+[—–-]\s+/)[0].trim();

/** Brightness of the bottom bar in Card Conjurer's modal frame images (measured): dark text above 140. */
const MODAL_BAR_LUMA: Record<string, number> = {
  a: 128, ab: 225, b: 96, bb: 175, g: 75, gb: 201, l: 111, lb: 195, m: 151, mb: 195, r: 115, rb: 212, u: 100, ub: 208, w: 144, wb: 238,
};
/** Same for the title bar (fronts are light, most backs dark). */
const MODAL_TITLE_LUMA: Record<string, number> = {
  a: 202, ab: 150, b: 178, bb: 88, g: 200, gb: 88, l: 203, lb: 127, m: 192, mb: 150, r: 211, rb: 90, u: 210, ub: 127, w: 241, wb: 190,
};
const modalTitleTextColor = (letter: string, face: number) =>
  (MODAL_TITLE_LUMA[letter.toLowerCase() + (face === 1 ? 'b' : '')] ?? 0) > 140 ? 'black' : 'white';
const modalBarTextColor = (letter: string, face: number) =>
  (MODAL_BAR_LUMA[letter.toLowerCase() + (face === 1 ? 'b' : '')] ?? 0) > 140 ? 'black' : 'white';

/** Text of the bottom bar of a modal face: the other face's main type, and its mana ability or mana cost. */
function flipsideOf(en: ScryCard, fr: ScryCard, face: number) {
  const other = faceOf(en, 1 - face), frOther = faceOf(fr, 1 - face);
  const otherText = String(frOther.printed_text || frOther.oracle_text || '');
  const reminder = /\bLand\b/.test(String(other.type_line || ''))
    ? (otherText.split('\n').find(l => l.includes('{T}') && l.includes(':')) || '').trim()
    : String(frOther.mana_cost || other.mana_cost || '');
  return { type: mainType(frOther.printed_type_line || frOther.type_line || other.type_line), reminder };
}
/** Some French transcriptions of modal cards include the bottom bar (other face) in the face's text: removed. */
function cleanModalFr(en: ScryCard, fr: ScryCard, face: number): ScryCard {
  if (layoutOf(en) !== 'modal' || !fr?.card_faces?.[face]) return fr;
  const bar = flipsideOf(en, fr, face);
  const norm = (x: string) => x.replace(/[\s\u00a0\u202f]+/g, '').toLowerCase();
  const drop = new Set([norm(bar.type), norm(bar.reminder)].filter(Boolean));
  const copy = JSON.parse(JSON.stringify(fr));
  const f = copy.card_faces[face];
  if (f.printed_text) {
    const lines = String(f.printed_text).split('\n');
    const kept = lines.filter((l: string, i: number) => !(i > 0 && drop.has(norm(l))));
    if (kept.length) f.printed_text = kept.join('\n');
  }
  return copy;
}

/** Planeswalker text for Card Conjurer, which splits each line at its first ": " (cost: ability).
 *  French writes "+2 : …" and also uses " : " inside static abilities: costs are normalised to "+2: ",
 *  other colons get a non-breaking space so they are not taken for a cost. */
function planeswalkerFr(fr: ScryCard): ScryCard {
  const copy = JSON.parse(JSON.stringify(fr));
  const fix = (txt: string) => String(txt || '').split('\n').map(line => {
    const m = /^\s*([+\u2212\-\u2013]?\s*(?:\d+|X))\s*:\s*(.*)$/.exec(line);
    if (m) return `${m[1].replace(/\s/g, '').replace(/^[\-\u2013]/, '\u2212')}: ${m[2]}`;
    return line.replace(/: /g, ':\u00a0');
  }).join('\n');
  if (copy.printed_text) copy.printed_text = fix(copy.printed_text);
  return copy;
}

/** Saga text: reminder line, then chapters ("I — …", "II, III — …"). */
function sagaParts(text: string) {
  const out = { reminder: '', chapters: [] as { count: number; text: string }[] };
  for (const raw of String(text || '').split('\n')) {
    const line = raw.trim();
    if (!line) continue;
    const m = /^((?:[IVX]+)(?:\s*,\s*[IVX]+)*)\s*[\u2014\u2013-]\s*(.*)$/.exec(line);
    if (m) out.chapters.push({ count: m[1].split(',').length, text: m[2] });
    else if (!out.chapters.length && line.startsWith('(')) out.reminder = line;
    else if (out.chapters.length) out.chapters[out.chapters.length - 1].text += '\n' + line;
    else out.reminder = out.reminder ? out.reminder + '\n' + line : line;
  }
  return out;
}
/** French typography: no line may start with » : ; ! ? or end with « (non-breaking spaces, which Card Conjurer
 *  does not break at). */
export const frTypo = (t: string) => String(t || '')
  .replace(/\u00ab\s+/g, '\u00ab\u00a0').replace(/\s+\u00bb/g, '\u00a0\u00bb')
  .replace(/ ([:;!?])(?=\s|$)/g, '\u00a0$1');
/** Card types of an English type line in French (subtypes stay in English: no dictionary for them). */
const TYPE_FR: Record<string, [string, string]> = { // [noun, adjective]
  Creature: ['Créature', ''], Artifact: ['Artefact', ''], Enchantment: ['Enchantement', ''], Land: ['Terrain', ''],
  Instant: ['Éphémère', ''], Sorcery: ['Rituel', ''], Planeswalker: ['Planeswalker', ''], Battle: ['Bataille', ''],
  Kindred: ['Tribal', ''], Tribal: ['Tribal', ''], Legendary: ['', 'légendaire'], Basic: ['', 'de base'],
  Snow: ['', 'neigeux'], World: ['', 'du monde'], Token: ['Jeton', ''], Emblem: ['Emblème', ''], Card: ['Carte', ''],
};
export function frenchTypes(typeLine: string): string {
  const [main, sub] = String(typeLine).split(/\s+[\u2014-]\s+/);
  const all = main.split(/\s+/);
  // "Token Creature" -> "Créature-jeton"
  const token = all.length > 1 && all.includes('Token');
  const words = token ? all.filter(x => x !== 'Token') : all;
  const nouns = words.filter(w => TYPE_FR[w]?.[0]).map(w => TYPE_FR[w][0]);
  const adjs = words.filter(w => TYPE_FR[w]?.[1]).map(w => TYPE_FR[w][1]);
  const unknown = words.filter(w => !TYPE_FR[w]);
  // "Artifact Creature" -> "Créature-artefact"
  let head = nouns.length === 2 && nouns.includes('Créature') ? `Créature-${nouns.find(n => n !== 'Créature')!.toLowerCase()}` : nouns.join(' ');
  if (token && head) head += '-jeton';
  head = [head, ...adjs, ...unknown].filter(Boolean).join(' ');
  return sub ? `${head} : ${sub}` : head;
}

const frTypoCard = (c: ScryCard): ScryCard => {
  const copy = JSON.parse(JSON.stringify(c));
  for (const f of [copy, ...(copy.card_faces || [])]) {
    // last resort for incomplete French data: Card Conjurer skips a card without a type line, then fails
    if (!f.printed_type_line && f.type_line) { f.printed_type_line = frenchTypes(f.type_line); copy.__typeFromEnglish = true; }
    if (!f.printed_name && f.name) f.printed_name = f.name;
    if (f.printed_text === undefined && f.oracle_text !== undefined) f.printed_text = f.oracle_text;
    if (f.printed_text) f.printed_text = frTypo(f.printed_text).replace(/<i>/g, '{i}').replace(/<\/i>/g, '{/i}');
    // flavor text is already italic: a word Scryfall marks <i>…</i> stands out in roman, as printed
    if (f.flavor_text) f.flavor_text = frTypo(f.flavor_text).replace(/<i>/g, '{/i}').replace(/<\/i>/g, '{i}');
  }
  return copy;
};
const italicReminders = (t: string) => t.replace(/\([^)]*\)/g, m => `{i}${m}{/i}`);

// ---------------------------------------------------------------- Card Conjurer handle

/** Text box properties the tools can change. */
const TEXT_FIELDS = ['text', 'fontSize', 'lineSpacing', 'x', 'y', 'width', 'height', '__origY', '__userDy', '__origHeight', '__origWidth', '__origW'];
interface Place { x: number; y: number; w: number }
interface Snapshot { text: Record<string, Record<string, any>>; art: Place; symbol: Place }
/** Manual changes of one face, saved with the list. */
export interface Edits { text?: Record<string, Record<string, any>>; art?: Place; symbol?: Place }
/** Only the wording: what is kept when another illustration is chosen. */
export const wordingOnly = (e?: Edits | null): Edits | undefined => {
  const text = Object.fromEntries(Object.entries(e?.text || {}).filter(([, d]) => d.text !== undefined).map(([k, d]) => [k, { text: d.text }]));
  return Object.keys(text).length ? { text } : undefined;
};

interface FaceText { title: string; mana: string; type: string; rules: string; pt: string }

export class Conjurer {
  constructor(private iframe: HTMLIFrameElement) {}

  get w(): any { return this.iframe.contentWindow as any; }
  get doc(): Document { return this.iframe.contentDocument as Document; }

  async ready(timeoutMs = 60000) {
    const t0 = Date.now();
    while (Date.now() - t0 < timeoutMs) {
      const w = this.w;
      if (w && typeof w.importCard === 'function' && typeof w.drawCard === 'function' && w.cardCanvas && w.card?.text) {
        await this.fonts();
        return;
      }
      await sleep(200);
    }
    throw new Error('Card Conjurer ne répond pas (chargement trop long)');
  }

  private async fonts() {
    const fs = (this.doc as any).fonts;
    if (!fs) return;
    await Promise.all(['belerenb', 'belerenbsc', 'mplantin', 'mplantini', 'gothammedium', 'matrix', 'matrixb']
      .map(f => fs.load(`40px ${f}`).catch(() => null)));
  }

  private q(sel: string): any { return this.doc.querySelector(sel); }

  private waitImage(img: HTMLImageElement, timeoutMs = 20000) {
    return new Promise<void>((resolve) => {
      if (img.complete && img.naturalWidth > 0) return resolve();
      const t = setTimeout(resolve, timeoutMs);
      const done = () => { clearTimeout(t); resolve(); };
      img.addEventListener('load', done, { once: true });
      img.addEventListener('error', done, { once: true });
    });
  }

  /** Redraw from a clean context (a failed image draw can leave a translation behind).
   *  withText: re-render the text layer first (colours and boxes may have changed with the frame). */
  /** The P/T box image follows the P/T text when it is lowered. */
  private syncPtFrame() {
    const w = this.w, pt = w.card.text?.pt;
    const dy = pt && pt.__origY !== undefined ? pt.y - pt.__origY : 0;
    let moved = false;
    for (const f of w.card.frames || []) {
      if (!/Power\/Toughness/i.test(f.name || '') || !f.bounds) continue;
      if (!f.__origBounds) { f.__origBounds = { ...f.bounds }; if (!f.ogBounds) f.ogBounds = { ...f.bounds }; }
      const y = (f.__origBounds.y || 0) + dy;
      if (f.bounds.y !== y) { f.bounds = { ...f.__origBounds, y }; moved = true; }
    }
    const ok = (im: any) => !im || (im.complete && im.naturalWidth > 0);
    const ready = (w.card.frames || []).every((f: any) => ok(f.image) && (f.masks || []).every((m: any) => ok(m.image)));
    if (moved && ready) { try { w.drawFrames(); } catch (_) {} }
  }

  async redraw(withText = false) {
    const w = this.w;
    this.syncPtFrame();
    if (withText) {
      try { await w.drawText(); } catch (_) {}
    }
    try { w.cardContext.setTransform(1, 0, 0, 1, 0, 0); } catch (_) {}
    w.drawCard();
    await sleep(150);
  }

  /** Card Conjurer's own import of one face (text processing: italics, quotes, mana codes, P/T).
   *  Its art download is disabled: we put the English art in afterwards. */
  private importFace(c: ScryCard, index: number): FaceText {
    const w = this.w;
    const realArtFromScryfall = w.artFromScryfall;
    w.artFromScryfall = () => {};
    try {
      const list: any[] = [];
      w.processScryfallCard(c?.lang === 'fr' ? frTypoCard(c) : JSON.parse(JSON.stringify(c)), list);
      w.importCard(list);
      if (index > 0 && list[index]) {
        this.q('#import-index').value = String(index);
        w.changeCardIndex();
      }
    } finally {
      w.artFromScryfall = realArtFromScryfall;
    }
    const t = w.card.text;
    for (const k of ['title', 'type']) if (t[k]?.text) t[k].text = String(t[k].text).replace(/[ \u00a0]{2,}/g, ' ').trim();
    return { title: t.title?.text || '', mana: t.mana?.text || '', type: t.type?.text || '', rules: t.rules?.text || '', pt: t.pt?.text || '' };
  }

  /** Load a frame pack (text boxes, art box, set symbol box) without auto frame. */
  private async loadPack(pack: string) {
    const w = this.w;
    if (w.autoFramePack === pack && w.card.version !== '__loading') return;
    w.card.version = '__loading';
    w.loadScript(`/js/frames/pack${pack}.js`);
    w.autoFramePack = pack;
    const t0 = Date.now();
    while (w.card.version === '__loading' && Date.now() - t0 < 15000) await sleep(100);
    if (w.card.version === '__loading') {
      // version not loaded automatically: click "Load Frame Version" ourselves
      try { this.q('#loadFrameVersion').click(); } catch (_) {}
      await sleep(800);
    }
    await sleep(300);
  }

  /** Replace the frame layers (list: top layer first, as Card Conjurer's auto frames do). */
  private async setFrames(layers: any[]) {
    const w = this.w;
    w.card.frames = [];
    const list = this.q('#frame-list');
    if (list) list.innerHTML = '';
    w.card.frames = layers.map(l => ({ masks: [], ...l }));
    w.card.frames.reverse();
    for (const f of w.card.frames) await w.addFrame([], f);
    w.card.frames.reverse();
    await sleep(900);
  }

  private props(f: ScryCard) {
    const cols = faceColors(f);
    const pt = f.power !== undefined ? `${f.power}/${f.toughness}` : '';
    return { cols, p: this.w.cardFrameProperties(cols, f.mana_cost || '', f.type_line || '', pt) };
  }

  private setTexts(values: Record<string, string>) {
    const t = this.w.card.text;
    for (const [k, v] of Object.entries(values)) if (t[k]) t[k].text = v;
  }

  // ---------------------------------------------------------------- builders

  /** Regular cards: the frame is chosen on the English text (Card Conjurer's auto frame only
   *  understands English: Land, Legendary, Artifact, Vehicle, "Add {G}"...), then frozen,
   *  then the French text replaces the English one. */
  private async buildNormal(en: ScryCard, fr: ScryCard, frame: FrameChoice) {
    const w = this.w;
    // after a split card (or any frame without these boxes) the auto frame fails before loading its own
    if (!['title', 'mana', 'type', 'rules', 'pt'].every(k => w.card.text?.[k])) {
      this.q('#autoFrame').value = 'false';
      await this.loadPack(frame.pack);
    }
    this.q('#autoFrame').value = frame.pack;
    w.setAutoFrame();
    await sleep(1500);
    this.importFace(en, 0);
    await sleep(1800); // auto frame runs 500 ms after the text change, then the layers load
    this.q('#autoFrame').value = 'false';
    if (frame.pack === 'Borderless') await this.borderlessGradient(frontFace(en));
    this.importFace(fr, 0);
    await sleep(800);
    const type = String(frontFace(en).type_line || '');
    const pt = w.card.text.pt;
    if (pt && type.includes('Vehicle') && pt.text && !String(pt.text).includes('fontcolor')) pt.text = '{fontcolor#fff}' + pt.text;
  }

  /** Two-colour borderless cards: Card Conjurer's borderless rules box is the same translucent black for every
   *  colour. Like the real two-colour borderless cards, it is tinted with both colours (flat dark tints,
   *  half opaque), the second one fading in from the left. */
  private async borderlessGradient(f: ScryCard) {
    const w = this.w;
    const { p } = this.props(f);
    if (!p.rulesRight) return;
    const TINT: Record<string, string> = { W: 'b3a67a', U: '1b5fa0', B: '262422', R: '8f2315', G: '1f6b35', M: 'a8842c', A: '6f7f8a', L: '6b5a4a' };
    const tex = (x: string) => `/img/frames/cfrTint/${TINT[packLetter(x.length === 2 && x.endsWith('L') ? x[0] : x)] || '262422'}.svg`;
    const rulesMask = { src: '/img/frames/m15/regular/m15MaskRules.png', name: 'Rules' };
    const left = { name: `${LETTER_NAME[packLetter(p.rules[0])] || ''} Rules Tint`, src: tex(p.rules), masks: [rulesMask], opacity: 55 };
    const right = { name: `${LETTER_NAME[packLetter(p.rulesRight[0])] || ''} Rules Tint (fondu)`, src: tex(p.rulesRight),
      masks: [rulesMask, { src: '/img/frames/cfrFadeRight.svg', name: 'Fade' }], opacity: 55 };
    const plain = (x: any) => ({ ...x, image: undefined, masks: (x.masks || []).map((m: any) => ({ src: m.src, name: m.name })) });
    const list = w.card.frames.map(plain);
    const i = list.findIndex((x: any) => x.masks.length === 1 && x.masks[0].name === 'Rules');
    if (i < 0) return;
    list.splice(i, 0, right, left);
    await this.setFrames(list);
  }

  /** Art enlarged ×4 by AI (Upscayl, UltraMix Balanced) before going into the card. */
  hdArt = true;
  /** Borderless: art kept sharp around the boxes. */
  sharpSides = true;
  private lastArt: { ai: boolean; why?: string } | null = null;
  private async artSource(url: string): Promise<string> {
    this.lastArt = { ai: false };
    if (!this.hdArt) return imgUrl(url);
    try {
      const r = await fetch(`/api/art-hd?url=${encodeURIComponent(url)}`);
      if (!r.ok) return imgUrl(url);
      const why = r.headers.get('X-Art-Error');
      this.lastArt = { ai: r.headers.get('X-Art') === 'ai', why: why ? decodeURIComponent(why) : undefined };
      return URL.createObjectURL(await r.blob());
    } catch (_) {
      return imgUrl(url);
    }
  }
  private artNote(): string | null {
    if (!this.hdArt || !this.lastArt) return null;
    return this.lastArt.ai ? 'Illustration agrandie ×4 par IA (UltraMix Balanced)'
      : `Illustration non agrandie (${this.lastArt.why || 'moteur Upscayl indisponible'})`;
  }

  /** Borderless prints: Scryfall's art crop only keeps the classic art window (landscape), so the
   *  portrait art had to be zoomed a lot. The whole card image is used instead, its text areas blurred
   *  (they end up under our own translucent boxes): only under our frame when both frames have the same
   *  shape (underFrame), so the art stays sharp around the boxes, else over the whole width. */
  fullCardArt = false;
  private async borderlessArt(url: string, blur = true, rotate = false, underFrame = false): Promise<boolean> {
    const w = this.w, t = w.card.text;
    const im = new Image();
    const src = await this.artSource(url);
    await new Promise<void>((res) => { im.onload = () => res(); im.onerror = () => res(); im.src = src; });
    if (!im.naturalWidth) return false;
    // battles: Scryfall keeps them upright (portrait, picture turned): back to landscape, a quarter clockwise
    let img: HTMLImageElement | HTMLCanvasElement = im;
    if (rotate) {
      const rc = document.createElement('canvas');
      rc.width = im.naturalHeight; rc.height = im.naturalWidth;
      const rg = rc.getContext('2d')!;
      rg.translate(rc.width, 0); rg.rotate(Math.PI / 2); rg.drawImage(im, 0, 0);
      img = rc;
    }
    const W = img.width, H = img.height;
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    const g = c.getContext('2d')!;
    // Scryfall's card images have transparent rounded corners: fill them with the neighbouring picture
    // (a slightly enlarged copy underneath), so the square corners of our card are not black
    // (after the AI upscale the transparency is lost and those corners come out white: so the original's
    // corners are never used, whatever their colour: the card is drawn inside a rounded rectangle)
    g.fillStyle = '#000'; g.fillRect(0, 0, W, H);
    const k = 1.1;
    g.drawImage(img, -W * (k - 1) / 2, -H * (k - 1) / 2, W * k, H * k);
    const r = W * 0.06; // card corner radius ≈ 3 mm on 63 mm (+ margin)
    g.save();
    g.beginPath();
    if ((g as any).roundRect) (g as any).roundRect(0, 0, W, H, r); else g.rect(r / 2, r / 2, W - r, H - r);
    g.clip();
    g.drawImage(img, 0, 0, W, H);
    g.restore();
    const mask = blur && underFrame ? this.frameMask(W, H) : null;
    if (mask) this.fillCorners(g, W, H, r);
    const zones: [number, number][] = [];
    if (blur && !mask) {
    const add = (o: any, pad = 0.012) => { if (o) zones.push([Math.max(0, o.y - pad), Math.min(1, o.y + o.height + pad)]); };
    // title: from the very top (the corners are filled from a shifted copy that can bring the title up there)
    if (t.title) zones.push([0, Math.min(1, t.title.y + t.title.height + 0.015)]);
    add(t.type, 0.015);
    if (t.rules) zones.push([Math.max(0, t.rules.y - 0.015), 1]);
    else if (t.ability0 && w.card.version.includes('planeswalker')) zones.push([Math.max(0, Math.min(t.ability0.y, t.type ? t.type.y : 1) - 0.03), 1]);
    }
    // blur a copy padded with stretched edges: at the image border a plain blur turns half transparent
    // and lets the sharp text below show through
    const B = Math.round(W / 45), P = B * 3;
    const pad = document.createElement('canvas');
    pad.width = W + 2 * P; pad.height = H + 2 * P;
    const pg = pad.getContext('2d')!;
    pg.drawImage(c, 0, 0, pad.width, pad.height);
    pg.drawImage(c, P, P);
    const blurred = document.createElement('canvas');
    blurred.width = pad.width; blurred.height = pad.height;
    const bg = blurred.getContext('2d')!;
    bg.filter = `blur(${B}px)`;
    bg.drawImage(pad, 0, 0);
    for (const [y0, y1] of zones) {
      g.save();
      g.beginPath(); g.rect(0, y0 * H, W, (y1 - y0) * H); g.clip();
      g.drawImage(blurred, P, P, W, H, 0, 0, W, H);
      g.restore();
    }
    if (mask) {
      const layer = (paint: (x: CanvasRenderingContext2D) => void) => {
        const l = document.createElement('canvas');
        l.width = W; l.height = H;
        paint(l.getContext('2d')!);
        return l;
      };
      const inMask = (x: CanvasRenderingContext2D) => { x.globalCompositeOperation = 'destination-in'; x.drawImage(mask, 0, 0); };
      // the art around the boxes, carried on into them: blurred without the boxes themselves (their
      // pixels are cut out first), so no halo of the English frame's colours shows around ours
      const around = layer(x => { x.drawImage(c, 0, 0); x.globalCompositeOperation = 'destination-out'; x.drawImage(mask, 0, 0); });
      const carried = layer(x => { x.filter = `blur(${B}px)`; x.drawImage(around, 0, 0); });
      const under = layer(x => { x.drawImage(blurred, P, P, W, H, 0, 0, W, H); inMask(x); });
      const rim = layer(x => { for (let i = 0; i < 6; i++) x.drawImage(carried, 0, 0); inMask(x); });
      g.drawImage(under, 0, 0);
      g.drawImage(rim, 0, 0);
    }
    const dataUrl = c.toDataURL('image/jpeg', 0.95);
    await new Promise<void>((resolve) => {
      const a = w.art as HTMLImageElement;
      const tm = setTimeout(resolve, 20000);
      a.onload = () => { clearTimeout(tm); a.onload = w.artEdited; this.fullCardArt = true; this.placeFullCardArt(); resolve(); };
      a.onerror = () => { clearTimeout(tm); resolve(); };
      a.src = dataUrl;
    });
    return this.fullCardArt;
  }
  /** Where our frame covers the card (its opaque and translucent parts), a little wider, with soft edges. */
  private frameMask(W: number, H: number): HTMLCanvasElement | null {
    const frame = this.w.frameCanvas as HTMLCanvasElement | undefined;
    if (!frame?.width) return null;
    const mw = 745, mh = Math.round(mw * H / W);
    const make = (a: number, b: number) => { const k = document.createElement('canvas'); k.width = a; k.height = b; return k; };
    const shape = make(mw, mh), sg = shape.getContext('2d')!;
    sg.drawImage(frame, 0, 0, mw, mh);
    const px = sg.getImageData(0, 0, mw, mh);
    let covered = 0;
    for (let i = 3; i < px.data.length; i += 4) { const on = px.data[i] > 40; px.data[i] = on ? 255 : 0; if (on) covered++; }
    if (covered < mw * mh * 0.1) return null; // frame not drawn: the caller blurs whole bands
    sg.putImageData(px, 0, 0);
    // widened by about 0.3 mm (the two frames never match to the pixel), then fading over 0.25 mm
    const soft = make(mw, mh), fg = soft.getContext('2d')!;
    fg.filter = 'blur(3px)';
    fg.drawImage(shape, 0, 0);
    const sp = fg.getImageData(0, 0, mw, mh);
    for (let i = 3; i < sp.data.length; i += 4) sp.data[i] = Math.max(0, Math.min(255, (sp.data[i] / 255 - 0.015) / 0.105 * 255));
    fg.putImageData(sp, 0, 0);
    const out = make(W, H), og = out.getContext('2d')!;
    og.imageSmoothingQuality = 'high';
    og.drawImage(soft, 0, 0, W, H);
    return out;
  }
  /** Square corners: each pixel outside the rounded corner takes the nearest pixel of the picture. */
  private fillCorners(g: CanvasRenderingContext2D, W: number, H: number, radius: number) {
    const r = Math.ceil(radius), keep = r - 3;
    for (const [x0, y0, cx, cy] of [[0, 0, r, r], [W - r, 0, -1, r], [0, H - r, r, -1], [W - r, H - r, -1, -1]]) {
      const d = g.getImageData(x0, y0, r, r), src = new Uint8ClampedArray(d.data);
      for (let y = 0; y < r; y++) for (let x = 0; x < r; x++) {
        const dx = x - cx, dy = y - cy, n = Math.hypot(dx, dy);
        if (n <= keep) continue;
        const sx = Math.max(0, Math.min(r - 1, Math.round(cx + dx * keep / n))), sy = Math.max(0, Math.min(r - 1, Math.round(cy + dy * keep / n)));
        const i = (y * r + x) * 4, j = (sy * r + sx) * 4;
        d.data[i] = src[j]; d.data[i + 1] = src[j + 1]; d.data[i + 2] = src[j + 2]; d.data[i + 3] = 255;
      }
      g.putImageData(d, x0, y0);
    }
  }
  /** The whole card image covers the card exactly. */
  private placeFullCardArt() {
    const w = this.w;
    this.q('#art-rotate').value = 0;
    this.q('#art-x').value = 0;
    this.q('#art-y').value = 0;
    this.q('#art-zoom').value = (w.cardCanvas.width / w.art.width * 100).toFixed(2);
    w.artEdited();
  }

  /** Load a frame pack and wait for what it sets up (its version script adds inputs). */
  private async usePack(pack: string, ready: () => boolean) {
    this.q('#autoFrame').value = 'false';
    await this.loadPack(pack);
    const t0 = Date.now();
    while (!ready() && Date.now() - t0 < 10000) await sleep(100);
    await sleep(200);
    // Card Conjurer carries texts over from one frame to the next: start empty
    for (const t of Object.values<any>(this.w.card.text)) if (t && typeof t === 'object') t.text = '';
  }
  /** Frame colour letter among W U B R G M A (+ L for packs that have a land frame). */
  private letterOf(f: ScryCard, withLand = false) {
    const { p } = this.props(f);
    const L = packLetter(p.frame);
    return L === 'L' && !withLand ? 'A' : L;
  }

  private async buildPlaneswalker(fr: ScryCard, en: ScryCard) {
    const w = this.w;
    // four abilities (a static one + three loyalty abilities): printed with the taller text box
    const lines = String(frontFace(en).oracle_text || '').split('\n').filter(l => l.trim()).length;
    const tall = lines >= 4;
    await this.usePack(tall ? 'PlaneswalkerTall' : 'PlaneswalkerRegular', () => !!this.q('#planeswalker-cost-0') && typeof w.planeswalkerEdited === 'function' && w.card.version === (tall ? 'planeswalkerTall' : 'planeswalkerRegular'));
    const L = this.letterOf(frontFace(en));
    await this.setFrames([{ name: `${LETTER_NAME[L]} Frame`, src: tall ? `/img/frames/planeswalker/tall/planeswalkerTall${L}.png` : `/img/frames/planeswalker/regular/planeswalkerFrame${L}.png` }]);
    this.importFace(planeswalkerFr(fr), 0);
    await sleep(500);
    // Card Conjurer gives every ability the same height: shared by text length instead
    const t = w.card.text, used = [0, 1, 2, 3].filter(i => String(t['ability' + i]?.text || '').trim());
    if (used.length > 1) {
      const total = Math.round((tall ? 0.3572 : 0.2915) * w.card.height);
      // half equal shares, half by text length: long abilities get more room, short ones keep a readable box
      const lens = used.map(i => String(t['ability' + i].text).length);
      const avg = lens.reduce((a, b) => a + b, 0) / lens.length;
      const weights = lens.map(l => avg + l);
      const sum = weights.reduce((a, b) => a + b, 0);
      used.forEach((i, k) => { this.q(`#planeswalker-height-${i}`).value = Math.round(total * weights[k] / sum); });
    }
    await this.balancePlaneswalker();
  }

  /** Planeswalker abilities: Card Conjurer shrinks each box on its own (a short +2 huge, a long +1 tiny).
   *  Printed cards use one size for all: heights are shared again until every box fits at the same size. */
  private async balancePlaneswalker() {
    const w = this.w, t = w.card.text;
    const used = [0, 1, 2, 3].filter(i => String(t['ability' + i]?.text || '').trim());
    // Card Conjurer stacks the boxes from the first one's y: keep that start fixed (the margins move it)
    const y0 = t.ability0.y;
    const apply = async () => {
      t.ability0.y = y0;
      try { w.planeswalkerEdited(); } catch (_) {}
      // margins inside the boxes, like the printed cards
      for (const i of used) {
        const a = t['ability' + i];
        if (a.height > 0.02) Object.assign(a, { y: a.y + 0.003, height: a.height - 0.006, width: a.width - 0.012 });
      }
      // the last ability stops before the loyalty badge (bottom right)
      const last = t['ability' + used[used.length - 1]], loy = t.loyalty;
      if (last && loy && last.y + last.height > loy.y - 0.02) last.width = Math.min(last.width, loy.x - 0.012 - last.x);
      await this.redraw(true);
    };
    await apply();
    if (used.length < 2) return;
    const heights = () => used.map(i => parseInt(this.q(`#planeswalker-height-${i}`).value) || 1);
    const setHeights = (h: number[]) => used.forEach((i, k) => { this.q(`#planeswalker-height-${i}`).value = Math.round(h[k]); });
    const total = heights().reduce((a, b) => a + b, 0);
    // best = the most even sizes (then the biggest smallest size); damped steps (a full step oscillates)
    const score = (pts: number[]) => Math.min(...pts) - 0.5 * (Math.max(...pts) - Math.min(...pts));
    let best = { h: heights(), score: score(used.map(i => this.fitPt('ability' + i) || 1)) };
    for (let round = 0; round < 8; round++) {
      const pts = used.map(i => this.fitPt('ability' + i) || 1);
      if (Math.max(...pts) - Math.min(...pts) < 0.3) break;
      const mean = pts.reduce((a, b) => a + b, 0) / pts.length;
      const need = heights().map((h, k) => h * (mean / pts[k]));
      const sum = need.reduce((a, b) => a + b, 0);
      setHeights(need.map(n => total * n / sum));
      await apply();
      const sc = score(used.map(i => this.fitPt('ability' + i) || 1));
      if (sc > best.score) best = { h: heights(), score: sc };
    }
    setHeights(best.h);
    await apply();
  }

  private async buildSaga(fr: ScryCard, en: ScryCard) {
    const w = this.w;
    await this.usePack('SagaRegular', () => !!this.q('#saga-chapters-0') && typeof w.sagaEdited === 'function');
    const L = this.letterOf(frontFace(en), true);
    const src = L === 'L' ? '/img/frames/saga/regular/l.png' : `/img/frames/saga/regular/sagaFrame${L}.png`;
    await this.setFrames([{ name: `${LETTER_NAME[L]} Frame`, src }]);
    this.importFace(fr, 0);
    await sleep(400);
    const parts = sagaParts(frTypo(frontFace(fr).printed_text || fr.printed_text || ''));
    const t = w.card.text;
    if (parts.chapters.length) {
      const ch = parts.chapters.slice(0, 4);
      if (parts.chapters.length > 4) ch[3].text += '\n' + parts.chapters.slice(4).map(c => c.text).join('\n');
      // the chapter boxes share the space of Card Conjurer's three boxes, by text length
      const total = 0.5358, weights = ch.map(c => Math.max(60, c.text.length));
      const sum = weights.reduce((a, b) => a + b, 0);
      for (let i = 0; i < 4; i++) {
        const c = ch[i];
        if (t['ability' + i]) t['ability' + i].text = c ? italicReminders(c.text) : '';
        this.q(`#saga-chapters-${i}`).value = c ? c.count : 0;
        this.q(`#saga-height-${i}`).value = c ? Math.round(total * weights[i] / sum * w.card.height) : 0;
      }
    }
    if (t.reminder) t.reminder.text = parts.reminder ? `{i}${parts.reminder.replace(/^\{i\}/, '')}` : '';
    try { w.sagaEdited(); } catch (_) {}
    // like the printed sagas: margins inside the boxes (Card Conjurer writes edge to edge, against the dividers)
    const padX = 0.014, padY = 0.008;
    for (let i = 0; i < 4; i++) {
      const a = t['ability' + i];
      if (!a || !String(a.text).trim() || a.height <= 2 * padY) continue;
      Object.assign(a, { x: a.x + padX, width: a.width - 2 * padX, y: a.y + padY, height: a.height - 2 * padY });
      a.__origHeight = a.height;
    }
    if (t.reminder) Object.assign(t.reminder, { x: t.reminder.x + padX, width: t.reminder.width - 2 * padX });
  }

  /** Battle (front of a transform card): Card Conjurer's landscape battle frame. */
  private async buildBattle(fr: ScryCard, en: ScryCard) {
    const w = this.w;
    await this.usePack('Battle', () => w.card.version === 'battle');
    const me = faceOf(en, 0), other = faceOf(en, 1);
    const { p } = this.props(me);
    const l = (p.frame === 'C' ? 'c' : packLetter(p.frame).toLowerCase());
    await this.setFrames([{ name: 'Battle Frame', src: `/img/frames/m15/battle/${l}.png` }]);
    this.importFace(fr, 0);
    await sleep(400);
    this.setTexts({
      defense: String(me.defense || en.defense || faceOf(fr, 0).defense || ''),
      reminder: other.power !== undefined ? `${other.power}/${other.toughness}` : '',
    });
  }

  /** Split and fuse cards: both halves in one frame (the second face on the top half). */
  private async buildSplit(fr: ScryCard, en: ScryCard, fuse: boolean) {
    const w = this.w;
    await this.usePack(fuse ? 'Fuse' : 'Split', () => w.card.version === (fuse ? 'fuse' : 'split'));
    const dir = fuse ? '/img/frames/m15/split/fuse/' : '/img/frames/m15/split/';
    const bottomMask = fuse ? '/img/frames/m15/split/fuse/bottom.png' : '/img/frames/m15/split/bottom.svg';
    const a = this.letterOf(faceOf(en, 0), true).toLowerCase(), b = this.letterOf(faceOf(en, 1), true).toLowerCase();
    const layers: any[] = [];
    if (a !== b) layers.push({ name: 'Bottom Half', src: `${dir}${a}.png`, masks: [{ src: bottomMask, name: 'Bottom Half' }] });
    layers.push({ name: 'Frame', src: `${dir}${b}.png` });
    await this.setFrames(layers);
    // each half imported as a card of its own (French data does not always name each half)
    const names = String(fr.printed_name || '').split(/\s*\/\/\s*/);
    const half = (i: number): ScryCard => {
      const f = faceOf(fr, i), e = faceOf(en, i);
      return {
        ...fr, layout: 'normal', card_faces: undefined, name: e.name,
        printed_name: [f.printed_name, names.length > 1 ? names[i] : '']
          .find(n => n && !n.includes('//') && n.toLowerCase() !== String(e.name).toLowerCase()) || e.name,
        mana_cost: f.mana_cost ?? e.mana_cost, type_line: e.type_line,
        printed_type_line: f.printed_type_line || f.type_line || e.type_line,
        printed_text: f.printed_text || f.oracle_text || '', oracle_text: e.oracle_text,
        power: undefined, toughness: undefined, flavor_text: f.flavor_text,
      };
    };
    const top = this.importFace(half(1), 0);
    await sleep(300);
    const bottom = this.importFace(half(0), 0);
    await sleep(300);
    this.setTexts({
      title: top.title, mana: top.mana, type: top.type, rules: top.rules,
      title2: bottom.title, mana2: bottom.mana, type2: bottom.type, rules2: bottom.rules, pt: '',
    });
  }

  /** Adventure: the adventure on the left page, the card's own text on the right page. */
  private async buildAdventure(en: ScryCard, fr: ScryCard) {
    const w = this.w;
    this.q('#autoFrame').value = 'false';
    await this.loadPack('Adventure');
    const main = faceOf(en, 0), adv = faceOf(en, 1);
    const { p } = this.props(main);
    const advCols = faceColors(adv);
    const L = packLetter(p.frame), advL = advCols.length > 1 ? 'M' : advCols.length ? advCols[0] : L;
    const img = (l: string) => `/img/frames/adventure/regular/${l.toLowerCase()}.png`;
    const layers: any[] = [];
    if (String(main.type_line || '').includes('Legendary')) {
      layers.push({ name: `${LETTER_NAME[packLetter(p.typeTitle)]} Legend Crown`, src: `/img/frames/m15/crowns/m15Crown${packLetter(p.typeTitle)}.png`, bounds: CROWN_BOUNDS }, CROWN_COVER);
    }
    if (p.pt) layers.push({ name: `${p.pt} Power/Toughness`, src: `/img/frames/m15/regular/m15PT${p.pt === 'V' ? 'V' : p.pt}.png`, bounds: PT_BOUNDS });
    if (advL !== L) layers.push({ name: `${LETTER_NAME[advL]} Frame`, src: img(advL), masks: [{ src: '/img/frames/adventure/regular/bookLeft.png', name: 'Rules (Left)' }] });
    if (p.pinlineRight && !/L$/.test(p.pinline || '')) {
      layers.push({ name: `${LETTER_NAME[packLetter(p.pinlineRight)]} Frame`, src: img(packLetter(p.pinlineRight)), masks: [{ src: '/img/frames/adventure/regular/pinline.svg', name: 'Pinline' }, { src: '/img/frames/maskRightHalf.png', name: 'Right Half' }] });
      layers.push({ name: `${LETTER_NAME[packLetter(p.pinline)]} Frame`, src: img(packLetter(p.pinline)), masks: [{ src: '/img/frames/adventure/regular/pinline.svg', name: 'Pinline' }] });
    }
    layers.push({ name: `${LETTER_NAME[L]} Frame`, src: img(L) });
    await this.setFrames(layers);

    const a = this.importFace(fr, 1);
    await sleep(300);
    const m = this.importFace(fr, 0);
    await sleep(300);
    // the book pages go lower than Card Conjurer's boxes: a bit more room for the (longer) French text
    const t = this.w.card.text;
    // (page shapes measured on the frame's bookLeft/bookRight masks: x 0.049-0.501 / 0.502-0.953, bottom 0.922)
    const box = (o: any, x: number, y: number, right: number, bottom = 0.912) => {
      if (!o) return;
      Object.assign(o, { x, y, width: right - x, height: bottom - y });
      o.__origHeight = o.height; o.__origWidth = undefined;
    };
    box(t.rules, 0.08, 0.731, 0.486);
    box(t.rules2, 0.533, 0.64, 0.935); // 0.8 mm further right than first measured (closer to the real card)
    const ptMain = m.pt || (main.power !== undefined ? `${main.power}/${main.toughness}` : '');
    this.setTexts({
      title: m.title, mana: m.mana, type: m.type, pt: ptMain, rules2: m.rules,
      title2: a.title, mana2: a.mana, type2: a.type, rules: a.rules,
    });
  }

  /** Modal double-faced cards (pathways, ZNR spells // lands): one face at a time. */
  private async buildModal(en: ScryCard, fr: ScryCard, face: number) {
    this.q('#autoFrame').value = 'false';
    await this.loadPack('ModalRegular');
    const me = faceOf(en, face), other = faceOf(en, 1 - face);
    const { p } = this.props(me);
    const o = this.props(other).p;
    const back = face === 1 ? 'b' : '';
    const img = (l: string) => `/img/frames/modal/regular/${l.toLowerCase()}${back}.png`;
    const L = packLetter(p.frame), oL = packLetter(o.frame === 'L' && o.pinline && o.pinline.length === 2 ? o.pinline[0] : o.frame);
    const layers: any[] = [];
    if (String(me.type_line || '').includes('Legendary')) {
      layers.push({ name: 'Legend Crown', src: `/img/frames/modal/crowns/regular/${packLetter(p.typeTitle).toLowerCase()}.png`, bounds: CROWN_BOUNDS }, CROWN_COVER);
    }
    if (p.pt) layers.push({ name: 'Power/Toughness', src: `/img/frames/m15/regular/m15PT${p.pt}.png`, bounds: PT_BOUNDS });
    layers.push({ name: 'Flipside', src: img(oL), masks: [{ src: '/img/frames/modal/regular/reminder.svg', name: 'Flipside' }] });
    // coloured lands (pathways): land frame with a coloured pinline
    const pin = L === 'L' && p.pinline && p.pinline.length === 2 ? p.pinline[0] : (p.pinline && packLetter(p.pinline) !== L ? packLetter(p.pinline) : null);
    if (pin) layers.push({ name: 'Pinline', src: img(pin), masks: [{ src: '/img/frames/modal/regular/pinline.svg', name: 'Pinline' }] });
    layers.push({ name: 'Frame', src: img(L) });
    await this.setFrames(layers);

    this.importFace(cleanModalFr(en, fr, face), face);
    await sleep(300);
    const bar = flipsideOf(en, fr, face);
    this.setTexts({ flipsideType: bar.type, flipSideReminder: bar.reminder.replace(/{Q}/g, '{untap}') });
    // light bars (white, and all back faces): dark text (Card Conjurer writes it in white)
    const t = this.w.card.text;
    for (const k of ['flipsideType', 'flipSideReminder']) if (t[k]) t[k].color = modalBarTextColor(oL, face);
  }

  /** Borderless double-faced cards: Card Conjurer's borderless frame (colours of this face), plus the
   *  double-faced marks drawn over it: modal title with its arrow and bottom bar, or the transform icon. */
  private async buildDfcBorderless(en: ScryCard, fr: ScryCard, face: number, layout: Layout) {
    const w = this.w;
    this.q('#autoFrame').value = 'false';
    await this.loadPack('Borderless');
    const me = faceOf(en, face), other = faceOf(en, 1 - face);
    const { cols } = this.props(me);
    const pt = me.power !== undefined ? `${me.power}/${me.toughness}` : '';
    await w.autoBorderlessFrame(cols, me.mana_cost || '', me.type_line || '', pt);
    await sleep(900);
    await this.borderlessGradient(me);
    const plain = (x: any) => ({ ...x, image: undefined, masks: (x.masks || []).map((m: any) => ({ src: m.src, name: m.name })) });
    const list = w.card.frames.map(plain);
    const { p } = this.props(me);
    const o = this.props(other).p;
    if (layout === 'modal') {
      const back = face === 1 ? 'b' : '';
      const img = (l: string) => `/img/frames/modal/regular/${l.toLowerCase()}${back}.png`;
      const L = packLetter(p.frame === 'L' && p.pinline?.length === 2 ? p.pinline[0] : p.frame);
      const oL = packLetter(o.frame === 'L' && o.pinline?.length === 2 ? o.pinline[0] : o.frame);
      list.unshift(
        { name: 'MDFC Title', src: img(L), masks: [{ src: '/img/frames/modal/regular/title.svg', name: 'Title' }] },
        { name: 'Flipside', src: img(oL), masks: [{ src: '/img/frames/modal/regular/reminder.svg', name: 'Flipside' }] },
      );
    } else {
      const effects: string[] = en.frame_effects || [];
      const icons = TRANSFORM_ICONS.find(([e]) => effects.includes(e));
      const icon = icons ? icons[face + 1] : face === 0 ? 'default.png' : 'downArrow.png';
      list.unshift({ name: 'Transform Icon', src: `/img/frames/m15/transform/icons/${icon}`, masks: [], bounds: { x: 0.0594, y: 0.0505, width: 0.0734, height: 0.0524 } });
    }
    await this.setFrames(list);

    this.importFace(cleanModalFr(en, fr, face), face);
    await sleep(300);
    const t = w.card.text;
    if (t.title) { t.title.x = 0.1614; t.title.width = 0.7534; t.title.__origWidth = undefined; }
    if (t.title && layout === 'modal') {
      // the title bar comes from the modal frame (light on fronts): text colour to match, like the real card
      const L = packLetter(p.frame === 'L' && p.pinline?.length === 2 ? p.pinline[0] : p.frame);
      t.title.color = modalTitleTextColor(L, face);
    }
    if (layout === 'modal') {
      const bar = flipsideOf(en, fr, face);
      const oL = packLetter(o.frame === 'L' && o.pinline?.length === 2 ? o.pinline[0] : o.frame);
      const color = modalBarTextColor(oL, face);
      t.flipsideType = { name: 'Flipside Type', text: bar.type, x: 0.068, y: 0.892, width: 0.364, height: 0.0391, size: 0.0234, color, oneLine: true, font: 'belerenb' };
      t.flipSideReminder = { name: 'Flipside Text', text: bar.reminder.replace(/{Q}/g, '{untap}'), x: 0.068, y: 0.892, width: 0.364, height: 0.0391, size: 0.0258, color, oneLine: true, align: 'right' };
    } else {
      delete t.flipsideType; delete t.flipSideReminder;
    }
  }

  /** Transforming double-faced cards: front or back frame, transform icon, back P/T on the front. */
  private async buildTransform(en: ScryCard, fr: ScryCard, face: number) {
    if (face === 0 && specialKind(en, 0) === 'battle') return this.buildBattle(fr, en);
    this.q('#autoFrame').value = 'false';
    await this.loadPack(face === 0 ? 'M15TransformFront' : 'M15TransformBack');
    const me = faceOf(en, face), other = faceOf(en, 1 - face);
    const { p } = this.props(me);
    const side = face === 0 ? 'front' : 'back';
    const img = (l: string) => `/img/frames/m15/transform/regular/${side}${l}.png`;
    const L = packLetter(p.frame);
    const effects: string[] = en.frame_effects || [];
    const icons = TRANSFORM_ICONS.find(([e]) => effects.includes(e));
    const icon = icons ? icons[face + 1] : face === 0 ? 'default.png' : 'downArrow.png';
    const layers: any[] = [
      { name: 'Transform Icon', src: `/img/frames/m15/transform/icons/${icon}`, bounds: { x: 0.0594, y: 0.0505, width: 0.0734, height: 0.0524 } },
    ];
    if (String(me.type_line || '').includes('Legendary')) {
      layers.push({ name: 'Legend Crown', src: `/img/frames/m15/transform/crowns/regular/${packLetter(p.typeTitle).toLowerCase()}.png`, bounds: CROWN_BOUNDS }, CROWN_COVER);
    }
    if (p.pt) {
      const ptL = face === 0 ? p.pt : (p.pt === 'C' ? 'A' : p.pt);
      layers.push({ name: 'Power/Toughness', src: face === 0 ? `/img/frames/m15/regular/m15PT${ptL}.png` : `/img/frames/m15/transform/regular/pt${ptL}.png`, bounds: PT_BOUNDS });
    }
    const pin = L === 'L' && p.pinline && p.pinline.length === 2 ? p.pinline[0] : null;
    if (pin) layers.push({ name: 'Pinline', src: img(pin), masks: [{ src: `/img/frames/m15/transform/regular/maskPinline${face === 0 ? 'Front' : 'Back'}.png`, name: 'Pinline' }] });
    layers.push({ name: 'Frame', src: img(L) });
    await this.setFrames(layers);

    this.importFace(fr, face);
    await sleep(300);
    if (face === 0) this.setTexts({ reminder: other.power !== undefined ? `${other.power}/${other.toughness}` : '' });
  }

  /** Tokens and emblems: Card Conjurer has no auto frame for them, the layers are set here. */
  private async buildToken(en: ScryCard, fr: ScryCard, face: number) {
    const me = faceOf(en, face), my = faceOf(fr, face);
    const pack = tokenPack(en, face, my.printed_text ?? me.oracle_text);
    await this.usePack(pack, () => !!this.w.card.text?.title);
    const { cols, p } = this.props(me);
    const type = String(me.type_line || '');
    const L = !cols.length && !/\b(Artifact|Land)\b/.test(type) ? 'C' : packLetter(p.frame);
    if (pack === 'Emblem') {
      await this.setFrames([{ name: 'Emblem Frame', src: '/img/frames/token/emblem/frame.png' }]);
    } else {
      const [dir, end] = pack === 'TokenTall-1' ? ['tall', 'Tall'] : pack === 'TokenRegular-1' ? ['regular', 'Regular']
        : pack === 'TokenTextlessBorderless' ? ['textless-borderless', 'Textless'] : ['textless', 'Textless'];
      const layers: any[] = [];
      if (me.power !== undefined) layers.push({ name: 'Power/Toughness', src: `/img/frames/m15/regular/m15PT${L === 'L' ? 'C' : L}.png`, bounds: PT_BOUNDS });
      layers.push({ name: 'Frame', src: L === 'C' ? `/img/frames/token/${dir}/frameC.png` : `/img/frames/token/${dir}/tokenFrame${L}${end}.png` });
      await this.setFrames(layers);
    }
    // the white frame is the only one with a light title bar
    this.w.card.text.title.color = L === 'W' && pack !== 'Emblem' ? 'black' : 'white';
    this.importFace(fr, face);
    await sleep(300);
  }

  /** Full rebuild: French text of `fr`, art of the English print `en`, frame of `en`.
   *  face: 0 front, 1 back (double-faced cards). */
  async rebuild(en: ScryCard, fr: ScryCard, opts: { collectorInfo?: boolean; face?: number; edits?: Edits } = {}): Promise<string[]> {
    const w = this.w;
    const notes: string[] = [];
    await this.ready();
    const layout = layoutOf(en);
    const face = isDoubleFaced(en) ? (opts.face || 0) : 0;
    const frame = frameFor(en);
    if (frame.warning) notes.push(frame.warning);
    if ([fr, ...(fr.card_faces || [])].some((f: ScryCard) => f && !f.printed_type_line && f.type_line) && !(fr.printed_type_line || fr.card_faces?.every((f: ScryCard) => f.printed_type_line))) {
      notes.push('Ligne de type absente chez Scryfall en français : types traduits, sous-types en anglais (à corriger dans « Corriger le texte »)');
    }
    if (layout === 'frontOnly') notes.push(`Mise en page ${en.layout} non gérée : seule la première moitié est reconstruite`);

    // 1-2. frame, text boxes and French text
    this.q('#import-language').value = 'fr';
    const kind = specialKind(en, face);
    if (kind === 'planeswalker') await this.buildPlaneswalker(fr, en);
    else if (kind === 'saga') await this.buildSaga(fr, en);
    else if (kind === 'split' || kind === 'fuse') await this.buildSplit(fr, en, kind === 'fuse');
    else if (layout === 'token') await this.buildToken(en, fr, face);
    else if (layout === 'adventure') await this.buildAdventure(en, fr);
    else if ((layout === 'modal' || layout === 'transform') && en.border_color === 'borderless') await this.buildDfcBorderless(en, fr, face, layout);
    else if (layout === 'modal') await this.buildModal(en, fr, face);
    else if (layout === 'transform') await this.buildTransform(en, fr, face);
    else await this.buildNormal(en, fr, frame);
    // line spacing: back to the frame's own (a previous card may have changed it)
    for (const t of Object.values<any>(w.card.text)) {
      if (t.__baseSpacing === undefined) t.__baseSpacing = t.lineSpacing || 0;
      t.lineSpacing = t.__baseSpacing;
    }
    await sleep(500);

    // 3. English art, served by our server (same origin: the canvas stays exportable)
    this.fullCardArt = false;
    this.lastArt = null;
    const art = artCropOf(en, face);
    // whole English card as art: borderless, split (two arts), planeswalkers (the art goes behind the whole
    // frame, Scryfall's art crop only has the visible window), battles (stored upright by Scryfall)
    const kindArt = specialKind(en, face);
    const wholeCard = (layout !== 'adventure' && layout !== 'frontOnly' && frame.pack === 'Borderless')
      || layout === 'split' || kindArt === 'planeswalker' || kindArt === 'battle'
      // tokens of the current frame: the art goes behind the whole card (older ones: normal art window)
      || (layout === 'token' && en.layout !== 'emblem' && (en.frame === '2015' || en.border_color === 'borderless'));
    const full = wholeCard ? pngOf(en, face) : undefined;
    // borderless: blurred only under our boxes, unless the print has a frame of another shape (its own boxes
    // would show around ours)
    const underFrame = this.sharpSides && frame.pack === 'Borderless' && !otherShape(en);
    if (full && await this.borderlessArt(full, layout !== 'split', kindArt === 'battle', underFrame)) {
      notes.push(layout === 'split' ? 'Illustrations prises sur la carte anglaise entière'
        : `Illustration prise sur la carte anglaise entière ${underFrame ? '(floutée seulement sous les cases)' : '(zones de texte floutées sous les cases)'}`);
    } else if (art) {
      const src = await this.artSource(art);
      await new Promise<void>((resolve) => {
        const a = w.art as HTMLImageElement;
        const t = setTimeout(resolve, 20000);
        a.onload = () => { clearTimeout(t); try { w.autoFitArt(); } catch (_) {} a.onload = w.artEdited; resolve(); };
        a.onerror = () => { clearTimeout(t); notes.push('Illustration introuvable'); resolve(); };
        a.src = src;
      });
    } else {
      notes.push('Pas d’illustration recadrée chez Scryfall pour cette impression');
    }
    const artNote = this.artNote();
    if (artNote) notes.push(artNote);
    try { w.artistEdited(faceOf(en, face).artist || en.artist || ''); } catch (_) {}

    // 4. set symbol and collector info of the English print (the art's print)
    // token sets ("TMH3") have the symbol of their main set
    this.q('#set-symbol-code').value = layout === 'token' && /^t[a-z0-9]{3,4}$/.test(String(en.set)) ? String(en.set).slice(1) : en.set;
    this.q('#set-symbol-rarity').value = ({ bonus: 'm', special: 's' } as Record<string, string>)[en.rarity] || (en.rarity || 'common')[0];
    this.q('#set-symbol-source').value = 'cardconjurer';
    w.fetchSetSymbol();
    await this.waitImage(w.setSymbol);
    if (!w.setSymbol.naturalWidth) { w.setSymbol.onerror = null; w.setSymbol.src = w.blank.src; notes.push('Symbole d’extension introuvable'); }
    this.setCollectorInfo(en, fr, opts.collectorInfo !== false);

    // square corners: the image goes to SCM, which handles the cut (no need for "extend corners")
    this.squareCorners();

    // 5. overlaps (P/T box, set symbol, back-face bar), then a clean render
    await sleep(600);
    const fixes = this.fixOverlaps();
    this.syncPtFrame();
    if (fixes.length) notes.push(...fixes);
    await sleep(900);
    await this.redraw(true);

    // 6. text too small to print well: drop reminder text (in parentheses, italic) from that box
    this.reminders = {};
    for (const z of this.textSizes()) {
      const box = w.card.text[z.key];
      if (z.pt >= MIN_TEXT_PT || !new RegExp(REMINDER.source).test(box.text)) continue;
      this.reminders[z.key] = box.text;
      box.text = box.text.replace(REMINDER, '');
    }
    if (Object.keys(this.reminders).length) {
      await this.redraw(true);
      notes.push('Texte de rappel retiré pour garder une taille lisible');
    }
    if (await this.autoTighten()) notes.push('Interligne resserré pour un texte plus grand');
    // 7. what the user had changed on this card
    this.baseline = this.capture();
    if (opts.edits) await this.applyEdits(opts.edits);
    return notes;
  }

  // ---------------------------------------------------------------- manual changes, kept from one visit to the next

  /** Card as the automatic steps left it: what differs from it was changed by hand. */
  private baseline: Snapshot | null = null;

  private capture(): Snapshot {
    const w = this.w, text: Snapshot['text'] = {};
    for (const [k, t] of Object.entries<any>(w.card.text)) {
      if (!t || typeof t !== 'object') continue;
      text[k] = Object.fromEntries(TEXT_FIELDS.map(f => [f, t[f] === undefined ? null : t[f]]));
    }
    const num = (sel: string) => Number(this.q(sel)?.value || 0);
    // sizes are kept as widths on the card: the art's own size changes with the AI enlargement
    const place = (id: string, im: any): Place => ({ x: num(`#${id}-x`), y: num(`#${id}-y`), w: Math.round(num(`#${id}-zoom`) / 100 * (im?.width || 0) * 10) / 10 });
    return { text, art: place('art', w.art), symbol: place('setSymbol', w.setSymbol) };
  }

  /** Manual changes since the automatic rebuild; null when there are none. */
  edits(): Edits | null {
    if (!this.baseline) return null;
    const now = this.capture(), out: Edits = {};
    const same = (a: any, b: any) => (typeof a === 'number' && typeof b === 'number' ? Math.abs(a - b) < 1e-6 : (a ?? '') === (b ?? ''));
    for (const [k, t] of Object.entries(now.text)) {
      const base = this.baseline.text[k] || {};
      const diff = Object.fromEntries(Object.entries(t).filter(([f, v]) => !same(v, base[f])));
      if (Object.keys(diff).length) (out.text ||= {})[k] = diff;
    }
    const moved = (a: Place, b: Place) => Math.abs(a.x - b.x) > 0.5 || Math.abs(a.y - b.y) > 0.5 || Math.abs(a.w - b.w) > Math.max(1, b.w * 0.002);
    if (moved(now.art, this.baseline.art)) out.art = now.art;
    if (moved(now.symbol, this.baseline.symbol)) out.symbol = now.symbol;
    return Object.keys(out).length ? out : null;
  }

  async applyEdits(e: Edits) {
    const w = this.w;
    for (const [k, diff] of Object.entries(e.text || {})) {
      const t = w.card.text[k];
      if (!t) continue; // box of another frame
      for (const [f, v] of Object.entries(diff)) if (TEXT_FIELDS.includes(f)) { if (v === null) delete t[f]; else t[f] = v; }
    }
    const put = (id: string, im: any, p: Place) => {
      if (!im?.width || !p.w) return;
      this.q(`#${id}-x`).value = p.x;
      this.q(`#${id}-y`).value = p.y;
      this.q(`#${id}-zoom`).value = (p.w / im.width * 100).toFixed(3);
    };
    if (e.art) { put('art', w.art, e.art); w.artEdited(); }
    if (e.symbol) { put('setSymbol', w.setSymbol, e.symbol); w.setSymbolEdited(); }
    await this.redraw(true);
  }

  /** Text of boxes before their reminder text was removed (to put it back). */
  reminders: Record<string, string> = {};

  async restoreReminders() {
    const t = this.w.card.text;
    for (const [k, v] of Object.entries(this.reminders)) if (t[k]) t[k].text = v;
    this.reminders = {};
    await this.redraw(true);
    await this.autoTighten();
  }

  /** Text under 7 pt: slightly tighter lines (up to -0.1), kept only if the text gets bigger. */
  async autoTighten(): Promise<boolean> {
    const w = this.w;
    let changed = false;
    for (const z of this.textSizes()) {
      // rules boxes only: tighter lines in saga chapters / planeswalker abilities look cramped
      if (z.pt >= COMFORT_PT || !z.key.startsWith('rules')) continue;
      const box = w.card.text[z.key];
      const start = this.lineSpacing(z.key);
      let best = { sp: start, pt: z.pt };
      for (const sp of [-0.05, -0.1]) {
        if (sp >= start) continue;
        box.lineSpacing = sp;
        await this.redraw(true);
        if (this.fitPt(z.key) > best.pt + 0.05) best = { sp, pt: this.fitPt(z.key) };
      }
      box.lineSpacing = best.sp;
      await this.redraw(true);
      if (best.sp < start) changed = true;
    }
    return changed;
  }

  /** Free mode (tests): a full box may grow downwards when its text is made bigger. */
  freeMode = false;

  /** Size the rules boxes are printed at, in points (Card Conjurer shrinks text to fit). */
  textSizes(): { key: string; label: string; pt: number }[] {
    const t = this.w?.card?.text || {};
    return Object.keys(SIZE_LABELS)
      .filter(k => t[k] && String(t[k].text || '').trim() && t[k].__fitPx)
      .map(k => ({ key: k, label: this.w.card.version === 'adventure' && k === 'rules' ? 'Texte aventure' : this.w.card.version === 'adventure' && k === 'rules2' ? 'Texte (page droite)' : k === 'rules2' ? 'Texte (bas)' : k === 'rules' && this.hasText('rules2') ? 'Texte (haut)' : SIZE_LABELS[k], pt: t[k].__fitPx / PX_PER_PT }));
  }

  /** Replace only the art (another English print), keep everything else. */
  async setArt(en: ScryCard) {
    const w = this.w;
    const art = artCropOf(en);
    if (!art) return;
    await new Promise<void>((resolve) => {
      const a = w.art as HTMLImageElement;
      const t = setTimeout(resolve, 20000);
      a.onload = () => { clearTimeout(t); try { w.autoFitArt(); } catch (_) {} a.onload = w.artEdited; resolve(); };
      a.onerror = () => { clearTimeout(t); resolve(); };
      a.src = imgUrl(art);
    });
    try { w.artistEdited(frontFace(en).artist || en.artist || ''); } catch (_) {}
    await this.redraw();
  }

  squareCorners() {
    const box = this.q('#rounded-corners');
    if (box) box.checked = false;
    this.w.card.noCorners = true;
  }

  setCollectorInfo(en: ScryCard, fr: ScryCard, show: boolean) {
    const w = this.w;
    const box = this.q('#enableCollectorInfo');
    if (box) { box.checked = show; try { w.enableCollectorInfo(); } catch (_) {} }
    if (!show) return;
    const set = (sel: string, v: string) => { const el = this.q(sel); if (el) el.value = v; };
    set('#info-number', String(en.collector_number || ''));
    set('#info-rarity', (en.rarity || 'c')[0].toUpperCase());
    set('#info-set', String(en.set || '').toUpperCase());
    set('#info-language', 'FR');
    set('#info-year', String((en.released_at || '').slice(0, 4) || new Date().getFullYear()));
    set('#info-note', 'MuProxy');
    try { w.bottomInfoEdited(); } catch (_) {}
  }

  /** Keep the rules text above the P/T box (and the back-face bar of modal cards),
   *  and the type line clear of the set symbol. */
  fixOverlaps(): string[] {
    const w = this.w, card = w.card, out: string[] = [];
    const t = card.text.type;
    const ptBox = card.text.pt;
    if (ptBox) {
      if (ptBox.__origY === undefined) ptBox.__origY = ptBox.y;
      ptBox.y = ptBox.__origY + (ptBox.__userDy || 0);
    }
    const obstacles = ['pt', 'flipsideType', 'flipSideReminder', 'reminder']
      .map(k => card.text[k]).filter((o: any) => o && o.text && String(o.text).trim());
    for (const key of ['rules', 'rules2']) {
      const r = card.text[key];
      if (!r || r.rotation) continue;
      if (r.__origHeight === undefined) r.__origHeight = r.height;
      r.height = r.__origHeight;
      if (r.__origW === undefined) r.__origW = r.width;
      r.width = r.__origW;
      for (const o of obstacles) {
        const ox = o.x ?? 0, ow = o.width ?? 1;
        if (o === card.text.reminder && card.version === 'battle') {
          // printed battles: the text runs beside the back's P/T, it is not pushed up
          r.width = Math.min(r.width, ox + ow - 0.075 - r.x);
          continue;
        }
        const overlapX = r.x < ox + ow && ox < r.x + r.width;
        // the rules text runs into the P/T: lower the P/T first (up to ~1.5 mm, still inside its box)
        if (o === ptBox && overlapX && !ptBox.__userDy && r.y + r.height > o.y - 0.004) {
          ptBox.y = ptBox.__origY + Math.min(0.006, r.y + r.height - (ptBox.__origY - 0.004));
        }
        const top = o.y - 0.004;
        if (overlapX && top > r.y + 0.05 && r.y + r.height > top) {
          r.height = top - r.y;
          if (o === card.text.pt) out.push('Texte raccourci au-dessus de la force/endurance');
        }
      }
    }
    // titles stop before their mana cost (long French names: Card Conjurer then shrinks them)
    for (const [tk, mk] of [['title', 'mana'], ['title2', 'mana2']]) {
      const ti = card.text[tk], ma = card.text[mk];
      if (!ti || ti.rotation || card.landscape) continue;
      if (ti.__origWidth === undefined) ti.__origWidth = ti.width;
      ti.width = ti.__origWidth;
      const n = (String(ma?.text || '').match(/\{[^}]+\}/g) || []).length;
      if (!ma || !n) continue;
      const symW = (ma.height || 0.034) * (2814 / 2010) * 1.12;
      const manaLeft = (ma.x || 0) + (ma.width || 0) - n * symW;
      ti.width = Math.min(ti.__origWidth, manaLeft - 0.012 - ti.x);
    }
    if (t && card.setSymbolBounds && w.setSymbol?.naturalWidth > 1) {
      if (t.__origWidth === undefined) t.__origWidth = t.width;
      const b = card.setSymbolBounds;
      const symLeft = b.horizontal === 'right' ? b.x - b.width : b.horizontal === 'center' ? b.x - b.width / 2 : b.x;
      const right = symLeft - 0.008;
      t.width = Math.min(t.__origWidth, right - t.x);
    }
    // drawText only: textEdited() would also re-run the auto frame, which resets the text boxes
    try { w.drawText(); } catch (_) {}
    return [...new Set(out)];
  }

  // ---------------------------------------------------------------- quick tools

  /** Font size offset (Card Conjurer px) for title / type / rules / pt. */
  /** Printed size of a text box, in points (0 when unknown). */
  fitPt(key: string): number {
    const t = this.w?.card?.text?.[key];
    return t?.__fitPx ? t.__fitPx / PX_PER_PT : 0;
  }

  /** One click = half a point. Card Conjurer shrinks text that no longer fits its box, so when the box
   *  is full a bigger size changes nothing: the change is undone and 'full' returned. */
  async adjustFont(key: string, dir: number): Promise<'ok' | 'spacing' | 'grown' | 'full'> {
    const t = this.w.card.text[key];
    if (!t) return 'ok';
    const before = this.fitPt(key), old = { fontSize: t.fontSize, lineSpacing: t.lineSpacing, height: t.height, orig: t.__origHeight };
    t.fontSize = (parseInt(t.fontSize || '0', 10) || 0) + Math.sign(dir) * FONT_STEP_PX;
    await this.redraw(true);
    const grew = () => this.fitPt(key) > before + 0.05;
    if (dir <= 0 || grew()) return 'ok';
    if (!t.oneLine) {
      // full box: make room with tighter lines (down to -0.15: tighter, lines touch)...
      while (this.lineSpacing(key) > -0.15 + 1e-9) {
        t.lineSpacing = Math.round((this.lineSpacing(key) - 0.05) * 100) / 100;
        await this.redraw(true);
        if (grew()) return 'spacing';
      }
      t.lineSpacing = old.lineSpacing;
      // ...then, in free mode only, a taller box (it may run over the frame: to be checked by eye)
      if (this.freeMode) {
        for (let i = 0; i < 6; i++) {
          t.height += 0.005; t.__origHeight = t.height;
          await this.redraw(true);
          if (grew()) return 'grown';
        }
      }
    }
    Object.assign(t, { fontSize: old.fontSize, lineSpacing: old.lineSpacing, height: old.height, __origHeight: old.orig });
    await this.redraw(true);
    return 'full';
  }

  /** Line spacing of a box (Card Conjurer: extra space as a fraction of the text size; negative = tighter).
   *  Tighter lines leave room for a bigger text in a full box. */
  lineSpacing(key: string): number { return Number(this.w?.card?.text?.[key]?.lineSpacing || 0); }
  async adjustSpacing(key: string, dir: number) {
    const t = this.w.card.text[key];
    if (!t) return;
    t.lineSpacing = Math.max(-0.2, Math.min(0.5, Math.round((this.lineSpacing(key) + dir * 0.05) * 100) / 100));
    await this.redraw(true);
  }

  fontOffset(key: string): number {
    const t = this.w?.card?.text?.[key];
    return t ? (parseInt(t.fontSize || '0', 10) || 0) : 0;
  }

  /** Move / scale the set symbol (px of the card canvas, zoom in %). */
  /** Move the P/T (text and box) by hand (kept through "Recaler"). */
  async nudgePt(dy: number) {
    const t = this.w.card.text.pt;
    if (!t) return;
    if (t.__origY === undefined) t.__origY = t.y;
    t.__userDy = Math.round(((t.y - t.__origY) + dy) * 1000) / 1000 || 0.0000001;
    t.y = t.__origY + t.__userDy;
    await this.redraw(true);
  }

  async nudgeSetSymbol(dx: number, dy: number, dzoom = 0) {
    const x = this.q('#setSymbol-x'), y = this.q('#setSymbol-y'), z = this.q('#setSymbol-zoom');
    x.value = Number(x.value) + dx;
    y.value = Number(y.value) + dy;
    if (dzoom) z.value = Math.max(1, Number(z.value) + dzoom);
    this.w.setSymbolEdited();
    await sleep(150);
  }

  /** Move / zoom the art inside its box. */
  async nudgeArt(dx: number, dy: number, dzoomPct = 0) {
    const x = this.q('#art-x'), y = this.q('#art-y'), z = this.q('#art-zoom');
    if (dzoomPct) {
      const w = this.w, oldZ = Number(z.value) / 100, newZ = oldZ * (1 + dzoomPct / 100);
      // zoom around the art's centre
      const cx = Number(x.value) + w.art.width * oldZ / 2, cy = Number(y.value) + w.art.height * oldZ / 2;
      z.value = (newZ * 100).toFixed(2);
      x.value = Math.round(cx - w.art.width * newZ / 2);
      y.value = Math.round(cy - w.art.height * newZ / 2);
    }
    x.value = Number(x.value) + dx;
    y.value = Number(y.value) + dy;
    this.w.artEdited();
    await sleep(150);
  }

  async refitArt() { if (this.fullCardArt) this.placeFullCardArt(); else this.w.autoFitArt(); await sleep(150); }

  /** Rendered card as PNG data URL (2010 x 2814 for M15 frames). */
  async snapshot(): Promise<string> {
    await sleep(100);
    const c = this.w.cardCanvas as HTMLCanvasElement;
    if (!this.w.card.landscape) return c.toDataURL('image/png');
    // battles are drawn in landscape: turned a quarter anticlockwise, like Card Conjurer's preview,
    // so the image has the portrait size of every other card (turn the card clockwise to read it)
    const o = document.createElement('canvas');
    o.width = c.height; o.height = c.width;
    const g = o.getContext('2d')!;
    g.translate(0, o.height);
    g.rotate(-Math.PI / 2);
    g.drawImage(c, 0, 0);
    return o.toDataURL('image/png');
  }

  hasText(key: string): boolean { return !!this.w?.card?.text?.[key]; }
  /** Keys among `wanted` that the current frame has. */
  textKeys(wanted: string[]): string[] { return wanted.filter(k => this.hasText(k)); }

  textOf(key: string): string { return this.w?.card?.text?.[key]?.text || ''; }
  async setText(key: string, value: string) {
    const t = this.w.card.text[key];
    if (!t) return;
    t.text = value;
    this.w.drawText();
    await sleep(500);
    await this.redraw();
  }
}
