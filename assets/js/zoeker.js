// zoeker.js — stations zoeken en suggesties voor het doelstation, zonder DOM.
// Gebruikt door het zoekveld voor het doelstation en door de Stations-tab.

import { getState, getStationByCode } from './state.js';
import { keuzeStations, keuzeTijden } from './weergave.js';

/** Hoeveel eerder gekozen doelstations we op het apparaat onthouden. */
export const MAX_RECENT = 5;

/** Kleine letters, zonder accenten; leestekens worden een spatie, een apostrof vervalt. */
export function normaliseer(tekst) {
    return String(tekst ?? '')
        .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/['’‘`´]/g, '')
        .replace(/[^a-z0-9]+/g, ' ')
        .trim();
}

let netwerkBron = null;
let netwerk = new Set();

/** Codes van alle stations waar de app een route over kan rekenen. */
export function netwerkCodes() {
    const { trajectories } = getState();
    if (trajectories !== netwerkBron) {
        netwerkBron = trajectories;
        netwerk = new Set(Object.values(trajectories || {}).flat());
    }
    return netwerk;
}

/**
 * Afkortingen en plaatsnamen zoals de groep ze schrijft, met dezelfde
 * betekenis als in een spotbericht: 'rh' is Rheine, 'rotterdam' is Rtd.
 * 'nl' blijft weg: dat is in een bericht een richting, geen station.
 */
let aliasBron = null;
let aliassen = new Map();
function zoekAliassen() {
    const bron = getState().aliassen;
    if (bron !== aliasBron) {
        aliasBron = bron;
        aliassen = new Map(Object.entries({ ...bron?.plaatsen, ...bron?.afkortingen, ...bron?.codes })
            .filter(([naam]) => naam !== 'nl')
            .map(([naam, code]) => [normaliseer(naam), code]));
    }
    return aliassen;
}

/** Grote stations eerst bij een gelijke treffer; aansluitingen zonder type als laatste. */
function gewicht({ type }) {
    if (!type) return 3;
    if (/mega|knooppuntIntercity/i.test(type)) return 0;
    return /^intercity/i.test(type) ? 1 : 2;
}

let indexBron = null;
let index = [];

/** Per station de genormaliseerde zoektermen; eenmalig per stationslijst. */
function zoekIndex() {
    const { stations } = getState();
    if (stations !== indexBron) {
        indexBron = stations;
        index = stations.filter(s => s.code).map(station => ({
            station,
            code: normaliseer(station.code),
            // Ook de korte namen: "Den Bosch" staat alleen daar
            namen: [...new Set([station.name_long, station.name_medium, station.name_short].map(normaliseer))].filter(Boolean)
        }));
    }
    return index;
}

/** Hoe goed past een station bij de zoekvraag? Lager is beter, null is geen match. */
function rang({ code, namen }, vraag, woorden) {
    if (code === vraag) return 0;
    if (namen.includes(vraag)) return 1;
    if (namen.some(n => n.startsWith(vraag))) return 2;
    if (code.startsWith(vraag)) return 3;
    // Aan elkaar geschreven: "denbosch", "badbentheim"
    const aaneen = vraag.replaceAll(' ', '');
    if (aaneen.length > 3 && namen.some(n => n.replaceAll(' ', '').startsWith(aaneen))) return 3.5;
    // Elk getypt woord is het begin van een woord in de naam: "amersf goed"
    if (namen.some(n => {
        const delen = n.split(' ');
        return woorden.every(w => delen.some(d => d.startsWith(w)));
    })) return 4;
    if (vraag.length > 1 && namen.some(n => n.includes(vraag))) return 5;
    return null;
}

/**
 * Zoekt stations op afkorting of naam: eerst de exacte code, dan de exacte
 * naam, het begin van de naam, het begin van de code en ten slotte woorden in
 * de naam. Bij gelijke stand gaan stations in `voorrang` (de route van de
 * huidige spot) voor, dan grote stations boven kleine en aansluitingen.
 * Met `alleenNetwerk` gelden ook de afkortingen uit de groep; anders telt ook
 * een stuk midden in de code mee, want dan zoek je iets op.
 * Geeft { resultaten, totaal }; `totaal` is het aantal vóór de afkapping.
 */
export function zoekStations(tekst, { alleenNetwerk = false, max = Infinity, voorrang = [] } = {}) {
    const vraag = normaliseer(tekst).replace(/ cs$/, ' centraal');
    if (!vraag) return { resultaten: [], totaal: 0 };
    const woorden = vraag.split(' ');
    const codes = alleenNetwerk ? netwerkCodes() : null;
    const alias = alleenNetwerk ? zoekAliassen().get(vraag) : null;
    const eerst = new Set(voorrang);
    const gevonden = [];
    for (const item of zoekIndex()) {
        if (codes && !codes.has(item.station.code)) continue;
        let r = item.station.code === alias ? -1 : rang(item, vraag, woorden);
        if (r === null && !alleenNetwerk && vraag.length > 1 && item.code.includes(vraag)) r = 6;
        if (r !== null) gevonden.push({ station: item.station, r });
    }
    gevonden.sort((a, b) => a.r - b.r
        || eerst.has(b.station.code) - eerst.has(a.station.code)
        || gewicht(a.station) - gewicht(b.station)
        || a.station.name_long.localeCompare(b.station.name_long, 'nl'));
    return { resultaten: gevonden.slice(0, max).map(g => g.station), totaal: gevonden.length };
}

/** Zet een gekozen station vooraan in de lijst met eerder gekozen stations. */
export function voegRecentToe(recent, code) {
    if (!code) return recent;
    return [code, ...recent.filter(c => c !== code)].slice(0, MAX_RECENT);
}

/**
 * Leest de bewaarde lijst terug; alles wat geen bekend station is valt weg,
 * want localStorage kan van een oudere versie zijn of met de hand aangepast.
 */
export function leesRecent(json) {
    let lijst;
    try { lijst = JSON.parse(json); } catch (e) { return []; }
    if (!Array.isArray(lijst)) return [];
    return [...new Set(lijst)].filter(c => typeof c === 'string' && getStationByCode(c)?.code === c).slice(0, MAX_RECENT);
}

/**
 * Wat het zoekveld laat zien zolang er nog niets getypt is: stations op de
 * route van de huidige spot (met de verwachte tijd) en eerder gekozen stations.
 */
export function suggesties({ analysis = null, recent = [], nu = new Date(), tijdOp } = {}) {
    const groepen = [];
    const gehad = new Set();
    if (analysis?.journey?.length > 1) {
        const keuzes = keuzeStations(analysis, { nu }), tijden = keuzeTijden(keuzes, tijdOp);
        const items = keuzes.map((s, i) => {
            gehad.add(s.code);
            return { code: s.code, naam: s.name, tijd: tijden[i] };
        });
        if (items.length) groepen.push({ titel: 'Op deze route', items });
    }
    const eerder = recent.filter(c => !gehad.has(c)).map(getStationByCode).filter(Boolean)
        .map(s => ({ code: s.code, naam: s.name_long }));
    if (eerder.length) groepen.push({ titel: 'Eerder gekozen', items: eerder });
    return groepen;
}
