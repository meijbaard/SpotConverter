#!/usr/bin/env node
// backtest.mjs — herhaalbare meetlat voor de voorspelmotor.
//
// Leest een WhatsApp-groepsexport (_chat.txt, buiten de repo), haalt elk
// bericht door de echte app-code (parser.js + routing.js) en meet:
//   a. parserdekking: welk deel van de spotberichten levert een reis op,
//      en waarom de rest niet;
//   b. lussen: reizen waarin een station twee keer voorkomt;
//   c. nauwkeurigheid op strikte locketens: dezelfde locomotief is later op
//      dezelfde dag elders opnieuw gemeld — hoe ver zat de voorspelling
//      vanuit de eerste melding ernaast;
//   d. een placebocontrole: dezelfde koppelregel tegen een andere dag;
//   e. padminuten per station en richting op de Bentheimroute en Gooilijn;
//   f. grenspassage: hoe lang treinen uit Duitsland in Bad Bentheim blijven
//      staan, en welke rekenregel dat het best voorspelt;
//   g. route per lading: via Zutphen/Arnhem of via Amersfoort;
//   h. vervolgmeldingen: koppelt de radar de goede meldingen aan elkaar als het
//      locnummer verborgen is?
//
// Privacy: de afzender wordt bij het inlezen weggegooid en de berichttekst
// wordt na het parsen niet bewaard. De uitvoer bestaat alleen uit aggregaten.
//
// Gebruik: node chatmining/backtest.mjs /pad/naar/_chat.txt [--json]
//                                       [--van=jjjj-mm-dd] [--tot=jjjj-mm-dd]
// Draai dit vóór en na elke wijziging aan routing.js of de datasets en
// vergelijk de tabel onder "Nauwkeurigheid".
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { laadTestData } from '../tests/helpers/data.mjs';
import { getState } from '../assets/js/state.js';
import { parseMessage } from '../assets/js/parser.js';
import { extractObservations, groupTrains } from '../assets/js/radar.js';
import { analyzeTrajectory, bevatTerm } from '../assets/js/routing.js';

// --- Instellingen ------------------------------------------------------------

// Spottijd t.o.v. verzendtijd: een melding hoort kort vóór het verzenden te
// liggen. Meer dan MAX_VOORUIT min ná het verzenden is een verwachting of een
// ander soort tijd; meer dan MAX_TERUG min ervoor is een nabrander waarvan
// de dag niet zeker is. Beide tellen niet mee als waarneming.
export const MAX_VOORUIT_MIN = 10;
export const MAX_TERUG_MIN = 180;

// Een latere melding telt alleen als ze binnen dit venster na de eerste valt
export const MAX_KETEN_MIN = 360;

// Padminuten worden pas getoond vanaf dit aantal waarnemingen
export const MIN_PADWAARNEMINGEN = 30;

// Dagverschuivingen voor de placebocontrole (zelfde loc, andere dag)
export const PLACEBO_DAGEN = [7, 1];

const HOOFDTRAJECT = 'Bentheimroute';
const ZIJTRAJECT_PREFIX = 'Gooilijn-';

// Baanvakgroepen op de Bentheimroute, van oost naar west: de groep loopt tot
// en met het genoemde station. Alles op de Gooilijn voorbij het knooppunt
// heet 'Gooi'.
const BAANVAKGROEPEN = [['Duitsland', 'BH'], ['Twente', 'HON'], ['IJssel-Veluwe', 'AMF']];

// --- Inlezen -----------------------------------------------------------------

// [29-08-2026, 11:55:35] Afzender: tekst — seconden optioneel; de tekst kan
// leeg zijn als het bericht op de volgende regel begint. De afzender loopt tot
// de eerste dubbele punt met een spatie (of U+200E/U+200F, of het regeleinde)
// erachter, zodat een dubbele punt ín de naam ("Ma:rk: tekst") niet als
// scheiding telt en er geen naamfragment in de tekst belandt.
const KOP_RE = /^\[(\d{1,2})-(\d{1,2})-(\d{2,4}),? (\d{1,2}):(\d{2})(?::(\d{2}))?\] (?:[^:]|:(?![ \u200e\u200f]|$))+:\s?(.*)$/;

// Onzichtbare stuurtekens die WhatsApp tussenvoegt (U+200E e.d.)
const STUURTEKENS = /[​‎‏‪-‮⁦-⁩﻿]/g;
const HARDE_SPATIES = /[  ]/g;
const BEWERKT = /<Dit bericht is bewerkt>/g;
// Een regel die als kop begint maar geen afzender heeft (een systeemregel
// als "... heeft iemand toegevoegd"). Die wordt een eigen, leeg
// systeembericht: anders zou de regel, met de naam erin, aan de tekst van het
// vorige bericht vastgeplakt worden. Ligt het moment vóór het vorige bericht,
// dan is het een geciteerde of doorgestuurde melding binnen dat bericht en
// blijft het een vervolgregel (een export loopt op tijd).
const KOP_ACHTIG_RE = /^\[(\d{1,2})-(\d{1,2})-(\d{2,4}),? (\d{1,2}):(\d{2})(?::(\d{2}))?\]/;
const MEDIA = /(?:^|\s)(?:afbeelding|video|sticker|gif|audio|document|contactkaart) weggelaten\s*$/i;
const ALLEEN_SYSTEEM = /^(?:dit bericht is verwijderd|je hebt dit bericht verwijderd|<media weggelaten>|<bijlage: [^>]*>)\.?$/i;

function dagnummer(jaar, maand, dag) {
    return Math.round(Date.UTC(jaar, maand - 1, dag) / 86400000);
}

/** Dagnummer (dagen sinds 1970) terug naar 'jjjj-mm-dd'. */
export function datumVanDagnummer(dagNr) {
    return new Date(dagNr * 86400000).toISOString().slice(0, 10);
}

/**
 * Knipt een WhatsApp-export in berichten. Vervolgregels horen bij het vorige
 * bericht. De afzender wordt niet bewaard. Systeemregels (in iOS-exports
 * herkenbaar aan U+200E direct na de dubbele punt: verwijderd, toegevoegd,
 * beveiligingscode, weggelaten media) krijgen systeem: true.
 */
export function leesExport(tekst) {
    const berichten = [];
    let huidig = null;
    for (const ruw of tekst.split('\n')) {
        const regel = ruw.replace(/\r$/, '');
        // Kopregel: stuurtekens vooraan weg en harde spaties (U+202F voor de
        // tijd in sommige iOS-exports) als gewone spatie
        const kopRegel = regel.replace(/^[‎‏﻿]+/, '').replace(HARDE_SPATIES, ' ');
        const kop = KOP_RE.exec(kopRegel);
        const kopAchtig = kop ? null : KOP_ACHTIG_RE.exec(kopRegel);
        if (kop || kopAchtig) {
            // Het afzenderdeel van de kop wordt niet eens gevangen
            const [, dag, maand, jaarRuw, uur, minuut, seconde, rest] = kop || kopAchtig;
            const jaar = jaarRuw.length <= 2 ? 2000 + Number(jaarRuw) : Number(jaarRuw);
            const dagNr = dagnummer(jaar, Number(maand), Number(dag));
            const verzonden = new Date(jaar, Number(maand) - 1, Number(dag), Number(uur), Number(minuut), Number(seconde || 0));
            // Geciteerde melding zonder afzender, ouder dan het vorige bericht:
            // gewoon een vervolgregel (de regel bevat geen afzendernaam)
            const vorige = berichten[berichten.length - 1];
            if (!kop && vorige && verzonden < vorige.verzonden) {
                if (huidig) huidig.tekst += '\n' + regel;
                continue;
            }
            huidig = {
                datum: datumVanDagnummer(dagNr),
                dagNr,
                verzendMin: Number(uur) * 60 + Number(minuut),
                verzonden,
                // Onleesbare kop: alleen het moment blijft, de rest gaat weg
                systeem: !kop || /^[‎‏]/.test(rest),
                tekst: kop ? rest : ''
            };
            berichten.push(huidig);
            // Vervolgregels van een onleesbare kop horen er ook niet bij
            if (!kop) huidig = null;
        } else if (huidig) {
            huidig.tekst += '\n' + regel;
        }
    }
    for (const bericht of berichten) {
        bericht.tekst = bericht.tekst
            .replace(STUURTEKENS, '')
            .replace(HARDE_SPATIES, ' ')
            .replace(BEWERKT, '')
            .replace(MEDIA, '')
            .split('\n').map(r => r.trimEnd()).join('\n')
            .trim();
        if (!bericht.tekst || ALLEEN_SYSTEEM.test(bericht.tekst)) bericht.systeem = true;
    }
    return berichten;
}

