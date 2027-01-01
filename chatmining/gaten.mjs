#!/usr/bin/env node
/**
 * Leert gaten.json: in welke gaten tussen de reizigerstreinen goederentreinen op de
 * Bentheimroute rijden, en hoe ver de app er met zijn berekening naast zit.
 *
 * Gebruik: node chatmining/gaten.mjs /pad/naar/_chat.txt /pad/naar/treinen [--schrijf]
 *
 * De tweede map komt van chatmining/gereden_treinen.py (per maand een bestand). Het
 * script toetst eerst: geleerd op de ene helft van de maanden, gemeten op de andere.
 * Het toont en schrijft alleen aantallen, nooit berichten of namen.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import * as bt from './backtest.mjs';
import { getState } from '../assets/js/state.js';
import { besteVerschuiving, gatOp, groepVan } from '../assets/js/gat.js';

const RANDEN = [0, 1, 2, 3, 4, 5, 6, 7, 8, 10, 12, 15, 20, 30];
const VANAF = -20, TOT = 90, BREED = 2.5;
const KLASSEN = [25, 60, 9999];          // berekende rijtijd in minuten
const GRENS = /^(BH|GI|GILDEHAUS|SBG|RHEINE|SCHUTTORF|LUTTE)$/;

const [chat, map] = process.argv.slice(2).filter(a => !a.startsWith('--'));
if (!map) {
    console.error('Gebruik: node chatmining/gaten.mjs /pad/naar/_chat.txt /pad/naar/treinen [--schrijf]');
    process.exit(1);
}
bt.laadData();
const { trajectories, distanceMatrix: D } = getState();
const lijn = trajectories.Bentheimroute;
const km = new Map();
lijn.forEach((c, i) => km.set(c, i ? km.get(lijn[i - 1]) + (D[lijn[i - 1]]?.[c] || D[c]?.[lijn[i - 1]] || 1) : 0));

// --- Gereden reizigerstreinen ---
const maanden = new Map(), dagen = new Map(), passagesVan = new Map();
function treinen(datum, echt) {
    const sleutel = `${datum}${echt}`;
    if (dagen.has(sleutel)) return dagen.get(sleutel);
    const maand = datum.slice(0, 7), pad = join(map, `${maand}.json`);
    if (!maanden.has(maand)) maanden.set(maand, existsSync(pad) ? JSON.parse(readFileSync(pad)) : null);
    const uit = maanden.get(maand)?.[datum]?.map(([, haltes]) => {
        const punten = haltes.filter(h => km.has(h[0])).map(h => [km.get(h[0]), echt ? h[3] : h[1], echt ? h[4] : h[2]]);
        if (punten.length < 2) return null;
        const r = Math.sign(punten.at(-1)[0] - punten[0][0]);
        return punten.every((p, i) => !i || Math.sign(p[0] - punten[i - 1][0]) === r) ? { r, punten } : null;
    }).filter(Boolean) || null;
    dagen.set(sleutel, uit);
    return uit;
}
function langs({ punten }, x) {
    for (let i = 0; i < punten.length; i++) {
        const [k, aan, weg] = punten[i];
        if (Math.abs(k - x) < 1e-6) return [aan, weg];
        if (i && (x - punten[i - 1][0]) * (x - k) < 0) {
            const t = punten[i - 1][2] + (aan - punten[i - 1][2]) * (x - punten[i - 1][0]) / (k - punten[i - 1][0]);
            return [t, t];
        }
    }
    return null;
}
/** [aankomst, vertrek] in minuten van de dag, van alle treinen in richting r langs een station. */
function passages(datum, code, r, echt) {
    const sleutel = [datum, code, r, echt].join();
    if (!passagesVan.has(sleutel)) passagesVan.set(sleutel, (treinen(datum, echt) || []).filter(t => t.r === r).map(t => langs(t, km.get(code))).filter(Boolean));
    return passagesVan.get(sleutel);
}

// --- Waarnemingen en voorspelparen ---
const gelezen = bt.leesExport(readFileSync(chat, 'utf8'));
const waarnemingen = bt.waarnemingenUit(bt.verwerkBerichten(gelezen.berichten || gelezen));
const perId = new Map(waarnemingen.map(w => [w.id, w]));
const gebied = new Set(lijn.slice(lijn.indexOf('ODZ'), lijn.indexOf('AMF') + 1)); // waar de app schuift
const spots = waarnemingen.filter(w => w.reis && !w.meerdereTreinen && w.kenmerken.melding !== 'staat stil' && gebied.has(w.station)).map(w => {
    const verder = w.reis.find((p, i) => i && km.has(p.code) && km.get(p.code) !== km.get(w.station));
    return verder && { datum: w.datum, code: w.station, t: w.tijdMin, r: Math.sign(km.get(verder.code) - km.get(w.station)) };
}).filter(s => s && treinen(s.datum, false));
const paren = bt.meetNauwkeurigheid(bt.bouwKetens(waarnemingen), { indeling: bt.maakIndeling() }).paren
    .map(p => ({ ...p, datum: perId.get(p.anker).datum, stil: perId.get(p.anker).kenmerken.melding === 'staat stil', r: Math.sign(km.get(p.naar) - km.get(p.van)) }))
    .filter(p => km.has(p.van) && km.has(p.naar) && !GRENS.test(p.van) && treinen(p.datum, false));

const richting = r => (r > 0 ? 'west' : 'oost'); // de lijn staat van oost naar west
const rond = x => Math.round(x * 1000) / 1000;

