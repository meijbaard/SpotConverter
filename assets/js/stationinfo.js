// stationinfo.js — voorzieningen en OV-fiets van het gekozen doelstation.
// Bron: places.ns-mlab.nl (de publieke places-backend van de NS-app): geen
// sleutel nodig, CORS open, https. De twee onderdelen (OV-fiets en
// voorzieningen) worden los van elkaar opgehaald: valt er één weg, dan blijft
// de andere zichtbaar. Valt alles weg, dan zegt het blok dat kort, in plaats
// van stil te verdwijnen.

import { getStationByCode } from './state.js';

const BASIS = 'https://places.ns-mlab.nl/api/v2';
export const TIMEOUT_MS = 6000;   // een hangende dienst houdt het blok niet eeuwig leeg
export const CACHE_MS = 2 * 60 * 1000;   // daarna opnieuw ophalen: het is een actuele stand
const cache = new Map();          // stationscode -> { html, tot }, alleen na volledig succes
let laatsteAanvraag = 0;          // race-guard bij snel wisselen van doelstation

const escHtml = s => String(s).replace(/[&<>"']/g, c => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

async function haalJson(url, fetchFn, timeoutMs) {
    const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
    const klok = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
    try {
        const resp = await fetchFn(url, {
            headers: { 'Accept': 'application/json' },
            ...(ctrl ? { signal: ctrl.signal } : {})
        });
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        return await resp.json();
    } finally {
        if (klok) clearTimeout(klok);
    }
}

/**
 * Vat de payload van beide endpoints samen tot wat een spotter wil weten:
 * hoeveel OV-fietsen staan er, en is er koffie/eten, een toilet, kluizen.
 * Pure functie, zodat hij testbaar is met vastgelegde API-antwoorden.
 */
export function vatStationInfoSamen(ovfietsPayload, voorzieningenPayload) {
    const info = { ovfiets: null, eten: [], winkels: 0, toilet: false,
                   kluizen: false, lift: false, wachtruimte: false };

    let fietsen = 0, fietsLocaties = 0, open = false;
    for (const plek of ovfietsPayload || []) {
        for (const loc of plek.locations || []) {
            fietsLocaties++;
            const n = Number((loc.extra || {}).rentalBikes);
            if (!isNaN(n)) fietsen += n;
            if (loc.open === 'Yes') open = true;
        }
    }
    if (fietsLocaties) info.ovfiets = { aantal: fietsen, locaties: fietsLocaties, open };

    for (const v of voorzieningenPayload || []) {
        const naam = v.name || '';
        const type = v.stationFacilityType || '';
        if (type === 'FOOD_AND_DRINK') {
            if (info.eten.length < 4 && !info.eten.includes(naam)) info.eten.push(naam);
        } else if (type === 'SHOP') {
            info.winkels++;
        } else if (/toilet/i.test(naam)) {
            info.toilet = true;
        } else if (/kluizen/i.test(naam)) {
            info.kluizen = true;
        } else if ((v.identifiers || []).includes('lift')) {
            info.lift = true;
        } else if (/wachtruimte/i.test(naam)) {
            info.wachtruimte = true;
        }
    }
    return info;
}

/**
 * Een Nederlands reizigersstation heeft altijd wel een voorziening. Geeft NS
 * daar een lege lijst, dan is dat een storing (zoals in december 2026), geen
 * station zonder voorzieningen. Op een emplacement is leeg gewoon leeg.
 */
function isReizigersstation(code) {
    const s = getStationByCode(code);
    return !!s && s.country === 'NL' && !!s.type;
}

function stationNaam(code) {
    return getStationByCode(code)?.name_long || code;
}

/**
 * HTML voor het blok. `mislukt` noemt de onderdelen die niet op te halen
 * waren ('ovfiets', 'voorzieningen'); die krijgen een korte regel.
 */
export function infoHtml(code, info, mislukt = []) {
    const naam = escHtml(stationNaam(code));
    const regels = [];
    if (info.ovfiets) {
        const status = info.ovfiets.open ? '' : ' (nu gesloten)';
        const spreiding = info.ovfiets.locaties > 1 ? ` op ${info.ovfiets.locaties} plekken` : '';
        regels.push(`🚲 <strong>${info.ovfiets.aantal} OV-fietsen</strong>${spreiding}${status}`);
    }
    if (info.eten.length) regels.push(`☕ ${info.eten.map(escHtml).join(' · ')}`);
    if (info.winkels) regels.push(`🛒 ${info.winkels} winkel${info.winkels > 1 ? 's' : ''}`);
    const overig = [info.toilet && '🚻 toilet', info.kluizen && '🔒 kluizen',
                    info.wachtruimte && '🪑 wachtruimte', info.lift && '♿ lift']
        .filter(Boolean).join(' · ');
    if (overig) regels.push(overig);
    const ontbreekt = { ovfiets: 'OV-fietsen', voorzieningen: 'voorzieningen' };
    const niet = mislukt.map(m => ontbreekt[m]).filter(Boolean);
    if (niet.length) regels.push(`<span class="stationinfo-mis">${niet.join(' en ')} nu niet op te halen</span>`);
    if (!regels.length) return '';

    return `
        <h2 class="segment-titel">Op ${naam}</h2>
        <ul class="stationinfo-lijst">${regels.map(r => `<li>${r}</li>`).join('')}</ul>
        <p class="somda-bron">Actuele stand · bron: NS (places)</p>`;
}

/**
 * Haalt OV-fiets en voorzieningen los van elkaar op en geeft de HTML van het
 * blok terug, plus of alles gelukt is (alleen dan mag het in de cache).
 * Los van de DOM, zodat het testbaar is met een nagebootste fetch.
 */
export async function haalStationInfo(code, { fetchFn = globalThis.fetch, timeoutMs = TIMEOUT_MS } = {}) {
    const c = encodeURIComponent(code);
    const [ovfiets, voorzieningen] = await Promise.allSettled([
        haalJson(`${BASIS}/ovfiets?station_code=${c}`, fetchFn, timeoutMs),
        haalJson(`${BASIS}/places?station_code=${c}&type=stationfacility`, fetchFn, timeoutMs)
    ]);
    const mislukt = [];
    if (ovfiets.status !== 'fulfilled') mislukt.push('ovfiets');
    if (voorzieningen.status !== 'fulfilled') mislukt.push('voorzieningen');

    const leeg = r => r.status === 'fulfilled' && !(r.value?.payload || []).length;
    if (isReizigersstation(code) && leeg(voorzieningen)) {
        mislukt.push('voorzieningen');
        // Geen OV-fiets kan kloppen, maar niet als de hele dienst leeg is.
        if (leeg(ovfiets)) mislukt.push('ovfiets');
    }

    if (mislukt.length === 2) {
        return {
            gelukt: false,
            html: `<div class="segment segment-groen stationinfo-segment">
        <h2 class="segment-titel">Op ${escHtml(stationNaam(code))}</h2>
        <p class="stationinfo-mis">OV-fiets en voorzieningen zijn nu niet op te halen.</p>
        <p class="somda-bron">bron: NS (places)</p></div>`
        };
    }
    const info = vatStationInfoSamen(
        ovfiets.status === 'fulfilled' ? ovfiets.value?.payload : [],
        voorzieningen.status === 'fulfilled' ? voorzieningen.value?.payload : []);
    const html = infoHtml(code, info, mislukt);
    return {
        gelukt: mislukt.length === 0,
        html: html ? `<div class="segment segment-groen stationinfo-segment">${html}</div>` : ''
    };
}

/**
 * Vult #stationinfo-block asynchroon voor het doelstation. Wordt aangeroepen
 * na elke analyse.
 */
export async function renderStationInfo(code) {
    const container = document.getElementById('stationinfo-block');
    if (!container) return;
    if (!code) { container.innerHTML = ''; return; }

    const aanvraag = ++laatsteAanvraag;
    const bewaard = cache.get(code);
    if (bewaard && Date.now() < bewaard.tot) {
        container.innerHTML = bewaard.html;
        return;
    }
    container.innerHTML = '';

    try {
        const { html, gelukt } = await haalStationInfo(code);
        if (gelukt) cache.set(code, { html, tot: Date.now() + CACHE_MS });
        if (aanvraag === laatsteAanvraag) container.innerHTML = html;
    } catch {
        if (aanvraag === laatsteAanvraag) container.innerHTML = '';
    }
}
