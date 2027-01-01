// kaart.js — routekaart als inline SVG, zonder externe bibliotheken of tiles.
// Achtergrond: de echte spoorgeometrie uit spoorkaart.json (NS Spoorkaart-API);
// zolang dat bestand ontbreekt worden rechte lijnen tussen de trajectstations
// getekend. Daaroverheen: de berekende route, de spot-/doel-/eindpunten en —
// bij een trein die nu onderweg is — de geschatte actuele positie.

import { getState, getStationByCode } from './state.js';
import { escHtml } from './weergave.js';

// Vaste tekenruimte; de projectie schaalt de route hierin met wat marge
const VB_B = 100, VB_H = 78;
// Lettermaat van de plaatsnamen op een telefoon (zie .kaart-label in de CSS)
const LETTER = 3.4;

/** Eén markering: ring = gespot, vierkant = eindpunt, gevuld = doel, driehoek = nu. */
function vorm(soort, x, y) {
    const c = `class="kaart-${soort}"`;
    const f = n => n.toFixed(2);
    if (soort === 'eind') return `<rect ${c} x="${f(x - 1.5)}" y="${f(y - 1.5)}" width="3" height="3"/>`;
    if (soort === 'trein') return `<path ${c} d="M${f(x)} ${f(y - 2.5)}L${f(x + 2.3)} ${f(y + 1.6)}L${f(x - 2.3)} ${f(y + 1.6)}Z"/>`;
    return `<circle ${c} cx="${f(x)}" cy="${f(y)}" r="1.7"/>`;
}

const LEGENDA = { spot: 'gespot', doel: 'doelstation', eind: 'eindpunt', trein: 'nu (schatting)' };

/** Alle achtergrondlijnen als [[lon,lat],...] — NS-geometrie of traject-fallback. */
function netwerkLijnen() {
    const { spoorkaart, trajectories, stationCoords } = getState();
    if (spoorkaart?.lijnen?.length) return spoorkaart.lijnen;

    const lijnen = [];
    for (const naam in trajectories || {}) {
        let lijn = [];
        for (const code of trajectories[naam]) {
            const c = stationCoords[code];
            if (c && c.lon !== undefined) {
                lijn.push([Number(c.lon), Number(c.lat)]);
            } else if (lijn.length >= 2) {
                lijnen.push(lijn); lijn = [];
            } else {
                lijn = [];
            }
        }
        if (lijn.length >= 2) lijnen.push(lijn);
    }
    return lijnen;
}

/** Routecoördinaten uit de journey (stations zonder coördinaten overslaan). */
function routeCoords(journey) {
    const coords = getState().stationCoords || {};
    return journey
        .map(s => ({ s, c: coords[s.code] }))
        .filter(x => x.c && x.c.lon !== undefined)
        .map(x => ({ code: x.s.code, name: x.s.name, finalTime: x.s.finalTime,
                     lon: Number(x.c.lon), lat: Number(x.c.lat) }));
}

/**
 * Projectie: equirectangulair met breedtegraadcorrectie, passend gemaakt op
 * de route (met marge) binnen de viewBox. Geeft ook een schaalbare lijndikte.
 */
export function maakProjectie(punten, marge = 0.18) {
    const lats = punten.map(p => p.lat), lons = punten.map(p => p.lon);
    const midLat = (Math.min(...lats) + Math.max(...lats)) / 2;
    const kx = Math.cos(midLat * Math.PI / 180);

    let minX = Math.min(...lons) * kx, maxX = Math.max(...lons) * kx;
    let minY = -Math.max(...lats), maxY = -Math.min(...lats);
    const spanX = Math.max(maxX - minX, 0.05), spanY = Math.max(maxY - minY, 0.05);
    minX -= spanX * marge; maxX += spanX * marge;
    minY -= spanY * marge; maxY += spanY * marge;

    const schaal = Math.min(VB_B / (maxX - minX), VB_H / (maxY - minY));
    const offX = (VB_B - (maxX - minX) * schaal) / 2;
    const offY = (VB_H - (maxY - minY) * schaal) / 2;

    return {
        x: lon => (lon * kx - minX) * schaal + offX,
        y: lat => (-lat - minY) * schaal + offY,
        schaal
    };
}

