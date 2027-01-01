// kaart.js — routekaart als inline SVG, zonder externe bibliotheken of tiles.
// Achtergrond: de echte spoorgeometrie uit spoorkaart.json (NS Spoorkaart-API);
// zolang dat bestand ontbreekt worden rechte lijnen tussen de trajectstations
// getekend. Daaroverheen: de berekende route, de spot-/doel-/eindpunten en —
// bij een trein die nu onderweg is — de geschatte actuele positie. De route volgt
// het echte spoor uit spoorlijnen.json; waar dat ontbreekt is het een rechte lijn.

import { getState, getStationByCode } from './state.js';
import { escHtml } from './weergave.js';

// Vaste tekenruimte; de projectie schaalt de route hierin met wat marge
const VB_B = 100, VB_H = 78;
// Lettermaat van de plaatsnamen op een telefoon (zie .kaart-label in de CSS)
const LETTER = 3.4;
const MAX_NAAM = 14;     // langere namen krijgen de korte schrijfwijze
const DUIDELIJK = 1.6;   // zo ver blijft een naam minstens van de stip van een ander
const MAX_BEDEKT = 2.5;  // zoveel routelijn mag een gewone stationsnaam bedekken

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
        .map(x => ({ code: x.s.code, name: x.s.name, finalTime: x.s.finalTime, waitTime: x.s.waitTime, staatNog: x.s.staatNog,
                     lon: Number(x.c.lon), lat: Number(x.c.lat) }));
}

/** Het spoor van a naar b als [[lon,lat],...], of null als het er niet in staat. */
function spoorTussen(a, b) {
    const lijnen = getState().spoorlijnen?.lijnen;
    return lijnen?.[`${a}|${b}`] || lijnen?.[`${b}|${a}`]?.slice().reverse() || null;
}

/**
 * De route als stukken spoor: [{ van, tot, punten }], met van en tot als index in
 * `route`. Een punt op een zijtak slaat de lijn over: het stuk loopt dan van zijn
 * ene buur naar zijn andere. De stations schuiven naar hun plek op het spoor.
 */
export function routeLijn(route, kopmaken = new Set()) {
    const recht = (a, b) => [[a.lon, a.lat], [b.lon, b.lat]];
    const stukken = [];
    for (let i = 0; i < route.length - 1;) {
        const door = route[i + 2] && !kopmaken.has(route[i + 1].code) && spoorTussen(route[i].code, route[i + 2].code);
        const tot = door ? i + 2 : i + 1;
        const punten = door || spoorTussen(route[i].code, route[tot].code);
        stukken.push({ van: i, tot, punten: punten || recht(route[i], route[tot]), spoor: !!punten });
        i = tot;
    }
    const plek = route.map(p => ({ ...p }));
    for (const { van, tot, punten, spoor } of stukken) {
        if (!spoor) continue;
        [plek[van].lon, plek[van].lat] = punten[0];
        [plek[tot].lon, plek[tot].lat] = punten.at(-1);
    }
    // Rechte stukken sluiten aan op de verschoven stations
    for (const s of stukken) if (!s.spoor) s.punten = recht(plek[s.van], plek[s.tot]);
    return { route: plek, stukken };
}

/** Het punt op deel f (0-1) van de lengte van een lijn [[lon,lat],...]. */
function opLijn(punten, f) {
    const k = Math.cos(punten[0][1] * Math.PI / 180);
    const maten = punten.slice(1).map((p, i) => Math.hypot((p[0] - punten[i][0]) * k, p[1] - punten[i][1]));
    let rest = f * maten.reduce((t, m) => t + m, 0);
    for (let i = 0; i < maten.length; i++) {
        if (rest <= maten[i] || i === maten.length - 1) {
            const g = maten[i] ? Math.min(1, rest / maten[i]) : 0, [a, b] = [punten[i], punten[i + 1]];
            return { lon: a[0] + (b[0] - a[0]) * g, lat: a[1] + (b[1] - a[1]) * g };
        }
        rest -= maten[i];
    }
    return { lon: punten[0][0], lat: punten[0][1] };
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
 * Geschatte actuele positie op de route: naar rato van de tijd tussen het laatst
 * gepasseerde en het eerstvolgende station, langs het spoor als `stukken` (uit
 * routeLijn) mee is. Staat hij daar stil, dan blijft de stip op het station.
 * Null buiten het reisvenster.
 */
export function treinPositie(punten, nu = new Date(), stukken = null) {
    if (stukken) {
        for (const { van, tot, punten: lijn } of stukken) {
            const a = punten[van], b = punten[tot];
            if (!a.finalTime || !b.finalTime || nu < a.finalTime || nu > b.finalTime) continue;
            const weg = +a.finalTime + (a.staatNog || 0) * 60000, aan = b.finalTime - (b.waitTime || 0) * 60000;
            return opLijn(lijn, aan > weg ? Math.max(0, Math.min(1, (nu - weg) / (aan - weg))) : 1);
        }
        return null;
    }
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

/** Naam op de kaart: kort, maar zonder de afgekapte spelling uit stations.csv ("Duivendrt"). */
export function kaartNaam(code) {
    const st = getStationByCode(code);
    const naam = (st?.name_long || st?.name_short || code)
        .replace(/\s*\(.*\)$/, '').replace(/ (Centraal|goederenemplacement|raccordement)$/, '');
    return naam.length > MAX_NAAM && st?.name_short ? st.name_short : naam;
}

// Afstand van een punt tot een vak [links, boven, rechts, onder]; 0 als het erin ligt
const totVak = (p, v) => Math.hypot(Math.max(v[0] - p.x, 0, p.x - v[2]), Math.max(v[1] - p.y, 0, p.y - v[3]));
const overlap = (a, b) => Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0]))
    * Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]));

