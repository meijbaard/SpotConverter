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
const BEWAAR = 90 * MINUUT;  // zo lang telt de laatste tijd van een vertrokken trein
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

/**
 * Losse staten samen: { moment, staten, perTrein: Map(nummer -> regels) }. Een trein die
 * vertrokken is verdwijnt bij de NS; zijn laatste bekende tijd uit `vorige` blijft staan,
 * anders lijkt hij ineens weer op tijd.
 */
export function maakLive(regels, moment = new Date(), vorige = null) {
    const perTrein = new Map();
    const voegToe = regel => {
        const rij = perTrein.get(regel.nummer) || [];
        if (rij.some(r => r.soort === regel.soort && r.code === regel.code && r.gepland === regel.gepland)) return;
        perTrein.set(regel.nummer, [...rij, regel]);
    };
    regels.flat().forEach(voegToe);
    for (const regel of [...(vorige?.perTrein.values() || [])].flat()) {
        if (regel.echt < +moment + 2 * MINUUT && regel.echt > moment - BEWAAR) voegToe(regel);
    }
    return { moment, staten: new Set(), perTrein };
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

/** De regels die iets zeggen over één deel van een trein, van zeker naar minder zeker. */
function zoeker(regels, { trein }, live) {
    const op = (punt, soort) => regels.find(r => r.punt === punt && r.soort === soort);
    const verderop = punt => regels.filter(r => r.punt > punt).sort((a, b) => a.punt - b.punt)[0];
    const eerder = punt => regels.filter(r => r.punt < punt).sort((a, b) => b.punt - a.punt)[0];
    // Staat hij nog wel bij vertrek maar niet meer bij aankomst, dan is hij al binnen: de
    // vertraging bij vertrek zegt dan niets over zijn aankomst
    const aankomst = punt => {
        const weg = op(punt, 'vertrek');
        if (op(punt, 'aankomst') || !weg || !punt || !live.staten.has(`aankomst/${trein.pad[punt].code}`)) return op(punt, 'aankomst');
        const stilstaan = (trein.pad[punt].vertrek - trein.pad[punt].aankomst) * MINUUT;
        const gepland = weg.gepland - stilstaan;
        return { gepland, echt: Math.max(gepland, Math.min(gepland + weg.echt - weg.gepland, +live.moment)), vervalt: false };
    };
    return {
        aan: punt => aankomst(punt) || op(punt, 'vertrek') || verderop(punt) || eerder(punt),
        weg: punt => op(punt, 'vertrek') || verderop(punt) || op(punt, 'aankomst') || eerder(punt),
        // Een halte verderop zegt minder dan het vertrek hier: daar kan hij tijd ingehaald hebben
        bij: punt => aankomst(punt + 1) || op(punt, 'vertrek') || verderop(punt) || op(punt, 'aankomst') || eerder(punt)
    };
}

/** Een geplande rit uit reizigersRond met de actuele tijden erin. */
export function actueel(rit, live) {
    const eindigtHier = rit.stopt && !rit.volgende;
    const uit = { ...rit, gepland: eindigtHier ? rit.aankomst : rit.vertrek, later: null, vervalt: false, vervaltNa: false, stoptHier: false };
    const delen = rit.delen.map(deel => ({ deel, regels: regelsVan(deel, live) })).filter(d => d.regels.length)
        .map(d => ({ punt: d.deel.punt, zoek: zoeker(d.regels, d.deel, live) }));
    if (!delen.length) return uit;
    // Van twee gekoppelde delen telt het eerste dat nog rijdt
    const kies = wat => {
        const regels = delen.map(d => d.zoek[wat](d.punt));
        return regels.find(r => !r.vervalt) || regels[0];
    };
    const schuif = (tijd, regel) => new Date(+tijd + (regel.vervalt ? 0 : regel.echt - regel.gepland));
    const aan = kies('aan'), weg = kies('weg');
    uit.aankomst = schuif(rit.aankomst, aan);
    uit.vertrek = new Date(Math.max(uit.aankomst, schuif(rit.vertrek, weg)));
    if (rit.volgende) {
        const bij = kies('bij');
        uit.vervaltNa = bij.vervalt || (rit.stopt && weg.vervalt);
        if (rit.bijVolgende) uit.bijVolgende = new Date(Math.max(uit.vertrek, schuif(rit.bijVolgende, bij)));
    }
    if (eindigtHier) uit.vervalt = aan.vervalt;
    else {
        uit.vervalt = weg.vervalt && (!rit.stopt || !rit.vorige || aan.vervalt);
        // Hij komt wel binnen maar rijdt vandaag niet verder
        uit.stoptHier = weg.vervalt && !uit.vervalt;
        if (uit.stoptHier) { uit.gepland = rit.aankomst; uit.vertrek = uit.aankomst; }
    }
    uit.later = Math.floor(((eindigtHier || uit.stoptHier ? uit.aankomst : uit.vertrek) - uit.gepland) / MINUUT);
    return uit;
}

/**
 * Welke staten nodig zijn voor de treinen in de lijst: vertrek en aankomst op het station
 * zelf, en voor treinen die er doorrijden de aankomst op hun volgende halte. Treinen die
 * dezelfde kant op gaan als de goederentrein (`zelfdeKant`) gaan voor: die tellen in het oordeel.
 */
export function nodigeStaten(ritten, code, zelfdeKant = () => false) {
    const nodig = new Map();
    const haltes = new Map();
    for (const rit of ritten) {
        if (rit.stopt) for (const soort of ['vertrek', 'aankomst']) nodig.set(`${soort}/${code}`, { soort, code });
        else for (const { trein, punt } of rit.delen) {
            const halte = trein.pad.slice(punt + 1).find(p => p.stopt)?.code;
            if (halte) haltes.set(halte, (haltes.get(halte) || 0) + (zelfdeKant(rit) ? 1000 : 1));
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
export async function haalLive(staten, { haal = fetch, nu = Date.now, vorige = null } = {}) {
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
    if (!goed.some(staat => staat.length)) return null;
    const live = maakLive(goed, new Date(nu()), vorige);
    staten.forEach(({ soort, code }, i) => { if (Array.isArray(uitkomst[i])) live.staten.add(`${soort}/${code}`); });
    return live;
}

/** Zijn deze tijden nog actueel? */
export const isVers = (live, nu = Date.now()) => !!live && nu - live.moment < HOUDBAAR;

/** Alleen voor tests. */
export const vergeetStoring = () => { stilTot = 0; };
