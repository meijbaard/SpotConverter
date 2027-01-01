// live.js — actuele vertrek- en aankomsttijden van de NS naast de dienstregeling.
//
// De server vraagt ze op (docker/nginx.conf, /live/); de browser praat nooit zelf met de
// NS en kent de sleutel niet. Op een plek zonder dat doorgeefluik (GitHub Pages) of zonder
// sleutel blijft de geplande dienstregeling staan. Zonder DOM.

const MINUUT = 60000;
const VOORUIT = 85;          // zo ver kijkt de NS vooruit
const TERUG = 20;            // tot zo lang na de doorkomst verandert er nog iets in de lijst
const EXTRA_STATIONS = 3;    // haltes verderop, voor treinen die hier doorrijden
const HOUDBAAR = 3 * MINUUT; // oudere tijden zijn niet meer actueel
const PAUZE = 5 * MINUUT;    // na een storing of zonder sleutel
const WACHT = 8000;          // ms per verzoek

/** Heeft ophalen zin? Alleen als de trein binnenkort langskomt of net geweest is. */
export const isNabij = (moment, nu = new Date()) => moment - nu <= VOORUIT * MINUUT && nu - moment <= TERUG * MINUUT;

/** '2027-01-01T12:49:00+0100' naar milliseconden; Safari wil een dubbele punt in de zone. */
const tijdstip = tekst => Date.parse(String(tekst).replace(/([+-]\d\d)(\d\d)$/, '$1:$2'));

/** Antwoord van de NS naar { nummer, soort, code, gepland, echt, vervalt }. */
export function leesStaat(data, soort, code) {
    const rijen = data?.payload?.[soort === 'vertrek' ? 'departures' : 'arrivals'];
    if (!Array.isArray(rijen)) return null;
    return rijen.map(r => {
        const gepland = tijdstip(r.plannedDateTime);
        return { nummer: Number(r.product?.number), soort, code, gepland, echt: tijdstip(r.actualDateTime) || gepland, vervalt: r.cancelled === true };
    }).filter(r => r.nummer && r.gepland);
}

/** Losse staten samen: { moment, perTrein: Map(nummer -> regels) }. */
export function maakLive(staten, moment = new Date()) {
    const perTrein = new Map();
    for (const regel of staten.flat()) {
        if (!perTrein.has(regel.nummer)) perTrein.set(regel.nummer, []);
        perTrein.get(regel.nummer).push(regel);
    }
    return { moment, perTrein };
}

/**
 * De regels van één rit, elk met de plek op zijn pad. De geplande tijd moet kloppen:
 * hetzelfde nummer rijdt morgen weer.
 */
function regelsVan({ trein, nummers, moment }, live) {
    return nummers.flatMap(n => live.perTrein.get(n) || []).flatMap(regel => {
        const punt = trein.pad.findIndex(p => p.code === regel.code && p.stopt
            && +moment(regel.soort === 'vertrek' ? p.vertrek : p.aankomst) === regel.gepland);
        return punt < 0 ? [] : [{ ...regel, punt }];
    });
}

/**
 * De regel die het meest zegt over `soort` op plek `punt`: die van het station zelf,
 * anders van de eerstvolgende halte (daar staat een verwachting), anders van de vorige.
 */
function besteRegel(regels, punt, soort) {
    const plek = r => r.punt * 2 + (r.soort === 'vertrek' ? 1 : 0);
    const hier = punt * 2 + (soort === 'vertrek' ? 1 : 0);
    const gesorteerd = [...regels].sort((a, b) => plek(a) - plek(b));
    return gesorteerd.find(r => plek(r) === hier)
        || gesorteerd.find(r => r.punt === punt)
        || gesorteerd.find(r => plek(r) > hier)
        || gesorteerd.at(-1);
}

