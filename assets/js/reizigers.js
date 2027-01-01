// reizigers.js — geplande reizigerstreinen naast een goederentrein.
//
// Bron is reizigerspatroon.json (treindienst van het NDOV Loket, zie reizigers/). Waar
// een trein doorrijdt staat geen tijd in de dienstregeling; die wordt naar rato van de
// afstand tussen twee haltes berekend. Met actuele tijden erbij (live.js) schuift een
// vertraagde trein mee en telt een uitgevallen trein niet. Zonder DOM.
import { getState } from './state.js';
import { findFullTrajectory } from './routing.js';
import { actueel, nodigeStaten } from './live.js';

// Minuten tussen twee treinen op hetzelfde spoor. De dienstregeling kent alleen hele
// minuten en de bekende goederenpaden zitten zelf tot 2 minuten van een reizigerstrein,
// dus pas daaronder is het echt te krap.
const TE_KRAP = 2;
const RUIM = 5;
const ZEKER = 10;             // zo lang na de spot is een berekende tijd nog hard genoeg
const DOORRIJDEN = 1.8;       // km per minuut, alleen voor en na de haltes op ons net
const MINUUT = 60000;

const dagSleutel = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const km = (a, b) => { const m = getState().distanceMatrix; return m[a]?.[b] || m[b]?.[a] || 0; };

/** Hemelsbreed in kilometers, of null zonder coördinaten. */
function hemelsbreed(a, b) {
    const p = getState().stationCoords?.[a], q = getState().stationCoords?.[b];
    if (!p || !q) return null;
    return 111.2 * Math.hypot(p.lat - q.lat, (p.lon - q.lon) * Math.cos(p.lat * Math.PI / 180));
}

/**
 * De aansluitingen op ons net tussen twee punten uit de dienstregeling, met de lengte.
 * De dienstregeling noemt de stations onderweg zelf. Staat er op onze route één die hij
 * hier niet noemt, of is onze route een grote omweg, dan rijdt de trein anders
 * (hogesnelheidslijn, grensspoor, verbindingsboog) en komt er niets tussen.
 */
function tussenstuk(a, b, bekend) {
    // Reizigerstreinen rijden juist ook over de lijnen die goederentreinen mijden
    const route = findFullTrajectory([a, b], { negeerMijden: true })?.stations;
    const recht = hemelsbreed(a, b);
    if (route) {
        const delen = route.slice(1).map((code, i) => km(route[i], code) || 1);
        const lengte = delen.reduce((som, d) => som + d, 0);
        const genoemd = !route.slice(1, -1).some(code => bekend.has(code));
        if (route.length === 2 || (genoemd && (recht === null || lengte <= 1.85 * recht))) return { tussen: route.slice(1, -1), delen };
    }
    return { tussen: [], delen: [recht ? recht * 1.1 : 5] };
}

/** Zet het compacte bestand om naar treinen die op station te vinden zijn; null als het niet klopt. */
export function leesPatroon(data) {
    if (!Array.isArray(data?.treinen) || !Array.isArray(data.routes) || !Array.isArray(data.dagen)) return null;
    const net = new Set(Object.values(getState().trajectories).flat());
    const bekend = new Set(data.stations);
    const stukken = new Map();
    const perStation = new Map();
    for (const [naam, routeNr, tijden, ritten, nummers] of data.treinen) {
        const route = data.routes[routeNr].map(nr => ({ code: data.stations[nr < 0 ? -nr - 1 : nr], stopt: nr >= 0 }));
        const trein = { soort: data.namen[naam][0], vervoerder: data.namen[naam][1], eindpunt: route.at(-1).code, ritten, nummers: nummers || [] };
        trein.pad = bouwPad(route, tijden, net, bekend, stukken);
        trein.pad.forEach((punt, i) => {
            if (punt.aankomst === null) return;
            if (!perStation.has(punt.code)) perStation.set(punt.code, []);
            perStation.get(punt.code).push([trein, i]);
        });
    }
    return { dagen: data.dagen, plaatsen: data.plaatsen || {}, perStation };
}

/**
 * Alle stations op ons net die een trein aandoet of passeert, met minuten vanaf zijn
 * vertrek. Stopt hij nergens op ons net, dan blijft de tijd leeg (null).
 */
