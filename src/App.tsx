import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Wand2, Save, ListPlus, Loader2, CheckCircle, AlertTriangle, ChevronRight, ChevronDown, Minus, Plus,
  ArrowLeft, ArrowRight, ArrowUp, ArrowDown, ZoomIn, ZoomOut, Maximize, Layers, FolderOpen, Search,
  Image as ImageIcon, Type, RefreshCw, Trash2, SlidersHorizontal, Play, Square, Languages, Copy, X,
} from 'lucide-react';
import { Conjurer, MIN_TEXT_PT, frenchTypes, frameFor, smallOf, normalOf, frontFace, faceOf, isDoubleFaced, pngOf, hasRealFrenchScan, wordingOnly, type ScryCard, type Edits } from './conjurer';
import { resolveCard, englishPrints, frenchFor, defaultPrint, parseDecklist, rebuildFrenchTypeLine, type DeckLine } from './scryfall';
import { isToken, readTranslations, translationRequest, type Translations } from './translate';
import { loadStore, saveStore, reviewReasons } from './session';

const cn = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

type Status = 'pending' | 'loading' | 'ready' | 'review' | 'saved' | 'error';
export interface Item {
  id: number;
  line: DeckLine;
  status: Status;
  error?: string;
  prints?: ScryCard[];
  en?: ScryCard;
  fr?: ScryCard | null;
  frSameSet?: boolean;
  notes?: string[];
  savedPath?: string;
  /** double-faced cards: face shown (0 front, 1 back) and the file name used for the front */
  face?: number;
  frontName?: string;
  /** manual changes, by "print id:face" */
  edits?: Record<string, Edits>;
  /** name given in the Library, by "print id:face": saving again replaces that file */
  savedNames?: Record<string, string>;
  /** what to look at before saving (list processing) */
  review?: string[];
}
const faceKey = (en: ScryCard, face: number) => `${en.id}:${face}`;
/** Card name shown in the list. */
const itemName = (i: Item) => (i.fr && (frontFace(i.fr).printed_name || i.fr.printed_name)) || i.line.name || `${String(i.line.set || '').toUpperCase()} ${i.line.num || ''}`;

const TEXT_LABELS: Record<string, string> = {
  title: 'Titre', type: 'Type', rules: 'Texte', pt: 'F/E',
  title2: 'Titre aventure', type2: 'Type aventure', rules2: 'Texte (page droite)',
  ability0: 'Capacité 1', ability1: 'Capacité 2', ability2: 'Capacité 3', ability3: 'Capacité 4', defense: 'Défense', loyalty: 'Loyauté',
  flipsideType: 'Barre verso : type', flipSideReminder: 'Barre verso : texte', reminder: 'F/E du verso',
};

let nextId = 1;