/** Een geplande rit uit reizigersRond met de actuele tijden erin. */
export function actueel(rit, live) {
    const uit = { ...rit, gepland: rit.volgende || !rit.stopt ? rit.vertrek : rit.aankomst, later: null, vervalt: false, vervaltNa: false };
    // Van twee gekoppelde delen telt het eerste dat nog rijdt
    const delen = rit.delen.map(deel => ({ punt: deel.punt, regels: regelsVan(deel, live) })).filter(d => d.regels.length);
    if (!delen.length) return uit;
    const kies = (stap, soort) => {
        const regels = delen.map(d => besteRegel(d.regels, d.punt + stap, soort));
        return regels.find(r => !r.vervalt) || regels[0];
    };
    const schuif = (tijd, regel) => tijd && new Date(+tijd + (regel.vervalt ? 0 : regel.echt - regel.gepland));
    const aan = kies(0, 'aankomst'), weg = kies(0, 'vertrek'), bij = kies(1, 'aankomst');
    uit.aankomst = schuif(rit.aankomst, aan);
    uit.vertrek = new Date(Math.max(uit.aankomst, schuif(rit.vertrek, weg)));
    if (rit.volgende) uit.bijVolgende = schuif(rit.bijVolgende, bij);
    const hier = rit.volgende || !rit.stopt ? weg : aan;
    uit.vervalt = hier.vervalt;
    uit.vervaltNa = !!rit.volgende && bij.vervalt;
    uit.later = Math.floor(((rit.volgende || !rit.stopt ? uit.vertrek : uit.aankomst) - uit.gepland) / MINUUT);
    return uit;
}

/**
 * Welke staten nodig zijn voor de treinen in de lijst: vertrek en aankomst op het station
 * zelf, en voor treinen die er doorrijden de aankomst op hun volgende halte.
 */
export function nodigeStaten(ritten, code) {
    const nodig = new Map();
    const haltes = new Map();
    for (const rit of ritten) {
        if (rit.stopt) for (const soort of ['vertrek', 'aankomst']) nodig.set(`${soort}/${code}`, { soort, code });
        else for (const { trein, punt } of rit.delen) {
            const halte = trein.pad.slice(punt + 1).find(p => p.stopt)?.code;
            if (halte) haltes.set(halte, (haltes.get(halte) || 0) + 1);
        }
    }
    const vaakst = [...haltes].sort((a, b) => b[1] - a[1]).slice(0, EXTRA_STATIONS);
    return [...nodig.values(), ...vaakst.map(([halte]) => ({ soort: 'aankomst', code: halte }))];
}

let stilTot = 0; // na een mislukking even niet, zonder doorgeefluik nooit meer

/**
 * Haalt de staten op. null als er nu geen actuele tijden zijn. Eén mislukt station laat
 * de andere staan.
 */
export async function haalLive(staten, { haal = fetch, nu = Date.now } = {}) {
    if (!staten.length || nu() < stilTot) return null;
    const uitkomst = await Promise.all(staten.map(async ({ soort, code }) => {
        const stop = new AbortController();
        const klok = setTimeout(() => stop.abort(), WACHT);
        try {
            const antwoord = await haal(`live/${soort}/${encodeURIComponent(code)}`, { signal: stop.signal, cache: 'no-store' });
            if (antwoord.status === 204) return []; // station dat de NS niet kent
            if (!antwoord.ok) return antwoord.status;
            return leesStaat(await antwoord.json(), soort, code);
        } catch {
            return null; // geen bereik of te traag: de volgende keer gewoon weer
        } finally {
            clearTimeout(klok);
        }
    }));
    if (uitkomst.includes(404)) stilTot = Infinity;
    else if (uitkomst.every(u => !Array.isArray(u)) && uitkomst.some(u => u !== null)) stilTot = nu() + PAUZE;
    const goed = uitkomst.filter(Array.isArray);
    return goed.some(staat => staat.length) ? maakLive(goed, new Date(nu())) : null;
}

/** Zijn deze tijden nog actueel? */
export const isVers = (live, nu = Date.now()) => !!live && nu - live.moment < HOUDBAAR;

/** Alleen voor tests. */
export const vergeetStoring = () => { stilTot = 0; };