// --- Data en indeling --------------------------------------------------------

let dataGeladen = false;

/** Laadt de echte datasets in de app-state (één keer). */
export function laadData() {
    if (!dataGeladen) {
        laadTestData();
        dataGeladen = true;
    }
}

let indelingCache = null;
let indelingBron = null;

/**
 * Indeling van de as Rheine – Amersfoort – Gooilijn uit trajecten.json:
 * per station een positie die oploopt naar het oosten (volgorde in het
 * traject) en een baanvakgroep. Stations daarbuiten zijn 'overig'.
 */
export function maakIndeling() {
    const { trajectories, stationCoords } = getState();
    if (indelingCache && indelingBron === trajectories) return indelingCache;

    const positie = new Map();
    const groep = new Map();
    const hoofd = trajectories[HOOFDTRAJECT] || [];
    const lon = code => {
        const waarde = Number(stationCoords?.[code]?.lon);
        return Number.isFinite(waarde) ? waarde : null;
    };

    if (hoofd.length) {
        // Staat het traject van oost naar west in het bestand? (nu: ja)
        const lonA = lon(hoofd[0]);
        const lonB = lon(hoofd[hoofd.length - 1]);
        const oostEerst = lonA === null || lonB === null ? true : lonA > lonB;
        const vanOost = oostEerst ? hoofd : [...hoofd].reverse();
        const heeftGrenzen = BAANVAKGROEPEN.every(([, code]) => vanOost.includes(code));
        let groepIndex = 0;
        vanOost.forEach((code, i) => {
            positie.set(code, vanOost.length - 1 - i);
            groep.set(code, heeftGrenzen ? BAANVAKGROEPEN[Math.min(groepIndex, BAANVAKGROEPEN.length - 1)][0] : HOOFDTRAJECT);
            if (heeftGrenzen && BAANVAKGROEPEN[groepIndex]?.[1] === code) groepIndex++;
        });

        // Gooilijn-trajecten sluiten aan op het knooppunt en lopen van daar verder
        for (const naam of Object.keys(trajectories)) {
            if (!naam.startsWith(ZIJTRAJECT_PREFIX)) continue;
            const lijn = trajectories[naam];
            const knoop = lijn.findIndex(code => hoofd.includes(code));
            if (knoop === -1) continue;
            const basis = positie.get(lijn[knoop]);
            const teken = basis <= (hoofd.length - 1) / 2 ? -1 : 1;
            lijn.forEach((code, i) => {
                if (positie.has(code)) return;
                positie.set(code, basis + teken * Math.abs(i - knoop));
                groep.set(code, 'Gooi');
            });
        }
    }

    const netwerk = new Set();
    for (const naam of Object.keys(trajectories)) trajectories[naam].forEach(code => netwerk.add(code));

    indelingCache = { positie, groep, lon, netwerk };
    indelingBron = trajectories;
    return indelingCache;
}

/** 'oost' of 'west' tussen twee stations; op de as volgens de trajectvolgorde, anders op lengtegraad. */
export function richtingTussen(van, naar, indeling) {
    const { positie, lon } = indeling;
    if (positie.has(van) && positie.has(naar) && positie.get(van) !== positie.get(naar)) {
        return positie.get(naar) > positie.get(van) ? 'oost' : 'west';
    }
    const a = lon(van), b = lon(naar);
    if (a === null || b === null || a === b) return 'onbekend';
    return b > a ? 'oost' : 'west';
}

// --- Berichten door de app-code ----------------------------------------------

/**
 * Volledige locnummers uit parsed.locomotive ("193 150 + 189 xxx (opz)").
 * Alleen serie + driecijferig volgnummer telt; serienamen (193), onvolledige
 * nummers (193 xxx) en losse viercijferige getallen (kan ook een tijd zonder
 * leesteken zijn) vallen af.
 */
export function volledigeLocs(locomotive) {
    if (!locomotive) return [];
    const locs = [];
    for (const deel of locomotive.replace(/\s*\(opz\)\s*$/, '').split(' + ')) {
        const m = /^(\d{3,5}) (\d{3})$/.exec(deel.trim());
        if (m && !locs.includes(`${m[1]} ${m[2]}`)) locs.push(`${m[1]} ${m[2]}`);
    }
    return locs;
}

function klokMinuten(station) {
    const m = typeof station.time === 'string' ? /^(\d{1,2}):(\d{2})/.exec(station.time) : null;
    if (m) return Number(m[1]) * 60 + Number(m[2]);
    const moment = station.finalTime || station.idealTime;
    if (moment instanceof Date && !isNaN(moment)) return moment.getHours() * 60 + moment.getMinutes();
    return null;
}

/**
 * Zet de kloktijden van een reis om naar minuten sinds de spottijd. Alleen de
 * kloktijd telt (niet de datum in de Date-objecten); een stap over
 * middernacht wordt gewoon doorgeteld.
 */
export function reisMinuten(journey, startMin) {
    const reis = [];
    let vorige = startMin;
    let verstreken = 0;
    for (const station of journey) {
        const klok = klokMinuten(station);
        if (klok === null) return null;
        let stap = (((klok - vorige) % 1440) + 1440) % 1440;
        if (stap > 720) stap -= 1440; // klein stukje terug, geen dagwissel
        verstreken += stap;
        vorige = klok;
        reis.push({ code: station.code, verstreken });
    }
    return reis;
}

/** Reden waarom er geen reis is, als de motor die zelf niet teruggeeft. */
function leidRedenAf(parsed, netwerk) {
    if (!parsed.timestamp) return 'geen-tijd';
    if (!parsed.routeCodes.length) return 'geen-station';
    if (parsed.routeCodes.length < 2) return 'een-station';
    if (parsed.routeCodes.filter(code => netwerk.has(code)).length < 2) return 'buiten-netwerk';
    return 'geen-verbinding';
}

/**
 * Plaatst een spottijd t.o.v. het verzendmoment: plausibel of niet, en op
 * welke dag (een spot van 23:58 die om 00:03 verstuurd is hoort bij gisteren).
 */
export function plaatsSpottijd(tijdMin, verzendMin) {
    const terug = (((verzendMin - tijdMin) % 1440) + 1440) % 1440;
    if (terug <= MAX_TERUG_MIN) return { plausibel: true, dagDelta: tijdMin > verzendMin ? -1 : 0 };
    if (1440 - terug <= MAX_VOORUIT_MIN) return { plausibel: true, dagDelta: tijdMin < verzendMin ? 1 : 0 };
    return { plausibel: false, dagDelta: 0 };
}

// Deventer uit gaat een trein naar de Randstad of het zuiden via de IJssellijn
// of over de Veluwe; een genoemde plaats op een van beide verraadt de route
const IJSSEL = new Set(['ZP', 'BMN', 'DR', 'RH', 'VP', 'AHP', 'AH', 'AHPR', 'AHZ']);
const VELUWE = new Set(['TWL', 'TUG', 'APDO', 'APDA', 'APD', 'ASL', 'STO', 'BNVA', 'BNV', 'HVL', 'AMA', 'KOPPELPOORT',
    'AMF', 'AMFGE', 'AMFGA', 'EEMPOLDER', 'BRNA', 'BRN', 'HVS', 'HVSM', 'CRAO', 'CRAW', 'BSMZ', 'NDB', 'KV', 'WP']);

/** 'ijssel', 'veluwe' of null (niets genoemd, of allebei). */
export function routeVan(codes) {
    const ijssel = codes.some(c => IJSSEL.has(c)), veluwe = codes.some(c => VELUWE.has(c));
    return ijssel === veluwe ? null : (ijssel ? 'ijssel' : 'veluwe');
}

/** Labels van de extrapolatieregels waarvan een naam in het bericht staat. */
function ladingenVan(tekst) {
    const klein = tekst.toLowerCase();
    return (getState().extrapolationRules?.west || [])
        .filter(regel => regel.anyOf?.some(term => bevatTerm(klein, term))).map(regel => regel.label);
}

/**
 * Hoe vaak elke lading via Zutphen/Arnhem en via Amersfoort gemeld is. Dagen
 * tellen zwaarder dan meldingen: op de Veluwe staan meer spotters, dus één
 * trein geeft daar meer berichten.
 */
