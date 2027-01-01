// herkenning.js — laat zien wat er in een spotbericht herkend is en wat er
// ontbreekt, en helpt een ontbrekende richting aan te vullen. Zonder DOM.

import { getState, getStationByCode } from './state.js';
import { parseMessage } from './parser.js';
import { analyzeTrajectory } from './routing.js';
import { berichtCode } from './message.js';
import { escHtml, stationNaam } from './weergave.js';
import { netwerkCodes } from './zoeker.js';

/** Staat er maar één station in het bericht, en is dat de richting in plaats van de spotplek? */
export function alleenRichting(parsed) {
    return new Set(parsed?.routeCodes).size === 1 && !!parsed.plekken?.alleenDoel;
}

/**
 * De onderdelen van het bericht in de volgorde van de Gouden Formule:
 * { label, waarde, staat, noot }. `staat` is 'herkend', 'let-op' (wel gelezen,
 * maar niet bruikbaar voor de route), 'nodig' (ontbreekt en is nodig) of
 * 'ontbreekt' (ontbreekt, maar de route kan zonder).
 */
export function onderdelen(analysis) {
    const p = analysis?.parsedMessage;
    if (!p) return [];
    const codes = [...new Set(p.routeCodes)];
    // Een via-station pal naast het punt waar de trein kopmaakt telt gewoon mee;
    // alleen als de analyse er echt een heeft laten vallen, zeggen we dat
    const opRoute = (analysis.opmerkingen || []).includes('via-punt-vervallen')
        && new Set(analysis.journey.map(s => s.code));
    const uit = [];
    const mis = (label, waarde, staat = 'ontbreekt') => uit.push({ label, waarde, staat, noot: '' });
    const ok = (label, waarde, noot = '') => uit.push({ label, waarde, staat: 'herkend', noot });
    const station = (label, code) => {
        const noot = !netwerkCodes().has(code) ? 'niet in het netwerk'
            : (opRoute && !opRoute.has(code) ? 'niet op de route' : '');
        uit.push({ label, waarde: stationNaam(code), staat: noot ? 'let-op' : 'herkend', noot });
    };

    if (p.timestamp) ok('Tijd', p.timestamp); else mis('Tijd', 'ontbreekt', 'nodig');

    const doel = alleenRichting(p) ? codes[0] : (codes.length > 1 ? codes.at(-1) : null);
    if (codes.length && !alleenRichting(p)) station('Station', codes[0]);
    else mis('Station', 'ontbreekt', 'nodig');

    // "ri Den Haag via Hgl": Hengelo is dan niet de richting. Zonder 'via' is een
    // later station wél de richting ("ri Duitsland (Bh)", "nu naar huis")
    const onbekend = p.plekken?.onbekend;
    const onbekendeRichting = doel && codes.length > 1 && !!onbekend?.metVia;
    if (p.richtingLand && !alleenRichting(p)) ok('Richting', p.richtingLand.naam);
    else if (onbekendeRichting) {
        uit.push({ label: 'Richting', waarde: `„${onbekend.tekst}”`, staat: 'let-op', noot: 'niet herkend' });
    } else if (doel) station('Richting', doel);
    else if (analysis.richtingSchatting) {
        const waarde = analysis.richtingSchatting.richting === 'oost' ? 'oostwaarts' : 'westwaarts';
        uit.push({ label: 'Richting', waarde, staat: 'let-op', noot: 'geschat' });
    } else if (onbekend) {
        uit.push({ label: 'Richting', waarde: `„${onbekend.tekst}”`, staat: 'nodig', noot: 'niet herkend' });
    } else mis('Richting', 'ontbreekt', 'nodig');
    if (p.herkomst) ok('Komt uit', stationNaam(p.herkomst));
    codes.slice(1, onbekendeRichting ? undefined : -1).forEach(code => station('Via', code));

    if (p.carrier) ok('Vervoerder', p.carrier);
    else if (!p.stock) mis('Vervoerder', 'niet gevonden');

    if (p.locomotive) ok('Loc', p.locomotive);
    if (p.stock) ok('Materieel', p.stock);
    if (!p.locomotive && !p.stock) mis('Loc', 'niet gevonden');

    if (p.llt) ok('Lading', 'losse lok');
    else if (p.cargoRaw) ok('Lading', p.cargoRaw, p.belading || '');
    else if (p.belading) ok('Lading', p.belading);
    else if (!p.stock) mis('Lading', 'niet gevonden');
    return uit;
}

