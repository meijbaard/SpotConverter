// groepenkaart.js — interactieve kaart van de zes spotgroepen: hun routes en de
// eindpunten van de treinen. Gegevens: spotgroepen.json (gemaakt door
// spotgroepen/maak_groepskaart.py), met het spoornet en de landomtrek die de app
// al heeft als achtergrond. Geen externe bibliotheek en geen tegels: werkt offline.
//
// De lijnen staan in 'wereld'-eenheden en schuiven met één transform mee. Punten
// en namen worden per beeld in schermpixels geplaatst, zodat ze even groot blijven.

import { getState, getStationByCode } from './state.js';
import { laadKaartdata, laadSpotgroepen } from './api.js';
import { escHtml } from './weergave.js';
import { icoon } from './iconen.js';

const SCHAAL = 400;                                   // wereldeenheden per breedtegraad (± 280 m)
const KRIMP = Math.cos(52.1 * Math.PI / 180);
export const naarWereld = (lon, lat) => [(lon - 3.2) * KRIMP * SCHAAL, (53.7 - lat) * SCHAAL];

const MAX_ZOOM = 24;
const ZOOM_HAVENS = 1.5;                              // vanaf hier de losse punten in een havengebied
const ZOOM_FIJN = 1.2;                                // vanaf hier het spoornet in alle details
const ZOOM_TECHNISCH = 3.5;                            // vanaf hier ook aansluitingen en grenspunten
const TIK = 24;                                       // pixels; zo ver mag je naast een punt tikken
export const NAAST = 4.6;                                    // pixels tussen twee kleuren naast elkaar
const LETTER = 13, TEKEN = 7;                         // maat van een naam, voor het botsen