export function meetRoutes(waarnemingen) {
    const per = {};
    for (const w of waarnemingen) {
        if (!w.route || w.meerdereTreinen) continue;
        for (const lading of w.ladingen || []) {
            const k = per[lading] ||= { ijssel: { n: 0, dagen: new Set() }, veluwe: { n: 0, dagen: new Set() } };
            k[w.route].n++;
            k[w.route].dagen.add(w.datum);
        }
    }
    return Object.fromEntries(Object.entries(per).map(([lading, k]) => {
        const maanden = {};
        for (const route of ['ijssel', 'veluwe']) {
            for (const dag of k[route].dagen) (maanden[dag.slice(0, 7)] ||= { ijssel: 0, veluwe: 0 })[route]++;
        }
        return [lading, {
            ijssel: { n: k.ijssel.n, dagen: k.ijssel.dagen.size }, veluwe: { n: k.veluwe.n, dagen: k.veluwe.dagen.size },
            maanden: Object.fromEntries(Object.entries(maanden).sort())
        }];
    }));
}

/**
 * Treinen uit Duitsland of Twente: waar is dezelfde loc later die dag gezien,
 * per gemeld doel? Toetst of 'ri Dvge' via Zutphen/Arnhem betekent.
 */
export function meetDoelen(ketens, indeling) {
    const tel = {};
    for (const { eerste, latere } of ketens) {
        const alle = [eerste, ...latere];
        alle.forEach((w, i) => {
            if (!['DVGE', 'DV', 'AMF'].includes(w.doel) || w.doel === w.station) return;
            if (!['Duitsland', 'Twente'].includes(indeling.groep.get(w.station))) return;
            const later = alle.slice(i + 1).find(x => routeVan([x.station]));
            if (!later || later.tijdMin - w.tijdMin > MAX_KETEN_MIN) return;
            const soort = w.doel + (w.ladingen?.some(l => /pcc/i.test(l)) ? ' (PCC)' : '');
            (tel[soort] ||= { ijssel: 0, veluwe: 0 })[routeVan([later.station])]++;
        });
    }
    return tel;
}

/**
 * Haalt één bericht door parseMessage en analyzeTrajectory en houdt alleen
 * afgeleide gegevens over (geen tekst, geen afzender).
 */
export function analyseerBericht(bericht, id = 0) {
    laadData();
    const indeling = maakIndeling();
    let parsed;
    try {
        parsed = parseMessage(bericht.tekst);
    } catch {
        // Zie hieronder: geen foutmelding doorgeven, alleen tellen
        parsed = null;
    }
    if (!parsed) {
        return {
            id, datum: bericht.datum, dagNr: bericht.dagNr, verzendMin: bericht.verzendMin,
            heeftTijd: false, aantalStations: 0, spotAchtig: true, tijdMin: null, station: null,
            locs: [], meerdereTreinen: false, plausibel: false, reis: null, lus: false, reden: 'fout-in-parser'
        };
    }
    const heeftTijd = !!parsed.timestamp;
    const heeftStation = parsed.routeCodes.length > 0;

    const record = {
        id,
        datum: bericht.datum,
        dagNr: bericht.dagNr,
        verzendMin: bericht.verzendMin,
        heeftTijd,
        aantalStations: parsed.routeCodes.length,
        spotAchtig: heeftTijd || heeftStation,
        tijdMin: null,
        station: heeftStation ? parsed.routeCodes[0] : null,
        locs: volledigeLocs(parsed.locomotive),
        route: routeVan(parsed.routeCodes),
        doel: heeftStation ? parsed.routeCodes[parsed.routeCodes.length - 1] : null,
        ladingen: ladingenVan(bericht.tekst),
        kenmerken: grensKenmerken(bericht.tekst, parsed),
        meerdereTreinen: false,
        plausibel: false,
        reis: null,
        lus: false,
        reden: null
    };
    if (!record.spotAchtig) return record;

    if (heeftTijd) {
        const [uur, minuut] = parsed.timestamp.split(':').map(Number);
        record.tijdMin = uur * 60 + minuut;
        const plek = plaatsSpottijd(record.tijdMin, bericht.verzendMin);
        record.plausibel = plek.plausibel;
        record.dagNr = bericht.dagNr + plek.dagDelta;
        record.datum = datumVanDagnummer(record.dagNr);
    }

    // Meerdere locregels in één bericht = een lijstje treinen: de motor leest
    // dat als één trein, dus als ketenschakel is het onbruikbaar
    if (record.locs.length > 1 && bericht.tekst.includes('\n')) {
        const locRegels = bericht.tekst.split('\n').filter(regel => {
            try { return !!parseMessage(regel).locomotive; } catch { return false; }
        });
        record.meerdereTreinen = locRegels.length > 1;
    }

    // nu = het verzendmoment; spotDatum = de dag van de spot zelf, dus ná
    // de correctie rond middernacht (een spot van 23:58 die om 00:03 is
    // verstuurd hoort bij gisteren). Met de verzenddatum zou de motor de spot
    // een dag te laat plaatsen, wat telt voor regels die van de dag afhangen
    // (dienstregelingsjaar van een pad, alleenOp in extrapolatie.json).
    const [vJaar, vMaand, vDag] = bericht.datum.split('-').map(Number);
    const [sJaar, sMaand, sDag] = record.datum.split('-').map(Number);
    let analyse;
    try {
        analyse = analyzeTrajectory(parsed, {
            nu: bericht.verzonden || new Date(vJaar, vMaand - 1, vDag, Math.floor(bericht.verzendMin / 60), bericht.verzendMin % 60),
            spotDatum: new Date(sJaar, sMaand - 1, sDag)
        });
    } catch {
        // Een fout in de motor telt als reden; de foutmelding zelf kan
        // berichttekst bevatten en wordt dus niet doorgegeven
        analyse = { journey: null, reden: 'fout-in-motor' };
    }

    if (analyse && Array.isArray(analyse.journey) && analyse.journey.length) {
        const codes = analyse.journey.map(s => s.code);
        record.lus = new Set(codes).size !== codes.length;
        record.reis = reisMinuten(analyse.journey, record.tijdMin ?? 0);
    }
    if (!record.reis) {
        record.reden = typeof analyse?.reden === 'string' && analyse.reden
            ? analyse.reden
            : leidRedenAf(parsed, indeling.netwerk);
    }
    return record;
}

/** Alle bruikbare berichten door de app-code; systeemregels vallen af. */
export function verwerkBerichten(berichten) {
    const records = [];
    berichten.forEach((bericht, i) => {
        if (!bericht.systeem) records.push(analyseerBericht(bericht, i));
    });
    return records;
}

// --- a/b. Parserdekking en lussen --------------------------------------------

function aandeel(deel, geheel) {
    return geheel ? deel / geheel : null;
}

/** Parserdekking: spot-achtige berichten, aandeel met een reis en de redenen zonder reis. */
export function meetDekking(records) {
    const spots = records.filter(r => r.spotAchtig);
    const metTijd = spots.filter(r => r.heeftTijd);
    const metTijdEnStation = metTijd.filter(r => r.aantalStations >= 1);
    const metTijdEnTwee = metTijd.filter(r => r.aantalStations >= 2);
    const reizen = spots.filter(r => r.reis);
    const redenen = {};
    for (const r of spots) {
        if (!r.reis) redenen[r.reden] = (redenen[r.reden] || 0) + 1;
    }
    const lussen = reizen.filter(r => r.lus).length;
    return {
        berichten: records.length,
        spotAchtig: spots.length,
        metTijd: metTijd.length,
        metStation: spots.filter(r => r.aantalStations >= 1).length,
        metTijdEnStation: metTijdEnStation.length,
        metTijdEnTweeStations: metTijdEnTwee.length,
        reizen: reizen.length,
        aandeelReisVanSpotAchtig: aandeel(reizen.length, spots.length),
        // Teller en noemer uit dezelfde groep: een reis zonder tijd (als de
        // motor die ooit geeft) hoort niet in het aandeel van 'met tijd'
        aandeelReisVanMetTijd: aandeel(metTijd.filter(r => r.reis).length, metTijd.length),
        aandeelReisVanTijdEnStation: aandeel(metTijdEnStation.filter(r => r.reis).length, metTijdEnStation.length),
        aandeelReisVanTijdEnTweeStations: aandeel(metTijdEnTwee.filter(r => r.reis).length, metTijdEnTwee.length),
        redenenZonderReis: redenen,
        lussen: { n: lussen, aandeel: aandeel(lussen, reizen.length) }
    };
}