/**
 * Geschatte actuele positie op de route: lineair tussen het laatst
 * gepasseerde en het eerstvolgende station. Null buiten het reisvenster.
 */
export function treinPositie(punten, nu = new Date()) {
    for (let i = 0; i < punten.length - 1; i++) {
        const a = punten[i], b = punten[i + 1];
        if (!a.finalTime || !b.finalTime) continue;
        if (nu >= a.finalTime && nu <= b.finalTime) {
            const duur = b.finalTime - a.finalTime;
            const f = duur > 0 ? (nu - a.finalTime) / duur : 0;
            return { lon: a.lon + (b.lon - a.lon) * f, lat: a.lat + (b.lat - a.lat) * f };
        }
    }
    return null;
}

function pad(lijn, prj) {
    return lijn.map((p, i) => `${i ? 'L' : 'M'}${prj.x(p[0]).toFixed(2)} ${prj.y(p[1]).toFixed(2)}`).join('');
}

/** Bouwt de SVG-kaart voor een analyse; lege string als er te weinig data is. */
export function kaartSvg(journey, { targetCode = null, nu = new Date() } = {}) {
    if (!journey || journey.length < 2) return '';
    const route = routeCoords(journey);
    if (route.length < 2) return '';

    const prj = maakProjectie(route);
    const binnen = p => {
        const x = prj.x(p[0]), y = prj.y(p[1]);
        return x > -25 && x < VB_B + 25 && y > -25 && y < VB_H + 25;
    };

    // Landomtrek (gevuld) als geografische referentie, daaroverheen het spoornet
    let omtrekPaden = '';
    for (const ring of getState().nlOmtrek?.lijnen || []) {
        if (!ring.some(binnen)) continue;
        omtrekPaden += `<path d="${pad(ring, prj)}Z"/>`;
    }

    // Achtergrondnet: alleen lijnen die (deels) in beeld zijn
    let netPaden = '';
    for (const lijn of netwerkLijnen()) {
        if (!lijn.some(binnen)) continue;
        netPaden += `<path d="${pad(lijn, prj)}"/>`;
    }

    const routePad = pad(route.map(p => [p.lon, p.lat]), prj);

    // Plaatsnamen: spot, doel en eindpunt altijd (die winnen van alles);
    // grotere stations op de route erbij zolang labels elkaar niet verdringen
    const verplicht = [], optioneel = [];
    const verplichteCodes = new Set();
    route.forEach((p, i) => {
        if (i === 0 || i === route.length - 1 || (targetCode && p.code === targetCode)) {
            if (!verplichteCodes.has(p.code)) { verplicht.push(p); verplichteCodes.add(p.code); }
        } else if (/knooppunt|intercity/i.test(getStationByCode(p.code)?.type || '')) {
            optioneel.push(p);
        }
    });
    // Markeringen; valt het doel samen met het eindpunt, dan telt het doel
    const spot = route[0], eind = route[route.length - 1];
    const doel = targetCode && route.find((p, i) => i > 0 && p.code === targetCode);
    const positie = treinPositie(route, nu);
    const punten = [['spot', spot], doel !== eind && ['eind', eind], doel && ['doel', doel],
                    positie && ['trein', positie]].filter(Boolean);
    const markers = punten.map(([soort, p]) => vorm(soort, prj.x(p.lon), prj.y(p.lat))).join('');

    // Labels: eerst een plek zoeken waar de naam vrij staat. Gerekend met de
    // grootste lettermaat (mobiel), zodat namen ook daar niet overlappen.
    let labels = '';
    const bezet = punten.map(([, p]) => {
        const x = prj.x(p.lon), y = prj.y(p.lat);
        return [x - 1.5, y - 1.5, x + 1.5, y + 1.5];
    });
    // Punten op de routelijn: van de vrije plekken wint die met de minste lijn erdoor
    const lijn = route.slice(1).flatMap((b, i) => [0, 0.25, 0.5, 0.75].map(f => [
        prj.x(route[i].lon + (b.lon - route[i].lon) * f), prj.y(route[i].lat + (b.lat - route[i].lat) * f)]));
    const opLijn = ({ vak }) => lijn.filter(([x, y]) => x > vak[0] && x < vak[2] && y > vak[1] && y < vak[3]).length;
    // Is nergens plek vrij, dan telt alleen hoeveel er van de rest bedekt raakt
    const bedekt = ({ vak }) => bezet.reduce((som, b) => som
        + Math.max(0, Math.min(vak[2], b[2]) - Math.max(vak[0], b[0]))
        * Math.max(0, Math.min(vak[3], b[3]) - Math.max(vak[1], b[1])), 0);
    let haltes = '';
    const plaatsLabel = (p, moet) => {
        const naam = getStationByCode(p.code)?.name_short || p.code;
        const breed = naam.length * LETTER * 0.58;
        const px = prj.x(p.lon), py = prj.y(p.lat);
        const plekken = [[1.8, -1.6], [1.8, LETTER + 1], [-1.8, -1.6], [-1.8, LETTER + 1]].map(([dx, dy]) => {
            const x = px + dx, y = py + dy, links = dx < 0 ? x - breed : x;
            return { x, y, eind: dx < 0, vak: [links, y - LETTER * 0.8, links + breed, y + LETTER * 0.2] };
        });
        const inBeeld = ({ vak }) => vak[0] >= 0 && vak[2] <= VB_B && vak[1] >= 0 && vak[3] <= VB_H;
        const vrij = ({ vak }) => bezet.every(b => vak[2] <= b[0] || vak[0] >= b[2] || vak[3] <= b[1] || vak[1] >= b[3]);
        const zichtbaar = plekken.filter(inBeeld);
        const plek = zichtbaar.filter(vrij).sort((a, b) => opLijn(a) - opLijn(b))[0] || (moet && (zichtbaar.sort((a, b) => bedekt(a) - bedekt(b))[0] || plekken[0]));
        if (!plek) return;
        bezet.push(plek.vak);
        if (!moet) haltes += `<circle class="kaart-halte" cx="${px.toFixed(2)}" cy="${py.toFixed(2)}" r="0.7"/>`;
        labels += `<text class="kaart-label" x="${plek.x.toFixed(2)}" y="${plek.y.toFixed(2)}"${plek.eind ? ' text-anchor="end"' : ''}>${escHtml(naam)}</text>`;
    };
    verplicht.forEach(p => plaatsLabel(p, true));
    optioneel.forEach(p => plaatsLabel(p, false));

    return `<svg class="kaart-svg" viewBox="0 0 ${VB_B} ${VB_H}" xmlns="http://www.w3.org/2000/svg"
                 role="img" aria-label="Route op de kaart">
        <g class="kaart-omtrek">${omtrekPaden}</g>
        <g class="kaart-net">${netPaden}</g>
        <path class="kaart-route" d="${routePad}"/>
        ${haltes}${markers}
        <g class="kaart-labels">${labels}</g>
    </svg>`;
}

/** Kaartsegment voor de analyseweergave (lege string zonder bruikbare kaart). */
export function kaartSegmentHtml(journey, targetCode) {
    const svg = kaartSvg(journey, { targetCode });
    if (!svg) return '';
    // Alleen uitleggen wat er op deze kaart staat
    const legenda = Object.entries(LEGENDA).filter(([soort]) => svg.includes(`class="kaart-${soort}"`))
        .map(([soort, tekst]) => `<span class="kaart-leg"><svg viewBox="-3 -3 6 6" aria-hidden="true">${vorm(soort, 0, 0)}</svg>${tekst}</span>`).join('');
    const bron = getState().spoorkaart?.lijnen?.length
        ? 'spoorgeometrie: NS Spoorkaart-API'
        : 'schematische lijnen tussen stations';
    return `
      <div class="segment segment-wit kaart-block">
        <h2 class="segment-titel">Route op de kaart</h2>
        ${svg}
        <p class="kaart-legenda">
          ${legenda}
          <span class="kaart-bron">${bron}</span>
        </p>
      </div>`;
}