function bouwPad(route, tijden, net, bekend, stukken) {
    let n = 0, t = 0;
    const punten = route.map(({ code, stopt }, i) => {
        if (!stopt) return { code, stopt, aankomst: null, vertrek: null };
        if (i) { t += tijden[n++]; }
        const aankomst = t;
        if (i) { t += tijden[n++]; }
        return { code, stopt, aankomst, vertrek: t };
    }).filter(p => net.has(p.code));

    // `km` is de afstand vanaf het eerste punt
    const pad = [];
    for (const punt of punten) {
        const vorige = pad.at(-1);
        let bij = vorige?.km ?? 0;
        if (vorige) {
            const sleutel = `${vorige.code}|${punt.code}`;
            if (!stukken.has(sleutel)) stukken.set(sleutel, tussenstuk(vorige.code, punt.code, bekend));
            const { tussen, delen } = stukken.get(sleutel);
            tussen.forEach((code, i) => pad.push({ code, stopt: false, aankomst: null, vertrek: null, km: bij += delen[i] }));
            bij += delen.at(-1);
        }
        pad.push({ ...punt, km: bij });
    }

    // Doorrijtijden naar rato van de afstand
    let halte = -1;
    pad.forEach((punt, i) => {
        if (!punt.stopt) return;
        for (let j = halte + 1; halte >= 0 && j < i; j++) {
            const deel = (pad[j].km - pad[halte].km) / (punt.km - pad[halte].km);
            pad[j].aankomst = pad[j].vertrek = pad[halte].vertrek + (punt.aankomst - pad[halte].vertrek) * deel;
        }
        halte = i;
    });
    // Komt hij van ver of gaat hij ver door (ICE, Eurostar), dan op een gewone snelheid
    const eerste = pad.findIndex(p => p.stopt);
    pad.forEach((punt, i) => {
        if (eerste < 0 || (i >= eerste && i <= halte)) return;
        const bij = i < eerste ? pad[eerste].aankomst : pad[halte].vertrek;
        punt.geschat = true;
        punt.aankomst = punt.vertrek = bij + (punt.km - pad[i < eerste ? eerste : halte].km) / DOORRIJDEN;
    });
    return pad;
}

/** Staat deze dag in het bestand? In de nacht telt ook de dienst van de dag ervoor. */
export const heeftDag = (patroon, moment) => !!patroon?.dagen.includes(dagSleutel(moment))
    && (moment.getHours() >= 4 || patroon.dagen.includes(dagSleutel(new Date(moment.getFullYear(), moment.getMonth(), moment.getDate() - 1))));

/** Op hoeveel stations stoppen twee ritten op dezelfde minuut? */
function samenOp(a, b) {
    const tijden = new Set(a.trein.pad.filter(p => p.stopt).map(p => `${p.code}${a.start + p.vertrek}`));
    return b.trein.pad.filter(p => p.stopt && tijden.has(`${p.code}${b.start + p.vertrek}`)).length;
}

const LAAT = 90;   // zoveel minuten eerder gepland kan een vertraagde trein nog komen

/**
 * Reizigerstreinen die tussen twee momenten op een station stoppen of erlangs rijden,
 * op tijd gesorteerd. `aankomst` en `vertrek` zijn Dates; bij doorrijden zijn ze gelijk.
 * Met `live` (zie live.js) zijn het de actuele tijden; `gepland` is dan het vertrek
 * volgens de dienstregeling, `later` het aantal minuten verschil (null = geen actuele
 * tijd bekend). `vervalt`: hij komt hier niet; `stoptHier`: hij komt wel maar rijdt niet
 * verder; `vervaltNa`: hij rijdt niet op het volgende baanvak.
 */