// --- c/d. Strikte locketens --------------------------------------------------

/** Waarnemingen: berichten met een plausibele spottijd en een station. */
export function waarnemingenUit(records) {
    return records.filter(r => r.tijdMin !== null && r.station && r.plausibel);
}

/**
 * Bouwt strikte locketens: dezelfde locomotief (volledig nummer), dezelfde
 * kalenderdag, waarnemingen op minstens twee verschillende stations. De
 * eerste waarneming van de dag is het anker; 'latere' zijn de waarnemingen
 * op een ander station dan het anker, op tijd gesorteerd.
 *
 * Met dagVerschuiving ≠ 0 (placebo) wordt het anker gekoppeld aan de
 * waarnemingen van dezelfde loc op dag + verschuiving, alsof ze van dezelfde
 * dag waren. Wat dat oplevert is per definitie toeval.
 *
 * Dag = kalenderdag van de spot (na de correctie rond middernacht in
 * plaatsSpottijd). Een trein die om 23:40 en 00:20 gemeld wordt valt dus in
 * twee ketens; dat kost een handvol paren maar houdt de regel strikt. In de
 * placebo met dag + 1 levert zo'n nachtrit hooguit een paar op dat vóór het
 * anker ligt, en dat telt niet mee (voorEerste).
 */
export function bouwKetens(waarnemingen, { dagVerschuiving = 0 } = {}) {
    const perLocDag = new Map();
    for (const w of waarnemingen) {
        if (w.meerdereTreinen) continue;
        for (const loc of w.locs || []) {
            const sleutel = `${loc}|${w.dagNr}`;
            if (!perLocDag.has(sleutel)) perLocDag.set(sleutel, []);
            perLocDag.get(sleutel).push(w);
        }
    }
    const opTijd = (a, b) => a.tijdMin - b.tijdMin || a.id - b.id;

    const ketens = [];
    const gezien = new Set();
    for (const [sleutel, lijst] of perLocDag) {
        const [loc, dagTekst] = sleutel.split('|');
        const dagNr = Number(dagTekst);
        const eerste = [...lijst].sort(opTijd)[0];
        const doel = dagVerschuiving === 0 ? lijst : (perLocDag.get(`${loc}|${dagNr + dagVerschuiving}`) || []);
        const latere = doel.filter(w => w !== eerste && w.station !== eerste.station).sort(opTijd);
        if (!latere.length) continue;
        // Twee locs in één bericht (opzending, dubbele tractie) geven dezelfde keten twee keer
        const afdruk = `${eerste.id}>${latere.map(w => w.id).join(',')}`;
        if (gezien.has(afdruk)) continue;
        gezien.add(afdruk);
        ketens.push({ loc, dagNr, datum: datumVanDagnummer(dagNr), eerste, latere });
    }
    return ketens;
}

function mediaan(getallen) {
    if (!getallen.length) return null;
    const s = [...getallen].sort((a, b) => a - b);
    const midden = Math.floor(s.length / 2);
    return s.length % 2 ? s[midden] : (s[midden - 1] + s[midden]) / 2;
}

/**
 * Kengetallen voor een lijst fouten (voorspeld − werkelijk, in minuten;
 * positief = te laat voorspeld, de trein was er dus al).
 */
export function kengetallen(fouten) {
    const n = fouten.length;
    const abs = fouten.map(Math.abs);
    const deel = test => (n ? fouten.filter(test).length / n : null);
    return {
        n,
        mediaanAbs: mediaan(abs),
        mediaanFout: mediaan(fouten),
        binnen3: deel(f => Math.abs(f) <= 3),
        binnen5: deel(f => Math.abs(f) <= 5),
        binnen10: deel(f => Math.abs(f) <= 10),
        teLaat10: deel(f => f > 10),
        teVroeg10: deel(f => f < -10)
    };
}

function groepeer(paren, sleutelVan) {
    const groepen = {};
    for (const paar of paren) {
        const sleutel = sleutelVan(paar);
        (groepen[sleutel] ||= []).push(paar.fout);
    }
    const uit = {};
    for (const sleutel of Object.keys(groepen).sort()) uit[sleutel] = kengetallen(groepen[sleutel]);
    return uit;
}

/**
 * Vergelijkt per keten de voorspelling vanuit de eerste waarneming met de
 * werkelijk gemelde tijd op elk later station dat op de voorspelde reis
 * ligt. Eén paar per (anker, later station): de vroegste melding daar.
 */
export function meetNauwkeurigheid(ketens, { maxMinuten = MAX_KETEN_MIN, indeling = null } = {}) {
    const deIndeling = indeling || maakIndeling();
    const paren = [];
    // teLangNa = later dan maxMinuten na het anker (niet te verwarren met
    // 'laat>10', dat over de voorspelfout gaat)
    const uitgesloten = { geenReis: 0, nietOpReis: 0, voorEerste: 0, teLangNa: 0, dubbel: 0 };
    const gezien = new Set();

    for (const keten of ketens) {
        const { eerste, latere } = keten;
        if (!eerste.reis) {
            uitgesloten.geenReis += latere.length;
            continue;
        }
        for (const later of latere) {
            const sleutel = `${eerste.id}>${later.station}`;
            if (gezien.has(sleutel)) {
                uitgesloten.dubbel++;
                continue;
            }
            const minutenLater = later.tijdMin - eerste.tijdMin;
            if (minutenLater < 0) { uitgesloten.voorEerste++; continue; }
            if (minutenLater > maxMinuten) { uitgesloten.teLangNa++; continue; }
            // Fout = voorspeld − werkelijk, beide in minuten na de eerste
            // melding. Positief: de motor zegt dat de trein later komt dan
            // hij kwam, wie op de voorspelling afgaat is te laat (laat>10).
            const punt = eerste.reis.find((s, i) => i > 0 && s.code === later.station);
            if (!punt) { uitgesloten.nietOpReis++; continue; }
            gezien.add(sleutel);

            const van = eerste.reis[0].code;
            const naar = later.station;
            const opAs = deIndeling.positie.has(van) && deIndeling.positie.has(naar);
            paren.push({
                anker: eerste.id,
                van,
                naar,
                corridor: opAs ? 'Bentheimroute + Gooilijn' : 'overig',
                richting: richtingTussen(van, naar, deIndeling),
                baanvak: opAs ? `${deIndeling.groep.get(van)} > ${deIndeling.groep.get(naar)}` : 'overig',
                ankerMin: eerste.tijdMin,
                dagNr: eerste.dagNr,
                voorspeld: punt.verstreken,
                minutenLater,
                fout: punt.verstreken - minutenLater
            });
        }
    }

    return {
        ...kengetallen(paren.map(p => p.fout)),
        ketens: ketens.length,
        ketensMetPaar: new Set(paren.map(p => p.anker)).size,
        uitgesloten,
        perCorridor: groepeer(paren, p => p.corridor),
        perRichting: groepeer(paren, p => p.richting),
        perCorridorEnRichting: groepeer(paren, p => `${p.corridor} | ${p.richting}`),
        perBaanvak: groepeer(paren.filter(p => p.corridor !== 'overig'), p => `${p.baanvak} (${p.richting})`),
        paren
    };
}

/**
 * Placebocontrole voor de ketenbouw: dezelfde koppelregel, maar tegen
 * waarnemingen van dezelfde loc op een andere dag. Bij een strikte regel
 * hoort dat weinig op te leveren t.o.v. de echte ketens.
 */
export function meetPlacebo(waarnemingen, { dagen = PLACEBO_DAGEN, echt = null, indeling = null } = {}) {
    const basis = echt || meetNauwkeurigheid(bouwKetens(waarnemingen), { indeling });
    const rij = (label, meting) => ({
        label,
        ketens: meting.ketens,
        paren: meting.n,
        binnen10: meting.n ? Math.round(meting.binnen10 * meting.n) : 0,
        ketensTovEcht: aandeel(meting.ketens, basis.ketens),
        parenTovEcht: aandeel(meting.n, basis.n),
        binnen10TovEcht: basis.n && basis.binnen10 ? aandeel(meting.n ? meting.binnen10 * meting.n : 0, basis.binnen10 * basis.n) : null
    });
    return [
        rij('echt (zelfde dag)', basis),
        ...dagen.map(d => rij(`placebo dag ${d > 0 ? '+' : '−'} ${Math.abs(d)}`,
            meetNauwkeurigheid(bouwKetens(waarnemingen, { dagVerschuiving: d }), { indeling })))
    ];
}

