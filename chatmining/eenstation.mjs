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
// Met --schrijf komt het model (alleen aantallen) in richtingkennis.json, waar
// de app het leest.
//
// Gebruik: node chatmining/eenstation.mjs chatmining/_chat-archief.txt [--schrijf]
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { parseMessage } from '../assets/js/parser.js';
import { kenmerken, schat, MIN_ZEKERHEID } from '../assets/js/richting.js';
import { leesExport, laadData, maakIndeling, richtingTussen, plaatsSpottijd } from './backtest.mjs';

export const MIN_WOORD = 5;
const DREMPELS = [0.5, 0.7, 0.8, 0.9];
const RI_RE = /(?:^|\s)(?:ri|ric|richting|>)\.?\s+(\p{L}+)/iu;

const weekdagVan = dagNr => (dagNr + 3) % 7;    // 0 = maandag (1-1-1970 was een donderdag)

/** Telt per kenmerk hoe vaak elke klasse voorkomt; zeldzame kenmerken vallen af. */
export function leer(voorbeelden, klassen = ['oost', 'west']) {
    const totaal = Object.fromEntries(klassen.map(k => [k, 0]));
    const telling = Object.create(null);
    for (const { klasse, k } of voorbeelden) {
        totaal[klasse]++;
        for (const naam of k) {
            telling[naam] ||= {};
            telling[naam][klasse] = (telling[naam][klasse] || 0) + 1;
        }
    }
    for (const naam of Object.keys(telling)) {
        if (Object.values(telling[naam]).reduce((x, y) => x + y, 0) < 10) delete telling[naam];
    }
    return { totaal, telling };
}

// Vaste systemen die in het bericht bij naam genoemd worden
const SYSTEEM_RE = /\b(katy|kąty|pcc|volvo|rzepin|lovosice|pozna[nń]|brwin[oó]w|praag|praha|onnen|pon)\b/i;
const SYSTEEMNAAM = { 'kąty': 'katy', 'poznań': 'poznan', 'brwinów': 'brwinow', praha: 'praag' };
const GEEN_SYSTEEM = 'anders';

/** Kenmerken waaruit het systeem geschat wordt, zonder de naam zelf. */
function systeemKenmerken({ tijdMin, dagNr, parsed }) {
    const dag = weekdagVan(dagNr), blok = Math.floor(tijdMin / 180);
    const uit = [`dag:${dag}`, `uur:${blok}`, `lading:${parsed.cargo || '-'}`, `vervoerder:${parsed.carrier || '-'}`,
        `vervoerder-dag:${parsed.carrier || '-'}|${dag}`];
    if (parsed.locomotive) uit.push(`serie:${parsed.locomotive.split(' ')[0]}`);
    return uit;
}

/** Hoe ziet een bericht eruit waarvan alleen het doel herkend is? */
function plekVorm(tekst, riIndex, parsed) {
    if (Number.isInteger(parsed.eersteIndex) && parsed.eersteIndex < riIndex) return 'station vóór ri is ook het doel';
    const ervoor = tekst.slice(0, riIndex);
    const tijd = ervoor.search(/\d{1,2}[:.;hu]\d{2}/);
    if (!/\p{L}{2}/u.test(ervoor)) return 'niets vóór ri dan de tijd';
    const naTijd = tijd === -1 ? ervoor : ervoor.slice(tijd).replace(/^\d{1,2}[:.;hu]\d{2}/, '');
    const woorden = naTijd.match(/\p{L}{2,}/gu) || [];
    if (!woorden.length) return 'tijd vlak vóór ri';
    return woorden.length === 1 ? 'één onbekend woord tussen tijd en ri' : 'meer tekst tussen tijd en ri';
}

function topWoorden(telling) {
    return Object.entries(telling).filter(([, n]) => n >= MIN_WOORD)
        .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 40);
}

