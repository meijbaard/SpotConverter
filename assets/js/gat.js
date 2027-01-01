// gat.js — schuift een berekende doorkomst naar het waarschijnlijkste gat tussen de
// reizigerstreinen. Hoe waarschijnlijk een gat is en hoe ver de berekening er meestal
// naast zit staat in gaten.json (geleerd uit spotmeldingen, zie chatmining/gaten.mjs).
// Zonder DOM.
import { getState } from './state.js';
import { heeftDag, isDubbelspoor, reizigersRond } from './reizigers.js';
import { dichtstbijzijndPad, geldendeVariant, wachtOpRegelpunt, padMinuutHier } from './paden.js';
import { PAD_MARGE, padMinuten, regelPaden } from './routing.js';

const MINUUT = 60000;
const ZEKER = 10;      // korter na de spot is de berekende tijd zelf al hard genoeg
const VRIJ = 2;        // zoveel minuten blijft een goederentrein van een reizigerstrein
const HOOGSTENS = 8;   // verder schuiven gaf binnen 3 minuten geen winst meer
const MINSTENS = 2;    // minder is schijnprecisie
const SNELST = 0.7;    // deel van de berekende rijtijd; sneller haalt een goederentrein niet
const BUURT = 30;      // zonder reizigerstrein binnen zoveel minuten valt er niets te kiezen

/** In welk vak van `randen` valt dit aantal minuten? */
const vak = (randen, minuten) => {
    let i = 0;
    while (i + 1 < randen.length && minuten >= randen[i + 1]) i++;
    return i;
};

/** Minuten na de vorige en tot de volgende trein op moment t; allebei 0 als er een staat. */
export function gatOp(passages, t) {
    let na = 99, tot = 99;
    for (const [aankomst, vertrek] of passages) {
        if (vertrek <= t) na = Math.min(na, t - vertrek);
        else if (aankomst >= t) tot = Math.min(tot, aankomst - t);
        else return [0, 0];
    }
    return [na, tot];
}

/** De sleutel in gaten.json voor een station op de lijn: deel van de route en richting. */
export function groepVan(lijn, code, richting) {
    const i = lijn.indexOf(code);
    const deel = i < lijn.indexOf('HGL') ? 'grens' : i <= lijn.indexOf('DVC') ? 'twente' : 'veluwe';
    return `${deel}-${richting}`;
}

/**
 * Hoeveel minuten de doorkomst waarschijnlijk van de berekende tijd afwijkt. `passages`
 * zijn de reizigerstreinen in dezelfde richting als [aankomst, vertrek], in minuten vanaf
 * de berekende tijd; `voorspeld` is de berekende rijtijd sinds de spot. 0 = laten staan.
 */
export function besteVerschuiving(gaten, groep, voorspeld, passages) {
    const gewicht = gaten?.gewichten?.[groep];
    const fout = gaten?.fouten?.find(f => voorspeld < f.tot) || gaten?.fouten?.at(-1);
    if (!gewicht || !fout || !(voorspeld > ZEKER) || !passages.some(([a, v]) => v >= -BUURT && a <= BUURT)) return 0;
    const kansen = [];
    let som = 0;
    fout.kans.forEach((kans, i) => {
        const x = gaten.vanaf + i;
        if (Math.abs(x) > HOOGSTENS || voorspeld + x < SNELST * voorspeld) return;
        const [na, tot] = gatOp(passages, x);
        const k = kans * gewicht.na[vak(gaten.randen, na)] * gewicht.tot[vak(gaten.randen, tot)];
        kansen.push([x, k, Math.min(na, tot) >= VRIJ]);
        som += k;
    });
    let op = 0;
    const midden = kansen.find(([, k]) => (op += k) >= som / 2)?.[0];
    // Het midden kan net op een trein vallen: dan de dichtstbijzijnde vrije minuut
    const vrij = kansen.filter(k => k[2]).sort((a, b) => Math.abs(a[0] - midden) - Math.abs(b[0] - midden) || b[1] - a[1])[0];
    return vrij && Math.abs(vrij[0]) >= MINSTENS ? vrij[0] : 0;
}

const klok = d => d.toTimeString().slice(0, 5);

/**
 * De reis met de doorkomst op station `index` in het waarschijnlijkste gat. Het verschil
 * is over de stations ervoor verdeeld en geldt ook voor alles erna, tot de trein ergens op
 * een vast pad wacht: daar vangt het wachten het op. `gat` op het resultaat zegt wat er is veranderd:
 * { minuten, berekend, voor, na }, met de reizigerstrein ervoor en erna (Date of null).
 * `vast` is de verschuiving die al in beeld staat: die blijft bij een klein verschil.
 * Waar niets te schuiven valt komt de analyse zelf terug: alleen op de Bentheimroute
 * tussen Oldenzaal en Amersfoort, niet voor treinen vanaf de grens, stilstaande of
 * aangekondigde treinen (`gezien` uit), museummaterieel of een aangeleverd pad.
 */