/**
 * Zoekt voor elke naam een plek strak tegen zijn eigen stip. Een naam mag geen
 * andere naam of stip raken, en elke andere stip moet duidelijk verder weg liggen
 * dan zijn eigen: anders lijkt hij bij de buurman te horen. Van de goede plekken
 * wint die met de minste routelijn erdoor. Lukt het niet, dan blijft een gewoon
 * station weg (ook de stip); spot, doel en eindpunt krijgen de minst slechte plek.
 * Gerekend met de grootste lettermaat (telefoon).
 */
export function plaatsNamen({ route, spoor = route, punten, verplicht, optioneel }) {
    const plekVan = new Map(route.map(p => [p.code, p]));
    const stippen = punten.map(p => ({ ...p }));
    const labels = [], haltes = [];

    // De routelijn als punten op gelijke afstand, om te meten hoeveel een naam ervan bedekt
    const lijn = [];
    for (let i = 1; i < spoor.length; i++) {
        const a = spoor[i - 1], b = spoor[i];
        const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 0.5));
        for (let k = 0; k < n; k++) lijn.push({ x: a.x + (b.x - a.x) * k / n, y: a.y + (b.y - a.y) * k / n });
    }

    const plekken = (p, r, naam) => {
        const breed = naam.length * LETTER * 0.56, hoog = LETTER;
        const d = r + 0.5, s = r * 0.7 + 0.3;
        const maak = (anker, x, boven) => {
            const links = anker === 'start' ? x : anker === 'end' ? x - breed : x - breed / 2;
            return { naam, code: p.code, anker, x, y: boven + hoog * 0.8, vak: [links, boven, links + breed, boven + hoog] };
        };
        return [
            maak('start', p.x + d, p.y - hoog / 2), maak('end', p.x - d, p.y - hoog / 2),
            maak('middle', p.x, p.y - d - hoog), maak('middle', p.x, p.y + d),
            maak('start', p.x + s, p.y - s - hoog), maak('start', p.x + s, p.y + s),
            maak('end', p.x - s, p.y - s - hoog), maak('end', p.x - s, p.y + s)
        ].filter(({ vak }) => vak[0] >= 0.5 && vak[2] <= VB_B - 0.5 && vak[1] >= 0.5 && vak[3] <= VB_H - 0.5);
    };
    const rand = (stip, vak) => totVak(stip, vak) - stip.r;

    const plaats = (code, moet) => {
        const p = plekVan.get(code);
        // Station en emplacement Deventer heten hier hetzelfde: één keer is genoeg
        if (!moet && labels.some(l => l.naam === kaartNaam(code))) return;
        const eigen = stippen.find(s => s.code === code) || { ...p, r: 0.9 };
        const nieuw = !stippen.includes(eigen);
        const anderen = stippen.filter(s => s.code !== code);
        // Een nieuwe stip mag niet tegen een andere aan liggen, en niet bij de naam van een ander
        if (nieuw && (anderen.some(s => Math.hypot(s.x - p.x, s.y - p.y) < s.r + eigen.r + 0.8)
            || labels.some(l => rand(eigen, l.vak) < DUIDELIJK))) return;
        const keuzes = plekken(p, eigen.r, kaartNaam(code)).map(k => ({
            ...k,
            botst: labels.reduce((t, l) => t + overlap(k.vak, l.vak), 0)
                + anderen.filter(s => s.code && rand(s, k.vak) < DUIDELIJK).length * 10
                + anderen.filter(s => rand(s, k.vak) < 0).length * 10,
            bedekt: lijn.filter(l => totVak(l, k.vak) === 0).length * 0.5
        }));
        const goed = keuzes.filter(k => k.botst === 0 && (moet || k.bedekt <= MAX_BEDEKT));
        const beste = (goed.length ? goed : moet ? keuzes : []).sort((a, b) => a.botst - b.botst || a.bedekt - b.bedekt)[0];
        if (!beste) return;
        labels.push(beste);
        if (nieuw) { stippen.push(eigen); haltes.push(eigen); }
    };
    verplicht.forEach(code => plaats(code, true));
    // De grootste stations eerst, zodat die niet wijken voor een klein station ernaast
    const gewicht = code => {
        const type = getStationByCode(code)?.type || '';
        return /megastation|knooppuntIntercity/i.test(type) ? 0 : /intercity/i.test(type) ? 1 : 2;
    };
    [...new Set(optioneel)].filter(code => !verplicht.includes(code))
        .sort((a, b) => gewicht(a) - gewicht(b)).forEach(code => plaats(code, false));
    return { labels, haltes };
}