/** De onderdelen als rij labels boven het resultaat. */
export function herkendHtml(analysis) {
    const lijst = onderdelen(analysis);
    if (!lijst.length) return '';
    const items = lijst.map(({ label, waarde, staat, noot }) =>
        `<li class="herkend-deel herkend-${staat}"><span class="herkend-label">${escHtml(label)}</span> ${escHtml(waarde)}${noot ? ` <span class="herkend-noot">(${escHtml(noot)})</span>` : ''}</li>`);
    return `<ul class="herkend" aria-label="Herkend in je bericht">${items.join('')}</ul>`;
}

/** Wat er bij de foutmelding genoemd kan worden: het woord of de stations waar het om gaat. */
export function foutDetails(analysis) {
    const p = analysis?.parsedMessage;
    if (!p) return {};
    const codes = [...new Set(p.routeCodes)];
    return {
        onbekend: p.plekken?.onbekend?.tekst || null,
        alleenRichting: alleenRichting(p),
        stations: codes.map(stationNaam),
        buiten: codes.filter(c => !netwerkCodes().has(c)).map(stationNaam)
    };
}

/**
 * Het bericht met de richting erin: op de plaats van het niet herkende woord,
 * achter een 'ri' zonder station, of anders direct achter de spotplek.
 */
export function vulRichtingAan(bericht, parsed, code) {
    const { station, ri, onbekend } = parsed.plekken || {};
    const doel = berichtCode(code);
    if (onbekend) return bericht.slice(0, onbekend.index) + doel + bericht.slice(onbekend.eind);
    if (ri) return `${bericht.slice(0, ri.eind)} ${doel}${bericht.slice(ri.eind)}`;
    if (!station) return bericht;
    return `${bericht.slice(0, station.eind)} ri ${doel}${bericht.slice(station.eind)}`;
}

/**
 * Richtingen om uit te kiezen als alleen de spotplek bekend is: per kant de
 * eerste grotere plaats, of anders het eind van het traject (dichtstbij eerst). Alleen keuzes
 * waarmee het aangevulde bericht ook echt een route geeft: { code, naam, bericht }.
 */
export function richtingKeuzes(analysis, { max = 6 } = {}) {
    const p = analysis?.parsedMessage;
    if (analysis?.reden !== 'een-station' || !p?.plekken?.station || alleenRichting(p)) return [];
    const start = p.routeCodes[0];
    const groot = code => /intercity/i.test(getStationByCode(code)?.type || '');

    const kandidaten = new Set();
    for (const route of Object.values(getState().trajectories || {})) {
        const i = route.indexOf(start);
        if (i === -1) continue;
        for (const kant of [route.slice(i + 1), route.slice(0, i).reverse()]) {
            if (kant.length) kandidaten.add(kant.find(groot) || kant.at(-1));
        }
    }

    const keuzes = [];
    for (const code of kandidaten) {
        const bericht = vulRichtingAan(p.originalMessage, p, code);
        const nieuw = parseMessage(bericht);
        if (nieuw.routeCodes[0] !== start || nieuw.routeCodes.at(-1) !== code) continue;
        const { journey } = analyzeTrajectory({ ...nieuw, extrapolate: false, cargo: null });
        if (journey) keuzes.push({ code, bericht, onderweg: journey.slice(1, -1).map(s => s.code) });
    }
    // Ligt er al een andere grote plaats op de weg erheen, dan is die genoeg; een
    // klein eindpunt vervalt als een grote plaats verderop dezelfde kant op ligt
    const overbodig = k => keuzes.some(a => a !== k && (groot(k.code)
        ? groot(a.code) && k.onderweg.includes(a.code)
        : groot(a.code) && a.onderweg.includes(k.code)));
    return keuzes.filter(k => !overbodig(k))
        .sort((a, b) => a.onderweg.length - b.onderweg.length)
        .slice(0, max)
        .map(({ code, bericht }) => ({ code, naam: stationNaam(code), bericht }));
}