// --- e. Padminuten -----------------------------------------------------------

/**
 * Per station op de as en per rijrichting: aantal waarnemingen en de drie
 * meest gemelde minuten van het uur. De richting komt uit de voorspelde
 * reis (het eerstvolgende station op de as).
 */
export function meetPadminuten(waarnemingen, { minimum = MIN_PADWAARNEMINGEN, indeling = null } = {}) {
    const { positie } = indeling || maakIndeling();
    const histogrammen = new Map();
    for (const w of waarnemingen) {
        if (!w.reis || w.meerdereTreinen) continue;
        const start = w.reis[0].code;
        if (!positie.has(start)) continue;
        const volgend = w.reis.find((s, i) => i > 0 && positie.has(s.code) && positie.get(s.code) !== positie.get(start));
        if (!volgend) continue;
        const richting = positie.get(volgend.code) > positie.get(start) ? 'oost' : 'west';
        const sleutel = `${start}|${richting}`;
        if (!histogrammen.has(sleutel)) histogrammen.set(sleutel, new Array(60).fill(0));
        histogrammen.get(sleutel)[w.tijdMin % 60]++;
    }

    const rijen = [];
    for (const [sleutel, hist] of histogrammen) {
        const n = hist.reduce((a, b) => a + b, 0);
        if (n < minimum) continue;
        const [station, richting] = sleutel.split('|');
        const top = hist.map((aantal, minuut) => ({ minuut, aantal }))
            .sort((a, b) => b.aantal - a.aantal || a.minuut - b.minuut)
            .slice(0, 3);
        rijen.push({ station, richting, n, top });
    }
    // Van oost naar west langs de as, per station eerst oost dan west
    rijen.sort((a, b) => positie.get(b.station) - positie.get(a.station)
        || a.station.localeCompare(b.station) || a.richting.localeCompare(b.richting));
    return rijen;
}

// --- f. Grenspassage --------------------------------------------------------

const GRENS = 'BH';
const MAX_GRENS_MIN = 360;      // langer geleden: waarschijnlijk een andere rit van dezelfde loc
const MIN_KENMERK = 5;          // minder ritten per waarde: niet tonen en niet mee rekenen
const HUSSELRONDES = 200;

// Wat zegt de melder over de trein? De eerste die past telt.
const MELDSOORTEN = [
    ['vertrek', /\b(?:vertrek|vertrekt|vertrokken|weggereden)\b/i],
    ['aankomst', /\b(?:aankomst|aangekomen|binnen|binnenkomst|gearriveerd)\b/i],
    ['staat stil', /\b(?:staat|staan|stond|wacht|wachtend|wachten|opgesteld|geparkeerd)\b/i],
    ['rijdt door', /\b(?:door|doorkomst|langs|voorbij|passage|passeert)\b/i]
];

/** Wat bij de spot al bekend is en het oponthoud zou kunnen verklaren. */
function grensKenmerken(tekst, parsed) {
    return {
        melding: MELDSOORTEN.find(([, re]) => re.test(tekst))?.[0] || 'zegt niets',
        vervoerder: parsed.carrier || 'onbekend',
        lading: parsed.llt ? 'losse loc' : (parsed.cargo || 'onbekend'),
        locserie: parsed.locomotive ? parsed.locomotive.split(' ')[0] : 'onbekend'
    };
}

/**
 * Elke passage westwaarts: een melding in Duitsland en de eerstvolgende melding
 * van dezelfde loc voorbij de grens, ook over middernacht. Anders dan bij de
 * locketens hoeft de melding niet de eerste van de dag te zijn. Van een trein die
 * in Duitsland vaker gemeld is telt de eerste melding.
 */
export function grensPassages(waarnemingen, indeling) {
    const { groep } = indeling;
    const absoluut = w => w.dagNr * 1440 + w.tijdMin;
    const koers = w => (w.reis?.length > 1 ? richtingTussen(w.reis[0].code, w.reis.at(-1).code, indeling) : 'onbekend');
    const perLoc = new Map();
    for (const w of waarnemingen) {
        if (w.meerdereTreinen) continue;
        for (const loc of w.locs || []) {
            if (!perLoc.has(loc)) perLoc.set(loc, []);
            perLoc.get(loc).push(w);
        }
    }
    const gezien = new Set(), uit = [];
    for (const lijst of perLoc.values()) {
        lijst.sort((a, b) => absoluut(a) - absoluut(b) || a.id - b.id);
        let start = null;
        for (const w of lijst) {
            if (start && absoluut(w) - absoluut(start) > MAX_GRENS_MIN) start = null;
            const duits = groep.get(w.station) === 'Duitsland';
            if (duits) {
                if (koers(w) === 'west') start ||= w;
                else if (koers(w) === 'oost') start = null;
                continue;
            }
            if (!start) continue;
            const punt = start.reis.find((s, i) => i > 0 && s.code === w.station);
            const minutenLater = absoluut(w) - absoluut(start);
            if (punt && koers(w) !== 'oost' && !gezien.has(start.id)) {
                gezien.add(start.id);
                uit.push({
                    anker: start.id, van: start.station, naar: w.station, richting: 'west',
                    ankerMin: start.tijdMin, dagNr: start.dagNr, voorspeld: punt.verstreken, minutenLater,
                    kenmerken: start.kenmerken
                });
            }
            start = null;
        }
    }
    return uit;
}

/** Vaste reeks 'willekeurige' getallen, zodat elke run hetzelfde geeft. */
function vasteWillekeur(zaad) {
    let x = zaad;
    return () => { x = (Math.imul(x, 1664525) + 1013904223) >>> 0; return x / 4294967296; };
}

/**
 * Voorspelt een kenmerk het oponthoud? Per waarde de mediaan, geleerd op de ene
 * helft van de dagen en gemeten op de andere. 'toeval' is het aandeel van de
 * rondes waarin hetzelfde kenmerk, door elkaar gehusseld, minstens zo goed
 * voorspelt: alleen een laag aandeel wijst op een echt verband.
 */
function meetKenmerken(ritten) {
    // Uitschieters van uren tellen als een uur, anders bepalen die de hele score
    const MAX = 60;
    const helft = ritten.map(r => Math.abs(r.dagNr) % 2);
    const score = waarden => {
        const fouten = new Array(ritten.length);
        for (const h of [0, 1]) {
            const perWaarde = new Map(), alles = [];
            ritten.forEach((r, i) => {
                if (helft[i] === h) return;
                alles.push(r.oponthoud);
                if (!perWaarde.has(waarden[i])) perWaarde.set(waarden[i], []);
                perWaarde.get(waarden[i]).push(r.oponthoud);
            });
            const basis = mediaan(alles);
            const wacht = new Map([...perWaarde].map(([w, o]) => [w, o.length >= MIN_KENMERK ? mediaan(o) : basis]));
            ritten.forEach((r, i) => { if (helft[i] === h) fouten[i] = (wacht.get(waarden[i]) ?? basis) - r.oponthoud; });
        }
        return { fouten, gemiddeld: fouten.reduce((t, f) => t + Math.min(MAX, Math.abs(f)), 0) / fouten.length };
    };
    const regel = waarden => {
        const { fouten, gemiddeld } = score(waarden);
        return { ...kengetallen(fouten), gemiddeld };
    };
    const uit = { zonder: regel(ritten.map(() => '')), perKenmerk: {} };
    for (const naam of Object.keys(ritten[0].kenmerken)) {
        const waarden = ritten.map(r => r.kenmerken[naam]);
        const echt = regel(waarden);
        const willekeur = vasteWillekeur(20261231);
        let minstensZoGoed = 0;
        for (let ronde = 0; ronde < HUSSELRONDES; ronde++) {
            const h = [...waarden];
            for (let i = h.length - 1; i > 0; i--) {
                const j = Math.floor(willekeur() * (i + 1));
                [h[i], h[j]] = [h[j], h[i]];
            }
            if (score(h).gemiddeld <= echt.gemiddeld) minstensZoGoed++;
        }
        const waardenLijst = {};
        for (const w of [...new Set(waarden)].sort()) {
            const o = ritten.filter(r => r.kenmerken[naam] === w).map(r => r.oponthoud);
            if (o.length < MIN_KENMERK) continue;
            waardenLijst[w] = {
                n: o.length, p25: kwantiel(o, 0.25), mediaan: mediaan(o), p75: kwantiel(o, 0.75),
                boven30: aandeel(o.filter(x => x > 30).length, o.length)
            };
        }
        uit.perKenmerk[naam] = { ...echt, toeval: minstensZoGoed / HUSSELRONDES, waarden: waardenLijst };
    }
    return uit;
}
const halfuurWacht = (aankomst, minimaal, start) => {
    const klaar = aankomst + minimaal;
    return minimaal + ((((start - klaar) % 30) + 30) % 30);
};