/** Bouwt de SVG-kaart voor een analyse; lege string als er te weinig data is. */
export function kaartSvg(journey, { targetCode = null, nu = new Date() } = {}) {
    if (!journey || journey.length < 2) return '';
    const ruw = routeCoords(journey);
    if (ruw.length < 2) return '';
    const { route, stukken } = routeLijn(ruw, new Set(journey.filter(s => s.kopmaken).map(s => s.code)));
    const spoor = stukken.flatMap((s, i) => (i ? s.punten.slice(1) : s.punten));

    const prj = maakProjectie([...route, ...spoor.map(([lon, lat]) => ({ lon, lat }))]);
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

    const routePad = pad(spoor, prj);

    // Plaatsnamen: spot, doel en eindpunt altijd (die winnen van alles);
    // grotere stations op de route erbij zolang labels elkaar niet verdringen
    const verplicht = [], optioneel = [];
    const verplichteCodes = new Set();
    route.forEach((p, i) => {
        if (i === 0 || i === route.length - 1 || (targetCode && p.code === targetCode)) {
            if (!verplichteCodes.has(p.code)) { verplicht.push(p); verplichteCodes.add(p.code); }
        } else if (/knooppunt|intercity|megastation/i.test(getStationByCode(p.code)?.type || '')) {
            optioneel.push(p);
        }
    });
    // Markeringen; valt het doel samen met het eindpunt, dan telt het doel
    const spot = route[0], eind = route[route.length - 1];
    const doel = targetCode && route.find((p, i) => i > 0 && p.code === targetCode);
    const positie = treinPositie(route, nu, stukken);
    const punten = [['spot', spot], doel !== eind && ['eind', eind], doel && ['doel', doel],
                    positie && ['trein', positie]].filter(Boolean);
    const markers = punten.map(([soort, p]) => vorm(soort, prj.x(p.lon), prj.y(p.lat))).join('');

    const { labels, haltes } = plaatsNamen({
        route: route.map(p => ({ code: p.code, x: prj.x(p.lon), y: prj.y(p.lat) })),
        spoor: spoor.map(p => ({ x: prj.x(p[0]), y: prj.y(p[1]) })),
        punten: punten.map(([, p]) => ({ code: p.code, x: prj.x(p.lon), y: prj.y(p.lat), r: 2.1 })),
        verplicht: verplicht.map(p => p.code),
        optioneel: optioneel.map(p => p.code)
    });
    const haltesSvg = haltes.map(h => `<circle class="kaart-halte" cx="${h.x.toFixed(2)}" cy="${h.y.toFixed(2)}" r="0.7"/>`).join('');
    const labelsSvg = labels.map(l => `<text class="kaart-label" x="${l.x.toFixed(2)}" y="${l.y.toFixed(2)}"${
        l.anker === 'start' ? '' : ` text-anchor="${l.anker}"`}>${escHtml(l.naam)}</text>`).join('');

    return `<svg class="kaart-svg" viewBox="0 0 ${VB_B} ${VB_H}" xmlns="http://www.w3.org/2000/svg"
                 role="img" aria-label="Route op de kaart">
        <g class="kaart-omtrek">${omtrekPaden}</g>
        <g class="kaart-net">${netPaden}</g>
        <path class="kaart-route" d="${routePad}"/>
        ${haltesSvg}${markers}
        <g class="kaart-labels">${labelsSvg}</g>
    </svg>`;
}

/** Kaartsegment voor de analyseweergave (lege string zonder bruikbare kaart). */
export function kaartSegmentHtml(journey, targetCode, { rijdt = true, verwacht = false } = {}) {
    const svg = kaartSvg(journey, { targetCode, ...(!rijdt && { nu: new Date(0) }) }); // stilstaand: geen stip onderweg
    if (!svg) return '';
    // Alleen uitleggen wat er op deze kaart staat
    const legenda = Object.entries(LEGENDA).filter(([soort]) => svg.includes(`class="kaart-${soort}"`))
        .map(([soort, tekst]) => `<span class="kaart-leg"><svg viewBox="-3 -3 6 6" aria-hidden="true">${vorm(soort, 0, 0)}</svg>${soort === 'spot' && verwacht ? 'verwacht' : tekst}</span>`).join('');
    const bron = getState().spoorkaart?.lijnen?.length
        ? `spoorgeometrie: ${getState().spoorlijnen ? 'ProRail en ' : ''}NS Spoorkaart-API`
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