export function naarGat(analysis, index, { gezien = true, live = null, vast = null } = {}) {
    const { reizigers, gaten, trajectories, pathProfiles } = getState();
    const { journey } = analysis;
    const lijn = trajectories?.Bentheimroute || [];
    const spot = journey?.[0], station = journey?.[index];
    const plek = s => (s ? lijn.indexOf(s.code) : -1);
    const van = plek(spot), i = plek(station), grens = lijn.indexOf('ODZ');
    if (!reizigers || !gaten || !gezien || index < 1 || grens < 0) return analysis;
    if (van < grens || i < grens || i > lijn.indexOf('AMF') || journey.slice(0, index).some(s => plek(s) < 0)) return analysis;
    if (analysis.naVertrek || analysis.grensmarge || analysis.parsedMessage?.stock || station.pad || !heeftDag(reizigers, station.finalTime)) return analysis;

    const stap = Math.sign(i - van);
    const berekend = station.finalTime;
    const voorspeld = (berekend - spot.finalTime) / MINUUT;
    const ritten = reizigersRond(reizigers, station.code, new Date(berekend - 60 * MINUUT), new Date(+berekend + 60 * MINUUT), live)
        .filter(r => !r.vervalt && ((r.volgende && r.volgende === lijn[i + stap]) || (r.vorige && r.vorige === lijn[i - stap])));
    let minuten = besteVerschuiving(gaten, groepVan(lijn, station.code, stap > 0 ? 'west' : 'oost'), voorspeld,
        ritten.map(r => [(r.aankomst - berekend) / MINUUT, (r.vertrek - berekend) / MINUUT]));
    if (vast !== null && Math.abs(minuten - vast) < MINSTENS) minuten = vast;
    if (!minuten) return analysis;

    const factor = (voorspeld + minuten) / voorspeld;
    const codes = journey.map(s => s.code);
    let rest = minuten; // wat er na het doelstation nog van het verschil over is
    const profielVan = s => s.pad && pathProfiles.find(p => p.id === s.pad.id);
    // Komt hij door de verschuiving op het andere pad van de dag (dagpad of avondpad), dan
    // rijdt hij vanaf dat regelpunt met de minuten daarvan: { profiel, punt, vertrek }
    let ander = null;
    const opAnder = (s, n, aankomst) => {
        const { profiel } = ander, punt = profiel.punten[profiel.index.get(s.code)];
        const laatste = n === journey.length - 1;
        const waitTime = laatste ? 0 : profiel.regelpunten.has(s.code)
            ? wachtOpRegelpunt(profiel, punt, aankomst.getMinutes()) : punt.vertrek - punt.aankomst;
        const vertrek = +aankomst + waitTime * MINUUT, finalTime = new Date(Math.round(vertrek / MINUUT) * MINUUT);
        ander = { profiel, punt, vertrek };
        rest = Math.round((finalTime - s.finalTime) / MINUUT);
        const pad = dichtstbijzijndPad(profiel, finalTime.getMinutes() - Math.round(laatste ? punt.aankomst : punt.vertrek));
        return { ...s, finalTime, time: klok(finalTime), waitTime, stop: waitTime > 0, pad: { ...s.pad, ...pad, minuut: padMinuutHier({ finalTime }, pad.afwijking), id: profiel.id, naam: profiel.naam }, viaPad: pad.opSlot };
    };
    const nieuw = journey.map((s, n) => {
        if (!n) return s;
        if (ander && s.pad && ander.profiel.index.has(s.code)) {
            return opAnder(s, n, new Date(ander.vertrek + (ander.profiel.punten[ander.profiel.index.get(s.code)].aankomst - ander.punt.vertrek) * MINUUT));
        }
        const profiel = n > index && rest !== 0 ? profielVan(s) : null;
        if (profiel?.regelpunten.has(s.code) && n < journey.length - 1) {
            // Een andere aankomst op een regelpunt van het pad: opnieuw kijken op welk pad hij verder gaat
            const aankomst = new Date(+s.finalTime + (rest - s.waitTime) * MINUUT);
            const basis = pathProfiles.find(p => p.id === (profiel.variantVan || profiel.id));
            const vanaf = profiel === basis ? journey.find(x => x.pad?.id === profiel.id).code : undefined;
            const geldend = geldendeVariant(basis, pathProfiles, s.code, aankomst, true, vanaf) || basis;
            if (geldend !== profiel) {
                ander = { profiel: geldend };
                return opAnder(s, n, aankomst);
            }
            const punt = profiel.punten[profiel.index.get(s.code)];
            const waitTime = wachtOpRegelpunt(profiel, punt, s.pad.start + s.pad.afwijking + punt.vertrek - s.waitTime + rest);
            rest += waitTime - s.waitTime;
            const finalTime = new Date(+s.finalTime + rest * MINUUT);
            return { ...s, finalTime, time: klok(finalTime), waitTime };
        }
        if (n > index && s.waitTime > 0 && !s.grens && !s.stop) {
            // Hij wacht hier op een vast pad: eerder of later aankomen verandert alleen het wachten
            const waitTime = Math.max(0, s.waitTime - rest);
            rest = Math.max(0, rest - s.waitTime);
            const finalTime = new Date(+s.finalTime + rest * MINUUT);
            return { ...s, finalTime, time: klok(finalTime), waitTime };
        }
        if (n > index && rest < 0 && !s.grens) {
            // Hij reed hier net achter een pad aan; zou hij er nu voor komen, dan wacht hij daarop
            const achter = Math.min(...regelPaden(codes, n).map(m => (s.finalTime.getMinutes() - m + 60) % 60));
            if (achter <= PAD_MARGE && achter < -rest) {
                const waitTime = -rest - achter;
                rest = -achter;
                const finalTime = new Date(+s.finalTime + rest * MINUUT);
                return { ...s, finalTime, time: klok(finalTime), waitTime };
            }
        }
        const bij = n < index ? Math.round((s.finalTime - spot.finalTime) / MINUUT * (factor - 1)) : n === index ? minuten : rest;
        const finalTime = new Date(+s.finalTime + bij * MINUUT);
        // Rijdt hij sneller dan berekend, dan staat hij onderweg ook korter stil
        return { ...s, finalTime, time: klok(finalTime), waitTime: n <= index && factor < 1 ? Math.round(s.waitTime * factor) : s.waitTime };
    });
    // Een verschoven tijd ligt anders ten opzichte van het pad
    nieuw.forEach((s, n) => {
        const bij = (s.finalTime - journey[n].finalTime) / MINUUT;
        if (bij && s.pad && s.pad.id === journey[n].pad.id) {
            const pad = dichtstbijzijndPad(profielVan(s), s.pad.start + s.pad.afwijking + bij);
            nieuw[n] = { ...s, pad: { ...s.pad, ...pad, minuut: padMinuutHier(s, pad.afwijking) }, viaPad: pad.opSlot };
        }
    });
    const tijd = nieuw[index].finalTime;
    return {
        ...analysis, journey: nieuw,
        gat: {
            minuten, berekend,
            voor: ritten.filter(r => r.vertrek <= tijd).at(-1)?.vertrek || null,
            na: ritten.find(r => r.aankomst >= tijd)?.vertrek || null
        }
    };
}