export default function App() {
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const cj = useMemo(() => ({ current: null as Conjurer | null }), []);
  const [ccReady, setCcReady] = useState(false);
  const [items, setItemsState] = useState<Item[]>([]);
  // same list, always up to date inside long operations (list processing)
  const itemsRef = useRef<Item[]>([]);
  const setItems = (f: (l: Item[]) => Item[]) => { itemsRef.current = f(itemsRef.current); setItemsState(itemsRef.current); };
  const find = (id: number) => itemsRef.current.find(i => i.id === id);
  const [restored, setRestored] = useState(false);
  const translations = useRef<Translations>({});
  const [translating, setTranslating] = useState<number[] | null>(null);
  const [batch, setBatch] = useState<{ done: number; total: number } | null>(null);
  const stopBatch = useRef(false);
  const [currentId, setCurrentId] = useState<number | null>(null);
  const [listText, setListText] = useState('');
  const [busy, setBusy] = useState<string>('');
  const [preview, setPreview] = useState<string>('');
  const [editorOpen, setEditorOpen] = useState(false);
  const [library, setLibrary] = useState<{ candidates: { label: string; path: string; exists: boolean }[]; chosen: string }>({ candidates: [], chosen: '' });
  const [collector, setCollector] = useState(true);
  const [freeMode, setFreeMode] = useState(false);
  const [sharpSides, setSharpSides] = useState(() => localStorage.getItem('cfr.sharpSides') !== '0');
  const [hdArt, setHdArt] = useState(() => localStorage.getItem('cfr.hdArt') !== '0');
  const [upscayl, setUpscayl] = useState<{ available: boolean } | null>(null);
  useEffect(() => { fetch('/api/upscayl').then(r => r.json()).then(setUpscayl).catch(() => setUpscayl({ available: false })); }, []);
  useEffect(() => { localStorage.setItem('cfr.sharpSides', sharpSides ? '1' : '0'); if (cj.current) cj.current.sharpSides = sharpSides; }, [sharpSides, upscayl]);
  useEffect(() => { localStorage.setItem('cfr.hdArt', hdArt ? '1' : '0'); if (cj.current) cj.current.hdArt = hdArt && !!upscayl?.available; }, [hdArt, upscayl]);
  useEffect(() => { if (cj.current) cj.current.freeMode = freeMode; }, [freeMode]);
  const [toast, setToast] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [, force] = useState(0);

  const current = items.find(i => i.id === currentId) || null;
  const patch = (id: number, p: Partial<Item>) => setItems(list => list.map(i => (i.id === id ? { ...i, ...p } : i)));

  // ---------------------------------------------------------------- setup
  useEffect(() => {
    fetch('/api/library').then(r => r.json()).then(setLibrary).catch(() => {});
  }, []);

  useEffect(() => {
    const iframe = iframeRef.current;
    if (!iframe) return;
    const c = new Conjurer(iframe);
    cj.current = c;
    c.ready(120000).then(() => setCcReady(true)).catch(e => setToast({ kind: 'err', text: e.message }));
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 5000);
    return () => clearTimeout(t);
  }, [toast]);

  // the list, its manual changes and the translations are kept from one session to the next
  useEffect(() => {
    (async () => {
      const [session, mine] = await Promise.all([loadStore('session'), loadStore('translations')]);
      translations.current = mine && typeof mine === 'object' ? mine : {};
      const list: Item[] = Array.isArray(session?.items) ? session.items : [];
      if (list.length && !itemsRef.current.length) {
        nextId = Math.max(nextId, ...list.map(i => i.id + 1));
        setItems(() => list.map(i => ({ ...i, status: i.status === 'loading' ? 'pending' : i.status })));
        if (list.some(i => i.id === session.currentId)) setCurrentId(session.currentId);
      }
      setRestored(true);
    })();
  }, []);
  useEffect(() => {
    if (!restored) return;
    const t = setTimeout(() => {
      // the English prints are fetched again when the card is opened
      saveStore('session', { items: items.map(({ prints, ...i }) => i), currentId })
        .catch(() => setToast({ kind: 'err', text: 'La liste n’a pas pu être enregistrée sur le disque' }));
    }, 700);
    return () => clearTimeout(t);
  }, [items, currentId, restored]);

  // live preview while the full editor is open
  useEffect(() => {
    if (!editorOpen || !ccReady) return;
    const t = setInterval(async () => {
      try { setPreview(await cj.current!.snapshot()); } catch (_) {}
    }, 1500);
    return () => clearInterval(t);
  }, [editorOpen, ccReady]);

  const snap = async () => { try { setPreview(await cj.current!.snapshot()); force(n => n + 1); } catch (_) {} };

  // ---------------------------------------------------------------- list
  const addList = () => {
    const lines = parseDecklist(listText);
    if (!lines.length) return;
    const fresh = lines.map(line => ({ id: nextId++, line, status: 'pending' as Status }));
    setItems(list => [...list, ...fresh]);
    setListText('');
    if (currentId === null) openItem(fresh[0]);
  };

  // ---------------------------------------------------------------- rebuild
  /** Card and face Card Conjurer holds now ("item id|print id:face"). */
  const loaded = useRef('');
  const keepEdits = () => {
    const [id, key] = loaded.current.split('|');
    const item = key && find(Number(id));
    if (!item || !cj.current) return;
    const e = cj.current.edits(), all = { ...(item.edits || {}) };
    if (JSON.stringify(e) === JSON.stringify(all[key] || null)) return;
    if (e) all[key] = e; else delete all[key];
    patch(item.id, { edits: all });
  };

  /** fresh: ask Scryfall again (else the French text already found for that print is reused). */
  const rebuild = async (item: Item, en: ScryCard, prints?: ScryCard[], face = 0, fresh = false) => {
    const c = cj.current!;
    loaded.current = '';
    let fr = item.fr, sameSet = !!item.frSameSet;
    if (fresh || !fr || item.en?.id !== en.id) {
      setBusy('Texte français…');
      ({ fr, sameSet } = await frenchFor(en, translations.current[en.oracle_id]));
      // no French type line at Scryfall: rebuilt (card types translated, subtypes from other French cards)
      for (const f of (fr.card_faces?.length ? fr.card_faces : [fr])) {
        if (f.printed_type_line || !f.type_line) continue;
        const r = await rebuildFrenchTypeLine(f.type_line, frenchTypes);
        f.printed_type_line = r.line;
        if (fr.__typeNote !== 'partial') fr.__typeNote = r.complete ? 'full' : 'partial';
      }
    }
    setBusy('Reconstruction…');
    const notes = await c.rebuild(en, fr, { collectorInfo: collector, face, edits: item.edits?.[faceKey(en, face)] });
    loaded.current = `${item.id}|${faceKey(en, face)}`;
    if (sameSet && frameFor(en).warning && hasRealFrenchScan(fr) && pngOf(fr, 0)) notes.push('« Image FR officielle » garde le cadre d’origine de cette version');
    if (fr.__typeNote) {
      notes.push(fr.__typeNote === 'full' ? 'Ligne de type reconstituée (absente chez Scryfall en français) : à vérifier'
        : 'Ligne de type reconstituée, sous-types non trouvés laissés en anglais (à corriger dans « Corriger le texte »)');
    }
    if (fr.__englishText) notes.push('Texte français absent chez Scryfall : texte anglais affiché, à traduire');
    if (fr.__auto) notes.push('Textes courants traduits automatiquement : à vérifier');
    if (fr.__translated) notes.push('Ta traduction est utilisée pour cette carte');
    if (fr.__noFrench) notes.unshift('Carte jamais imprimée en français');
    else if (!sameSet) notes.unshift(`Texte français pris dans ${String(fr.set).toUpperCase()} (pas de version française de ${String(en.set).toUpperCase()})`);
    const all = prints || item.prints;
    if (isToken(en) && new Set((all || []).map(p => p.oracle_id)).size > 1 && !item.line.num && !item.en) notes.push('Plusieurs jetons portent ce nom : vérifie la version à droite');
    const keep = item.en?.id === en.id ? {} : { frontName: undefined };
    patch(item.id, { status: item.status === 'saved' && item.en?.id === en.id ? 'saved' : item.status === 'review' ? 'review' : 'ready', en, fr, frSameSet: sameSet, notes, face, ...keep, ...(prints ? { prints } : {}), error: undefined });
    await snap();
  };

  /** Find the card if needed, then rebuild it. Throws. */
  const load = async (item: Item, fresh = false) => {
    if (item.en) {
      await rebuild(item, item.en, item.prints, item.face || 0, fresh);
      if (!item.prints) englishPrints(item.en).then(prints => patch(item.id, { prints })).catch(() => {});
      return;
    }
    patch(item.id, { status: 'loading', error: undefined });
    await cj.current!.ready(120000);
    setBusy('Recherche de la carte…');
    const card = await resolveCard(item.line);
    if (!card) throw new Error(`Carte introuvable : ${itemName(item)}`);
    setBusy('Versions anglaises…');
    const prints = await englishPrints(card);
    const en = (item.line.num && prints.find(p => p.id === card.id)) || defaultPrint(prints, item.line.set, item.line.num) || card;
    await rebuild(item, en, prints);
  };

  const openItem = async (item: Item, fresh = false) => {
    keepEdits();
    setCurrentId(item.id);
    if (!ccReady && !cj.current) return;
    setBusy('Reconstruction…');
    try { await load(find(item.id) || item, fresh); } catch (e: any) { patch(item.id, { status: 'error', error: e.message || String(e) }); }
    setBusy('');
  };

  /** Start again from scratch: Scryfall asked again, manual changes of this face dropped. */
  const redo = async () => {
    if (!current || busy) return;
    keepEdits();
    const item = find(current.id)!, key = item.en && faceKey(item.en, item.face || 0);
    if (key && item.edits?.[key]) {
      if (!window.confirm('Tout refaire ? Tes retouches sur cette carte seront effacées.')) return;
      const { [key]: _, ...rest } = item.edits;
      loaded.current = '';
      patch(item.id, { edits: rest });
    }
    await openItem(find(item.id)!, true);
  };

  // open the current card once Card Conjurer is ready
  useEffect(() => {
    if (ccReady && restored && current && !loaded.current && !busy) openItem(current);
  }, [ccReady, restored]);

  const choosePrint = async (en: ScryCard) => {
    if (!current) return;
    keepEdits();
    const item = find(current.id)!;
    // wording fixed by hand follows the card to its new illustration
    const from = item.en && item.en.oracle_id === en.oracle_id ? wordingOnly(item.edits?.[faceKey(item.en, 0)]) : undefined;
    const edits = from && !item.edits?.[faceKey(en, 0)] ? { ...item.edits, [faceKey(en, 0)]: from } : item.edits;
    setBusy('Changement de version…');
    try { await rebuild({ ...item, edits, status: 'ready' }, en, undefined, 0); if (edits !== item.edits) keepEdits(); } catch (e: any) { setToast({ kind: 'err', text: e.message }); }
    setBusy('');
  };

  const showFace = async (face: number) => {
    if (!current?.en || busy || (current.face || 0) === face) return;
    keepEdits();
    setBusy(face ? 'Verso…' : 'Recto…');
    try { await rebuild(find(current.id)!, current.en, undefined, face); } catch (e: any) { setToast({ kind: 'err', text: e.message }); }
    setBusy('');
  };

  /** Write the face shown into the Library. A face saved before is replaced. Throws. */
  const store = async (id: number) => {
    keepEdits();
    const item = find(id)!, en = item.en!, fr = item.fr!, face = item.face || 0, dfc = isDoubleFaced(en);
    const dataUrl = await cj.current!.snapshot();
    const name = faceOf(fr, 0).printed_name || fr.printed_name || fr.name;
    const filename = `${name} (${String(en.set).toUpperCase()} ${en.collector_number}) FR`;
    const key = faceKey(en, face), before = item.savedNames?.[key];
    // back face: same file name as the front, in Library/double_sided (that is how SCM pairs them)
    const body = dfc && face === 1
      ? { dataUrl, filename: item.frontName || filename, folder: 'double_sided', overwrite: true }
      : { dataUrl, filename: before || filename, overwrite: !!before };
    const r = await fetch('/api/save', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const d = await r.json();
    if (!r.ok) throw new Error(d.error || 'Échec de l’enregistrement');
    const done = !dfc || (face === 1 && !!item.frontName);
    patch(id, {
      savedPath: d.path, savedNames: { ...item.savedNames, [key]: d.name },
      ...(dfc && face === 0 ? { frontName: d.name } : {}), ...(done ? { status: 'saved' as Status, review: undefined } : {}),
    });
    return { file: String(d.path).split(/[\\/]/).pop()!, done, replaced: !!before };
  };

  const save = async (andNext = true) => {
    if (!current?.fr || !current.en) return;
    const id = current.id, dfc = isDoubleFaced(current.en), face = current.face || 0;
    setBusy('Enregistrement…');
    try {
      const { file, done, replaced } = await store(id);
      if (dfc && face === 0) {
        setToast({ kind: 'ok', text: `Recto enregistré : ${file}. Vérifie le verso puis enregistre-le.` });
        setBusy('Verso…');
        await rebuild(find(id)!, current.en, undefined, 1);
        setBusy('');
        return;
      }
      if (!done) {
        setToast({ kind: 'err', text: `Verso enregistré (double_sided/${file}), mais le recto ne l’est pas encore.` });
        setBusy('');
        return;
      }
      setToast({ kind: 'ok', text: dfc ? `Verso enregistré dans double_sided : ${file}` : `${replaced ? 'Remplacée' : 'Enregistrée'} dans SCMUI : ${file}` });
      if (andNext) {
        const list = itemsRef.current, idx = list.findIndex(i => i.id === id);
        const next = list.slice(idx + 1).find(i => i.status !== 'saved');
        if (next) { setBusy(''); await openItem(next); return; }
      }
    } catch (e: any) {
      setToast({ kind: 'err', text: e.message });
    }
    setBusy('');
  };

  // ---------------------------------------------------------------- whole list
  /** Rebuild every card not saved yet (both faces) and mark the ones to look at. Nothing is saved here:
   *  only the Save button writes into the Library. */
  const runBatch = async () => {
    keepEdits();
    const todo = itemsRef.current.filter(i => i.status !== 'saved').map(i => i.id);
    if (!todo.length || busy || !ccReady) return;
    stopBatch.current = false;
    for (const [n, id] of todo.entries()) {
      if (stopBatch.current) break;
      if (!find(id)) continue; // removed meanwhile
      setBatch({ done: n, total: todo.length });
      setCurrentId(id);
      try {
        const start = find(id)!, face = start.face || 0;
        await load(start);
        const why = reviewReasons(find(id)?.notes || [], cj.current!.textSizes());
        const en = find(id)?.en;
        if (en && isDoubleFaced(en)) {
          await rebuild(find(id)!, en, undefined, 1 - face);
          why.push(...reviewReasons(find(id)?.notes || [], cj.current!.textSizes()).map(w => `${face ? 'recto' : 'verso'} : ${w}`));
          await rebuild(find(id)!, en, undefined, face); // back to the face to save first
        }
        if (find(id)) patch(id, { status: why.length ? 'review' : 'ready', review: why });
      } catch (e: any) {
        if (find(id)) patch(id, { status: 'error', error: e.message || String(e) });
      }
      setBusy('');
    }
    setBatch(null);
    const left = itemsRef.current.filter(i => i.status === 'review' || i.status === 'error').length;
    setToast({ kind: left ? 'err' : 'ok', text: `${stopBatch.current ? 'Arrêté' : 'Liste prête'} : ${left ? `${left} carte${left > 1 ? 's' : ''} à regarder de près (en orange)` : 'aucun avertissement'}. Rien n’est enregistré tant que tu ne cliques pas sur Enregistrer.` });
  };

  // ---------------------------------------------------------------- translations
  const toTranslate = items.filter(i => i.fr?.__englishText && i.en);
  const useTranslations = async (found: Translations) => {
    translations.current = { ...translations.current, ...found };
    await saveStore('translations', translations.current);
    loaded.current = '';
    // French text looked up again; wording typed by hand over the English text gives way to the translation
    setItems(l => l.map(i => (i.en && found[i.en.oracle_id] ? {
      ...i, fr: undefined, status: 'ready' as Status, review: undefined,
      edits: Object.fromEntries(Object.entries(i.edits || {}).map(([k, e]) => [k, { ...e, text: undefined }])),
    } : i)));
    setTranslating(null);
    const open = itemsRef.current.find(i => i.id === currentId && i.en && found[i.en.oracle_id]) || itemsRef.current.find(i => i.en && found[i.en.oracle_id]);
    if (open) await openItem(open);
  };

  /** Keep the official French image as is (original frame, e.g. showcase), front and back. */
  const saveOfficial = async () => {
    if (!current?.fr || !current.en) return;
    setBusy('Image FR officielle…');
    try {
      const name = faceOf(current.fr, 0).printed_name || current.fr.printed_name || current.fr.name;
      const filename = `${name} (${String(current.fr.set).toUpperCase()} ${current.fr.collector_number}) FR officielle`;
      const post = async (body: any) => {
        const r = await fetch('/api/save-remote', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
        const d = await r.json();
        if (!r.ok) throw new Error(d.error || 'Échec de l’enregistrement');
        return d;
      };
      const d = await post({ url: pngOf(current.fr, 0), filename });
      if (isDoubleFaced(current.en) && pngOf(current.fr, 1)) {
        await post({ url: pngOf(current.fr, 1), filename: d.name, folder: 'double_sided', overwrite: true });
      }
      patch(current.id, { status: 'saved', savedPath: d.path });
      setToast({ kind: 'ok', text: `Image FR officielle enregistrée : ${d.path.split(/[\\/]/).pop()}. Pense à la Zone upscale dans SCMUI.` });
      const list = itemsRef.current, idx = list.findIndex(i => i.id === current.id);
      const next = list.slice(idx + 1).find(i => i.status !== 'saved');
      if (next) { setBusy(''); await openItem(next); return; }
    } catch (e: any) {
      setToast({ kind: 'err', text: e.message });
    }
    setBusy('');
  };

  const tool = async (fn: () => Promise<any>) => {
    if (!cj.current || busy) return;
    await fn();
    keepEdits();
    await snap();
  };

  const chooseLibrary = async (p: string) => {
    const r = await fetch('/api/library', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ path: p }) });
    if (r.ok) setLibrary(l => ({ ...l, chosen: p }));
  };

  const step = !items.length ? 0 : !current?.en ? 1 : current.status === 'saved' ? 3 : 2;
  const frame = current?.en ? frameFor(current.en) : null;

  // ---------------------------------------------------------------- render
  return (
    <div className="min-h-screen bg-[#0a0a0e] text-white font-sans">
      {/* Header */}
      <header className="h-16 border-b border-white/5 px-6 flex items-center justify-between bg-[#0f0f13]/50 backdrop-blur-sm sticky top-0 z-20">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 bg-primary-600 rounded-xl shadow-lg shadow-primary-600/30 flex items-center justify-center">
            <Wand2 className="w-5 h-5 text-white" />
          </div>
          <span className="font-extrabold text-base tracking-tighter">Conjurer FR</span>
          <span className={cn('ml-2 flex items-center gap-1.5 text-[10px] px-2 py-1 rounded-lg border font-mono',
            ccReady ? 'bg-emerald-500/10 border-emerald-500/20 text-emerald-400' : 'bg-white/5 border-white/10 text-white/40')}>
            <span className={cn('w-1.5 h-1.5 rounded-full', ccReady ? 'bg-emerald-500' : 'bg-white/30 animate-pulse')} />
            {ccReady ? 'Card Conjurer prêt' : 'Chargement de Card Conjurer…'}
          </span>
        </div>
        <div className="flex items-center gap-2 text-xs">
          <FolderOpen size={14} className="text-white/40" />
          <span className="text-white/40">Library SCMUI</span>
          <select
            value={library.chosen}
            onChange={e => {
              if (e.target.value === '__custom') {
                const p = window.prompt('Dossier de la Library SCMUI (…\\src\\Library\\front) :', library.chosen);
                if (p) chooseLibrary(p);
              } else chooseLibrary(e.target.value);
            }}
            className="bg-[#121318] border border-white/10 rounded-lg px-2 py-1.5 text-white/80 max-w-[420px] font-mono text-[11px]"
          >
            {!library.chosen && <option value="">— aucune trouvée —</option>}
            {library.candidates.map(c => (
              <option key={c.path} value={c.path}>{c.label}{c.exists ? '' : ' (introuvable)'} — {c.path}</option>
            ))}
            <option value="__custom">Autre dossier…</option>
          </select>
        </div>
      </header>

      {/* Workflow */}
      <div className="border-b border-white/5 bg-[#0f0f13]/40 px-8 py-3 flex items-center justify-center gap-2">
        {['Liste', 'Version anglaise', 'Retouches', 'Dans SCMUI'].map((label, i) => (
          <React.Fragment key={label}>
            {i > 0 && (
              <div className="flex items-center w-16">
                <div className={cn('h-[2px] flex-1 rounded-full', step >= i ? 'bg-gradient-to-r from-primary-600 to-primary-400' : 'bg-white/10')} />
                <ChevronRight size={16} className={cn('-ml-1.5', step >= i ? 'text-primary-400' : 'text-white/20')} />
              </div>
            )}
            <span className={cn('px-4 py-2 rounded-xl border text-[11px] font-bold uppercase tracking-widest flex items-center gap-2',
              step === i ? 'bg-primary-600 border-primary-500 shadow-lg shadow-primary-600/30'
                : step > i ? 'bg-primary-600/10 border-primary-500/30 text-primary-300' : 'bg-white/5 border-white/10 text-white/50')}>
              <span className={cn('w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-extrabold',
                step === i ? 'bg-white text-primary-600' : 'bg-white/10')}>{i + 1}</span>
              {label}
            </span>
          </React.Fragment>
        ))}
      </div>

      <div className="grid grid-cols-[300px_1fr_340px] gap-5 p-5">
        {/* Queue */}
        <aside className="space-y-4">
          <section className="p-4 rounded-2xl bg-[#0f0f13] border border-white/5 space-y-3">
            <h3 className="text-xs font-bold uppercase tracking-widest text-white/50 flex items-center gap-2"><ListPlus size={14} /> Cartes à reconstruire</h3>
            <textarea
              value={listText}
              onChange={e => setListText(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) addList(); }}
              placeholder={'Une carte par ligne, nom anglais ou français :\n1 Hired Claw (BLB) 140\n4 Lightning Bolt\nGriffeur à gages\njeton Trésor'}
              className="w-full h-36 bg-black/40 border border-white/5 rounded-xl p-3 text-xs font-mono placeholder:text-white/20 focus:outline-none focus:border-primary-500/50"
            />
            <button onClick={addList} disabled={!listText.trim()} className="w-full py-2 bg-primary-600 hover:bg-primary-500 disabled:opacity-40 rounded-xl text-xs font-bold flex items-center justify-center gap-2">
              <Search size={14} /> Ajouter (Ctrl+Entrée)
            </button>
            {batch ? (
              <button onClick={() => { stopBatch.current = true; }} className="w-full py-2 bg-white/5 hover:bg-white/10 border border-white/10 rounded-xl text-xs font-bold flex items-center justify-center gap-2">
                <Square size={12} /> Arrêter après cette carte ({batch.done + 1}/{batch.total})
              </button>
            ) : (
              <button onClick={runBatch} disabled={!!busy || !ccReady || !items.some(i => i.status !== 'saved')}
                title="Reconstruit à la suite toutes les cartes pas encore enregistrées et signale en orange celles à regarder de près. N’enregistre rien."
                className="w-full py-2 bg-white/5 hover:bg-white/10 border border-white/10 disabled:opacity-40 rounded-xl text-xs font-bold flex items-center justify-center gap-2">
                <Play size={12} /> Préparer toute la liste ({items.filter(i => i.status !== 'saved').length})
              </button>
            )}
            {toTranslate.length > 0 && (
              <button onClick={() => setTranslating(toTranslate.map(i => i.id))} disabled={!!busy || !!batch}
                className="w-full py-2 bg-amber-500/10 hover:bg-amber-500/20 border border-amber-500/30 text-amber-300 disabled:opacity-40 rounded-xl text-xs font-bold flex items-center justify-center gap-2">
                <Languages size={14} /> Traduire {toTranslate.length} carte{toTranslate.length > 1 ? 's' : ''} avec Claude
              </button>
            )}
          </section>

          <section className="rounded-2xl bg-[#0f0f13] border border-white/5 divide-y divide-white/5 max-h-[60vh] overflow-y-auto">
            {items.length === 0 && <p className="p-4 text-xs text-white/30">Aucune carte pour l’instant.</p>}
            {items.map(i => (
              <div key={i.id} data-card={i.id} data-status={i.status} title={i.review?.length ? `À vérifier : ${i.review.join(' · ')}` : i.error} className={cn('flex items-center gap-2 px-3 py-2 text-xs cursor-pointer', i.id === currentId ? 'bg-primary-600/15' : 'hover:bg-white/5')}
                onClick={() => !busy && !batch && openItem(i)}>
                {i.status === 'saved' ? <CheckCircle size={14} className="text-emerald-400 shrink-0" />
                  : i.status === 'error' || i.status === 'review' ? <AlertTriangle size={14} className="text-amber-400 shrink-0" />
                    : i.status === 'loading' ? <Loader2 size={14} className="animate-spin text-primary-400 shrink-0" />
                      : <span className={cn('w-2 h-2 rounded-full shrink-0 mx-[3px]', i.status === 'ready' ? 'bg-primary-400' : 'bg-white/20')} />}
                <span className="flex-1 truncate">
                  {itemName(i)}
                  {i.line.qty > 1 && <span className="text-white/30"> ×{i.line.qty}</span>}
                </span>
                {i.en && <span className="text-[10px] font-mono text-white/30">{String(i.en.set).toUpperCase()}</span>}
                <button title="Retirer" className="text-white/20 hover:text-rose-400" onClick={e => { e.stopPropagation(); setItems(l => l.filter(x => x.id !== i.id)); if (i.id === currentId) { loaded.current = ''; setCurrentId(null); setPreview(''); } }}>
                  <Trash2 size={12} />
                </button>
              </div>
            ))}
            {items.some(i => i.status === 'saved') && (
              <button disabled={!!busy || !!batch} onClick={() => { setItems(l => l.filter(i => i.status !== 'saved')); if (current?.status === 'saved') { loaded.current = ''; setCurrentId(null); setPreview(''); } }}
                className="w-full px-3 py-2 text-[11px] text-white/40 hover:text-white disabled:opacity-40">Retirer de la liste les cartes enregistrées</button>
            )}
          </section>
        </aside>

        {/* Preview + tools */}
        <main className="space-y-4 min-w-0">
          <section className="p-5 rounded-2xl bg-[#0f0f13] border border-white/5">
            <div className="flex items-start justify-between gap-4 mb-4">
              <div className="min-w-0">
                <h2 className="text-2xl font-bold tracking-tight truncate">
                  {current?.fr ? (faceOf(current.fr, current.face || 0).printed_name || current.fr.printed_name) : current ? itemName(current) : 'Conjurer FR'}
                </h2>
                <p className="text-white/40 text-sm truncate">
                  {current?.en ? `${faceOf(current.en, current.face || 0).name || current.en.name} · illustration ${String(current.en.set).toUpperCase()} #${current.en.collector_number} · cadre ${frame?.label}` : 'Ajoute des cartes à gauche pour commencer.'}
                </p>
              </div>
              <div className="flex gap-2 shrink-0">
                {current?.fr && current.en && current.frSameSet && hasRealFrenchScan(current.fr) && pngOf(current.fr, 0) && (
                  <button onClick={saveOfficial} disabled={!!busy}
                    className="px-3 py-2 bg-white/5 hover:bg-white/10 border border-white/10 rounded-xl text-xs font-bold flex items-center gap-2 disabled:opacity-40"
                    title="Enregistre telle quelle l’image Scryfall de cette version en français : cadre d’origine (showcase…), 745×1040 px, à passer en Zone upscale dans SCMUI">
                    <ImageIcon size={14} /> Image FR officielle
                  </button>
                )}
                <button onClick={redo} disabled={!current || !!busy || !!batch}
                  className="px-3 py-2 bg-white/5 hover:bg-white/10 border border-white/10 rounded-xl text-xs font-bold flex items-center gap-2 disabled:opacity-40" title="Redemande la carte à Scryfall et repart de zéro (efface tes retouches)">
                  <RefreshCw size={14} /> Refaire
                </button>
                <button onClick={() => save(true)} disabled={!current?.fr || !!busy || !!batch}
                  className="px-4 py-2 bg-primary-600 hover:bg-primary-500 rounded-xl text-xs font-bold flex items-center gap-2 shadow-lg shadow-primary-600/20 disabled:opacity-40">
                  <Save size={14} /> {current?.en && isDoubleFaced(current.en) ? ((current.face || 0) === 0 ? 'Enregistrer le recto' : 'Enregistrer le verso') : 'Enregistrer dans SCMUI'}
                </button>
              </div>
            </div>

            {current?.en && current.fr && isDoubleFaced(current.en) && (
              <div className="mb-4 flex items-center gap-2">
                {[0, 1].map(f => (
                  <button key={f} onClick={() => showFace(f)} disabled={!!busy}
                    className={cn('px-3 py-1.5 rounded-xl border text-xs font-bold disabled:opacity-60',
                      (current.face || 0) === f ? 'bg-primary-600 border-primary-500' : 'bg-white/5 border-white/10 text-white/60 hover:bg-white/10')}>
                    {f === 0 ? 'Recto' : 'Verso'} · {faceOf(current.fr, f).printed_name || faceOf(current.en, f).name}
                  </button>
                ))}
                <span className="text-[10px] text-white/40">
                  {current.frontName ? `Recto enregistré : ${current.frontName}.png — le verso ira dans double_sided sous le même nom` : 'Le verso est enregistré dans double_sided, sous le même nom que le recto'}
                </span>
              </div>
            )}
            {current?.error && (
              <div className="mb-4 p-3 rounded-xl bg-amber-500/10 border border-amber-500/20 text-xs text-amber-300 flex gap-2"><AlertTriangle size={14} className="shrink-0" />{current.error}</div>
            )}
{current?.fr && cj.current && cj.current.textSizes().length > 0 && (
              <div className="mb-2 flex flex-wrap gap-2">
                {cj.current.textSizes().map(z => (
                  <span key={z.key} title={`Taille à l’impression (minimum conseillé ${String(MIN_TEXT_PT).replace('.', ',')} pt)`}
                    className={cn('text-[10px] px-2 py-1 rounded-lg border font-mono',
                      z.pt < MIN_TEXT_PT - 0.5 ? 'bg-red-500/15 border-red-500/40 text-red-300'
                        : z.pt < MIN_TEXT_PT ? 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                        : 'bg-white/5 border-white/10 text-white/50')}>
                    {z.pt < MIN_TEXT_PT ? '⚠ ' : ''}{z.label} : {z.pt.toFixed(1).replace('.', ',')} pt{z.pt < MIN_TEXT_PT ? ' — trop petit à l’impression' : ''}
                  </span>
                ))}
              </div>
            )}
            {current?.fr?.__englishText && (
              <div className="mb-4 p-3 rounded-xl bg-amber-500/10 border border-amber-500/20 text-xs text-amber-300 flex items-center gap-2">
                <AlertTriangle size={14} className="shrink-0" />
                <span className="flex-1">Aucun texte français chez Scryfall pour cette carte.</span>
                <button onClick={() => setTranslating([current.id])} disabled={!!busy || !!batch} className="px-3 py-1.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 font-bold flex items-center gap-1.5 disabled:opacity-40"><Languages size={13} /> Traduire avec Claude</button>
              </div>
            )}
            {!!current?.notes?.length && (
              <div className="mb-4 flex flex-wrap gap-1.5">
                {current.notes.map(n => <span key={n} className="text-[10px] px-2 py-1 rounded-lg bg-white/5 border border-white/10 text-white/60">{n}</span>)}
                {current.notes.includes('Texte de rappel retiré pour garder une taille lisible') && (
                  <button onClick={() => tool(() => cj.current!.restoreReminders()).then(() => patch(current.id, { notes: current.notes!.filter(n => !n.startsWith('Texte de rappel retiré')) }))}
                    className="text-[10px] px-2 py-1 rounded-lg bg-primary-600/20 border border-primary-500/30 text-primary-300 hover:bg-primary-600/30">
                    Remettre le rappel
                  </button>
                )}
              </div>
            )}

            <div className="grid grid-cols-[minmax(0,1fr)_260px] gap-5">
              {/* light grey: shows where the card really ends (art reaching the edges, corners) */}
              <div className="relative flex items-center justify-center bg-[#c9c9ce] rounded-2xl border border-white/5 min-h-[560px]">
                {preview ? <img src={preview} alt="Aperçu" className="max-h-[72vh] w-auto" /> : <ImageIcon size={48} className="text-black/20" />}
                {busy && (
                  <div className="absolute inset-0 bg-black/50 rounded-2xl flex items-center justify-center gap-2 text-sm text-white/80">
                    <Loader2 size={18} className="animate-spin" /> {busy}
                  </div>
                )}
              </div>

              {/* Quick tools */}
              <div className="space-y-4 text-xs">
                <ToolGroup title="Taille du texte" icon={<Type size={13} />}>
                  {(cj.current?.textKeys(['title', 'type', 'rules', 'title2', 'rules2', 'ability0', 'ability1', 'ability2', 'ability3', 'pt', 'loyalty', 'defense']).filter(k => !k.startsWith('ability') || String(cj.current?.textOf(k) || '').trim()) || ['title', 'type', 'rules', 'pt']).map(k => [k, cj.current?.w?.card?.version === 'adventure' ? (k === 'rules' ? 'Texte aventure' : k === 'rules2' ? 'Texte (page droite)' : TEXT_LABELS[k]) : k === 'rules2' ? 'Texte (bas)' : k === 'rules' && cj.current?.hasText('rules2') ? 'Texte (haut)' : k === 'title2' ? 'Titre (bas)' : TEXT_LABELS[k]] as const).map(([k, label]) => (
                    <div key={k} className="space-y-1">
                      <div className="flex items-center justify-between">
                        <span className="text-white/60">{label}</span>
                        <div className="flex items-center gap-1">
                          <IconBtn onClick={() => tool(() => cj.current!.adjustFont(k, -1))} title="½ pt plus petit"><Minus size={12} /></IconBtn>
                          <span className={cn('w-12 text-center font-mono', (k === 'rules' || k === 'rules2' || k.startsWith('ability')) && (cj.current?.fitPt(k) || 99) < MIN_TEXT_PT ? 'text-amber-300' : 'text-white/50')}>
                            {cj.current?.fitPt(k) ? cj.current.fitPt(k).toFixed(1).replace('.', ',') : '–'}
                          </span>
                          <IconBtn title="½ pt plus grand" onClick={() => tool(async () => {
                            const r = await cj.current!.adjustFont(k, 1);
                            if (r === 'grown') setToast({ kind: 'ok', text: 'Mode libre : case agrandie vers le bas. Vérifie que le texte ne déborde pas du cadre.' });
                            if (r === 'full') {
                              setToast({ kind: 'err', text: k.startsWith('rules')
                                ? (freeMode ? 'Impossible d’agrandir davantage cette case.' : 'Case pleine, même avec l’interligne au plus serré. Raccourcis le texte, ou active le mode libre (Options).')
                                : 'Plus de place sur la ligne : le texte ne peut pas grandir.' });
                            }
                          })}><Plus size={12} /></IconBtn>
                        </div>
                      </div>
                      {(k === 'rules' || k === 'rules2' || k.startsWith('ability')) && (
                        <div className="flex items-center justify-between pl-3">
                          <span className="text-white/35 text-[11px]">interligne</span>
                          <div className="flex items-center gap-1">
                            <IconBtn onClick={() => tool(() => cj.current!.adjustSpacing(k, -1))} title="Lignes plus serrées"><Minus size={12} /></IconBtn>
                            <span className="w-12 text-center font-mono text-white/40">{Math.round((cj.current?.lineSpacing(k) || 0) * 100)}</span>
                            <IconBtn onClick={() => tool(() => cj.current!.adjustSpacing(k, 1))} title="Lignes plus espacées"><Plus size={12} /></IconBtn>
                          </div>
                        </div>
                      )}
                    </div>
                  ))}
                  <p className="text-[10px] text-white/30">Tailles à l’impression, en points. Une case pleine ne grandit pas : resserre l’interligne d’abord.</p>
                  {cj.current?.hasText('pt') && String(cj.current?.textOf('pt') || '').trim() && (
                    <div className="flex items-center justify-between">
                      <span className="text-white/60">Position F/E</span>
                      <div className="flex items-center gap-1">
                        <IconBtn onClick={() => tool(() => cj.current!.nudgePt(-0.002))} title="Monter la force/endurance"><ArrowUp size={12} /></IconBtn>
                        <IconBtn onClick={() => tool(() => cj.current!.nudgePt(0.002))} title="Descendre la force/endurance"><ArrowDown size={12} /></IconBtn>
                      </div>
                    </div>
                  )}
                  <button onClick={() => tool(async () => { cj.current!.fixOverlaps(); })} className="w-full mt-1 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 font-bold text-white/70">
                    Recaler (F/E, symbole)
                  </button>
                </ToolGroup>

                <ToolGroup title="Symbole d’extension" icon={<Layers size={13} />}>
                  <Pad onMove={(dx, dy) => tool(() => cj.current!.nudgeSetSymbol(dx * 6, dy * 6))} />
                  <div className="flex gap-1 justify-center">
                    <IconBtn onClick={() => tool(() => cj.current!.nudgeSetSymbol(0, 0, -5))} title="Plus petit"><ZoomOut size={12} /></IconBtn>
                    <IconBtn onClick={() => tool(() => cj.current!.nudgeSetSymbol(0, 0, 5))} title="Plus grand"><ZoomIn size={12} /></IconBtn>
                  </div>
                </ToolGroup>

                <ToolGroup title="Illustration" icon={<ImageIcon size={13} />}>
                  <Pad onMove={(dx, dy) => tool(() => cj.current!.nudgeArt(dx * 10, dy * 10))} />
                  <div className="flex gap-1 justify-center">
                    <IconBtn onClick={() => tool(() => cj.current!.nudgeArt(0, 0, -2))} title="Dézoomer"><ZoomOut size={12} /></IconBtn>
                    <IconBtn onClick={() => tool(() => cj.current!.nudgeArt(0, 0, 2))} title="Zoomer"><ZoomIn size={12} /></IconBtn>
                    <IconBtn onClick={() => tool(() => cj.current!.refitArt())} title="Recadrer automatiquement"><Maximize size={12} /></IconBtn>
                  </div>
                </ToolGroup>

                <ToolGroup title="Options" icon={<SlidersHorizontal size={13} />}>
                  <label className={cn('flex items-center justify-between', upscayl?.available ? 'cursor-pointer' : 'opacity-50')}
                    title={upscayl?.available ? 'L’illustration de Scryfall est agrandie ×4 par IA (UltraMix Balanced, moteur Upscayl) avant d’être posée dans la carte. Prend effet à la prochaine reconstruction (Refaire).' : 'Moteur Upscayl introuvable (installe SCMUI-MU mu.7 ou Upscayl)'}>
                    <span className="text-white/60">Illustration IA ×4</span>
                    <input type="checkbox" disabled={!upscayl?.available} checked={hdArt && !!upscayl?.available} onChange={e => setHdArt(e.target.checked)} />
                  </label>
                  <label className="flex items-center justify-between cursor-pointer" title="Cartes borderless : l’illustration reste nette à gauche et à droite des cases, et au-dessus du titre. À décocher si le cadre anglais dépasse autour du nôtre. Prend effet à la prochaine reconstruction (Refaire).">
                    <span className="text-white/60">Borderless net autour des cases</span>
                    <input type="checkbox" checked={sharpSides} onChange={e => setSharpSides(e.target.checked)} />
                  </label>
                  <label className="flex items-center justify-between cursor-pointer" title="Pour les tests : quand une case est pleine, + l’agrandit vers le bas (le texte peut alors déborder sur le cadre)">
                    <span className="text-white/60">Mode libre (cases extensibles)</span>
                    <input type="checkbox" checked={freeMode} onChange={e => setFreeMode(e.target.checked)} />
                  </label>
                  <label className="flex items-center justify-between cursor-pointer">
                    <span className="text-white/60">Ligne de collection</span>
                    <input type="checkbox" checked={collector} onChange={e => {
                      setCollector(e.target.checked);
                      if (current?.en && current.fr) tool(async () => { cj.current!.setCollectorInfo(current.en, current.fr, e.target.checked); await cj.current!.redraw(); });
                    }} />
                  </label>
                </ToolGroup>

                {current?.fr && <TextEditor cj={cj} onDone={() => { keepEdits(); snap(); }} key={current.id + ':' + current.en?.id + ':' + (current.face || 0)} />}
              </div>
            </div>
          </section>

          {/* Full Card Conjurer editor */}
          <section className="rounded-2xl bg-[#0f0f13] border border-white/5 overflow-hidden">
            <button onClick={() => setEditorOpen(o => !o)} className="w-full px-5 py-3 flex items-center justify-between text-xs font-bold uppercase tracking-widest text-white/50 hover:text-white">
              <span>Éditeur Card Conjurer complet (retouches avancées)</span>
              <ChevronDown size={16} className={cn('transition-transform', editorOpen && 'rotate-180')} />
            </button>
            <div className={cn(editorOpen ? 'h-[1100px]' : 'h-0')} style={{ overflow: 'hidden' }}>
              <iframe ref={iframeRef} src="/cc.html" title="Card Conjurer" className="w-full h-[1100px] border-0" />
            </div>
          </section>
        </main>

        {/* English prints */}
        <aside className="space-y-3">
          <section className="p-4 rounded-2xl bg-[#0f0f13] border border-white/5">
            <h3 className="text-xs font-bold uppercase tracking-widest text-white/50 mb-3">Illustration (version anglaise)</h3>
            {!current?.prints?.length && <p className="text-xs text-white/30">Les versions apparaîtront ici.</p>}
            <div className="grid grid-cols-2 gap-2 max-h-[calc(100vh-260px)] overflow-y-auto pr-1">
              {current?.prints?.map(p => {
                const f = frameFor(p);
                const sel = current.en?.id === p.id;
                return (
                  <button key={p.id} onClick={() => !busy && choosePrint(p)} disabled={!!busy || !!batch}
                    className={cn('rounded-xl overflow-hidden border text-left transition-all', sel ? 'border-primary-500 ring-2 ring-primary-500/40' : 'border-white/10 hover:border-white/30')}
                    title={`${p.set_name} #${p.collector_number}`}>
                    <img src={smallOf(p)} alt="" loading="lazy" className="w-full" onMouseEnter={e => { const n = normalOf(p); if (n) (e.currentTarget as HTMLImageElement).dataset.n = n; }} />
                    <div className="px-1.5 py-1 bg-black/40">
                      <div className="text-[10px] font-mono text-white/70">{String(p.set).toUpperCase()} #{p.collector_number}{isToken(p) && p.power !== undefined ? ` · ${p.power}/${p.toughness}` : ''}</div>
                      <div className={cn('text-[9px]', f.warning ? 'text-amber-400' : 'text-white/40')}>{f.label}{f.warning ? ' ⚠' : ''}</div>
                    </div>
                  </button>
                );
              })}
            </div>
          </section>
        </aside>
      </div>

      {translating && (
        <TranslateDialog cards={translating.map(id => items.find(i => i.id === id)?.en).filter(Boolean)} onClose={() => setTranslating(null)} onUse={useTranslations} />
      )}

      {toast && (
        <div className={cn('fixed bottom-5 right-5 z-50 px-4 py-3 rounded-xl border text-sm shadow-2xl flex items-center gap-2',
          toast.kind === 'ok' ? 'bg-emerald-950 border-emerald-500/30 text-emerald-300' : 'bg-rose-950 border-rose-500/30 text-rose-300')}>
          {toast.kind === 'ok' ? <CheckCircle size={16} /> : <AlertTriangle size={16} />} {toast.text}
        </div>
      )}
    </div>
  );
}