export function reizigersRond(patroon, code, van, tot, live = null) {
    if (live) {
        const ruim = reizigersRond(patroon, code, new Date(van - LAAT * MINUUT), tot);
        return ruim.map(rit => actueel(rit, live)).filter(r => r.vertrek >= van && r.aankomst <= tot).sort((a, b) => a.vertrek - b.vertrek);
    }
    const gevonden = new Map();
    // Ook de dag ervoor: een rit van 24:30 hoort bij de dienst van gisteren
    for (const terug of [1, 0]) {
        const dag = new Date(van.getFullYear(), van.getMonth(), van.getDate() - terug);
        // Loopt het venster over middernacht, dan hoort de tweede dag er ook bij
        for (let d = dag; d <= tot; d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1)) {
            if (terug && d > dag) break;
            const bit = patroon.dagen.indexOf(dagSleutel(d));
            if (bit < 0) continue;
            // De klok, niet de verstreken tijd: als de klok verspringt scheelt dat een uur
            const moment = minuut => new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, Math.round(minuut * 60));
            for (const [trein, i] of patroon.perStation.get(code) || []) {
                const punt = trein.pad[i];
                for (let r = 0; r < trein.ritten.length; r += 2) {
                    if (!(trein.ritten[r + 1] >> bit & 1)) continue;
                    const vertrek = moment(trein.ritten[r] + punt.vertrek);
                    const aankomst = moment(trein.ritten[r] + punt.aankomst);
                    if (vertrek < van || aankomst > tot) continue;
                    const volgende = trein.pad[i + 1];
                    const vorige = trein.pad[i - 1];
                    const rit = {
                        soort: trein.soort, vervoerder: trein.vervoerder, aankomst, vertrek, stopt: punt.stopt,
                        vorige: vorige?.code || null, volgende: volgende?.code || null,
                        bijVolgende: volgende && volgende.aankomst !== null ? moment(trein.ritten[r] + volgende.aankomst) : null,
                        eindpunten: [trein.eindpunt], geschat: !!(punt.geschat || volgende?.geschat),
                        delen: [{ trein, punt: i, nummers: [trein.nummers[r / 2] ?? []].flat(), moment: m => moment(trein.ritten[r] + m) }]
                    };
                    // Twee delen die hier samen rijden zijn één trein met twee bestemmingen;
                    // alleen tegelijk vertrekken van hetzelfde station is niet genoeg
                    const sleutel = [rit.soort, +vertrek, +aankomst, rit.vorige, rit.volgende].join('|');
                    if (!gevonden.has(sleutel)) gevonden.set(sleutel, []);
                    const deel = { trein, start: trein.ritten[r] };
                    const al = gevonden.get(sleutel).find(x => samenOp(x.deel, deel) > 2)?.rit;
                    if (!al) gevonden.get(sleutel).push({ deel, rit });
                    else {
                        if (!al.eindpunten.includes(trein.eindpunt)) al.eindpunten.push(trein.eindpunt);
                        al.delen.push(...rit.delen);
                    }
                }
            }
        }
    }
    return [...gevonden.values()].flat().map(x => x.rit).sort((a, b) => a.vertrek - b.vertrek);
}

/** Ligt dit baanvak in de lijst met gewoon dubbelspoor (baanvakken.json)? */
export const isDubbelspoor = (baanvakken, a, b) => (baanvakken?.dubbelspoor || []).some(rij => {
    const i = rij.indexOf(a);
    return i >= 0 && (rij[i + 1] === b || rij[i - 1] === b);
});

/** Kleinste tijd in minuten tot een reizigerstrein in dezelfde richting op het baanvak i → i+1. */
function krapsteOp(patroon, journey, i, live) {
    const a = journey[i], b = journey[i + 1];
    const weg = a.finalTime.getTime() + (a.kopMinuten || 0) * MINUUT;
    const aan = b.finalTime.getTime() - (b.waitTime || 0) * MINUUT;
    let krapst = null;
    for (const trein of reizigersRond(patroon, a.code, new Date(weg - 30 * MINUUT), new Date(aan + 30 * MINUUT), live)) {
        if (trein.volgende !== b.code || !trein.bijVolgende || trein.vervaltNa) continue;
        const bijA = (trein.vertrek - weg) / MINUUT;
        const bijB = (trein.bijVolgende - aan) / MINUUT;
        // Wisselen ze onderweg van volgorde, dan haalt de een de ander in
        const inhalen = bijA * bijB <= 0;
        const marge = inhalen ? 0 : Math.round(Math.min(Math.abs(bijA), Math.abs(bijB)));
        if (!krapst || marge < krapst.marge) krapst = { marge, trein, ervoor: bijA < 0, van: a.name, naar: b.name };
    }
    return krapst;
}