/**
 * Zet de ✓ van de vaste goederenpaden (goederenpaden.csv) goed: weg als de verschoven
 * tijd er niet meer bij past, of als er die dag op gewoon dubbelspoor op die padminuut
 * al een reizigerstrein dezelfde kant op rijdt.
 */
export function werkPadenBij(analysis) {
    const { reizigers, baanvakken } = getState();
    const { journey } = analysis;
    if (!reizigers || !journey || analysis.naVertrek) return analysis;
    const codes = journey.map(s => s.code);
    let anders = false;
    const nieuw = journey.map((s, i) => {
        if (s.pad || !s.viaPad && !analysis.gat) return s;
        const volgende = codes[i + 1], vorige = codes[i - 1];
        const dag = heeftDag(reizigers, s.finalTime);
        const naar = dag && volgende && isDubbelspoor(baanvakken, s.code, volgende), van = dag && vorige && isDubbelspoor(baanvakken, vorige, s.code);
        const viaPad = padMinuten(codes, i).some(minuut => {
            const verschil = ((minuut - s.finalTime.getMinutes() + 90) % 60) - 30;
            if (Math.abs(verschil) > PAD_MARGE) return false;
            const pad = +s.finalTime + verschil * MINUUT;
            return !(naar || van) || !reizigersRond(reizigers, s.code, new Date(pad - BUURT * MINUUT), new Date(pad + BUURT * MINUUT))
                .some(r => ((naar && r.volgende === volgende) || (van && r.vorige === vorige))
                    && r.aankomst - pad < VRIJ * MINUUT && pad - r.vertrek < VRIJ * MINUUT);
        });
        if (viaPad === s.viaPad) return s;
        anders = true;
        return { ...s, viaPad };
    });
    return anders ? { ...analysis, journey: nieuw } : analysis;
}
