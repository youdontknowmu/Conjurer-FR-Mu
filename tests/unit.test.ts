// Quick checks without a browser: npm run test:unit
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { autoText, tokenName, englishTokenName, readTranslations, translationRequest, SUBTYPES } from '../src/translate';
import { parseDecklist, frenchFor, rebuildFrenchTypeLine } from '../src/scryfall';
import { frenchTypes, frameFor, isDoubleFaced, tokenPack, wordingOnly } from '../src/conjurer';
import { reviewReasons } from '../src/session';

const CARDS = JSON.parse(readFileSync(new URL('./cards.json', import.meta.url), 'utf8'));
const en = (n: string) => CARDS[n].en[0];
(globalThis as any).localStorage = { getItem: () => null, setItem: () => {} };
/** Scryfall, played by cards.json. */
(globalThis as any).fetch = async (url: string) => {
  const u = decodeURIComponent(url);
  let body: any = null;
  for (const c of Object.values<any>(CARDS)) {
    const e = c.en[0];
    if (u.endsWith(`/cards/${e.set}/${e.collector_number}/fr`)) body = c.fr.find((f: any) => f.collector_number === e.collector_number) || null;
    if (u.includes(`oracleid:${e.oracle_id} lang:fr`) && c.fr.length) body = { data: c.fr, has_more: false };
  }
  return { ok: !!body, status: body ? 200 : 404, json: async () => body };
};

test('liste : formats acceptés, jetons compris', () => {
  const l = parseDecklist('4 Lightning Bolt\n1x Sol Ring (LEA) 270\njeton Trésor\n2 token Rhino\nt:rhino\ntMH3 5\n1 Treasure (TMH3) 5\n1 Hired Claw (BLB) 140 *F*');
  assert.deepEqual(l.map(x => [x.qty, x.name, x.set, x.num, !!x.token]), [
    [4, 'Lightning Bolt', undefined, undefined, false], [1, 'Sol Ring', 'lea', '270', false],
    [1, 'Trésor', undefined, undefined, true], [2, 'Rhino', undefined, undefined, true], [1, 'rhino', undefined, undefined, true],
    [1, '', 'tmh3', '5', true], [1, 'Treasure', 'tmh3', '5', true], [1, 'Hired Claw', 'blb', '140', false],
  ]);
});

test('jetons : nom, type et texte courants en français', () => {
  assert.equal(autoText(en('Rhino').oracle_text), 'Piétinement');
  assert.equal(autoText('Flying, vigilance'), 'Vol, vigilance');
  assert.equal(autoText(en('Treasure').oracle_text), '{T}, sacrifiez ce jeton : Ajoutez un mana de la couleur de votre choix.');
  assert.equal(autoText('Whenever this creature attacks, draw a card.'), null);
  assert.equal(tokenName(en('Human Soldier'), s => SUBTYPES[s]), 'Humain et soldat');
  assert.equal(englishTokenName('trésor'), 'Treasure');
  assert.equal(englishTokenName('Humain et soldat'), 'Human Soldier');
  assert.equal(frenchTypes('Token Creature'), 'Créature-jeton');
  assert.equal(frenchTypes('Token Artifact Creature'), 'Créature-artefact-jeton');
  assert.equal(frenchTypes('Legendary Artifact Creature'), 'Créature-artefact légendaire');
});

test('jetons : cadre', () => {
  assert.equal(frameFor(en('Rhino')).pack, 'TokenRegular-1');
  assert.equal(frameFor(en('Human Soldier')).pack, 'TokenTextless-1');
  assert.equal(tokenPack({ ...en('Human Soldier'), border_color: 'borderless' }), 'TokenTextlessBorderless');
  assert.ok(isDoubleFaced(en('Goblin // Clue')));
});

test('Emry : texte anglais rangé dans l’impression française, repris ailleurs', async () => {
  const { fr } = await frenchFor(en('Emry, Lurker of the Loch'));
  assert.match(fr.printed_text, /^Affinité pour les artefacts/);
  assert.ok(!fr.__englishText);
});
test('Ravager : impression française incomplète complétée', async () => {
  const { fr } = await frenchFor(en('Arcbound Ravager'));
  assert.ok(fr.printed_type_line && fr.printed_text);
});
test('carte jamais imprimée en français : signalée, puis traduction utilisée', async () => {
  const card = en('Lantern Archivist');
  const { fr } = await frenchFor(card);
  assert.ok(fr.__noFrench && fr.__englishText);
  assert.equal(fr.flavor_text, undefined);
  const { found } = readTranslations('```json\n[{"id":"lan","faces":[{"name":"Archiviste à la lanterne","type":"Créature : humain et sorcier","text":"Texte.\\n{T} : Piochez."}]}]\n```', [card]);
  const mine = await frenchFor(card, found.lan);
  assert.equal(mine.fr.printed_name, 'Archiviste à la lanterne');
  assert.equal(mine.fr.printed_text, 'Texte.\n{T} : Piochez.');
  assert.ok(!mine.fr.__englishText && mine.fr.__translated);
});
test('jeton sans texte : rien à traduire', async () => {
  const { fr } = await frenchFor(en('Human Soldier'));
  assert.ok(!fr.__englishText);
  assert.equal(fr.printed_name, 'Humain et soldat');
});
test('ligne de type reconstituée', async () => {
  assert.deepEqual(await rebuildFrenchTypeLine('Token Creature — Human Soldier', frenchTypes), { line: 'Créature-jeton : humain et soldat', complete: true });
});

test('traduction : demande et contrôle de la réponse', () => {
  const card = en('Lantern Archivist');
  assert.ok(translationRequest([card]).includes('"id": "lan"'));
  assert.throws(() => readTranslations('désolé', [card]), /illisible/);
  assert.throws(() => readTranslations('[{"id":"lan","faces":[{"name":"x"', [card]), /incomplète|illisible/);
  assert.throws(() => readTranslations('[{"id":"autre","faces":[{"name":"x","text":"y"}]}]', [card]), /Aucune/);
  const { warnings } = readTranslations('[{"id":"lan","faces":[{"name":"x","type":"y","text":"sans symbole"}]}]', [card]);
  assert.match(warnings[0], /symboles/);
});

test('retouches : seul le texte suit une autre illustration', () => {
  assert.deepEqual(wordingOnly({ text: { rules: { text: 'a', fontSize: 3 }, title: { fontSize: 2 } }, art: { x: 1, y: 1, w: 1 } }), { text: { rules: { text: 'a' } } });
  assert.equal(wordingOnly({ art: { x: 1, y: 1, w: 1 } }), undefined);
});
test('liste entière : ce qui demande une vérification', () => {
  assert.deepEqual(reviewReasons(['Texte raccourci au-dessus de la force/endurance'], [{ label: 'Texte', pt: 8 }]), []);
  assert.equal(reviewReasons(['Texte français absent chez Scryfall : texte anglais affiché, à traduire'], [{ label: 'Texte', pt: 5.9 }]).length, 2);
});