/**
 * Past de goederentrein rond station `index` van de reis tussen de reizigerstreinen in
 * dezelfde richting? Alleen waar de tijd zeker genoeg is: op een bekend pad of kort na
 * de spot, en alleen op gewoon dubbelspoor. Anders null. Is de trein nog niet gezien
 * (`gezien` uit), dan telt alleen het bekende pad.
 * { oordeel: 'ruim' | 'krap' | 'te-krap', marge, trein, ervoor, van, naar }; het baanvak
 * van-naar is waar het het krapst is. Zonder trein is marge null.
 */
export function beoordeelDoorkomst(patroon, baanvakken, journey, index, gezien = true, live = null) {
    const zeker = s => (s.pad?.opSlot && !s.pad.verouderd) || (gezien && s.finalTime - journey[0].finalTime <= ZEKER * MINUUT);
    const vakken = [index - 1, index].filter(i => i >= 0 && i + 1 < journey.length
        && zeker(journey[i]) && zeker(journey[i + 1]) && heeftDag(patroon, journey[i].finalTime)
        && isDubbelspoor(baanvakken, journey[i].code, journey[i + 1].code));
    if (!vakken.length) return null;
    const krapst = vakken.map(i => krapsteOp(patroon, journey, i, live)).filter(Boolean).sort((a, b) => a.marge - b.marge)[0];
    // Een trein die hier nergens stopt heeft zelf geen zekere tijd
    if (krapst?.trein.geschat && krapst.marge < RUIM) return null;
    if (!krapst) return { oordeel: 'ruim', marge: null, trein: null };
    krapst.trein.namen = krapst.trein.eindpunten.map(c => patroon.plaatsen[c] || null);
    return { oordeel: krapst.marge < TE_KRAP ? 'te-krap' : krapst.marge < RUIM ? 'krap' : 'ruim', ...krapst };
}

const VOOR = 15, NA = 20, HOOGUIT = 8;

/** Gaat deze trein dezelfde kant op als de goederentrein? */
const rijdtMee = (t, journey, index) => !!(t.volgende && t.volgende === journey[index + 1]?.code) || !!(t.vorige && t.vorige === journey[index - 1]?.code);

/** Welke vertrek- en aankomststaten de lijst rond station `index` actueel maken. */
export function liveStaten(patroon, journey, index) {
    const { code, finalTime } = journey[index];
    const zelfdeKant = rit => rijdtMee(rit, journey, index);
    return nodigeStaten(reizigersRond(patroon, code, new Date(finalTime - 45 * MINUUT), new Date(+finalTime + 30 * MINUUT)), code, zelfdeKant);
}

/**
 * De lijst rond de doorkomst op station `index`: hooguit acht treinen die er het dichtst
 * bij zitten, met de goederentrein zelf ertussen. null als de dag of het station ontbreekt.
 */
export function doorkomstLijst(patroon, baanvakken, journey, index, gezien = true, live = null) {
    const station = journey[index];
    if (!station || !heeftDag(patroon, station.finalTime) || !patroon.perStation.has(station.code)) return null;
    const hier = station.finalTime;
    const alle = reizigersRond(patroon, station.code, new Date(hier - VOOR * MINUUT), new Date(+hier + NA * MINUUT), live)
        .map(t => ({ ...t, tijd: t.vervalt ? t.gepland : !t.stoptHier && (t.volgende || !t.stopt) ? t.vertrek : t.aankomst }))
        .filter(t => t.tijd >= hier - VOOR * MINUUT && t.tijd <= +hier + NA * MINUUT);
    const treinen = [...alle].sort((a, b) => Math.abs(a.tijd - hier) - Math.abs(b.tijd - hier)).slice(0, HOOGUIT)
        .map(t => ({
            ...t,
            namen: t.eindpunten.map(c => patroon.plaatsen[c] || null),
            zelfdeKant: rijdtMee(t, journey, index)
        }));
    return {
        treinen: [...treinen, { goederen: true, tijd: hier }].sort((a, b) => a.tijd - b.tijd || (a.goederen ? 1 : -1)),
        meer: alle.length - treinen.length,
        oordeel: beoordeelDoorkomst(patroon, baanvakken, journey, index, gezien, live),
        live: live ? live.moment : null
    };
}