const f1 = n => n.toFixed(1);
export const groepNaam = g => g.naam.replace(/^De | Spots$/g, '');
const stationNaam = code => getStationByCode(code)?.name_long || code;
/** Een leesbare naam voor op de kaart; de korte stationsnaam is vaak afgekapt ("Amsterdm C"). */
export const kaartNaam = code => stationNaam(code)
    .replace(/ \(.*\)$| Centraal$| Hbf$/g, '').replace(/^Betuweroute | overloopwissels$/gi, '').replace(/^'s-Hertogenbosch/, 'Den Bosch')
    .replace(/goederenemplacement/, 'goederen').replace(/aansluiting/i, 'aansl.');
// Aansluitingen, grenzen en wissels zijn geen plaatsen: die komen als laatste
const TECHNISCH = /aansl|overloop|grens|brug|sluis|werkplaats|zaanstraat|westzijde|raccord|emplacement|goederen|betuweroute|terrein/i;

/** De omhullende van punten in wereldeenheden: [x0, y0, x1, y1]. */
export function omhullende(punten) {
    const xs = punten.map(p => p[0]), ys = punten.map(p => p[1]);
    const min = a => a.reduce((m, v) => Math.min(m, v), Infinity), max = a => a.reduce((m, v) => Math.max(m, v), -Infinity);
    return [min(xs), min(ys), max(xs), max(ys)];
}

/** Het beeld {k, x, y} waarin een omhullende precies past; scherm = wereld * k + (x, y). */
export function passend([x0, y0, x1, y1], { b, h }, marge = 26) {
    const k = Math.min(MAX_ZOOM, (b - 2 * marge) / Math.max(x1 - x0, 1), (h - 2 * marge) / Math.max(y1 - y0, 1));
    return { k, x: b / 2 - k * (x0 + x1) / 2, y: h / 2 - k * (y0 + y1) / 2 };
}

/** Houdt de kaart in beeld: niet verder uitzoomen dan `heel`, en nooit helemaal wegschuiven. */
export function begrens(beeld, maat, kader, minimaal) {
    const k = Math.min(MAX_ZOOM, Math.max(minimaal, beeld.k));
    const as = (pos, van, tot, ruimte) => {
        const lang = (tot - van) * k;
        // Past alles erin, dan in het midden; anders mag de rand tot halverwege het beeld komen
        if (lang <= ruimte && k <= minimaal * 1.001) return (ruimte - lang) / 2 - van * k;
        return Math.min(ruimte / 2 - van * k, Math.max(ruimte / 2 - tot * k, pos));
    };
    return { k, x: as(beeld.x, kader[0], kader[2], maat.b), y: as(beeld.y, kader[1], kader[3], maat.h) };
}

/** Zoomt met `factor` rond een schermpunt, dat op zijn plek blijft. */
export function zoomRond(beeld, factor, px, py, minimaal) {
    const k = Math.min(MAX_ZOOM, Math.max(minimaal, beeld.k * factor)), f = k / beeld.k;
    return { k, x: px - (px - beeld.x) * f, y: py - (py - beeld.y) * f };
}

/**
 * Een vloeiende vlucht van het ene beeld naar het andere: ver weg zoomt hij eerst
 * wat uit en dan weer in (Van Wijk en Nuij, 2003). Geeft { duur, op } met de duur in
 * milliseconden en op(t) het beeld op deel t (0 tot 1) van de reis.
 */
export function vlucht(van, naar, { b, h }) {
    const RHO = 1.3;
    const midden = v => [(b / 2 - v.x) / v.k, (h / 2 - v.y) / v.k];
    const [x0, y0] = midden(van), [x1, y1] = midden(naar);
    const w0 = b / van.k, w1 = b / naar.k, d = Math.hypot(x1 - x0, y1 - y0);
    let lengte, plek; // plek(s): [deel van de afstand, breedte van het beeld]
    if (d < 1e-6 * w0) {
        lengte = Math.abs(Math.log(w1 / w0)) / RHO;
        plek = s => [0, w0 * Math.exp(Math.sign(w1 - w0) * RHO * s)];
    } else {
        const r = (w, teken) => {
            const q = (w1 * w1 - w0 * w0 + teken * RHO ** 4 * d * d) / (2 * w * RHO * RHO * d);
            return -Math.asinh(q);
        };
        const r0 = r(w0, 1);
        lengte = (r(w1, -1) - r0) / RHO;
        plek = s => [
            w0 / (RHO * RHO * d) * (Math.cosh(r0) * Math.tanh(RHO * s + r0) - Math.sinh(r0)),
            w0 * Math.cosh(r0) / Math.cosh(RHO * s + r0)
        ];
    }
    return {
        duur: Math.min(1400, Math.max(250, lengte * 650)),
        op: t => {
            if (t >= 1) return naar;
            const zacht = t < 0.5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2;
            const [deel, w] = plek(zacht * lengte), k = b / w;
            return { k, x: b / 2 - k * (x0 + (x1 - x0) * deel), y: h / 2 - k * (y0 + (y1 - y0) * deel) };
        }
    };
}

/**
 * Zet spotgroepen.json om naar wereldeenheden. `bij` zijn de groepen waar iets onder valt:
 * de Rotterdamse havens horen ook bij de twee routes die er heen gaan.
 */
export function bereid(ruw) {
    const bij = groepen => [...new Set([...groepen, ...groepen.flatMap(id => ruw.groepen.find(g => g.id === id)?.van || [])])];
    const data = {
        ...ruw,
        lijnen: ruw.lijnen.map(l => ({ ...l, bij: bij(l.groepen), punten: l.punten.map(p => naarWereld(...p)) })),
        eindpunten: ruw.eindpunten.map((p, i) => ({ ...p, i, bij: bij(p.groepen), soort: 'eindpunt', w: naarWereld(p.lon, p.lat) })),
        plaatsen: ruw.plaatsen.filter(([code]) => !ruw.eindpunten.some(p => p.code === code)).map(([code, lon, lat, rang, groepen]) => ({
            code, rang: rang === 3 && TECHNISCH.test(stationNaam(code)) ? 4 : rang,
            groepen, bij: bij(groepen), soort: 'plaats', naam: stationNaam(code), w: naarWereld(lon, lat)
        }))
    };
    const gedeeld = data.lijnen.filter(l => l.groepen.length > 1);
    for (const l of gedeeld) l.sporen = sporen(l, gedeeld);
    return data;
}

const plekIn = (groepen, g) => (groepen.indexOf(g) - (groepen.length - 1) / 2) * NAAST;

/**
 * Hoeveel pixels elke kleur naast het midden ligt: [aan het begin, onderweg, aan het eind].
 * Waar een groep alleen verder gaat loopt haar lijn terug naar het midden; gaat ze over in
 * een ander gedeeld stuk, dan sluiten de kleuren op elkaar aan.
 */
function sporen(lijn, gedeeld) {
    const n = lijn.punten.length, { punten } = lijn;
    const richting = (a, b) => [b[0] - a[0], b[1] - a[1]];
    const aan = (eind, groep, eigen) => {
        const p = eind ? punten[n - 1] : punten[0], uit = eind ? richting(punten[n - 2], p) : richting(punten[1], p);
        for (const l of gedeeld) {
            if (l === lijn || !l.groepen.includes(groep)) continue;
            const m = l.punten.length, [a, z] = [l.punten[0], l.punten[m - 1]];
            const aanBegin = Math.hypot(a[0] - p[0], a[1] - p[1]) < 1, aanEind = Math.hypot(z[0] - p[0], z[1] - p[1]) < 1;
            if (!aanBegin && !aanEind) continue;
            const verder = aanBegin ? richting(a, l.punten[1]) : richting(z, l.punten[m - 2]);
            if (verder[0] * uit[0] + verder[1] * uit[1] < 0) continue;
            // Loopt de buurlijn de andere kant op, dan is links daar rechts
            return (eigen + plekIn(l.groepen, groep) * (aanBegin === !!eind ? 1 : -1)) / 2;
        }
        return 0;
    };
    return lijn.groepen.map(g => {
        const eigen = plekIn(lijn.groepen, g);
        return [aan(0, g, eigen), eigen, aan(1, g, eigen)];
    });
}

/**
 * Een lijn die `px` schermpixels rechts van het midden loopt (negatief: links), bij zoom k.
 * `begin` en `eind` zijn de afstanden aan de uiteinden; het verloop duurt hooguit 16 pixels.
 */
export function ernaast(punten, [begin, px, eind], k) {
    // Punten die op het scherm op elkaar liggen geven alleen kartels
    const rij = [punten[0]];
    for (const p of punten.slice(1, -1)) {
        if (Math.hypot(p[0] - rij.at(-1)[0], p[1] - rij.at(-1)[1]) * k >= 3) rij.push(p);
    }
    rij.push(punten.at(-1));
    const af = [0];
    for (let i = 1; i < rij.length; i++) af.push(af[i - 1] + Math.hypot(rij[i][0] - rij[i - 1][0], rij[i][1] - rij[i - 1][1]));
    const lang = af.at(-1), bocht = Math.min(16 / k, lang / 2);
    if (!lang) return rij;
    const extra = [0.25, 0.5, 0.75, 1].flatMap(t => [t * bocht, lang - t * bocht]);
    const plekken = [...new Set([...af, ...extra])].sort((a, b) => a - b).filter((s, i, a) => !i || s - a[i - 1] > 1e-6 * lang);
    const zacht = t => t * t * (3 - 2 * t);
    let j = 1;
    return plekken.map(s => {
        while (j < rij.length - 1 && af[j] < s) j++;
        const a = rij[j - 1], b = rij[j], t = Math.min(1, (s - af[j - 1]) / (af[j] - af[j - 1] || 1));
        const nu = [(b[0] - a[0]) / (af[j] - af[j - 1] || 1), (b[1] - a[1]) / (af[j] - af[j - 1] || 1)];
        let [dx, dy] = nu, rek = 1;
        if (t > 1 - 1e-9 && j < rij.length - 1) {
            const c = rij[j + 1], l = af[j + 1] - af[j] || 1, na = [(c[0] - b[0]) / l, (c[1] - b[1]) / l];
            const som = [nu[0] + na[0], nu[1] + na[1]], m = Math.hypot(...som) || 1;
            [dx, dy] = [som[0] / m, som[1] / m];
            rek = Math.min(1.5, 2 / m);
        }
        const o = (s < bocht ? begin + (px - begin) * zacht(s / bocht) : lang - s < bocht ? eind + (px - eind) * zacht((lang - s) / bocht) : px) * rek / k;
        return [a[0] + (b[0] - a[0]) * t - dy * o, a[1] + (b[1] - a[1]) * t + dx * o];
    });
}

const pad = punten => punten.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(2)} ${p[1].toFixed(2)}`).join('');

/** De paden van de kleuren naast elkaar op een gedeeld traject, bij zoom k. */
export const bundelPaden = (lijn, k) => lijn.sporen.map(s => pad(ernaast(lijn.punten, s, k)));

/**
 * De routes. Delen groepen een traject, dan lopen hun kleuren naast elkaar; is er
 * één groep gekozen, dan krijgt die het hele traject en worden de andere dof.
 */
export function lijnenSvg(data, keuze = null, k = 1) {
    const rijen = data.lijnen.map((l, i) => {
        const mee = !keuze || (l.bij || l.groepen).includes(keuze);
        return { ...l, i, mee, groepen: keuze && l.groepen.includes(keuze) ? [keuze] : l.groepen };
    }).sort((a, b) => a.mee - b.mee || (a.groepen.length > 0) - (b.groepen.length > 0) || (a.soort === 'hoofd') - (b.soort === 'hoofd'));
    // Eerst alle randen en dan alle kleuren: zo snijdt de rand van de ene route niet door de andere
    const lagen = { dof: ['', ''], mee: ['', ''] };
    for (const l of rijen) {
        const { groepen, soort, punten, mee } = l, laag = lagen[mee ? 'mee' : 'dof'];
        const d = pad(punten), klas = `gk-${soort === 'zij' ? 'zij' : 'hoofd'}${mee ? '' : ' gk-dof'}`, n = groepen.length;
        const kleur = g => `style="stroke: var(--groep-${g})"`;
        if (!n) laag[0] += `<path class="gk-overig${mee ? '' : ' gk-dof'}" d="${d}"/>`;
        else {
            laag[0] += `<path class="gk-rand ${klas}"${n > 1 ? ` style="stroke-width: ${n * NAAST + 2.5}"` : ''} d="${d}"/>`;
            laag[1] += n === 1 ? `<path class="gk-lijn ${klas}" ${kleur(groepen[0])} d="${d}"/>`
                : `<g class="gk-bundel${mee ? '' : ' gk-dof'}" data-lijn="${l.i}">${
                    bundelPaden(l, k).map((p, i) => `<path class="gk-lijn gk-naast" ${kleur(groepen[i])} d="${p}"/>`).join('')}</g>`;
        }
    }
    return lagen.dof.join('') + lagen.mee.join('');
}

/** Welke eindpunten er bij deze zoom en keuze te zien zijn, met hun naam op de kaart. */
export function zichtbareEindpunten(data, k, keuze = null, punt = null) {
    return data.eindpunten
        .filter(p => p.i === punt?.i || ((!p.gebied || k >= ZOOM_HAVENS || p.kort) && (!keuze || p.bij.includes(keuze))))
        .map(p => ({ ...p, tekst: p.kort && k < ZOOM_HAVENS && p.i !== punt?.i ? p.kort : p.naam }));
}

/**
 * Punten en namen in schermpixels. Elke naam zoekt een vrije plek; wie er geen
 * vindt, blijft weg tot je verder inzoomt. Het gekozen punt krijgt altijd een naam.
 */
export function puntenSvg(data, beeld, { b, h }, { groep = null, punt = null } = {}) {
    const scherm = ([x, y]) => [x * beeld.k + beeld.x, y * beeld.k + beeld.y];
    const inBeeld = ([x, y]) => x > -8 && x < b + 8 && y > -8 && y < h + 8;
    const bezet = [[0, 0, 62, 112]]; // de zoomknoppen
    const vrij = v => bezet.every(o => v[2] <= o[0] || v[0] >= o[2] || v[3] <= o[1] || v[1] >= o[3]);
    const past = v => v[0] >= 2 && v[2] <= b - 2 && v[1] >= 2 && v[3] <= h - 2;
    let vormen = '', namen = '', bordjes = '';

    const gekozen = p => punt && p.soort === punt.soort && p.naam === punt.naam;
    const eind = zichtbareEindpunten(data, beeld.k, groep, punt).map(p => ({ ...p, s: scherm(p.w) })).filter(p => inBeeld(p.s));
    for (const { s: [x, y] } of eind) bezet.push([x - 6, y - 6, x + 6, y + 6]);

    const zetNaam = (p, tekst, [x, y], klas, moet = false) => {
        const breed = tekst.length * TEKEN;
        const vakken = [[x + 9, y + 4, 'start'], [x - 9, y + 4, 'end'], [x, y - 10, 'middle'], [x, y + 19, 'middle']].map(([tx, ty, anker]) => {
            const links = anker === 'start' ? tx : anker === 'end' ? tx - breed : tx - breed / 2;
            return { tx, ty, anker, vak: [links - 2, ty - LETTER, links + breed + 2, ty + 4] };
        });
        const plek = vakken.find(v => past(v.vak) && vrij(v.vak)) || (moet && (vakken.find(v => past(v.vak)) || vakken[0]));
        if (!plek) return false;
        bezet.push(plek.vak);
        namen += `<text class="gk-naam ${klas}" x="${f1(plek.tx)}" y="${f1(plek.ty)}" text-anchor="${plek.anker}">${escHtml(tekst)}</text>`;
        return true;
    };
    const stip = ([x, y], klas) => `<circle class="gk-plaats${klas}" cx="${f1(x)}" cy="${f1(y)}" r="3.6"/>`;
    const blok = ([x, y], klas) => `<rect class="gk-eindpunt${klas}" x="${f1(x - 4.5)}" y="${f1(y - 4.5)}" width="9" height="9"/>`;

    const plaatsen = data.plaatsen.filter(p => !groep || p.bij.includes(groep)).map(p => ({ ...p, s: scherm(p.w) })).filter(p => inBeeld(p.s));
    const actief = [...eind, ...plaatsen].find(gekozen);
    // Het gekozen punt gaat voor: de groepsnamen wijken ervoor uit
    if (actief) {
        const [x, y] = actief.s;
        bezet.push([x - 7, y - 7, x + 7, y + 7]);
        zetNaam(actief, actief.tekst || kaartNaam(actief.code), actief.s, 'gk-naam-gekozen', true);
        vormen += actief.soort === 'plaats' ? stip(actief.s, ' gk-gekozen') : '';
    }

    // De groepsnaam in de lijn zelf: in beeld, vrij, en liefst niet over een grote plaats
    const groot = data.plaatsen.filter(p => p.rang === 1).map(p => scherm(p.w));
    const bijCode = new Map([...data.eindpunten.filter(p => p.code), ...data.plaatsen].map(p => [p.code, p]));
    for (const g of data.groepen) {
        if (groep ? g.id !== groep : g.van && beeld.k < ZOOM_FIJN) continue;
        const naam = groepNaam(g), half = naam.length * TEKEN / 2 + 9;
        const eigen = data.plaatsen.filter(p => p.groepen.length === 1 && p.groepen[0] === g.id);
        const plekken = [...g.label.map(c => bijCode.get(c)).filter(Boolean), ...eigen]
            .flatMap(p => (g.van ? [0, -24, 24, -40, 40] : [0]).map(dy => [p, dy])).map(([p, dy], i) => { // de havens staan zo vol dat het bordje ook ernaast mag
            const [x, y0] = scherm(p.w), y = y0 + dy, vak = [x - half, y - 11, x + half, y + 11];
            return { x, y, vak, i, dekt: groot.filter(([a, c]) => a > vak[0] - 5 && a < vak[2] + 5 && c > vak[1] - 5 && c < vak[3] + 5).length };
        }).filter(({ vak }) => past(vak) && vrij(vak)).sort((a, b) => a.dekt - b.dekt || a.i - b.i);
        if (!plekken.length) continue;
        const { x, y, vak } = plekken[0];
        bezet.push(vak);
        bordjes += `<g class="gk-bord" style="color: var(--groep-${g.id})"><rect x="${f1(vak[0])}" y="${f1(vak[1])}" width="${f1(half * 2)}" height="22" rx="11"/><text x="${f1(x)}" y="${f1(y + 4.5)}" text-anchor="middle">${escHtml(naam)}</text></g>`;
    }

    // Eerst de grote plaatsen, dan de eindpunten, dan de rest van de stations
    const stations = rang => plaatsen.filter(p => p.rang === rang && p !== actief).forEach(p => {
        const [x, y] = p.s, vak = [x - 4, y - 4, x + 4, y + 4];
        if (rang > 1 && !vrij(vak)) return;
        if (zetNaam(p, kaartNaam(p.code), p.s, rang === 1 ? 'gk-naam-groot' : '')) {
            vormen += stip(p.s, '');
            bezet.push(vak);
        }
    });
    stations(1);
    if (beeld.k >= ZOOM_HAVENS && beeld.k < 6) {
        for (const gebied of new Set(eind.map(p => p.gebied).filter(Boolean))) {
            const leden = eind.filter(p => p.gebied === gebied).map(p => p.s);
            const [x0, y0, x1] = omhullende(leden), half = gebied.length * TEKEN * 0.62;
            for (const y of [y0 - 14, y0 - 30, y0 - 46]) {
                const x = Math.min(b - half - 3, Math.max(half + 3, (x0 + x1) / 2)), vak = [x - half, y - LETTER, x + half, y + 4];
                if (!past(vak) || !vrij(vak)) continue;
                bezet.push(vak);
                namen += `<text class="gk-naam gk-naam-gebied" x="${f1(x)}" y="${f1(y)}" text-anchor="middle">${escHtml(gebied)}</text>`;
                break;
            }
        }
    }
    eind.forEach(p => {
        vormen += blok(p.s, p === actief ? ' gk-gekozen' : '');
        if (p !== actief) zetNaam(p, p.tekst, p.s, 'gk-naam-eindpunt');
    });
    stations(2);
    if (beeld.k >= ZOOM_FIJN) stations(3);
    if (beeld.k >= ZOOM_TECHNISCH) stations(4);
    return vormen + bordjes + namen;
}

/** Kortste afstand van een punt tot een lijn, in wereldeenheden. */
export const afstandTotLijn = ([px, py], punten) => {
    let min = Infinity;
    for (let i = 1; i < punten.length; i++) {
        const [ax, ay] = punten[i - 1], dx = punten[i][0] - ax, dy = punten[i][1] - ay;
        const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1)));
        min = Math.min(min, Math.hypot(px - ax - t * dx, py - ay - t * dy));
    }
    return min;
};

/**
 * Wat ligt er onder een tik: een eindpunt of station, anders een route. Op een
 * gedeeld traject kiest een volgende tik de volgende groep.
 */
export function raak(data, beeld, [sx, sy], { groep = null } = {}) {
    const w = [(sx - beeld.x) / beeld.k, (sy - beeld.y) / beeld.k], straal = TIK / beeld.k;
    const plaatsen = data.plaatsen.filter(p => (beeld.k >= ZOOM_TECHNISCH || p.rang === 1 || (beeld.k >= ZOOM_FIJN && p.rang < 4)) && (!groep || p.bij.includes(groep)));
    const dichtst = lijst => lijst.map(p => ({ p, d: Math.hypot(p.w[0] - w[0], p.w[1] - w[1]) }))
        .filter(x => x.d <= straal).sort((a, b) => a.d - b.d)[0];
    const eind = dichtst(zichtbareEindpunten(data, beeld.k, groep)), plaats = dichtst(plaatsen);
    if (eind && (!plaats || eind.d <= plaats.d * 1.5)) return { punt: eind.p };
    if (plaats) return { punt: plaats.p };
    const lijn = data.lijnen.filter(l => l.groepen.length).map(l => ({ l, d: afstandTotLijn(w, l.punten) }))
        .filter(x => x.d <= straal).sort((a, b) => a.d - b.d)[0];
    if (!lijn) return null;
    const { groepen, sporen } = lijn.l;
    if (sporen && !groepen.includes(groep)) { // de kleur onder je vinger of muis
        const d = sporen.map(s => afstandTotLijn(w, ernaast(lijn.l.punten, s, beeld.k)));
        return { groep: groepen[d.indexOf(Math.min(...d))] };
    }
    return { groep: groepen[(groepen.indexOf(groep) + 1) % groepen.length] };
}

const staal = id => `<span class="gk-staal" style="color: var(--groep-${id})" aria-hidden="true"></span>`;

/** Het tekstvlak onder de kaart: uitleg, een groep met haar eindpunten, of één punt. */
export function infoHtml(data, { groep = null, punt = null } = {}, inNetwerk = () => false) {
    if (punt) {
        const bij = data.groepen.filter(g => punt.bij.includes(g.id));
        const soort = punt.soort === 'eindpunt' ? 'Eindpunt van goederentreinen' : 'Station of spoorpunt op de route';
        return `<h2 class="gk-titel" tabindex="-1">${escHtml(punt.naam)}${punt.soort === 'plaats' ? ` <span class="gk-code">${escHtml(korteCode(punt.code))}</span>` : ''}</h2>
            <p class="muted">${soort}${punt.gebied ? ` · ${escHtml(punt.gebied)}` : ''}</p>
            ${bij.length ? `<div class="gk-knoppen">${bij.map(g => groepKnop(g, groep)).join('')}</div>` : '<p class="muted">Geen eigen spotgroep.</p>'}
            ${punt.code && inNetwerk(punt.code) ? `<button type="button" class="btn" data-gk-doel="${escHtml(punt.code)}">${icoon('plaats')}Kies als doelstation</button>` : ''}`;
    }
    const g = data.groepen.find(x => x.id === groep);
    if (!g) return '<p class="muted">Tik op een route, een station of een eindpunt voor uitleg.</p>';
    const perGebied = new Map();
    for (const p of data.eindpunten.filter(x => x.bij.includes(g.id))) {
        perGebied.set(p.gebied || '', [...(perGebied.get(p.gebied || '') || []), p]);
    }
    return `<h2 class="gk-titel" tabindex="-1">${staal(g.id)}${escHtml(g.naam)}</h2>
        <p>${escHtml(g.route)}</p>
        ${g.van ? `<p>Hier komen twee routes samen. Treinen van de ${g.van.map(id => groepNaam(data.groepen.find(x => x.id === id))).join(' en de ')} rijden vanaf Barendrecht over hetzelfde havenspoor.</p><div class="gk-knoppen">${data.groepen.filter(x => g.van.includes(x.id)).map(x => groepKnop(x, groep)).join('')}</div>` : ''}
        ${[...perGebied].map(([gebied, lijst]) => `<h3 class="gk-gebied">${escHtml(gebied || 'Eindpunten')}</h3>
        <ul class="gk-lijst">${lijst.map(p => `<li><button type="button" class="gk-punt" data-gk-punt="${p.i}">${escHtml(p.naam)}</button></li>`).join('')}</ul>`).join('')}`;
}

const korteCode = code => code.charAt(0) + code.slice(1).toLowerCase();
const groepKnop = (g, gekozen) =>
    `<button type="button" class="gk-groep" data-gk-groep="${g.id}" aria-pressed="${g.id === gekozen}">${staal(g.id)}${escHtml(groepNaam(g))}</button>`;

// --- In de pagina ------------------------------------------------------------

export const KADER_NL = omhullende([naarWereld(3.35, 53.5), naarWereld(7.35, 50.72)]);
// De havens: van de Maasvlakte tot de Waalhaven, en van de Amerikahaven tot de Petroleumhaven
export const GEBIEDEN = {
    rotterdam: omhullende([naarWereld(3.97, 51.985), naarWereld(4.53, 51.85)]),
    amsterdam: omhullende([naarWereld(4.735, 52.43), naarWereld(4.875, 52.385)])
};

let gestart = null;
let vulAchtergrond = () => {};

/** Zet de kaart klaar zodra het tabblad voor het eerst opengaat. */
export function toonGroepenkaart(opties = {}) {
    gestart ??= start(opties).catch(fout => {
        console.warn('Kon de spotgroepenkaart niet laden.', fout);
        gestart = null; // bij de volgende keer openen opnieuw proberen
        const info = document.getElementById('gk-info');
        if (info) info.innerHTML = '<p class="muted">De kaart kon niet geladen worden. Controleer je verbinding en open dit tabblad opnieuw.</p>';
    });
    // Elke keer openen: was de achtergrond er nog niet, dan komt hij er nu alsnog bij
    gestart.then(laadKaartdata).then(() => vulAchtergrond());
    return gestart;
}

async function start({ kiesDoelstation = () => {} }) {
    const vlak = document.getElementById('gk-kaart'), info = document.getElementById('gk-info');
    const knoppen = document.getElementById('gk-groepen');
    if (!vlak || !info || !knoppen) return;
    const data = bereid(await laadSpotgroepen());
    const { trajectories } = getState();
    const netwerk = new Set(Object.values(trajectories || {}).flat());
    let net = [];
    // Voor de landkaart volstaat een punt per ± 200 m; dat tekent op een telefoon veel sneller
    const grof = () => net.map(l => {
        let vorige = l[0];
        return pad(l.filter((p, i) => {
            if (i && i < l.length - 1 && Math.hypot(p[0] - vorige[0], p[1] - vorige[1]) < 0.7) return false;
            vorige = p;
            return true;
        }));
    }).join('');

    vlak.querySelector('.gk-tekening').innerHTML = `<svg class="gk-svg" role="img" aria-label="Kaart met de routes van de zes spotgroepen. De groepen en eindpunten staan ook als knoppen bij de kaart.">
        <g class="gk-wereld">
            <path class="gk-land"/>
            <path class="gk-net gk-net-grof"/><g class="gk-net gk-net-fijn"></g>
            <g class="gk-routes"></g>
        </g><g class="gk-boven"></g></svg>`;
    const svg = vlak.querySelector('svg'), wereld = svg.querySelector('.gk-wereld'), boven = svg.querySelector('.gk-boven');
    const fijn = svg.querySelector('.gk-net-fijn'), routes = svg.querySelector('.gk-routes');

    const keuze = { groep: null, punt: null };
    let maat = { b: 0, h: 0 }, heel = null, beeld = null, gepland = 0;
    let bundelK = 1;
    let reis = null; // { naar, duur, op, start } zolang de kaart ergens heen vliegt
    const rustig = window.matchMedia('(prefers-reduced-motion: reduce)');

    const teken = () => {
        gepland = 0;
        if (!beeld) return;
        if (reis) {
            const nu = performance.now(), t = (nu - (reis.start ??= nu)) / reis.duur;
            beeld = reis.op(t);
            if (t >= 1) reis = null; else plan();
        }
        const eind = reis?.naar || beeld;
        wereld.setAttribute('transform', `translate(${beeld.x.toFixed(2)} ${beeld.y.toFixed(2)}) scale(${beeld.k.toFixed(4)})`);
        const details = beeld.k >= ZOOM_FIJN;
        if (details && !fijn.firstChild) fijn.innerHTML = net.map(l => `<path d="${pad(l)}"/>`).join('');
        // De kleuren naast elkaar houden hun afstand in pixels, hoe ver je ook inzoomt
        if (Math.abs(beeld.k / bundelK - 1) > 0.01) {
            bundelK = beeld.k;
            routes.querySelectorAll('.gk-bundel').forEach(el => {
                const paden = bundelPaden(data.lijnen[el.dataset.lijn], bundelK);
                el.querySelectorAll('.gk-naast').forEach((p, i) => p.setAttribute('d', paden[i]));
            });
        }
        svg.classList.toggle('gk-dichtbij', details);
        // Namen zoeken per beeld hun plek; onderweg zouden ze heen en weer springen
        svg.classList.toggle('gk-onderweg', !!reis && reis.duur > 500);
        boven.removeAttribute('transform');
        boven.innerHTML = puntenSvg(data, beeld, maat, keuze);
        // Uitgezoomd hoort een veeg omhoog bij de pagina; ingezoomd schuif je de kaart
        vlak.classList.toggle('gk-ingezoomd', Math.max(beeld.k, eind.k) > heel.k * 1.02);
        // aria-disabled en niet disabled: anders raakt het toetsenbord zijn plek kwijt
        vlak.querySelector('[data-gk-zoom="in"]').setAttribute('aria-disabled', eind.k >= MAX_ZOOM * 0.999);
        vlak.querySelector('[data-gk-zoom="uit"]').setAttribute('aria-disabled', eind.k <= heel.k * 1.001);
    };
    const plan = () => { gepland ||= requestAnimationFrame(teken); };
    const naar = nieuw => { reis = null; beeld = begrens(nieuw, maat, KADER_NL, heel.k); plan(); };
    // Voor knoppen: je ziet waar de kaart heen gaat. Niet voor wie weinig beweging wil
    const vlieg = nieuw => {
        const doel = begrens(nieuw, maat, KADER_NL, heel.k);
        if (rustig.matches) return naar(doel);
        reis = { naar: doel, ...vlucht(beeld, doel, maat) };
        plan();
    };
    const zoom = (factor, x = maat.b / 2, y = maat.h / 2) => naar(zoomRond(beeld, factor, x, y, heel.k));

    const meet = () => {
        const { clientWidth: b, clientHeight: h } = vlak;
        if (!b || !h || (b === maat.b && h === maat.h)) return;
        if (reis) beeld = reis.naar;
        const midden = beeld && beeld.k > heel.k * 1.02
            ? [(maat.b / 2 - beeld.x) / beeld.k, (maat.h / 2 - beeld.y) / beeld.k] : null;
        maat = { b, h };
        svg.setAttribute('viewBox', `0 0 ${b} ${h}`); // zo past de tekening ook op papier
        heel = passend(KADER_NL, maat, 8);
        naar(midden ? { k: beeld.k, x: b / 2 - midden[0] * beeld.k, y: h / 2 - midden[1] * beeld.k } : heel);
    };

    const werkBij = ({ focus = false } = {}) => {
        routes.innerHTML = lijnenSvg(data, keuze.groep, bundelK);
        knoppen.innerHTML = data.groepen.map(g => groepKnop(g, keuze.groep)).join('');
        info.innerHTML = infoHtml(data, keuze, code => netwerk.has(code));
        if (focus) info.querySelector('.gk-titel')?.focus({ preventScroll: true });
        plan();
    };
    // Op een telefoon staat de uitleg onder de kaart: haal hem na een tik in beeld
    const toonInfo = () => {
        const onder = info.getBoundingClientRect().top + Math.min(info.offsetHeight, 130) + 100 - window.innerHeight;
        if (onder > 0) window.scrollBy({ top: onder, behavior: 'smooth' });
    };
    // Staat de kaart grotendeels onder de rand of de tabbalk, dan eerst in beeld
    const toonKaart = () => {
        const { top, bottom, height } = vlak.getBoundingClientRect();
        const rand = window.innerHeight - (parseFloat(getComputedStyle(vlak).scrollMarginBottom) || 0);
        if (Math.min(bottom, rand) - Math.max(top, 0) < 0.65 * height) vlak.scrollIntoView({ block: 'nearest', behavior: rustig.matches ? 'auto' : 'smooth' });
    };
    const kiesGroep = (id, { passen = true } = {}) => {
        // Nog een keer dezelfde groep zet hem uit, behalve als er een punt van gekozen was
        keuze.groep = keuze.groep === id && !keuze.punt ? null : id;
        keuze.punt = null;
        if (passen) vlieg(keuze.groep ? passend(omhullende(data.lijnen.filter(l => l.bij.includes(id)).flatMap(l => l.punten)), maat, 30) : heel);
        werkBij();
    };
    const kiesPunt = (punt, opties) => {
        keuze.punt = punt;
        if (keuze.groep && !punt.bij.includes(keuze.groep)) keuze.groep = null;
        werkBij(opties);
    };

    knoppen.addEventListener('click', e => {
        const id = e.target.closest('[data-gk-groep]')?.dataset.gkGroep;
        if (!id) return;
        kiesGroep(id);
        toonKaart();
        knoppen.querySelector(`[data-gk-groep="${id}"]`)?.focus({ preventScroll: true }); // de knoppen zijn opnieuw getekend
    });
    info.addEventListener('click', e => {
        const knop = e.target.closest('button');
        if (!knop) return;
        if (knop.dataset.gkDoel) return kiesDoelstation(knop.dataset.gkDoel);
        if (knop.dataset.gkGroep) {
            kiesGroep(knop.dataset.gkGroep);
            info.querySelector('.gk-titel')?.focus({ preventScroll: true });
        } else if (knop.dataset.gkPunt) {
            const punt = data.eindpunten[knop.dataset.gkPunt];
            const k = Math.max((reis?.naar || beeld).k, punt.gebied ? 5 : 2.5);
            vlieg({ k, x: maat.b / 2 - punt.w[0] * k, y: maat.h / 2 - punt.w[1] * k });
            kiesPunt(punt, { focus: true });
            vlak.scrollIntoView({ block: 'nearest' });
        }
    });
    document.getElementById('gk-gebieden')?.addEventListener('click', e => {
        const gebied = e.target.closest('[data-gk-gebied]')?.dataset.gkGebied;
        if (!gebied) return;
        vlieg(GEBIEDEN[gebied] ? passend(GEBIEDEN[gebied], maat, 6) : heel);
        toonKaart();
    });

    const bewaar = document.getElementById('gk-bewaar');
    bewaar?.addEventListener('click', async e => {
        const knop = e.target.closest('[data-gk-bewaar]');
        if (!knop || bewaar.getAttribute('aria-busy') === 'true') return;
        const melding = bewaar.querySelector('.gk-bewaar-melding');
        bewaar.setAttribute('aria-busy', 'true');
        melding.textContent = 'Kaart wordt gemaakt…';
        try {
            await laadKaartdata();
            const { spoorkaart, nlOmtrek } = getState();
            if (!spoorkaart || !nlOmtrek) throw new Error('De landkaart of het spoornet is niet geladen');
            const wereldLijnen = bron => (bron?.lijnen || []).map(l => l.map(p => naarWereld(...p)));
            const { bewaarPoster } = await import('./kaartposter.js'); // alleen nodig bij opslaan
            await bewaarPoster(knop.dataset.gkBewaar, { data, net: wereldLijnen(spoorkaart), land: wereldLijnen(nlOmtrek), naam: kaartNaam });
            melding.textContent = 'Kaart opgeslagen.';
        } catch (fout) {
            console.warn('Kon de kaart niet opslaan.', fout);
            melding.textContent = 'Opslaan lukte niet. Controleer je verbinding en probeer het opnieuw.';
        }
        bewaar.removeAttribute('aria-busy');
    });
    bewaar?.classList.remove('hidden');

    // Slepen, knijpen en tikken
    const vingers = new Map();
    let begin = null; // { beeld, x, y, afstand } bij het neerzetten van de laatste vinger
    let versleept = false;
    let gestopt = false;     // deze aanraking hield de kaart onderweg tegen
    let onderbroken = null;  // hoe ver die vlucht ingezoomd zou zijn
    const plekOpKaart = e => { const r = vlak.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    const greep = () => {
        const p = [...vingers.values()];
        const x = p.reduce((s, v) => s + v[0], 0) / p.length, y = p.reduce((s, v) => s + v[1], 0) / p.length;
        return { beeld, x, y, afstand: p.length > 1 ? Math.hypot(p[0][0] - p[1][0], p[0][1] - p[1][1]) : 0 };
    };
    // De laatste tik: volgt er snel een tweede, dan was het een dubbeltik en zoomt de kaart
    let tik = null;
    svg.addEventListener('pointerdown', e => {
        if (e.button) return;
        clearTimeout(tik?.klok); // een nieuwe aanraking: nu niet meer naar de uitleg scrollen
        if (!vingers.size) {
            gestopt = !!reis;
            if (reis) onderbroken = reis.naar.k;
            else if (!tik || e.timeStamp - tik.tijd > 350) onderbroken = null;
        }
        reis = null; // vastpakken stopt de vlucht waar hij is
        if (gestopt) plan(); // namen weer tonen
        svg.setPointerCapture(e.pointerId); // ook buiten de kaart loslaten telt
        if (!vingers.size) versleept = false; else versleept = true;
        vingers.set(e.pointerId, plekOpKaart(e));
        begin = greep();
    });
    svg.addEventListener('pointermove', e => {
        if (!vingers.has(e.pointerId)) return;
        vingers.set(e.pointerId, plekOpKaart(e));
        const nu = greep();
        if (!versleept && Math.hypot(nu.x - begin.x, nu.y - begin.y) < 6) return;
        versleept = true;
        const gezoomd = begin.afstand && nu.afstand ? zoomRond(begin.beeld, nu.afstand / begin.afstand, begin.x, begin.y, heel.k) : begin.beeld;
        naar({ k: gezoomd.k, x: gezoomd.x + nu.x - begin.x, y: gezoomd.y + nu.y - begin.y });
    });
    const los = e => {
        if (!vingers.delete(e.pointerId)) return;
        if (vingers.size) { begin = greep(); return; }
        if (e.type !== 'pointerup' || versleept) return;
        const plek = plekOpKaart(e);
        if (tik && e.timeStamp - tik.tijd < 350 && Math.hypot(plek[0] - tik.plek[0], plek[1] - tik.plek[1]) < 30) {
            clearTimeout(tik.klok);
            Object.assign(keuze, tik.keuze); // de eerste tik was niet als keuze bedoeld
            tik = null;
            werkBij();
            vlieg(zoomRond(beeld, 2 * (onderbroken ?? beeld.k) / beeld.k, ...plek, heel.k));
            return;
        }
        tik = { tijd: e.timeStamp, plek, keuze: { ...keuze }, klok: 0 };
        if (gestopt) return; // de tik was om te stoppen, niet om iets te kiezen
        const gevonden = raak(data, beeld, plek, keuze);
        if (gevonden) tik.klok = setTimeout(toonInfo, 360); // pas scrollen als het geen dubbeltik is
        if (gevonden?.punt) kiesPunt(gevonden.punt);
        else if (gevonden?.groep) { if (gevonden.groep !== keuze.groep || keuze.punt) kiesGroep(gevonden.groep, { passen: false }); }
        else if (keuze.groep || keuze.punt) { keuze.groep = keuze.punt = null; werkBij(); }
    };
    svg.addEventListener('pointerup', los);
    svg.addEventListener('pointercancel', los);
    // Gewoon scrollen blijft van de pagina; Ctrl/Cmd of knijpen op een touchpad zoomt
    vlak.addEventListener('wheel', e => {
        if (!e.ctrlKey && !e.metaKey) return;
        e.preventDefault();
        zoom(Math.exp(-Math.max(-60, Math.min(60, e.deltaY)) * 0.01), ...plekOpKaart(e));
    }, { passive: false });
    vlak.addEventListener('click', e => {
        const richting = e.target.closest('[data-gk-zoom]')?.dataset.gkZoom;
        if (richting) vlieg(zoomRond(reis?.naar || beeld, richting === 'in' ? 1.7 : 1 / 1.7, maat.b / 2, maat.h / 2, heel.k));
    });
    vlak.addEventListener('keydown', e => {
        if (e.target !== vlak || e.ctrlKey || e.metaKey || e.altKey) return;
        const stap = { ArrowLeft: [60, 0], ArrowRight: [-60, 0], ArrowUp: [0, 60], ArrowDown: [0, -60] }[e.key];
        const basis = reis?.naar || beeld, inEnUit = { '+': 1.5, '=': 1.5, '-': 1 / 1.5 }[e.key];
        if (stap) naar({ ...basis, x: basis.x + stap[0], y: basis.y + stap[1] });
        else if (inEnUit) vlieg(zoomRond(basis, inEnUit, maat.b / 2, maat.h / 2, heel.k));
        else return;
        e.preventDefault();
    });

    // Land en overig spoor liggen onder de routes en komen erbij zodra ze binnen zijn
    let getekend = [];
    vulAchtergrond = () => {
        const { spoorkaart, nlOmtrek } = getState();
        if (getekend[0] === spoorkaart && getekend[1] === nlOmtrek) return;
        getekend = [spoorkaart, nlOmtrek];
        net = (spoorkaart?.lijnen || []).map(l => l.map(p => naarWereld(...p)));
        svg.querySelector('.gk-land').setAttribute('d', (nlOmtrek?.lijnen || []).map(r => `${pad(r.map(p => naarWereld(...p)))}Z`).join(''));
        svg.querySelector('.gk-net-grof').setAttribute('d', grof());
        plan();
    };
    vulAchtergrond();

    meet();
    new ResizeObserver(meet).observe(vlak);
    werkBij();
}
