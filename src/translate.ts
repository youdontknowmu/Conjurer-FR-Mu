// French texts Scryfall does not have: small official dictionary (tokens, keywords), translation requests to
// paste into Claude, and the check of what comes back. No network here: easy to test (tests/unit.test.ts).
import type { ScryCard } from './conjurer';

export interface FaceFr { name?: string; type?: string; text?: string; flavor?: string }
export interface Translation { faces: FaceFr[] }
/** oracle_id -> translation chosen by the user (kept in translations.json) */
export type Translations = Record<string, Translation>;

export const facesOf = (c: ScryCard): ScryCard[] => (c?.card_faces?.length ? c.card_faces : [c]);
const cap = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);

/** Subtypes as printed in French (the others are looked up on French cards). */
export const SUBTYPES: Record<string, string> = {
  Treasure: 'trésor', Clue: 'indice', Food: 'nourriture', Blood: 'sang', Map: 'carte', Gold: 'or',
  Aura: 'aura', Equipment: 'équipement', Vehicle: 'véhicule', Saga: 'saga',
  Angel: 'ange', Bear: 'ours', Beast: 'bête', Bird: 'oiseau', Cat: 'chat', Centaur: 'centaure', Construct: 'construction',
  Demon: 'démon', Dragon: 'dragon', Eldrazi: 'eldrazi', Elemental: 'élémental', Elf: 'elfe', Faerie: 'peuple fée',
  Goblin: 'gobelin', Golem: 'golem', Horror: 'horreur', Human: 'humain', Illusion: 'illusion', Insect: 'insecte',
  Knight: 'chevalier', Merfolk: 'ondin', Monk: 'moine', Myr: 'myr', Pirate: 'pirate', Plant: 'plante', Rat: 'rat',
  Rhino: 'rhinocéros', Saproling: 'saprobionte', Scion: 'scion', Servo: 'servo', Snake: 'serpent', Soldier: 'soldat',
  Spirit: 'esprit', Squirrel: 'écureuil', Thopter: 'mécanoptère', Vampire: 'vampire', Warrior: 'guerrier',
  Wizard: 'sorcier', Wolf: 'loup', Wurm: 'guivre', Zombie: 'zombie',
};

/** Keyword abilities that need no other word. */
const KEYWORDS: Record<string, string> = {
  flying: 'vol', trample: 'piétinement', haste: 'célérité', vigilance: 'vigilance', deathtouch: 'contact mortel',
  lifelink: 'lien de vie', 'first strike': 'initiative', 'double strike': 'double initiative', reach: 'portée',
  menace: 'menace', hexproof: 'défense talismanique', shroud: 'linceul', indestructible: 'indestructible',
  defender: 'défenseur', flash: 'flash', prowess: 'prouesse', changeling: 'changelin', infect: 'infection',
};

const SELF = '(?:this token|this artifact|this creature)';
/** Whole abilities of common tokens. */
const ABILITIES: [RegExp, string][] = [
  [new RegExp(`^\\{T\\}, Sacrifice ${SELF}: Add one mana of any color\\.$`, 'i'), '{T}, sacrifiez ce jeton : Ajoutez un mana de la couleur de votre choix.'],
  [new RegExp(`^Sacrifice ${SELF}: Add one mana of any color\\.$`, 'i'), 'Sacrifiez ce jeton : Ajoutez un mana de la couleur de votre choix.'],
  [new RegExp(`^Sacrifice ${SELF}: Add \\{C\\}\\.$`, 'i'), 'Sacrifiez ce jeton : Ajoutez {C}.'],
  [new RegExp(`^\\{2\\}, Sacrifice ${SELF}: Draw a card\\.$`, 'i'), '{2}, sacrifiez ce jeton : Piochez une carte.'],
  [new RegExp(`^\\{2\\}, \\{T\\}, Sacrifice ${SELF}: You gain 3 life\\.$`, 'i'), '{2}, {T}, sacrifiez ce jeton : Vous gagnez 3 points de vie.'],
  [new RegExp(`^\\{1\\}, \\{T\\}, Discard a card, Sacrifice ${SELF}: Draw a card\\.$`, 'i'), "{1}, {T}, défaussez-vous d'une carte, sacrifiez ce jeton : Piochez une carte."],
  [new RegExp(`^${SELF} can't block\\.$`, 'i'), 'Ce jeton ne peut pas bloquer.'],
  [new RegExp(`^${SELF} can't be blocked\\.$`, 'i'), 'Ce jeton ne peut pas être bloqué.'],
  [new RegExp(`^${SELF} can block only creatures with flying\\.$`, 'i'), 'Ce jeton ne peut bloquer que les créatures avec le vol.'],
];

/** French rules text when every line is in the small dictionary above; null otherwise. */
export function autoText(oracle: string): string | null {
  const out: string[] = [];
  for (const raw of String(oracle || '').split('\n')) {
    const line = raw.replace(/\s*\([^)]*\)/g, '').trim(); // reminder text is left out
    if (!line) continue;
    const words = line.split(/\s*,\s*/).map(k => KEYWORDS[k.toLowerCase()]);
    if (words.every(Boolean)) { out.push(cap(words.join(', '))); continue; }
    const hit = ABILITIES.find(([re]) => re.test(line));
    if (!hit) return null;
    out.push(hit[1]);
  }
  return out.join('\n');
}

