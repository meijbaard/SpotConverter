#!/usr/bin/env node
// patronen.mjs — meet in een WhatsApp-groepsexport wanneer de vaste treinen rijden
// en welke woorden de parser nog niet kent.
//
//   a. vaste treinen: op hoeveel van de maandagen, dinsdagen … is de trein gezien,
//      tussen welke uren en welke kant op, en waar de groep hem heen ziet gaan;
//   b. treinnamen die nog niet in treinpatronen.json staan;
//   c. onbekend: woorden na 'ri' die geen station zijn, en locseries en
//      ladingwoorden die de parser overslaat.
//
// Privacy: net als backtest.mjs bestaat de uitvoer alleen uit aantallen en losse
// woorden die op minstens MIN_DAGEN verschillende dagen voorkomen. Lees b en c toch
// even na op namen van mensen voor je ze deelt.
//
// Gebruik: node chatmining/patronen.mjs /pad/naar/_chat.txt [--weken=26]
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { laadData, leesExport, maakIndeling, plaatsSpottijd, richtingTussen } from './backtest.mjs';
import { getState } from '../assets/js/state.js';
import { parseMessage } from '../assets/js/parser.js';

const DAGEN = ['ma', 'di', 'wo', 'do', 'vr', 'za', 'zo'];
const MIN_DAGEN = 5;
// Een dag telt mee als er genoeg in de groep gebeurde om een trein te kunnen zien
const MIN_BERICHTEN = 10;