function ToolGroup({ title, icon, children }: { title: string; icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="p-3 rounded-xl bg-black/30 border border-white/5 space-y-2">
      <div className="text-[10px] font-bold uppercase tracking-widest text-white/40 flex items-center gap-1.5">{icon}{title}</div>
      {children}
    </div>
  );
}

function IconBtn({ children, onClick, title }: { children: React.ReactNode; onClick: () => void; title?: string }) {
  return (
    <button onClick={onClick} title={title} className="w-7 h-7 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 flex items-center justify-center text-white/70">
      {children}
    </button>
  );
}

function Pad({ onMove }: { onMove: (dx: number, dy: number) => void }) {
  return (
    <div className="grid grid-cols-3 gap-1 w-[92px] mx-auto">
      <span /><IconBtn onClick={() => onMove(0, -1)}><ArrowUp size={12} /></IconBtn><span />
      <IconBtn onClick={() => onMove(-1, 0)}><ArrowLeft size={12} /></IconBtn><span /><IconBtn onClick={() => onMove(1, 0)}><ArrowRight size={12} /></IconBtn>
      <span /><IconBtn onClick={() => onMove(0, 1)}><ArrowDown size={12} /></IconBtn><span />
    </div>
  );
}

/** Quick fixes of the French text (translation errors, wording). */
function TextEditor({ cj, onDone }: { cj: { current: Conjurer | null }; onDone: () => void }) {
  const [open, setOpen] = useState(false);
  const [vals, setVals] = useState<Record<string, string>>({});
  const keys = cj.current?.textKeys(['title', 'type', 'rules', 'title2', 'type2', 'rules2', 'ability0', 'ability1', 'ability2', 'ability3', 'flipsideType', 'flipSideReminder', 'reminder']) || ['title', 'type', 'rules'];
  useEffect(() => {
    if (open && cj.current) setVals(Object.fromEntries(keys.map(k => [k, cj.current!.textOf(k)])));
  }, [open]);
  return (
    <div className="p-3 rounded-xl bg-black/30 border border-white/5 space-y-2">
      <button onClick={() => setOpen(o => !o)} className="w-full text-[10px] font-bold uppercase tracking-widest text-white/40 flex items-center justify-between">
        <span className="flex items-center gap-1.5"><Type size={13} />Corriger le texte</span>
        <ChevronDown size={13} className={cn(open && 'rotate-180')} />
      </button>
      {open && (
        <div className="space-y-2">
          {keys.map(k => (
            <label key={k} className="block space-y-0.5">
              <span className="text-[10px] text-white/40">{TEXT_LABELS[k] || k}</span>
              <textarea value={vals[k] || ''} rows={k.startsWith('rules') ? 5 : 1}
                onChange={e => setVals(v => ({ ...v, [k]: e.target.value }))}
                className="w-full bg-black/40 border border-white/5 rounded-lg p-2 text-[11px] font-mono focus:outline-none focus:border-primary-500/50" />
            </label>
          ))}
          <button onClick={async () => {
            for (const k of keys) if (vals[k] !== undefined && vals[k] !== cj.current!.textOf(k)) await cj.current!.setText(k, vals[k]);
            cj.current!.fixOverlaps();
            await new Promise(r => setTimeout(r, 700));
            await cj.current!.redraw();
            onDone();
          }} className="w-full py-1.5 rounded-lg bg-primary-600/80 hover:bg-primary-500 font-bold">Appliquer</button>
          <p className="text-[10px] text-white/30">Codes Card Conjurer : {'{i}…{/i}'} italique, {'{flavor}'} texte d’ambiance, {'{1}{r}'} mana.</p>
        </div>
      )}
    </div>
  );
}