export const isToken = (c: ScryCard) => ['token', 'double_faced_token', 'emblem'].includes(c?.layout);

/** Tokens are named after their subtypes ("Human Soldier"): "Humain et soldat". Null when it is another kind of name. */
export function tokenName(face: ScryCard, sub: (s: string) => string | undefined): string | null {
  const subs = String(face.type_line || '').split(/\s+\u2014\s+/)[1]?.trim() || '';
  if (!subs || subs !== String(face.name || '').trim()) return null;
  const fr = subs.split(/\s+/).map(sub);
  return fr.every(Boolean) ? cap(fr.join(' et ')) : null;
}

/** English token name from what was typed in French ("Trésor" -> "Treasure"). */
export function englishTokenName(n: string): string {
  const plain = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
  const parts = plain(n).split(/\s+et\s+/).map(p => Object.entries(SUBTYPES).find(([, fr]) => plain(fr) === p)?.[0]);
  return parts.every(Boolean) ? parts.join(' ') : n;
}

// ---------------------------------------------------------------- translation by Claude (copy / paste)

export function translationRequest(cards: ScryCard[]): string {
  const data = cards.map(c => ({
    id: c.oracle_id,
    faces: facesOf(c).map(f => ({
      name: f.name, type: f.type_line, text: f.oracle_text || '', ...(f.flavor_text ? { flavor: f.flavor_text } : {}),
    })),
  }));
  return `Traduis en français ${cards.length > 1 ? 'ces cartes' : 'cette carte'} Magic: The Gathering pour des proxys personnels.

Règles :
- Emploie le vocabulaire officiel des cartes françaises : « piochez », « meulez », « défaussez-vous », « engagez », « cimetière », « bibliothèque », « blessures », « points de vie », « jusqu'à la fin du tour », « À chaque fois que », « Quand … arrive sur le champ de bataille », « ciblée », et les noms officiels des capacités (vol, piétinement, célérité, contact mortel, lien de vie…).
- Si la carte a un nom français officiel, utilise-le. Sinon, traduis le nom. Le nom doit être le même dans le texte.
- Garde les symboles tels quels et dans le même ordre : {T}, {2}, {R}…
- Mets « espace deux-points espace » après un coût : « {T} : Ajoutez {G}. »
- Garde les sauts de ligne (\\n) et les parenthèses des textes de rappel. N'ajoute rien, n'explique rien.
- Ligne de type : « Créature légendaire : elfe et druide », « Artefact : équipement », « Éphémère », « Rituel », « Enchantement », « Terrain ».

Réponds uniquement avec ce JSON, sans autre texte :
[{"id": "…", "faces": [{"name": "…", "type": "…", "text": "…", "flavor": "…"}]}]

Cartes :
${JSON.stringify(data, null, 1)}`;
}

const count = (t: string, re: RegExp) => (String(t || '').match(re) || []).map(x => x.toUpperCase()).sort().join(' ');

/** Reads Claude's answer. Throws (in French) when it is unusable; warnings: what to check by eye. */
export function readTranslations(answer: string, cards: ScryCard[]): { found: Translations; warnings: string[] } {
  let t = String(answer || '').trim();
  const fence = /```(?:json)?\s*([\s\S]*?)```/i.exec(t);
  if (fence) t = fence[1].trim();
  const a = t.search(/[[{]/), b = Math.max(t.lastIndexOf(']'), t.lastIndexOf('}'));
  if (a < 0 || b <= a) throw new Error('Réponse illisible : colle le bloc JSON complet donné par Claude.');
  let data: any;
  try { data = JSON.parse(t.slice(a, b + 1)); } catch (_) {
    throw new Error('Réponse incomplète ou abîmée : recopie tout le bloc JSON donné par Claude.');
  }
  const list: any[] = Array.isArray(data) ? data : [data];
  const found: Translations = {}, warnings: string[] = [];
  for (const card of cards) {
    const hit = list.find(x => x?.id === card.oracle_id) || (cards.length === 1 && list.length === 1 && !list[0]?.id ? list[0] : null);
    const src = facesOf(card);
    const faces = hit && (Array.isArray(hit.faces) ? hit.faces : [hit]);
    if (!faces || faces.length !== src.length || faces.some((f: any, i: number) => typeof f?.name !== 'string' || !f.name.trim() || (src[i].oracle_text && !String(f.text || '').trim()))) {
      warnings.push(`${card.name} : traduction absente ou incomplète`);
      continue;
    }
    found[card.oracle_id] = {
      faces: faces.map((f: any) => ({
        name: f.name.trim(), type: String(f.type || '').trim() || undefined, text: String(f.text || '').trim(),
        ...(f.flavor ? { flavor: String(f.flavor).trim() } : {}),
      })),
    };
    src.forEach((s, i) => {
      if (count(s.oracle_text, /\{[^}]+\}/g) !== count(faces[i].text, /\{[^}]+\}/g)) warnings.push(`${faces[i].name} : les symboles de mana diffèrent du texte anglais`);
      else if (count(s.oracle_text, /\d+/g) !== count(faces[i].text, /\d+/g)) warnings.push(`${faces[i].name} : les nombres diffèrent du texte anglais`);
    });
  }
  if (!Object.keys(found).length) throw new Error('Aucune des cartes demandées dans cette réponse.');
  return { found, warnings };
}