/** Leert gewichten en fouten uit de maanden waarvoor `mag` waar is. */
function leer(mag, echt = false) {
    const tel = {};
    for (const s of spots.filter(x => mag(x.datum))) {
        const g = tel[groepVan(lijn, s.code, richting(s.r))] ??= [0, 1].map(() => RANDEN.map(() => [1, 1]));
        const P = passages(s.datum, s.code, s.r, echt);
        const bij = (d, j, n) => gatOp(P, s.t + d).forEach((m, k) => { g[k][RANDEN.findLastIndex(x => m >= x)][j] += n; });
        bij(0, 0, 1);
        // Ter vergelijking: hetzelfde station, tot een half uur eerder en later
        for (let d = -28; d <= 28; d += 4) if (d) bij(d, 1, 1 / 14);
    }
    const gewichten = Object.fromEntries(Object.entries(tel).sort().map(([naam, g]) => [naam, Object.fromEntries(g.map((v, k) => {
        const som = j => v.reduce((a, x) => a + x[j], 0);
        return [k ? 'tot' : 'na', v.map(x => rond((x[0] + 3) / som(0) / ((x[1] + 3) / som(1))))];
    }))]));
    const fouten = KLASSEN.map((tot, k) => {
        const e = paren.filter(p => mag(p.datum) && p.voorspeld < tot && p.voorspeld >= (KLASSEN[k - 1] || 0)).map(p => -p.fout);
        const kans = [];
        for (let x = VANAF; x <= TOT; x++) kans.push(.002 + e.reduce((s, f) => s + Math.exp(-(((x - f) / BREED) ** 2) / 2), 0) / e.length);
        return { tot, n: e.length, kans: kans.map(v => Math.round(v * 1e4) / 1e4) };
    });
    return { vanaf: VANAF, randen: RANDEN, gewichten, fouten };
}

// --- Toets: leren op de ene helft van de maanden, meten op de andere ---
const helft = d => Number(d.slice(5, 7)) % 2;
const geldt = p => !p.stil && gebied.has(p.naar);
function toets(echt) {
    const uit = [];
    for (const f of [0, 1]) {
        const gaten = leer(d => helft(d) !== f);
        for (const p of paren.filter(x => helft(x.datum) === f)) {
            const t = p.ankerMin + p.voorspeld;
            const P = passages(p.datum, p.naar, p.r, echt).map(x => x.map(m => m - t));
            const schuif = geldt(p) ? besteVerschuiving(gaten, groepVan(lijn, p.naar, richting(p.r)), p.voorspeld, P) : 0;
            uit.push({ f, oud: p.fout, nieuw: p.fout + schuif, geldt: geldt(p) });
        }
    }
    return uit;
}
const deel = (L, k, test) => `${(100 * L.filter(x => test(x[k])).length / L.length).toFixed(1)}%`.padStart(7);
function toon(naam, L) {
    for (const k of ['oud', 'nieuw']) {
        const a = L.map(x => Math.abs(x[k])).sort((x, y) => x - y);
        console.log(`${naam.padEnd(34)} ${k.padEnd(6)} n=${String(L.length).padStart(3)}  mediaan ${a[a.length >> 1].toFixed(1).padStart(4)}  ≤3${deel(L, k, x => Math.abs(x) <= 3)}  ≤5${deel(L, k, x => Math.abs(x) <= 5)}  ≤10${deel(L, k, x => Math.abs(x) <= 10)}  te laat >10${deel(L, k, x => x > 10)}`);
    }
}
for (const echt of [false, true]) {
    const L = toets(echt), soort = echt ? 'echte tijden' : 'geplande tijden';
    toon(`alles, ${soort}`, L);
    toon(`  Oldenzaal-Amersfoort`, L.filter(x => x.geldt));
    for (const f of [0, 1]) toon(`  ${f ? 'oneven' : 'even'} maanden`, L.filter(x => x.f === f));
    const beter = L.filter(x => Math.abs(x.nieuw) <= 3 && Math.abs(x.oud) > 3).length, slechter = L.filter(x => Math.abs(x.nieuw) > 3 && Math.abs(x.oud) <= 3).length;
    console.log(`  binnen 3 minuten gekomen: ${beter}, eruit gevallen: ${slechter}\n`);
}

if (process.argv.includes('--schrijf')) {
    const alle = leer(() => true);
    const datums = spots.map(s => s.datum).sort();
    writeFileSync(new URL('../gaten.json', import.meta.url), `${JSON.stringify({
        _comment: "Gemaakt door chatmining/gaten.mjs. 'gewichten': hoeveel vaker dan bij toeval een goederentrein zo lang na (na) of voor (tot) een reizigerstrein rijdt, per deel van de Bentheimroute en richting; de vakken beginnen bij de minuten in 'randen'. 'fouten': kans per minuut dat de trein zoveel later (of eerder) komt dan berekend, vanaf 'vanaf', voor een berekende rijtijd korter dan 'tot' minuten. Alleen aantallen uit spotmeldingen naast de gereden treinen uit het archief van Rijden de Treinen (CC BY 4.0).",
        van: datums[0], tot: datums.at(-1), spots: spots.length, paren: paren.length, ...alle
    }, (k, v) => (Array.isArray(v) && typeof v[0] === 'number' ? JSON.stringify(v) : v), 1).replace(/"(\[[^"]*\])"/g, '$1')}\n`);
    console.log(`gaten.json geschreven: ${spots.length} spots, ${paren.length} paren`);
}