function kwantiel(getallen, q) {
    if (!getallen.length) return null;
    const s = [...getallen].sort((a, b) => a - b);
    return s[Math.round((s.length - 1) * q)];
}

const gemAbs = fouten => fouten.reduce((t, f) => t + Math.abs(f), 0) / fouten.length;

function kiesBeste(ritten, kandidaten, wachtVan) {
    let beste = null;
    for (const k of kandidaten) {
        const score = gemAbs(ritten.map(r => wachtVan(r, k) - r.oponthoud));
        if (!beste || score < beste.score) beste = { score, k };
    }
    return beste.k;
}

/**
 * Oponthoud van westwaartse treinen aan de grens: de werkelijke reistijd min
 * de rijtijd waar de motor mee rekent. Per rit telt alleen de eerste melding
 * voorbij de grens (vóór Amersfoort, waar de motor zelf ook wacht), zodat een
 * vaak gemelde trein niet zwaarder weegt.
 *
 * De rekenregels worden afgesteld op de ene helft van de dagen en gemeten op
 * de andere (en omgekeerd); een regel die alleen toeval napraat valt zo door
 * de mand.
 */
export function meetGrens(paren, { indeling = null } = {}) {
    const { positie, groep } = indeling || maakIndeling();
    const vast = getState().speedProfile?.grensoponthoud?.[GRENS] || 0;
    const perAnker = new Map();
    for (const p of paren) {
        if (p.richting !== 'west' || groep.get(p.van) !== 'Duitsland' || p.naar === 'AMF') continue;
        if (!['Twente', 'IJssel-Veluwe'].includes(groep.get(p.naar))) continue;
        const vorige = perAnker.get(p.anker);
        if (!vorige || positie.get(p.naar) > positie.get(vorige.naar)) perAnker.set(p.anker, p);
    }
    // Rijtijd van het anker tot de grens: uit de motor zelf
    const totGrens = new Map([[GRENS, 0]]);
    const { distanceMatrix, speedProfile, trajectories } = getState();
    const snelheid = speedProfile?.trajecten?.[HOOFDTRAJECT] || speedProfile?.standaard || 75;
    const lijn = trajectories[HOOFDTRAJECT] || [];
    const grensIndex = lijn.indexOf(GRENS);
    let km = 0;
    for (let i = grensIndex - 1; i >= 0; i--) {
        km += distanceMatrix[lijn[i]]?.[lijn[i + 1]] || distanceMatrix[lijn[i + 1]]?.[lijn[i]] || 0;
        totGrens.set(lijn[i], km / snelheid * 60);
    }

    const ritten = [...perAnker.values()].filter(p => totGrens.has(p.van)).map(p => {
        const nu = p.van === GRENS ? 0 : vast;
        const aankomst = p.ankerMin + totGrens.get(p.van);
        const uur = Math.floor(aankomst / 60) % 24, kwartier = Math.floor((aankomst % 60) / 15) * 15;
        const weekdag = (p.dagNr + 3) % 7; // 0 = maandag
        return {
            van: p.van, dagNr: p.dagNr, nu,
            kenmerken: {
                spotplek: p.van, ...p.kenmerken,
                dagdeel: ['nacht 0-6', 'ochtend 6-12', 'middag 12-18', 'avond 18-24'][Math.floor(uur / 6)],
                dag: weekdag >= 5 ? 'weekend' : 'werkdag',
                'aankomst Bh': `.${String(kwartier).padStart(2, '0')}-.${kwartier + 14}`
            },
            aankomst,
            oponthoud: p.minutenLater - (p.voorspeld - nu)
        };
    });

    const perVan = {};
    for (const van of lijn.slice(0, grensIndex + 1)) {
        const o = ritten.filter(r => r.van === van).map(r => r.oponthoud);
        if (!o.length) continue;
        perVan[van] = {
            n: o.length, p25: kwantiel(o, 0.25), mediaan: mediaan(o), p75: kwantiel(o, 0.75),
            tot5: aandeel(o.filter(x => x <= 5).length, o.length),
            boven30: aandeel(o.filter(x => x > 30).length, o.length)
        };
    }

    // Vertrekminuut in Bad Bentheim, in vakken van vijf minuten
    const vertrek = new Array(12).fill(0);
    for (const r of ritten) vertrek[Math.floor(((((r.aankomst + r.oponthoud) % 60) + 60) % 60) / 5) % 12]++;

    const minuten = Array.from({ length: 61 }, (_, i) => i);
    const halfuren = [];
    for (let minimaal = 0; minimaal <= 30; minimaal += 5) {
        for (let start = 0; start < 30; start++) halfuren.push([minimaal, start]);
    }
    const bijGrens = r => r.van === GRENS;
    const regels = {
        'nu (0 bij spot in Bh, anders vast)': () => r => r.nu,
        'vast, apart voor spot in Bh': train => {
            const deel = test => {
                const eigen = train.filter(r => bijGrens(r) === test);
                return eigen.length ? kiesBeste(eigen, minuten, (_, k) => k) : (test ? 0 : vast);
            };
            const opGrens = deel(true), ervoor = deel(false);
            return r => (bijGrens(r) ? opGrens : ervoor);
        },
        'vertrek op vast halfuurpad': train => {
            const wacht = (r, [minimaal, start]) => halfuurWacht(r.aankomst, bijGrens(r) ? 0 : minimaal, start);
            const k = kiesBeste(train, halfuren, wacht);
            return r => wacht(r, k);
        }
    };
    const vergelijking = {};
    const helften = [0, 1].map(rest => ritten.filter(r => Math.abs(r.dagNr) % 2 === rest));
    if (helften.every(h => h.length >= 5)) {
        for (const [naam, stelAf] of Object.entries(regels)) {
            const fouten = helften.flatMap((toets, i) => {
                const wacht = stelAf(helften[1 - i]);
                return toets.map(r => wacht(r) - r.oponthoud);
            });
            vergelijking[naam] = { ...kengetallen(fouten), gemiddeldAbs: gemAbs(fouten) };
        }
    }
    const afgesteld = ritten.length ? {
        spotInBh: ritten.some(bijGrens) ? kiesBeste(ritten.filter(bijGrens), minuten, (_, k) => k) : null,
        spotErvoor: ritten.some(r => !bijGrens(r)) ? kiesBeste(ritten.filter(r => !bijGrens(r)), minuten, (_, k) => k) : null,
        halfuurpad: kiesBeste(ritten, halfuren, (r, [m, s]) => halfuurWacht(r.aankomst, bijGrens(r) ? 0 : m, s))
    } : null;
    const kenmerken = helften.every(h => h.length >= 2 * MIN_KENMERK) ? meetKenmerken(ritten) : null;
    return { n: ritten.length, perVan, vertrek, vergelijking, afgesteld, kenmerken };
}

// --- Alles bij elkaar --------------------------------------------------------

/**
 * Draait de hele meting op de tekst van een export. Het resultaat bevat
 * alleen aggregaten. Met van/tot ('jjjj-mm-dd') wordt op verzenddatum gefilterd.
 */
/**
 * Hoe goed koppelt de radar? Meldingen met een volledig locnummer gaan zonder dat
 * nummer door de radar ("193 xxx"); daarna telt of de gekoppelde meldingen echt
 * dezelfde loc hadden. Plus: bij hoeveel vervolgmeldingen mét nummer de richting
 * ontbrak en uit de eerdere melding gehaald is.
 */
