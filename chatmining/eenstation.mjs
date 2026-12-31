#!/usr/bin/env node
// eenstation.mjs — onderzoekt spots met maar één herkend station: wat mist
// de parser, en is de rijrichting te schatten uit station, tijd, dag,
// vervoerder en lading?
//
// De toets: berichten waarin de richting wél staat zijn het antwoordblad. Het
// model leert van de oudste driekwart en schat de richting in het nieuwste
// kwart, zonder die te zien. Zo telt dezelfde trein nooit in beide delen mee.
//
// Privacy: de uitvoer bestaat uit totalen, plus losse woorden rond 'ri' die
// minstens MIN_WOORD keer voorkomen (nodig om ontbrekende afkortingen te vinden).
//
// Gebruik: node chatmining/eenstation.mjs chatmining/_chat-archief.txt
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { parseMessage } from '../assets/js/parser.js';
import { leesExport, laadData, maakIndeling, richtingTussen, plaatsSpottijd } from './backtest.mjs';

export const MIN_WOORD = 5;
const DREMPELS = [0.5, 0.7, 0.8, 0.9];
const RI_RE = /(?:^|\s)(?:ri|ric|richting|>)\.?\s+(\p{L}+)/iu;

/** Kenmerken waaruit de richting geschat wordt; nooit de richting zelf. */
export function kenmerken({ station, tijdMin, dagNr, parsed }) {
    const weekdag = (dagNr + 3) % 7;            // 0 = maandag (1-1-1970 was een donderdag)
    const uur = Math.floor(tijdMin / 60);
    const systeem = (parsed.cargoRaw || parsed.cargo || '').toLowerCase();
    const uit = [`station:${station}`, `pad:${station}|${Math.floor((tijdMin % 60) / 5)}`,
        `uur:${Math.floor(uur / 3)}`, `weekend:${weekdag >= 5}`];
    if (parsed.carrier) uit.push(`vervoerder:${parsed.carrier}`);
    if (parsed.llt) uit.push('llt');
    if (parsed.belading) uit.push(`belading:${parsed.belading}`);
    if (systeem) uit.push(`lading:${systeem}`, `lading-uur:${systeem}|${Math.floor(uur / 3)}`, `lading-dag:${systeem}|${weekdag}`);
    return uit;
}

/** Naive Bayes over 'oost' en 'west'; onbekende kenmerken tellen niet mee. */
export function leer(voorbeelden) {
    const totaal = { oost: 0, west: 0 };
    const telling = new Map();
    for (const { richting, k } of voorbeelden) {
        totaal[richting]++;
        for (const naam of k) {
            if (!telling.has(naam)) telling.set(naam, { oost: 0, west: 0 });
            telling.get(naam)[richting]++;
        }
    }
    return { totaal, telling };
}

/** Geeft { richting, kans }. */
export function schat({ totaal, telling }, k) {
    let score = Math.log((totaal.west + 1) / (totaal.oost + 1));
    for (const naam of k) {
        const t = telling.get(naam);
        if (!t || t.oost + t.west < 10) continue;
        score += Math.log((t.west + 1) / (totaal.west + 2)) - Math.log((t.oost + 1) / (totaal.oost + 2));
    }
    const west = 1 / (1 + Math.exp(-score));
    return west >= 0.5 ? { richting: 'west', kans: west } : { richting: 'oost', kans: 1 - west };
}

function topWoorden(telling) {
    return Object.entries(telling).filter(([, n]) => n >= MIN_WOORD)
        .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 40);
}

