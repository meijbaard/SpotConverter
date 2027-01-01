// beelden.js — kiest de tekeningen bij een spot: de loc of locs in de kleur van de
// vervoerder, met wagons die bij de lading passen. Zonder DOM.
import { getState } from './state.js';

const WAGONS = 4;
const alsLijst = x => (Array.isArray(x) ? x : x ? [x] : []);

/**
 * De tekening van één loc. Staat de kleur of de eigenaar in het bericht ("witte",
 * "ELL", "Railpool"), dan gaat die voor op de vervoerder: die rijdt vaak met een
 * gehuurde loc. Daarna een bekende nummerreeks (193 3xx is rood) en de gewone kleur.
 */
function locBeeld(loc, { carrier, originalMessage = '' }, db) {
    const nummer = loc.replace(/[\s-]|\(.*\)/g, '');
    if (db.exact?.[nummer]) return db.exact[nummer];
    const langste = bron => Object.keys(bron || {}).sort((a, b) => b.length - a.length).find(s => nummer.startsWith(s));
    let serie = langste({ ...db.types, ...db.zelfdeAls });
    serie = db.zelfdeAls?.[serie] || serie;
    const keuze = db.types?.[serie];
    if (!keuze) return db.default;
    if (typeof keuze === 'string') return keuze;
    const genoemd = Object.keys(keuze.genoemd || {}).find(woord => new RegExp(`(?<!\\p{L})(?:${woord})(?!\\p{L})`, 'iu').test(originalMessage));
    const reeks = langste(keuze.reeks);
    return keuze.genoemd?.[genoemd] || keuze.vervoerder?.[carrier] || keuze.reeks?.[reeks] || keuze.anders;
}

/** De bestandsnamen in assets/images, van voor naar achter. */
export function treinBeelden(parsed, db = getState().materieelDatabase || {}) {
    // Een treinstel heeft zijn eigen tekening en geen wagons
    const stel = parsed.stock && db.namen?.[parsed.stock.toLowerCase()];
    if (stel) return [stel];

    const locs = parsed.locomotive ? parsed.locomotive.split(/\s*\+\s*/).map(loc => locBeeld(loc, parsed, db)) : [db.default];
    if (parsed.llt) return locs.filter(Boolean);
    const soort = Object.keys(db.ladingwoorden || {}).find(s => new RegExp(db.ladingwoorden[s], 'i').test(parsed.cargoRaw || '')) || parsed.cargo;
    const wagons = alsLijst(db.wagons?.[soort]);
    return [...locs, ...(wagons.length ? Array.from({ length: WAGONS }, (_, i) => wagons[i % wagons.length]) : [])].filter(Boolean);
}

/** Alle tekeningen waar materieel.json naar verwijst, voor de offline opslag. */
export function alleBeelden(db) {
    const verzamel = x => (typeof x === 'string' ? [x] : Object.values(x || {}).flatMap(verzamel));
    return [...new Set([db.exact, db.types, db.namen, db.wagons, db.default].flatMap(verzamel))];
}