const weekdag = datum => (new Date(`${datum}T12:00:00Z`).getUTCDay() + 6) % 7;
const klok = min => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(Math.round(min % 60)).padStart(2, '0')}`;
// Vanaf vier letters ook samenstellingen (graantrein); 'pon' moet een heel woord zijn
const metWoord = woorden => new RegExp(`(?<!\\p{L})(?:${woorden.map(w => (w.length > 3 ? w : `${w}(?!\\p{L})`)).join('|')})`, 'iu');

/** Tel sleutels met de dagen waarop ze voorkomen: [[sleutel, dagen], …], meest gezien eerst. */
class Teller {
    constructor() { this.map = new Map(); }
    tel(sleutel, datum) {
        if (!this.map.has(sleutel)) this.map.set(sleutel, new Set());
        this.map.get(sleutel).add(datum);
    }
    top(max, min = 1) {
        return [...this.map].map(([k, d]) => [k, d.size]).filter(([, n]) => n >= min)
            .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, max);
    }
}

const kwantiel = (gesorteerd, q) => gesorteerd[Math.min(gesorteerd.length - 1, Math.floor(gesorteerd.length * q))];

/** Meet de patronen over de laatste `weken` weken van de export. */
export function meetPatronen(tekst, { weken = 26, patronen = null } = {}) {
    laadData();
    const indeling = maakIndeling();
    const alles = leesExport(tekst).filter(b => !b.systeem);
    if (!alles.length) return null;
    const laatste = alles.reduce((a, b) => Math.max(a, b.dagNr), 0);
    const berichten = alles.filter(b => b.dagNr > laatste - weken * 7);

    const perDag = new Map();
    for (const b of berichten) perDag.set(b.datum, (perDag.get(b.datum) || 0) + 1);
    const actief = new Set([...perDag].filter(([, n]) => n >= MIN_BERICHTEN).map(([d]) => d));
    const actieveDagen = DAGEN.map((_, i) => [...actief].filter(d => weekdag(d) === i).length);

    const systemen = Object.entries(patronen || {}).filter(([, p]) => p?.zoek)
        .map(([sleutel, p]) => ({ sleutel, naam: p.name, re: metWoord(p.zoek), dagen: new Set(), oost: [], west: [], vervoerders: new Teller(), doelen: new Teller() }));
    const nieuw = new Teller(), naRi = new Teller(), series = new Teller(), lading = new Teller();
    const bekend = new Set(Object.keys(getState().aliassen?.ladingen || {}));

    for (const b of berichten) {
        let p;
        try { p = parseMessage(b.tekst); } catch { continue; }
        const codes = p.routeCodes;
        const richting = codes.length > 1 ? richtingTussen(codes[0], codes.at(-1), indeling) : p.richtingLand?.richting || null;
        let min = b.verzendMin;
        if (p.timestamp) {
            const [u, m] = p.timestamp.split(':').map(Number);
            if (plaatsSpottijd(u * 60 + m, b.verzendMin).plausibel) min = u * 60 + m;
        }
        for (const s of systemen) {
            if (!s.re.test(b.tekst) || !codes.length) continue;
            if (actief.has(b.datum)) s.dagen.add(b.datum);
            if (richting === 'oost' || richting === 'west') s[richting].push(min);
            if (p.carrier) s.vervoerders.tel(p.carrier, b.datum);
            if (codes.length > 1) s.doelen.tel(codes.at(-1), b.datum);
        }
        if (!codes.length && !p.locomotive) continue;
        if (p.plekken?.onbekend) naRi.tel(p.plekken.onbekend.tekst.toLowerCase(), b.datum);
        for (const m of b.tekst.matchAll(/(\p{L}{3,})[\s-]?(?:shuttle|express)(?!\p{L})/giu)) {
            const woord = m[1].toLowerCase();
            if (!systemen.some(s => s.re.test(woord))) nieuw.tel(woord, b.datum);
        }
        if (!p.locomotive) {
            for (const m of b.tekst.matchAll(/(?<![\d:.,])(\d{2,4})[ -](\d{3})(?!\d)/g)) series.tel(m[1], b.datum);
        }
        if (!p.cargo) {
            const m = b.tekst.match(/(?<!\p{L})met\s+(?:een\s+|lege\s+|volle\s+|de\s+)?(\p{L}{3,})/iu);
            if (m && !bekend.has(m[1].toLowerCase())) lading.tel(m[1].toLowerCase(), b.datum);
        }
    }

    const venster = tijden => {
        if (tijden.length < 8) return null;
        const s = [...tijden].sort((a, b) => a - b);
        return { n: s.length, van: klok(Math.floor(kwantiel(s, 0.1) / 30) * 30), tot: klok(Math.min(1439, Math.ceil(kwantiel(s, 0.9) / 30) * 30)) };
    };
    return {
        periode: { van: berichten[0].datum, tot: berichten.at(-1).datum }, actieveDagen,
        systemen: systemen.map(s => ({
            sleutel: s.sleutel, naam: s.naam, dagen: s.dagen.size,
            kans: DAGEN.map((_, i) => (actieveDagen[i] ? Math.round(100 * [...s.dagen].filter(d => weekdag(d) === i).length / actieveDagen[i]) : null)),
            oost: venster(s.oost), west: venster(s.west), vervoerders: s.vervoerders.top(3), doelen: s.doelen.top(6)
        })).sort((a, b) => b.dagen - a.dagen),
        nieuw: nieuw.top(25, MIN_DAGEN), naRi: naRi.top(40, MIN_DAGEN), series: series.top(25, MIN_DAGEN), lading: lading.top(40, MIN_DAGEN)
    };
}

export function samenvatting(r) {
    const regels = [`Periode: ${r.periode.van} t/m ${r.periode.tot}; dagen met genoeg berichten (ma-zo): ${r.actieveDagen.join(' ')}`, '',
        'a. Vaste treinen: gezien op % van de dagen', `  ${''.padEnd(22)} dagen  ${DAGEN.map(d => d.padStart(4)).join('')}`];
    const lijst = paren => paren.map(([k, n]) => `${k} ${n}`).join(', ') || '-';
    const venster = v => (v ? `${v.van}-${v.tot} (${v.n})` : '-');
    for (const s of r.systemen) {
        regels.push(`  ${s.sleutel.padEnd(22)} ${String(s.dagen).padStart(5)}  ${s.kans.map(k => String(k ?? '-').padStart(4)).join('')}`);
        regels.push(`    oost ${venster(s.oost)}   west ${venster(s.west)}   ${lijst(s.vervoerders)}   ri ${lijst(s.doelen)}`);
    }
    regels.push('', 'b. Treinnamen die nog niet bij de vaste treinen staan (dagen gezien)', `  ${lijst(r.nieuw)}`);
    regels.push('', "c. Onbekend (dagen gezien)", `  na 'ri':    ${lijst(r.naRi)}`, `  locseries:  ${lijst(r.series)}`, `  na 'met':   ${lijst(r.lading)}`);
    return regels.join('\n');
}

function main() {
    const pad = process.argv.slice(2).find(a => !a.startsWith('--'));
    if (!pad) {
        console.error('Gebruik: node chatmining/patronen.mjs /pad/naar/_chat.txt [--weken=26]');
        process.exit(1);
    }
    const weken = Number(process.argv.find(a => a.startsWith('--weken='))?.split('=')[1]) || 26;
    const patronen = JSON.parse(readFileSync(new URL('../treinpatronen.json', import.meta.url), 'utf8'));
    let r;
    try {
        r = meetPatronen(readFileSync(pad, 'utf8'), { weken, patronen });
    } catch (fout) {
        // Alleen de soort fout: een melding of stacktrace kan berichttekst bevatten
        console.error(`Meting mislukt (${fout?.code || fout?.name || 'onbekende fout'}).`);
        process.exit(1);
    }
    console.log(r ? samenvatting(r) : 'Geen berichten gevonden.');
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) main();