export function onderzoek(tekst) {
    laadData();
    const indeling = maakIndeling();
    const bekend = [], enkel = [], treinen = [];
    const soort = { geenStation: 0, geenTrein: 0, doelOnbekend: 0, land: 0, plekOnbekend: 0, zonderRichting: 0 };
    const doelwoorden = Object.create(null), plekwoorden = Object.create(null);
    const plekdoelen = Object.create(null), plekvorm = Object.create(null);

    for (const b of leesExport(tekst)) {
        if (b.systeem) continue;
        let parsed;
        try { parsed = parseMessage(b.tekst); } catch { continue; }
        if (!parsed.timestamp) continue;
        const [u, m] = parsed.timestamp.split(':').map(Number);
        const tijdMin = u * 60 + m;
        const plek = plaatsSpottijd(tijdMin, b.verzendMin);
        const codes = [...new Set(parsed.routeCodes)];
        const dagNr = b.dagNr + plek.dagDelta;
        const spot = { station: codes[0], tijdMin, dagNr, weekdag: weekdagVan(dagNr), parsed };
        if (codes.length && plek.plausibel && parsed.cargo && parsed.carrier) {
            const naam = SYSTEEM_RE.exec(b.tekst)?.[1].toLowerCase();
            treinen.push({ dagNr, klasse: naam ? SYSTEEMNAAM[naam] || naam : GEEN_SYSTEEM, k: systeemKenmerken(spot) });
        }
        const ri = RI_RE.exec(b.tekst);

        if (codes.length >= 2) {
            // Alleen een expliciete richting telt als antwoord
            if (!ri || !plek.plausibel) continue;
            const richting = richtingTussen(codes[0], codes[codes.length - 1], indeling);
            if (richting === 'onbekend') continue;
            bekend.push({ dagNr, klasse: richting, k: kenmerken(spot), opAs: indeling.positie.has(codes[0]) });
            continue;
        }
        if (!codes.length) { soort.geenStation++; continue; }
        if (!(parsed.locomotive || parsed.stock || parsed.carrier || parsed.cargo || parsed.llt)) { soort.geenTrein++; continue; }
        if (parsed.richtingLand) { soort.land++; continue; } // ri NL / ri Duitsland: de app rekent hiermee
        if (ri) {
            const doelHerkend = parseMessage(`ri ${ri[1]}`).routeCodes.length > 0;
            if (doelHerkend) {
                // Het ene station is het doel; de spotplek zelf is niet herkend
                soort.plekOnbekend++;
                const d = ri[1].toLowerCase();
                plekdoelen[d] = (plekdoelen[d] || 0) + 1;
                const vorm = plekVorm(b.tekst, ri.index, parsed);
                plekvorm[vorm] = (plekvorm[vorm] || 0) + 1;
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
        const uit = lijst.map(v => {
            const s = schat(model, v.k);
            return { goed: s.klasse === v.klasse, kans: s.kans };
        });
        return {
            n: lijst.length,
            gokje: lijst.length ? lijst.filter(v => v.klasse === meest).length / lijst.length : null,
            drempels: DREMPELS.map(d => {
                const over = uit.filter(x => x.kans >= d);
                return { d, dekking: uit.length ? over.length / uit.length : null, goed: over.length ? over.filter(x => x.goed).length / over.length : null };
            })
        };
    };
    // Aandeel goed per band van zekerheid, op de as: dat toont de app
    const opAs = toets.filter(v => v.opAs).map(v => ({ ...schat(model, v.k), echt: v.klasse }));
    const gemeten = [[MIN_ZEKERHEID, 0.9], [0.9, 1.01]].map(([van, tot]) => {
        const band = opAs.filter(x => x.kans >= van && x.kans < tot);
        return { vanaf: van, n: band.length, goed: band.length ? band.filter(x => x.klasse === x.echt).length / band.length : 0 };
    });
    const volledig = leer(bekend);

    // Welk vast systeem is het, als de naam niet in het bericht zou staan?
    const klassen = [...new Set(treinen.map(t => t.klasse))].sort();
    const treinModel = leer(treinen.filter(t => t.dagNr < grensDag), klassen);
    const treinToets = treinen.filter(t => t.dagNr >= grensDag).map(t => ({ ...schat(treinModel, t.k), echt: t.klasse }));
    const systeem = {
        n: treinToets.length,
        drempels: [0.5, 0.7, 0.8].map(d => {
            const genoemd = treinToets.filter(t => t.kans >= d && t.klasse !== GEEN_SYSTEEM);
            return { d, n: genoemd.length, goed: genoemd.length ? genoemd.filter(t => t.klasse === t.echt).length / genoemd.length : null };
        })
    };
    return {
        soort,
        doelwoorden: topWoorden(doelwoorden), plekwoorden: topWoorden(plekwoorden),
        plekdoelen: topWoorden(plekdoelen), plekvorm: topWoorden(plekvorm),
        oefenen: oefen.length,
        model: { gemeten, ...volledig },
        systeem,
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
        `  alleen een land als richting (werkt)   ${r.soort.land}`,
        `  doel herkend, spotplek niet           ${r.soort.plekOnbekend}`,
        `  helemaal geen richting vermeld        ${r.soort.zonderRichting}`];
    const woorden = lijst => lijst.map(([w, n]) => `${w} ${n}`).join(', ') || '–';
    uit.push('', `Niet herkende doelen (n ≥ ${MIN_WOORD}): ${woorden(r.doelwoorden)}`,
        `Woorden bij niet herkende spotplek (n ≥ ${MIN_WOORD}): ${woorden(r.plekwoorden)}`,
        `Het doel van die berichten: ${woorden(r.plekdoelen)}`,
        `De vorm van die berichten: ${woorden(r.plekvorm)}`,
        '', `Richting schatten: geleerd van ${r.oefenen} berichten, getoetst op nieuwere`);
    for (const [naam, m] of Object.entries(r.toets)) {
        uit.push(`  ${naam} (n=${m.n}; altijd dezelfde richting gokken: ${pct(m.gokje).trim()} goed)`);
        for (const d of m.drempels) uit.push(`    zekerheid ≥ ${pct(d.d)}   schat bij ${pct(d.dekking)}   goed ${pct(d.goed)}`);
    }
    uit.push('', 'Per band van zekerheid op de Bentheimroute + Gooilijn (dit toont de app):');
    r.model.gemeten.forEach((b, i, alle) => uit.push(`    ${pct(b.vanaf)} tot ${pct(alle[i + 1]?.vanaf ?? 1)}   n=${b.n}   goed ${pct(b.goed)}`));
    uit.push('', `Vast systeem raden zonder de naam te zien (Katy, PCC, Volvo, …; n=${r.systeem.n}):`);
    for (const d of r.systeem.drempels) uit.push(`    zekerheid ≥ ${pct(d.d)}   noemt een systeem bij ${d.n}   goed ${pct(d.goed)}`);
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
        const r = onderzoek(readFileSync(process.argv[2], 'utf8'));
        console.log(verslag(r));
        if (process.argv.includes('--schrijf')) {
            const doel = fileURLToPath(new URL('../richtingkennis.json', import.meta.url));
            const oud = JSON.parse(readFileSync(doel, 'utf8'));
            writeFileSync(doel, JSON.stringify({ _comment: oud._comment, model: r.model }, null, 1) + '\n');
            console.log('\nModel geschreven naar richtingkennis.json');
        }
    } catch (fout) {
        // Alleen de soort fout: een melding kan berichttekst bevatten
        console.error(`Onderzoek mislukt (${fout?.code || fout?.name || 'onbekende fout'}).`);
        process.exit(1);
    }
}
