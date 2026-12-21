import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Wand2, Save, ListPlus, Loader2, CheckCircle, AlertTriangle, ChevronRight, ChevronDown, Minus, Plus,
  ArrowLeft, ArrowRight, ArrowUp, ArrowDown, ZoomIn, ZoomOut, Maximize, Layers, FolderOpen, Search,
  Image as ImageIcon, Type, RefreshCw, Trash2, SlidersHorizontal,
} from 'lucide-react';
import { Conjurer, MIN_TEXT_PT, frenchTypes, frameFor, smallOf, normalOf, frontFace, faceOf, isDoubleFaced, pngOf, hasRealFrenchScan, type ScryCard } from './conjurer';
import { resolveCard, englishPrints, frenchFor, defaultPrint, parseDecklist, rebuildFrenchTypeLine, type DeckLine } from './scryfall';

const cn = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

type Status = 'pending' | 'loading' | 'ready' | 'saved' | 'error';
interface Item {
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
}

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
  const [items, setItems] = useState<Item[]>([]);
  const [currentId, setCurrentId] = useState<number | null>(null);
  const [listText, setListText] = useState('');
  const [busy, setBusy] = useState<string>('');
  const [preview, setPreview] = useState<string>('');
  const [editorOpen, setEditorOpen] = useState(false);
  const [library, setLibrary] = useState<{ candidates: { label: string; path: string; exists: boolean }[]; chosen: string }>({ candidates: [], chosen: '' });
  const [collector, setCollector] = useState(true);
  const [freeMode, setFreeMode] = useState(false);
  const [hdArt, setHdArt] = useState(() => localStorage.getItem('cfr.hdArt') !== '0');
  const [upscayl, setUpscayl] = useState<{ available: boolean } | null>(null);
  useEffect(() => { fetch('/api/upscayl').then(r => r.json()).then(setUpscayl).catch(() => setUpscayl({ available: false })); }, []);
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
  const rebuild = async (item: Item, en: ScryCard, prints?: ScryCard[], face = 0) => {
    const c = cj.current!;
    setBusy('Texte français…');
    const { fr, sameSet } = await frenchFor(en);
    if (!fr) throw new Error('Pas d’impression française chez Scryfall pour cette carte');
    if (!(fr.printed_text || fr.card_faces?.[0]?.printed_text || fr.printed_name)) throw new Error('Impression française sans texte imprimé chez Scryfall');
    // French print without a type line at Scryfall: rebuilt (card types translated, subtypes from other French cards)
    let typeNote = '';
    for (const f of (fr.card_faces?.length ? fr.card_faces : [fr])) {
      if (f.printed_type_line || !f.type_line) continue;
      const r = await rebuildFrenchTypeLine(f.type_line, frenchTypes);
      f.printed_type_line = r.line;
      typeNote = r.complete ? 'Ligne de type reconstituée (absente chez Scryfall en français) : à vérifier'
        : 'Ligne de type reconstituée, sous-types non trouvés laissés en anglais (à corriger dans « Corriger le texte »)';
    }
    setBusy('Reconstruction…');
    const notes = await c.rebuild(en, fr, { collectorInfo: collector, face });
    if (sameSet && frameFor(en).warning && hasRealFrenchScan(fr) && pngOf(fr, 0)) notes.push('« Image FR officielle » garde le cadre d’origine de cette version');
    if (typeNote) notes.push(typeNote);
    if ((fr as any).__englishText) notes.push('Texte français absent chez Scryfall pour toutes les impressions : texte anglais affiché (à traduire dans « Corriger le texte »)');
    if (!sameSet) notes.unshift(`Texte français pris dans ${String(fr.set).toUpperCase()} (pas de version française de ${String(en.set).toUpperCase()})`);
    const keep = item.en?.id === en.id ? {} : { frontName: undefined };
    patch(item.id, { status: item.status === 'saved' ? 'saved' : 'ready', en, fr, frSameSet: sameSet, notes, face, ...keep, ...(prints ? { prints } : {}), error: undefined });
    await snap();
  };

  const openItem = async (item: Item) => {
    setCurrentId(item.id);
    if (!ccReady && !cj.current) return;
    if (item.status === 'ready' || item.status === 'saved') {
      // re-render that card (Card Conjurer holds one card at a time)
      setBusy('Reconstruction…');
      try { await rebuild(item, item.en!, item.prints, item.face || 0); } catch (e: any) { patch(item.id, { status: 'error', error: e.message }); }
      setBusy('');
      return;
    }
    patch(item.id, { status: 'loading', error: undefined });
    try {
      await cj.current!.ready(120000);
      setBusy('Recherche de la carte…');
      const card = await resolveCard(item.line.name);
      if (!card) throw new Error(`Carte introuvable : ${item.line.name}`);
      setBusy('Versions anglaises…');
      const prints = await englishPrints(card.oracle_id);
      const en = defaultPrint(prints, item.line.set, item.line.num) || card;
      await rebuild(item, en, prints);
    } catch (e: any) {
      patch(item.id, { status: 'error', error: e.message || String(e) });
    }
    setBusy('');
  };

  // open the first card once Card Conjurer is ready
  useEffect(() => {
    if (ccReady && current && current.status === 'pending') openItem(current);
  }, [ccReady]);

  const choosePrint = async (en: ScryCard) => {
    if (!current) return;
    setBusy('Changement de version…');
    try { await rebuild({ ...current, status: 'ready' }, en, undefined, 0); } catch (e: any) { setToast({ kind: 'err', text: e.message }); }
    setBusy('');
  };

  const showFace = async (face: number) => {
    if (!current?.en || busy || (current.face || 0) === face) return;
    setBusy(face ? 'Verso…' : 'Recto…');
    try { await rebuild(current, current.en, undefined, face); } catch (e: any) { setToast({ kind: 'err', text: e.message }); }
    setBusy('');
  };

  const save = async (andNext = true) => {
    if (!current?.fr || !current.en) return;
    const dfc = isDoubleFaced(current.en), face = current.face || 0;
    setBusy('Enregistrement…');
    try {
      const dataUrl = await cj.current!.snapshot();
      const name = faceOf(current.fr, 0).printed_name || current.fr.printed_name || current.fr.name;
      const filename = `${name} (${String(current.en.set).toUpperCase()} ${current.en.collector_number}) FR`;
      // back face: same file name as the front, in Library/double_sided (that is how SCM pairs them)
      const body = dfc && face === 1
        ? { dataUrl, filename: current.frontName || filename, folder: 'double_sided', overwrite: true }
        : { dataUrl, filename };
      const r = await fetch('/api/save', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || 'Échec de l’enregistrement');
      const file = d.path.split(/[\\/]/).pop();
      if (dfc && face === 0) {
        patch(current.id, { frontName: d.name });
        setToast({ kind: 'ok', text: `Recto enregistré : ${file}. Vérifie le verso puis enregistre-le.` });
        setBusy('Verso…');
        await rebuild({ ...current, frontName: d.name }, current.en, undefined, 1);
        patch(current.id, { frontName: d.name });
        setBusy('');
        return;
      }
      if (dfc && !current.frontName) {
        patch(current.id, { savedPath: d.path });
        setToast({ kind: 'err', text: `Verso enregistré (double_sided/${file}), mais le recto ne l’est pas encore.` });
        setBusy('');
        return;
      }
      patch(current.id, { status: 'saved', savedPath: d.path });
      setToast({ kind: 'ok', text: dfc ? `Verso enregistré dans double_sided : ${file}` : `Enregistrée dans SCMUI : ${file}` });
      if (andNext) {
        const idx = items.findIndex(i => i.id === current.id);
        const next = items.slice(idx + 1).find(i => i.status !== 'saved');
        if (next) { setBusy(''); await openItem(next); return; }
      }
    } catch (e: any) {
      setToast({ kind: 'err', text: e.message });
    }
    setBusy('');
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
      const idx = items.findIndex(i => i.id === current.id);
      const next = items.slice(idx + 1).find(i => i.status !== 'saved');
      if (next) { setBusy(''); await openItem(next); return; }
    } catch (e: any) {
      setToast({ kind: 'err', text: e.message });
    }
    setBusy('');
  };

  const tool = async (fn: () => Promise<any>) => {
    if (!cj.current || busy) return;
    await fn();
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
              placeholder={'Une carte par ligne, nom anglais ou français :\n1 Hired Claw (BLB) 140\n4 Lightning Bolt\nGriffeur à gages'}
              className="w-full h-36 bg-black/40 border border-white/5 rounded-xl p-3 text-xs font-mono placeholder:text-white/20 focus:outline-none focus:border-primary-500/50"
            />
            <button onClick={addList} disabled={!listText.trim()} className="w-full py-2 bg-primary-600 hover:bg-primary-500 disabled:opacity-40 rounded-xl text-xs font-bold flex items-center justify-center gap-2">
              <Search size={14} /> Ajouter (Ctrl+Entrée)
            </button>
          </section>

          <section className="rounded-2xl bg-[#0f0f13] border border-white/5 divide-y divide-white/5 max-h-[60vh] overflow-y-auto">
            {items.length === 0 && <p className="p-4 text-xs text-white/30">Aucune carte pour l’instant.</p>}
            {items.map(i => (
              <div key={i.id} className={cn('flex items-center gap-2 px-3 py-2 text-xs cursor-pointer', i.id === currentId ? 'bg-primary-600/15' : 'hover:bg-white/5')}
                onClick={() => !busy && openItem(i)}>
                {i.status === 'saved' ? <CheckCircle size={14} className="text-emerald-400 shrink-0" />
                  : i.status === 'error' ? <AlertTriangle size={14} className="text-amber-400 shrink-0" />
                    : i.status === 'loading' ? <Loader2 size={14} className="animate-spin text-primary-400 shrink-0" />
                      : <span className={cn('w-2 h-2 rounded-full shrink-0 mx-[3px]', i.status === 'ready' ? 'bg-primary-400' : 'bg-white/20')} />}
                <span className="flex-1 truncate">
                  {i.fr ? (frontFace(i.fr).printed_name || i.fr.printed_name) : i.line.name}
                  {i.line.qty > 1 && <span className="text-white/30"> ×{i.line.qty}</span>}
                </span>
                {i.en && <span className="text-[10px] font-mono text-white/30">{String(i.en.set).toUpperCase()}</span>}
                <button title="Retirer" className="text-white/20 hover:text-rose-400" onClick={e => { e.stopPropagation(); setItems(l => l.filter(x => x.id !== i.id)); if (i.id === currentId) setCurrentId(null); }}>
                  <Trash2 size={12} />
                </button>
              </div>
            ))}
          </section>
        </aside>

        {/* Preview + tools */}
        <main className="space-y-4 min-w-0">
          <section className="p-5 rounded-2xl bg-[#0f0f13] border border-white/5">
            <div className="flex items-start justify-between gap-4 mb-4">
              <div className="min-w-0">
                <h2 className="text-2xl font-bold tracking-tight truncate">
                  {current?.fr ? (faceOf(current.fr, current.face || 0).printed_name || current.fr.printed_name) : current?.line.name || 'Conjurer FR'}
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
                <button onClick={() => current && !busy && openItem(current)} disabled={!current || !!busy}
                  className="px-3 py-2 bg-white/5 hover:bg-white/10 border border-white/10 rounded-xl text-xs font-bold flex items-center gap-2 disabled:opacity-40" title="Tout refaire">
                  <RefreshCw size={14} /> Refaire
                </button>
                <button onClick={() => save(true)} disabled={!current?.fr || !!busy}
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

                {current?.fr && <TextEditor cj={cj} onDone={snap} key={current.id + ':' + current.en?.id + ':' + (current.face || 0)} />}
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
                  <button key={p.id} onClick={() => !busy && choosePrint(p)} disabled={!!busy}
                    className={cn('rounded-xl overflow-hidden border text-left transition-all', sel ? 'border-primary-500 ring-2 ring-primary-500/40' : 'border-white/10 hover:border-white/30')}
                    title={`${p.set_name} #${p.collector_number}`}>
                    <img src={smallOf(p)} alt="" loading="lazy" className="w-full" onMouseEnter={e => { const n = normalOf(p); if (n) (e.currentTarget as HTMLImageElement).dataset.n = n; }} />
                    <div className="px-1.5 py-1 bg-black/40">
                      <div className="text-[10px] font-mono text-white/70">{String(p.set).toUpperCase()} #{p.collector_number}</div>
                      <div className={cn('text-[9px]', f.warning ? 'text-amber-400' : 'text-white/40')}>{f.label}{f.warning ? ' ⚠' : ''}</div>
                    </div>
                  </button>
                );
              })}
            </div>
          </section>
        </aside>
      </div>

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