export function onderzoek(tekst) {
    laadData();
    const indeling = maakIndeling();
    const bekend = [], enkel = [];
    const soort = { geenStation: 0, geenTrein: 0, doelOnbekend: 0, plekOnbekend: 0, zonderRichting: 0 };
    const doelwoorden = Object.create(null), plekwoorden = Object.create(null);

    for (const b of leesExport(tekst)) {
        if (b.systeem) continue;
        let parsed;
        try { parsed = parseMessage(b.tekst); } catch { continue; }
        if (!parsed.timestamp) continue;
        const [u, m] = parsed.timestamp.split(':').map(Number);
        const tijdMin = u * 60 + m;
        const plek = plaatsSpottijd(tijdMin, b.verzendMin);
        const codes = [...new Set(parsed.routeCodes)];
        const spot = { station: codes[0], tijdMin, dagNr: b.dagNr + plek.dagDelta, parsed };
        const ri = RI_RE.exec(b.tekst);

        if (codes.length >= 2) {
            // Alleen een expliciete richting telt als antwoord
            if (!ri || !plek.plausibel) continue;
            const richting = richtingTussen(codes[0], codes[codes.length - 1], indeling);
            if (richting === 'onbekend') continue;
            bekend.push({ dagNr: spot.dagNr, richting, k: kenmerken(spot), opAs: indeling.positie.has(codes[0]) });
            continue;
        }
        if (!codes.length) { soort.geenStation++; continue; }
        if (!(parsed.locomotive || parsed.stock || parsed.carrier || parsed.cargo || parsed.llt)) { soort.geenTrein++; continue; }
        if (ri) {
            const doelHerkend = parseMessage(`ri ${ri[1]}`).routeCodes.length > 0;
            if (doelHerkend) {
                // Het ene station is het doel; de spotplek zelf is niet herkend
                soort.plekOnbekend++;
                const woorden = b.tekst.slice(0, ri.index).toLowerCase().match(/\p{L}{2,}/gu) || [];
                for (const w of new Set(woorden)) plekwoorden[w] = (plekwoorden[w] || 0) + 1;
                continue;
            }
            soort.doelOnbekend++;
            const w = ri[1].toLowerCase();
            doelwoorden[w] = (doelwoorden[w] || 0) + 1;
        } else {
            soort.zonderRichting++;
        }
        enkel.push({ k: kenmerken(spot), opAs: indeling.positie.has(codes[0]), metLading: !!parsed.cargo });
    }

    bekend.sort((a, b) => a.dagNr - b.dagNr);
    // Grens op een dagwissel, zodat één dag nooit in beide delen valt
    const grensDag = bekend.length ? bekend[Math.floor(bekend.length * 0.75)].dagNr : 0;
    const oefen = bekend.filter(v => v.dagNr < grensDag), toets = bekend.filter(v => v.dagNr >= grensDag);
    const model = leer(oefen);
    const meest = model.totaal.west >= model.totaal.oost ? 'west' : 'oost';
    const meet = lijst => {
        const uit = lijst.map(v => ({ goed: schat(model, v.k).richting === v.richting, kans: schat(model, v.k).kans }));
        return {
            n: lijst.length,
            gokje: lijst.length ? lijst.filter(v => v.richting === meest).length / lijst.length : null,
            drempels: DREMPELS.map(d => {
                const over = uit.filter(x => x.kans >= d);
                return { d, dekking: uit.length ? over.length / uit.length : null, goed: over.length ? over.filter(x => x.goed).length / over.length : null };
            })
        };
    };
    const volledig = leer(bekend);
    return {
        soort,
        doelwoorden: topWoorden(doelwoorden), plekwoorden: topWoorden(plekwoorden),
        oefenen: oefen.length,
        toets: { alles: meet(toets), 'Bentheimroute + Gooilijn': meet(toets.filter(v => v.opAs)), overig: meet(toets.filter(v => !v.opAs)) },
        enkel: {
            n: enkel.length, opAs: enkel.filter(e => e.opAs).length, metLading: enkel.filter(e => e.metLading).length,
            drempels: DREMPELS.map(d => ({ d, n: enkel.filter(e => schat(volledig, e.k).kans >= d).length }))
        }
    };
}

export function verslag(r) {
    const pct = x => (x === null ? '–' : `${Math.round(x * 100)}%`).padStart(4);
    const uit = ['Spots met een tijd en hooguit één herkend station', '',
        `  geen enkel station herkend            ${r.soort.geenStation}`,
        `  wel een station, geen trein           ${r.soort.geenTrein}`,
        `  richting staat er, doel niet herkend  ${r.soort.doelOnbekend}`,
        `  doel herkend, spotplek niet           ${r.soort.plekOnbekend}`,
        `  helemaal geen richting vermeld        ${r.soort.zonderRichting}`];
    const woorden = lijst => lijst.map(([w, n]) => `${w} ${n}`).join(', ') || '–';
    uit.push('', `Niet herkende doelen (n ≥ ${MIN_WOORD}): ${woorden(r.doelwoorden)}`,
        `Woorden bij niet herkende spotplek (n ≥ ${MIN_WOORD}): ${woorden(r.plekwoorden)}`,
        '', `Richting schatten: geleerd van ${r.oefenen} berichten, getoetst op nieuwere`);
    for (const [naam, m] of Object.entries(r.toets)) {
        uit.push(`  ${naam} (n=${m.n}; altijd dezelfde richting gokken: ${pct(m.gokje).trim()} goed)`);
        for (const d of m.drempels) uit.push(`    zekerheid ≥ ${pct(d.d)}   schat bij ${pct(d.dekking)}   goed ${pct(d.goed)}`);
    }
    uit.push('', `Spots zonder bruikbare richting: ${r.enkel.n} (op de as ${r.enkel.opAs}, met lading of shuttlenaam ${r.enkel.metLading})`);
    for (const d of r.enkel.drempels) uit.push(`    zekerheid ≥ ${pct(d.d)}   ${d.n}`);
    return uit.join('\n');
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
    if (!process.argv[2]) {
        console.error('Gebruik: node chatmining/eenstation.mjs /pad/naar/_chat-archief.txt');
        process.exit(1);
    }
    try {
        console.log(verslag(onderzoek(readFileSync(process.argv[2], 'utf8'))));
    } catch (fout) {
        // Alleen de soort fout: een melding kan berichttekst bevatten
        console.error(`Onderzoek mislukt (${fout?.code || fout?.name || 'onbekende fout'}).`);
        process.exit(1);
    }
}
