// Drives the embedded Card Conjurer (same origin iframe /cc.html): French text, English art,
// the frame matching the chosen print, and the fixes Antoine used to make by hand.

export type ScryCard = any;

export const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

const imgUrl = (url: string) => `/api/img?url=${encodeURIComponent(url)}`;

export const frontFace = (c: ScryCard) => (c?.card_faces && !c.image_uris ? c.card_faces[0] : c);
export const artCropOf = (c: ScryCard): string | undefined => c?.image_uris?.art_crop || c?.card_faces?.[0]?.image_uris?.art_crop;
export const smallOf = (c: ScryCard): string | undefined => c?.image_uris?.small || c?.card_faces?.[0]?.image_uris?.small;
export const normalOf = (c: ScryCard): string | undefined => c?.image_uris?.normal || c?.card_faces?.[0]?.image_uris?.normal;

// ---------------------------------------------------------------- frame for a print

export interface FrameChoice { pack: string; label: string; warning?: string }

/** Card Conjurer auto-frame pack matching a Scryfall print. */
export function frameFor(c: ScryCard): FrameChoice {
  const effects: string[] = c.frame_effects || [];
  if (c.border_color === 'borderless') return { pack: 'Borderless', label: 'Borderless' };
  if (effects.includes('extendedart')) return { pack: 'M15BoxTopper', label: 'Extended Art' };
  if (c.frame === '1993' || c.frame === '1997') return { pack: 'Seventh', label: 'Ancien cadre (7e)' };
  if (c.frame === '2003') return { pack: '8th', label: 'Cadre moderne (8e)' };
  if (effects.includes('etched')) return { pack: 'Etched', label: 'Etched' };
  if (c.full_art && !(c.type_line || '').includes('Basic')) return { pack: 'FullArtNew', label: 'Full art' };
  const special = effects.find(e => ['showcase', 'inverted', 'shatteredglass', 'textless'].includes(e))
    || (c.promo_types || []).find((p: string) => ['boosterfun', 'poster'].includes(p));
  return {
    pack: 'M15Regular-1', label: 'Standard',
    warning: special ? `Cadre spécial (${special}) non reproductible : cadre standard utilisé` : undefined,
  };
}

// ---------------------------------------------------------------- Card Conjurer handle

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
  async redraw(withText = false) {
    const w = this.w;
    if (withText) {
      try { await w.drawText(); } catch (_) {}
    }
    try { w.cardContext.setTransform(1, 0, 0, 1, 0, 0); } catch (_) {}
    w.drawCard();
    await sleep(150);
  }

  /** Full rebuild: French text of `fr`, art of the English print `en`, frame of `en`. */
  async rebuild(en: ScryCard, fr: ScryCard, opts: { collectorInfo?: boolean } = {}): Promise<string[]> {
    const w = this.w;
    const notes: string[] = [];
    await this.ready();

    // 1. frame pack for the English print (loads the frame version: text boxes, art box...)
    const frame = frameFor(en);
    if (frame.warning) notes.push(frame.warning);
    this.q('#autoFrame').value = frame.pack;
    w.setAutoFrame();
    await sleep(1500);

    // 2. French text, without letting Card Conjurer fetch the (low quality) French art
    const realArtFromScryfall = w.artFromScryfall;
    w.artFromScryfall = () => {};
    try {
      this.q('#import-language').value = 'fr';
      const list: any[] = [];
      w.processScryfallCard(JSON.parse(JSON.stringify(fr)), list);
      w.importCard(list);
    } finally {
      w.artFromScryfall = realArtFromScryfall;
    }
    await sleep(1200);
    // a frame update can be queued by the import (autoframe on type/colour): let it settle
    await sleep(800);

    // 3. English art, served by our server (same origin: the canvas stays exportable)
    const art = artCropOf(en);
    if (art) {
      await new Promise<void>((resolve) => {
        const a = w.art as HTMLImageElement;
        const t = setTimeout(resolve, 20000);
        a.onload = () => { clearTimeout(t); try { w.autoFitArt(); } catch (_) {} a.onload = w.artEdited; resolve(); };
        a.onerror = () => { clearTimeout(t); notes.push('Illustration introuvable'); resolve(); };
        a.src = imgUrl(art);
      });
    } else {
      notes.push('Pas d’illustration recadrée chez Scryfall pour cette impression');
    }
    try { w.artistEdited(frontFace(en).artist || en.artist || ''); } catch (_) {}

    // 4. set symbol and collector info of the English print (the art's print)
    this.q('#set-symbol-code').value = en.set;
    this.q('#set-symbol-rarity').value = (en.rarity || 'common')[0];
    this.q('#set-symbol-source').value = 'cardconjurer';
    w.fetchSetSymbol();
    await this.waitImage(w.setSymbol);
    if (!w.setSymbol.naturalWidth) { w.setSymbol.onerror = null; w.setSymbol.src = w.blank.src; notes.push('Symbole d’extension introuvable'); }
    this.setCollectorInfo(en, fr, opts.collectorInfo !== false);

    // 5. overlaps (P/T box, set symbol), then a clean render
    await sleep(600);
    const fixes = this.fixOverlaps();
    if (fixes.length) notes.push(...fixes);
    await sleep(900);
    await this.redraw(true);
    return notes;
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
    try { w.bottomInfoEdited(); } catch (_) {}
  }

  /** Keep the rules text above the P/T box and the type line clear of the set symbol. */
  fixOverlaps(): string[] {
    const w = this.w, card = w.card, out: string[] = [];
    const r = card.text.rules, pt = card.text.pt, t = card.text.type;
    if (r && pt && pt.text && String(pt.text).trim()) {
      if (r.__origHeight === undefined) r.__origHeight = r.height;
      const ptTop = pt.y - 0.004;
      if (r.y + r.__origHeight > ptTop) {
        r.height = ptTop - r.y;
        out.push('Texte raccourci au-dessus de la force/endurance');
      }
    }
    if (t && card.setSymbolBounds && w.setSymbol?.naturalWidth > 1) {
      if (t.__origWidth === undefined) t.__origWidth = t.width;
      const b = card.setSymbolBounds;
      const symLeft = b.horizontal === 'right' ? b.x - b.width : b.horizontal === 'center' ? b.x - b.width / 2 : b.x;
      const right = symLeft - 0.008;
      if (t.x + t.__origWidth > right) {
        t.width = right - t.x;
      }
    }
    // drawText only: textEdited() would also re-run the auto frame, which resets the text boxes
    try { w.drawText(); } catch (_) {}
    return out;
  }

  // ---------------------------------------------------------------- quick tools

  /** Font size offset (Card Conjurer px) for title / type / rules / pt. */
  async adjustFont(key: 'title' | 'type' | 'rules' | 'pt', delta: number) {
    const w = this.w, t = w.card.text[key];
    if (!t) return;
    t.fontSize = (parseInt(t.fontSize || '0', 10) || 0) + delta;
    w.drawText();
    await sleep(400);
    await this.redraw();
  }

  fontOffset(key: string): number {
    const t = this.w?.card?.text?.[key];
    return t ? (parseInt(t.fontSize || '0', 10) || 0) : 0;
  }

  /** Move / scale the set symbol (px of the card canvas, zoom in %). */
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

  async refitArt() { this.w.autoFitArt(); await sleep(150); }

  /** Rendered card as PNG data URL (2010 x 2814 for M15 frames). */
  async snapshot(): Promise<string> {
    await sleep(100);
    return this.w.cardCanvas.toDataURL('image/png');
  }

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
