// What is kept on disk (list, manual changes, translations), and what sends a card to a manual check.
import { MIN_TEXT_PT } from './conjurer';

export async function loadStore(name: 'session' | 'translations'): Promise<any> {
  try { const r = await fetch(`/api/store/${name}`); return r.ok ? await r.json() : null; } catch (_) { return null; }
}
export async function saveStore(name: 'session' | 'translations', data: unknown): Promise<void> {
  const r = await fetch(`/api/store/${name}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
  if (!r.ok) throw new Error('Enregistrement sur le disque impossible');
}

/** Notes that call for a look before saving (the others only say what was done). */
const TO_CHECK = /non reprodu|introuvable|Pas d’illustration|reconstituée|sous-types en anglais|à traduire|automatiquement : à vérifier|Plusieurs jetons|non gérée|non agrandie/;
export function reviewReasons(notes: string[], sizes: { key?: string; label: string; pt: number }[]): string[] {
  // planeswalkers and sagas are printed smaller on real cards too
  const min = (key?: string) => (key?.startsWith('ability') ? 6 : MIN_TEXT_PT);
  return [...notes.filter(n => TO_CHECK.test(n)), ...sizes.filter(z => z.pt < min(z.key) - 0.05).map(z => `${z.label} trop petit (${z.pt.toFixed(1).replace('.', ',')} pt)`)];
}