export function meetVervolg(berichten) {
    const kop = b => `[${b.datum.split('-').reverse().join('-')}, ${String(Math.floor(b.verzendMin / 60)).padStart(2, '0')}:${String(b.verzendMin % 60).padStart(2, '0')}] x: `;
    const perDag = new Map();
    for (const b of berichten) {
        if (!b.systeem) perDag.set(b.datum, `${perDag.get(b.datum) || ''}${kop(b)}${b.tekst}\n`);
    }
    const uit = { koppelingen: 0, goed: 0, mogelijk: 0, vervolg: 0, zonderRichting: 0, aangevuld: 0, naStatus: {} };
    for (const tekst of perDag.values()) {
        let meldingen;
        try { meldingen = extractObservations(tekst); } catch { continue; }
        for (const t of groupTrains(meldingen)) {
            t.observaties.slice(1).forEach((o, i) => {
                if (!t.locs.nummers.length || t.mogelijk) return;
                uit.vervolg++;
                if (o.richtingVan || o.parsed.routeCodes.length < 2) uit.zonderRichting++;
                if (o.richtingVan) uit.aangevuld++;
                // Hoeveel later dan verwacht, naar wat de vorige melding zei
                const vorige = t.observaties[i];
                if (o.station !== vorige.station && Number.isFinite(o.verschil)) {
                    (uit.naStatus[vorige.status || 'gewoon gezien'] ||= []).push(o.verschil);
                }
            });
        }
        const metLoc = meldingen.filter(o => o.station && o.status !== 'verwacht' && volledigeLocs(o.parsed.locomotive).length);
        const blind = metLoc.map(o => ({
            ...o, echt: volledigeLocs(o.parsed.locomotive),
            parsed: { ...o.parsed, locomotive: `${volledigeLocs(o.parsed.locomotive)[0].split(' ')[0]} xxx` }
        }));
        // Hoeveel er te vinden waren: eerder die dag dezelfde loc, met dezelfde vervoerder en lading
        blind.forEach((o, i) => {
            if (o.parsed.carrier && o.parsed.cargo && blind.slice(0, i).some(v => v.station !== o.station
                && v.echt.some(l => o.echt.includes(l)) && v.parsed.carrier === o.parsed.carrier && v.parsed.cargo === o.parsed.cargo
                && o.moment - v.moment <= 240 * 60000)) uit.mogelijk++;
        });
        for (const t of groupTrains(blind)) {
            t.observaties.slice(1).forEach((o, i) => {
                uit.koppelingen++;
                if (o.echt.some(l => t.observaties[i].echt.includes(l))) uit.goed++;
            });
        }
    }
    for (const [naam, lijst] of Object.entries(uit.naStatus)) {
        uit.naStatus[naam] = { n: lijst.length, mediaan: mediaan(lijst), later10: aandeel(lijst.filter(v => v > 10).length, lijst.length), binnen10: aandeel(lijst.filter(v => Math.abs(v) <= 10).length, lijst.length) };
    }
    return uit;
}

export function backtest(tekst, { van = null, tot = null } = {}) {
    laadData();
    const indeling = maakIndeling();
    let berichten = leesExport(tekst);
    if (van) berichten = berichten.filter(b => b.datum >= van);
    if (tot) berichten = berichten.filter(b => b.datum <= tot);

    const records = verwerkBerichten(berichten);
    const waarnemingen = waarnemingenUit(records);
    const ketens = bouwKetens(waarnemingen);
    const { paren, ...nauwkeurigheid } = meetNauwkeurigheid(ketens, { indeling });
    const echt = { ...nauwkeurigheid, paren };

    const metTijdEnStation = records.filter(r => r.tijdMin !== null && r.station);
    return {
        periode: berichten.length ? { van: berichten[0].datum, tot: berichten[berichten.length - 1].datum } : null,
        berichten: {
            totaal: berichten.length,
            systeemOfMedia: berichten.filter(b => b.systeem).length,
            bruikbaar: records.length
        },
        dekking: meetDekking(records),
        waarnemingen: {
            metTijdEnStation: metTijdEnStation.length,
            plausibeleTijd: waarnemingen.length,
            tijdNietPlausibel: metTijdEnStation.length - waarnemingen.length,
            metVolledigLocnummer: waarnemingen.filter(w => w.locs.length).length,
            lijstMetMeerdereTreinen: waarnemingen.filter(w => w.meerdereTreinen).length
        },
        nauwkeurigheid,
        placebo: meetPlacebo(waarnemingen, { echt, indeling }),
        padminuten: meetPadminuten(waarnemingen, { indeling }),
        grens: meetGrens(grensPassages(waarnemingen, indeling), { indeling }),
        routes: meetRoutes(waarnemingen),
        doelen: meetDoelen(ketens, indeling),
        vervolg: meetVervolg(berichten)
    };
}

// --- Tekstuitvoer ------------------------------------------------------------

function pct(waarde) {
    return waarde === null || waarde === undefined ? '   –' : `${Math.round(waarde * 100)}%`.padStart(4);
}

function getal(waarde) {
    if (waarde === null || waarde === undefined) return '–';
    return Number.isInteger(waarde) ? String(waarde) : waarde.toFixed(1);
}

function meetRegel(label, k) {
    return `  ${label.padEnd(44)} ${String(k.n).padStart(5)} ${getal(k.mediaanAbs).padStart(8)} ${pct(k.binnen3).padStart(6)} `
        + `${pct(k.binnen5).padStart(6)} ${pct(k.binnen10).padStart(6)} ${pct(k.teLaat10).padStart(9)} ${pct(k.teVroeg10).padStart(10)}`;
}