/** Missing French texts: a request to paste into Claude, and its answer pasted back. */
function TranslateDialog({ cards, onClose, onUse }: { cards: ScryCard[]; onClose: () => void; onUse: (t: Translations) => Promise<void> }) {
  // the same card may be twice in the list
  const list = [...new Map(cards.map(c => [c.oracle_id, c])).values()];
  const request = translationRequest(list);
  const [answer, setAnswer] = useState('');
  const [copied, setCopied] = useState(false);
  const [checked, setChecked] = useState<{ found: Translations; warnings: string[] } | null>(null);
  const [error, setError] = useState('');
  const read = (t: string) => {
    setAnswer(t); setChecked(null); setError('');
    if (!t.trim()) return;
    try { setChecked(readTranslations(t, list)); } catch (e: any) { setError(e.message); }
  };
  const copy = async () => {
    try { await navigator.clipboard.writeText(request); } catch (_) {
      const a = document.createElement('textarea');
      a.value = request; document.body.appendChild(a); a.select(); document.execCommand('copy'); a.remove();
    }
    setCopied(true);
  };
  return (
    <div className="fixed inset-0 z-40 bg-black/70 flex items-center justify-center p-6">
      <div className="w-full max-w-2xl max-h-full overflow-y-auto rounded-2xl bg-[#0f0f13] border border-white/10 p-6 space-y-4 text-sm">
        <div className="flex items-center justify-between">
          <h3 className="font-bold flex items-center gap-2"><Languages size={16} /> Traduire {list.length > 1 ? `${list.length} cartes` : list[0]?.name}</h3>
          <button onClick={onClose} title="Fermer" className="text-white/40 hover:text-white"><X size={18} /></button>
        </div>
        <div className="space-y-2">
          <p className="text-white/60 text-xs">1. Copie la demande et colle-la dans une conversation avec Claude.</p>
          <button onClick={copy} className="px-4 py-2 bg-primary-600 hover:bg-primary-500 rounded-xl text-xs font-bold flex items-center gap-2">
            {copied ? <CheckCircle size={14} /> : <Copy size={14} />} {copied ? 'Demande copiée' : 'Copier la demande'}
          </button>
        </div>
        <div className="space-y-2">
          <p className="text-white/60 text-xs">2. Colle ici toute sa réponse.</p>
          <textarea value={answer} onChange={e => read(e.target.value)} aria-label="Réponse de Claude"
            className="w-full h-40 bg-black/40 border border-white/5 rounded-xl p-3 text-[11px] font-mono focus:outline-none focus:border-primary-500/50" />
          {error && <p className="text-xs text-rose-300">{error}</p>}
        </div>
        {checked && (
          <div className="space-y-2 text-xs">
            {checked.warnings.map(w => <p key={w} className="text-amber-300 flex gap-1.5"><AlertTriangle size={13} className="shrink-0" />{w}</p>)}
            {Object.values(checked.found).flatMap(t => t.faces).map((f, i) => (
              <div key={i} className="p-3 rounded-xl bg-black/30 border border-white/5">
                <p className="font-bold">{f.name}</p><p className="text-white/50">{f.type}</p><p className="whitespace-pre-line text-white/70">{f.text}</p>
              </div>
            ))}
            <button onClick={() => onUse(checked.found).catch(e => setError(e.message))} className="px-4 py-2 bg-emerald-600 hover:bg-emerald-500 rounded-xl text-xs font-bold">
              Utiliser {Object.keys(checked.found).length > 1 ? 'ces traductions' : 'cette traduction'}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