/** Leesbaar overzicht van het resultaat van backtest(). */
export function samenvatting(resultaat) {
    const r = resultaat;
    const d = r.dekking;
    const n = r.nauwkeurigheid;
    const regels = [];
    const kop = titel => { regels.push('', titel, '-'.repeat(titel.length)); };

    regels.push('Backtest voorspelmotor (parser.js + routing.js) op een groepsexport');
    if (r.periode) regels.push(`Periode: ${r.periode.van} t/m ${r.periode.tot}`);
    regels.push(`Berichten: ${r.berichten.totaal} (waarvan ${r.berichten.systeemOfMedia} systeem/media/verwijderd, ${r.berichten.bruikbaar} bruikbaar)`);

    kop('a. Parserdekking');
    regels.push(`  spot-achtig (tijd en/of station herkend)   ${d.spotAchtig}`);
    regels.push(`    met tijd                                 ${d.metTijd}`);
    regels.push(`    met station                              ${d.metStation}`);
    regels.push(`    met tijd én station                      ${d.metTijdEnStation}`);
    regels.push(`    met tijd én twee of meer stations        ${d.metTijdEnTweeStations}`);
    regels.push(`  levert een reis op                         ${d.reizen}`);
    regels.push(`    van de spot-achtige berichten            ${pct(d.aandeelReisVanSpotAchtig)}`);
    regels.push(`    van de berichten met een tijd            ${pct(d.aandeelReisVanMetTijd)}`);
    regels.push(`    van tijd én station                      ${pct(d.aandeelReisVanTijdEnStation)}`);
    regels.push(`    van tijd én twee of meer stations        ${pct(d.aandeelReisVanTijdEnTweeStations)}`);
    regels.push('  zonder reis, naar reden (aandeel van spot-achtig):');
    for (const [reden, aantal] of Object.entries(d.redenenZonderReis).sort((a, b) => b[1] - a[1])) {
        regels.push(`    ${reden.padEnd(40)} ${String(aantal).padStart(6)} ${pct(aandeel(aantal, d.spotAchtig))}`);
    }

    kop('b. Lussen');
    regels.push(`  reizen met een station dat twee keer voorkomt: ${d.lussen.n} van ${d.reizen} (${pct(d.lussen.aandeel).trim()})`);

    kop('c. Nauwkeurigheid op strikte locketens (zelfde loc, zelfde dag)');
    const w = r.waarnemingen;
    regels.push(`  waarnemingen met tijd en station: ${w.metTijdEnStation}; plausibele spottijd: ${w.plausibeleTijd}; met volledig locnummer: ${w.metVolledigLocnummer}`);
    regels.push(`  ketens: ${n.ketens} (waarvan ${n.ketensMetPaar} met minstens één meetbaar paar); paren: ${n.n}`);
    const u = n.uitgesloten;
    regels.push(`  niet meegeteld: station niet op voorspelde reis ${u.nietOpReis}, eerste melding zonder reis ${u.geenReis}, `
        + `meer dan ${MAX_KETEN_MIN / 60} uur later ${u.teLangNa}, tweede melding op hetzelfde station ${u.dubbel}`);
    regels.push('');
    regels.push(`  ${''.padEnd(44)} ${'n'.padStart(5)} ${'mediaan'.padStart(8)} ${'≤3'.padStart(6)} ${'≤5'.padStart(6)} ${'≤10'.padStart(6)} ${'laat>10'.padStart(9)} ${'vroeg>10'.padStart(10)}`);
    regels.push(meetRegel('totaal', n));
    for (const [naam, k] of Object.entries(n.perCorridor)) regels.push(meetRegel(naam, k));
    for (const [naam, k] of Object.entries(n.perRichting)) regels.push(meetRegel(`richting ${naam}`, k));
    for (const [naam, k] of Object.entries(n.perCorridorEnRichting)) regels.push(meetRegel(naam, k));
    regels.push('  per baanvakgroep op de as (n ≥ 10):');
    for (const [naam, k] of Object.entries(n.perBaanvak)) {
        if (k.n >= 10) regels.push(meetRegel(`  ${naam}`, k));
    }
    regels.push('  mediaan = mediane absolute fout in minuten; laat>10 = meer dan 10 min te laat voorspeld (trein al voorbij).');
    regels.push(`  mediane fout met teken (voorspeld − werkelijk): ${getal(n.mediaanFout)} min`);

    kop('d. Placebo: dezelfde koppelregel tegen een andere dag');
    regels.push(`  ${''.padEnd(22)} ${'ketens'.padStart(7)} ${'paren'.padStart(7)} ${'≤10 min'.padStart(8)}   t.o.v. echt (ketens / paren / ≤10 min)`);
    for (const rij of r.placebo) {
        regels.push(`  ${rij.label.padEnd(22)} ${String(rij.ketens).padStart(7)} ${String(rij.paren).padStart(7)} ${String(rij.binnen10).padStart(8)}   `
            + `${pct(rij.ketensTovEcht)} / ${pct(rij.parenTovEcht)} / ${pct(rij.binnen10TovEcht)}`);
    }

    kop(`e. Padminuten per station en richting op de as (n ≥ ${MIN_PADWAARNEMINGEN})`);
    for (const rij of r.padminuten) {
        const top = rij.top.map(t => `.${String(t.minuut).padStart(2, '0')} (${t.aantal})`).join('  ');
        regels.push(`  ${rij.station.padEnd(7)} ${rij.richting.padEnd(5)} n=${String(rij.n).padStart(4)}   ${top}`);
    }

    const g = r.grens;
    kop('f. Grenspassage westwaarts: oponthoud in Bad Bentheim (minuten boven de rijtijd)');
    regels.push(`  ritten: ${g.n}`);
    for (const [van, k] of Object.entries(g.perVan)) {
        regels.push(`  gespot in ${van.padEnd(7)} n=${String(k.n).padStart(3)}   kwart ≤ ${getal(k.p25)}   mediaan ${getal(k.mediaan)}   driekwart ≤ ${getal(k.p75)}   `
            + `≤5 min:${pct(k.tot5)}   >30 min:${pct(k.boven30)}`);
    }
    if (g.n) regels.push(`  vertrekminuut Bh per 5 min (.00 .05 … .55): ${g.vertrek.join(' ')}`);
    if (Object.keys(g.vergelijking).length) {
        regels.push('  rekenregels, afgesteld op de ene helft van de dagen en gemeten op de andere:');
        for (const [naam, k] of Object.entries(g.vergelijking)) {
            regels.push(`${meetRegel(`  ${naam}`, k)}   gemiddeld ${k.gemiddeldAbs.toFixed(1)}`);
        }
        const a = g.afgesteld;
        regels.push(`  beste waarden op alles: spot in Bh ${getal(a.spotInBh)} min, spot ervoor ${getal(a.spotErvoor)} min; `
            + `halfuurpad .${String(a.halfuurpad[1]).padStart(2, '0')}/.${a.halfuurpad[1] + 30} na minstens ${a.halfuurpad[0]} min`);
    } else {
        regels.push('  te weinig ritten om rekenregels te vergelijken');
    }
    if (g.kenmerken) {
        regels.push('  wat voorspelt het oponthoud? (gemiddeld = gemiddelde fout, hooguit 60 min per rit; toeval = hoe vaak gehusselde ritten even goed scoren; laag is een echt verband)');
        const rij = (naam, k) => `    ${naam.padEnd(14)} mediaan ${getal(k.mediaanAbs)}   ≤10:${pct(k.binnen10)}   gemiddeld ${k.gemiddeld.toFixed(1)}`;
        regels.push(rij('geen kenmerk', g.kenmerken.zonder));
        for (const [naam, k] of Object.entries(g.kenmerken.perKenmerk).sort((a, b) => a[1].gemiddeld - b[1].gemiddeld)) {
            regels.push(`${rij(naam, k)}   toeval ${pct(k.toeval)}`);
            for (const [waarde, w] of Object.entries(k.waarden).sort((a, b) => a[1].mediaan - b[1].mediaan)) {
                regels.push(`      ${waarde.padEnd(14)} n=${String(w.n).padStart(3)}   kwart ≤ ${getal(w.p25)}   mediaan ${getal(w.mediaan)}   driekwart ≤ ${getal(w.p75)}   >30 min:${pct(w.boven30)}`);
            }
        }
    }

    kop('g. Route per lading: via Zutphen/Arnhem of via Amersfoort (dagen, tussen haakjes meldingen)');
    for (const [lading, k] of Object.entries(r.routes).sort((a, b) => b[1].ijssel.dagen - a[1].ijssel.dagen)) {
        regels.push(`  ${lading.padEnd(36)} Zutphen/Arnhem ${String(k.ijssel.dagen).padStart(4)} (${k.ijssel.n})   Amersfoort ${String(k.veluwe.dagen).padStart(4)} (${k.veluwe.n})`);
        if (k.ijssel.dagen >= 5) {
            regels.push(`    per maand Zutphen-Amersfoort: ${Object.entries(k.maanden).map(([m, x]) => `${m} ${x.ijssel}-${x.veluwe}`).join('  ')}`);
        }
    }
    regels.push('  gemeld doel vanuit Twente/Duitsland, en waar dezelfde loc later die dag gezien is:');
    for (const [doel, k] of Object.entries(r.doelen)) {
        regels.push(`    ri ${doel.padEnd(11)} Zutphen/Arnhem ${String(k.ijssel).padStart(4)}   Amersfoort ${String(k.veluwe).padStart(4)}`);
    }
    const v = r.vervolg;
    kop('h. Vervolgmeldingen in de radar');
    regels.push(`  locnummer verborgen: ${v.koppelingen} koppelingen, waarvan dezelfde loc ${v.goed} (${pct(aandeel(v.goed, v.koppelingen)).trim()}); te vinden waren er ${v.mogelijk}`);
    regels.push(`  met locnummer: ${v.vervolg} vervolgmeldingen, ${v.zonderRichting} zonder (volledige) richting, daarvan ${v.aangevuld} aangevuld uit de eerdere melding`);
    regels.push('  hoeveel later dan berekend op het volgende station, naar wat de melding ervoor zei:');
    for (const [naam, k] of Object.entries(v.naStatus)) {
        regels.push(`    ${naam.padEnd(14)} n=${String(k.n).padStart(4)}   mediaan ${getal(k.mediaan)} min   ≤10:${pct(k.binnen10)}   >10 later:${pct(k.later10)}`);
    }
    return regels.join('\n');
}

// --- Opdrachtregel -----------------------------------------------------------

function main() {
    const args = process.argv.slice(2);
    const pad = args.find(a => !a.startsWith('--'));
    const optie = naam => args.find(a => a.startsWith(`--${naam}=`))?.split('=')[1] || null;
    if (!pad) {
        console.error('Gebruik: node chatmining/backtest.mjs /pad/naar/_chat.txt [--json] [--van=jjjj-mm-dd] [--tot=jjjj-mm-dd]');
        process.exit(1);
    }
    const start = Date.now();
    let resultaat;
    try {
        resultaat = backtest(readFileSync(pad, 'utf8'), { van: optie('van'), tot: optie('tot') });
    } catch (fout) {
        // Alleen de soort fout: een melding of stacktrace kan berichttekst bevatten
        console.error(`Backtest mislukt (${fout?.code || fout?.name || 'onbekende fout'}).`);
        process.exit(1);
    }
    if (args.includes('--json')) {
        console.log(JSON.stringify(resultaat, null, 1));
    } else {
        console.log(samenvatting(resultaat));
        console.log(`\nVerwerkt in ${((Date.now() - start) / 1000).toFixed(1)} s.`);
    }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
    main();
}
