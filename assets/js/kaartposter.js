// kaartposter.js — de kaart van de spotgroepen als losse poster, om te bewaren of te
// printen: heel Nederland, een inzet van Amsterdam, de Rotterdamse havens met genummerde
// terminals en een legenda. Eén lijst tekeningen wordt SVG (voor de PNG) of PDF, zonder
// bibliotheek. De poster is altijd licht, ook als de app donker staat.

import { ernaast, GEBIEDEN, naarWereld, NAAST, omhullende } from './groepenkaart.js';
import { bewaarBestand } from './pdfstaat.js';

export const BREED = 1048;
export const HOOG = 2000;
const PNG_SCHAAL = 2.8; // een canvas op een iPhone kan hooguit 16,7 miljoen pixels aan

// Dezelfde kleuren als het lichte thema in spotconverter.css (tests/kaartposter.test.mjs bewaakt dat)
export const KLEUREN = {
    land: '#f7f4ef', kust: '#d9cfc2', spoor: '#bdb0a1', water: '#e4edee', inkt: '#1c1a17', gedimd: '#655e56', accent: '#87340d', wit: '#ffffff',
    bentheim: '#c8201f', betuwe: '#17753f', haven: '#006d8a', brabant: '#1f5fbf', ijssel: '#7a4312', limburg: '#7d239e', zeeland: '#b05a00', overig: '#66726a'
};
const GEEL = '#ffd23f'; // genummerde terminals: zwart op geel leest klein het best

// --- Letters -----------------------------------------------------------------

// Breedte van Helvetica (Arial is even breed), in duizendsten, vanaf de spatie
const GEWOON = [278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, ...Array(10).fill(556), 278, 278, 584, 584, 584, 556, 1015,
    667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 333,
    556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500];
const VET = [278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333, 278, 278, ...Array(10).fill(556), 333, 333, 584, 584, 584, 611, 975,
    722, 722, 722, 722, 667, 611, 778, 722, 278, 556, 722, 611, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 333, 278, 333, 584, 556, 333,
    556, 611, 556, 611, 556, 333, 611, 611, 278, 278, 556, 278, 889, 611, 611, 611, 611, 389, 556, 333, 611, 556, 778, 556, 556, 500];

/** Breedte van een tekst in eenheden van de poster. */
export const tekstBreed = (tekst, grootte, vet = false) =>
    [...tekst].reduce((s, c) => s + ((vet ? VET : GEWOON)[c.charCodeAt(0) - 32] ?? 556), 0) * grootte / 1000;

// --- Tekenen: SVG en PDF uit dezelfde lijst ------------------------------------

const n2 = x => String(Math.round(x * 100) / 100);
const xml = t => String(t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

/** Een rechthoek met ronde hoeken als padstukken: [letter, ...getallen]. */
function vakPad([x, y, b, h, r = 0]) {
    if (!r) return [['M', x, y], ['L', x + b, y], ['L', x + b, y + h], ['L', x, y + h], ['Z']];
    const q = r * 0.4477;
    return [['M', x + r, y], ['L', x + b - r, y], ['C', x + b - q, y, x + b, y + q, x + b, y + r], ['L', x + b, y + h - r], ['C', x + b, y + h - q, x + b - q, y + h, x + b - r, y + h],
        ['L', x + r, y + h], ['C', x + q, y + h, x, y + h - q, x, y + h - r], ['L', x, y + r], ['C', x, y + q, x + q, y, x + r, y], ['Z']];
}
const padVan = item => item.vak ? vakPad(item.vak)
    : item.lijnen.flatMap(l => [...l.map(([x, y], i) => [i ? 'L' : 'M', x, y]), ...(item.vul ? [['Z']] : [])]);

/** De poster als los SVG-bestand. */
export function naarSvg(items) {
    let klem = 0;
    const een = item => {
        if (item.binnen) {
            const id = `k${klem++}`, d = padVan(item).map(([c, ...g]) => c + g.map(n2).join(' ')).join('');
            return `<clipPath id="${id}"><path d="${d}"/></clipPath><g clip-path="url(#${id})">${item.binnen.map(een).join('')}</g>`;
        }
        if (item.tekst !== undefined) {
            const { x, y, tekst, grootte, vet, kleur, halo, anker = 'start' } = item;
            return `<text x="${n2(x)}" y="${n2(y)}" font-size="${grootte}"${vet ? ' font-weight="700"' : ''} fill="${kleur}" text-anchor="${anker}"${
                halo ? ` stroke="${halo}" stroke-width="3.5" stroke-linejoin="round" paint-order="stroke"` : ''}>${xml(tekst)}</text>`;
        }
        const d = padVan(item).map(([c, ...g]) => c + g.map(n2).join(' ')).join('');
        return `<path d="${d}" fill="${item.vul || 'none'}"${item.lijn ? ` stroke="${item.lijn}" stroke-width="${n2(item.dik)}" stroke-linejoin="round" stroke-linecap="${item.streep ? 'butt' : 'round'}"${
            item.streep ? ` stroke-dasharray="${item.streep}"` : ''}` : ''}/>`;
    };
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${BREED} ${HOOG}" width="${BREED}" height="${HOOG}" font-family="Arial, Helvetica, 'Liberation Sans', sans-serif">${items.map(een).join('')}</svg>`;
}

const pdfKleur = hex => [1, 3, 5].map(i => n2(parseInt(hex.slice(i, i + 2), 16) / 255)).join(' ');
// Gedachtestreepje staat in WinAnsi op een andere plek; de rest van onze tekst is latin-1
const pdfTekst = t => [...t].map(c => c === '–' ? '\\226' : c === '’' ? '\\222' : c === '·' ? '\\267' : /[\\()]/.test(c) ? `\\${c}` : c.charCodeAt(0) > 255 ? '?'
    : c.charCodeAt(0) > 126 ? `\\${c.charCodeAt(0).toString(8)}` : c).join('');

/** De tekenopdrachten van de poster voor in een PDF. */
export function pdfInhoud(items) {
    const een = item => {
        const pad = item.tekst === undefined && padVan(item).map(([c, ...g]) => c === 'Z' ? 'h' : `${g.map(n2).join(' ')} ${c.toLowerCase()}`).join('\n');
        if (item.binnen) return `q\n${pad}\nW n\n${item.binnen.map(een).join('')}Q\n`;
        if (item.tekst !== undefined) {
            const { x, y, tekst, grootte, vet, kleur, halo, anker = 'start' } = item;
            const links = x - tekstBreed(tekst, grootte, vet) * (anker === 'end' ? 1 : anker === 'middle' ? 0.5 : 0);
            const zet = modus => `BT /${vet ? 'F2' : 'F1'} ${grootte} Tf ${modus} Tr 1 0 0 -1 ${n2(links)} ${n2(y)} Tm (${pdfTekst(tekst)}) Tj ET\n`;
            return (halo ? `${pdfKleur(halo)} RG 3.5 w 1 j [] 0 d\n${zet(1)}` : '') + `${pdfKleur(kleur)} rg\n${zet(0)}`;
        }
        return (item.vul ? `${pdfKleur(item.vul)} rg\n` : '')
            + (item.lijn ? `${pdfKleur(item.lijn)} RG ${n2(item.dik)} w 1 j ${item.streep ? 0 : 1} J [${item.streep || ''}] 0 d\n` : '')
            + `${pad}\n${item.vul && item.lijn ? 'B' : item.vul ? 'f' : 'S'}\n`;
    };
    return items.map(een).join('');
}

/** Eén pagina, zo hoog als A3, met scherpe lijnen en doorzoekbare tekst. */
export async function posterPdf(items) {
    const f = 1190.55 / HOOG;
    const latin = s => Uint8Array.from(s, c => c.charCodeAt(0) & 0xff);
    let inhoud = latin(`${f.toFixed(5)} 0 0 ${(-f).toFixed(5)} 0 1190.55 cm\n${pdfInhoud(items)}`), filter = '';
    if (typeof CompressionStream === 'function') {
        inhoud = new Uint8Array(await new Response(new Blob([inhoud]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer());
        filter = ' /Filter /FlateDecode';
    }
    const delen = [], plek = [];
    let lang = 0;
    const zet = stuk => { const b = typeof stuk === 'string' ? latin(stuk) : stuk; delen.push(b); lang += b.length; };
    zet('%PDF-1.4\n%\xe2\xe3\xcf\xd3\n');
    const font = naam => `<< /Type /Font /Subtype /Type1 /BaseFont /${naam} /Encoding /WinAnsiEncoding >>`;
    [
        ['<< /Type /Catalog /Pages 2 0 R >>'],
        ['<< /Type /Pages /Kids [5 0 R] /Count 1 >>'],
        [font('Helvetica')], [font('Helvetica-Bold')],
        [`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${n2(BREED * f)} 1190.55] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents 6 0 R >>`],
        [`<< /Length ${inhoud.length}${filter} >>\nstream\n`, inhoud, '\nendstream'],
        ['<< /Title (Goederentrein-spotgroepen) /Creator (SpotConverter) >>']
    ].forEach((stukken, i) => {
        plek.push(lang);
        zet(`${i + 1} 0 obj\n`);
        stukken.forEach(zet);
        zet('\nendobj\n');
    });
    const xref = lang;
    zet(`xref\n0 ${plek.length + 1}\n0000000000 65535 f \n${plek.map(p => `${String(p).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${plek.length + 1} /Root 1 0 R /Info 7 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
    const uit = new Uint8Array(lang);
    let op = 0;
    for (const d of delen) { uit.set(d, op); op += d.length; }
    return uit;
}

// --- De poster -----------------------------------------------------------------

const tekst = (t, x, y, grootte, { vet = false, kleur = KLEUREN.inkt, anker = 'start', halo = null } = {}) => ({ tekst: t, x, y, grootte, vet, kleur, anker, halo });
const overlap = (a, b) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];

/** Zoekt voor elke naam de plek met de minste overlap: niet over andere namen, liefst niet over een lijn. */
function plaatser(kader, lijnpunten) {
    const bezet = [];
    const last = vak => (vak[0] < kader[0] + 3 || vak[2] > kader[2] - 3 || vak[1] < kader[1] + 3 || vak[3] > kader[3] - 3 ? 1e5 : 0)
        + bezet.filter(b => overlap(vak, b)).length * 1000
        + lijnpunten.reduce((s, [x, y]) => s + (x > vak[0] && x < vak[2] && y > vak[1] && y < vak[3] ? 6 : 0), 0);
    const beste = (kandidaten, moet) => {
        const rij = kandidaten.map((k, i) => ({ ...k, prijs: last(k.vak) + (i % 12) * 1.5 })).sort((a, b) => a.prijs - b.prijs);
        if (!rij.length || (!moet && rij[0].prijs >= 1000)) return null;
        bezet.push(rij[0].vak);
        return rij[0];
    };
    return {
        bezet,
        naam(t, [x, y], grootte, { afstand = 10, moet = false, ...stijl } = {}) {
            const b = tekstBreed(t, grootte, stijl.vet), h = grootte * 0.72, a = afstand, s = a * 0.95;
            const plek = beste([[x + a, y + h / 2, 'start'], [x - a, y + h / 2, 'end'], [x, y - a, 'middle'], [x, y + a + h, 'middle'],
                [x + s, y - s, 'start'], [x - s, y - s, 'end'], [x + s, y + s + h, 'start'], [x - s, y + s + h, 'end']].map(([tx, ty, anker]) => {
                const links = anker === 'start' ? tx : anker === 'end' ? tx - b : tx - b / 2;
                return { tx, ty, anker, vak: [links - 2, ty - h - 2, links + b + 2, ty + grootte * 0.22 + 1] };
            }), moet);
            return plek ? [tekst(t, plek.tx, plek.ty, grootte, { ...stijl, anker: plek.anker, halo: KLEUREN.land })] : [];
        },
        bord(t, punten, grootte, kleur) {
            const b = tekstBreed(t, grootte, true) + grootte * 1.5, h = grootte * 1.75;
            const plek = beste(punten.flatMap(([x, y]) => [[b / 2 + 16, 0], [-b / 2 - 16, 0], [0, -h], [0, h], [b / 2 + 4, -h], [-b / 2 - 4, -h], [b / 2 + 4, h], [-b / 2 - 4, h],
                [b / 2 + 16, -1.9 * h], [-b / 2 - 16, -1.9 * h], [b / 2 + 16, 1.9 * h], [-b / 2 - 16, 1.9 * h]]
                .map(([dx, dy]) => ({ vak: [x + dx - b / 2, y + dy - h / 2, x + dx + b / 2, y + dy + h / 2] }))), true);
            return plek ? bord(t, plek.vak[0], plek.vak[1], grootte, kleur) : [];
        }
    };
}

function bord(t, x, y, grootte, kleur) {
    const b = tekstBreed(t, grootte, true) + grootte * 1.5, h = grootte * 1.75;
    return [{ vak: [x, y, b, h, h / 2], vul: kleur, lijn: KLEUREN.wit, dik: 2.5 }, tekst(t, x + b / 2, y + h / 2 + grootte * 0.36, grootte, { vet: true, kleur: KLEUREN.wit, anker: 'middle' })];
}

/** Land, spoor en routes in één venster. `beeld` is {k, x, y}; geeft de tekeningen en punten op de routes. */
function kaartlaag({ data, net, land }, beeld, kader, { dik, zij, toonZij = () => true }) {
    const s = ([x, y]) => [x * beeld.k + beeld.x, y * beeld.k + beeld.y];
    const ruim = [kader[0] - 20, kader[1] - 20, kader[2] + 20, kader[3] + 20];
    const inBeeld = l => overlap([...omhullende(l)].map((v, i) => i < 2 ? v : v + 1e-6), ruim);
    const dun = (l, stap) => l.filter((p, i) => {
        if (!i || i === l.length - 1) { l.vorige = p; return true; }
        if (Math.hypot(p[0] - l.vorige[0], p[1] - l.vorige[1]) < stap) return false;
        l.vorige = p;
        return true;
    });
    const scherm = (lijnen, stap) => lijnen.map(l => l.map(s)).filter(l => l.length > 1 && inBeeld(l)).map(l => dun(l, stap));
    const items = [
        { lijnen: scherm(land, 0.8), vul: KLEUREN.land, lijn: KLEUREN.kust, dik: 1 },
        { lijnen: scherm(net, 0.8), lijn: KLEUREN.spoor, dik: 1.3 }
    ].filter(i => i.lijnen.length);
    const randen = [], kleuren = [], punten = [];
    const volgorde = l => l.groepen.length ? l.soort === 'hoofd' ? 2 : 1 : 0;
    for (const l of [...data.lijnen].sort((a, b) => volgorde(a) - volgorde(b))) {
        if (l.soort === 'zij' && !toonZij(l)) continue;
        const midden = l.punten.map(s);
        if (!inBeeld(midden)) continue;
        for (let i = 1; i < midden.length; i++) {
            const [a, b] = [midden[i - 1], midden[i]], n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 4);
            for (let t = 0; t < n; t++) punten.push([a[0] + (b[0] - a[0]) * t / n, a[1] + (b[1] - a[1]) * t / n]);
        }
        const n = l.groepen.length;
        if (!n) { randen.push({ lijnen: [midden], lijn: KLEUREN.overig, dik: 3 }); continue; }
        const breed = l.soort === 'zij' ? zij : dik, f = dik * 0.78 / NAAST;
        randen.push({ lijnen: [midden], lijn: KLEUREN.land, dik: (n > 1 ? n * NAAST * f : breed) + 3 });
        if (n === 1) kleuren.push({ lijnen: [midden], lijn: KLEUREN[l.groepen[0]], dik: breed });
        else l.sporen.forEach((spoor, i) => kleuren.push({ lijnen: [ernaast(midden, spoor.map(o => o * f), 1)], lijn: KLEUREN[l.groepen[i]], dik: dik * 0.68 }));
    }
    return { items: [...items, ...randen, ...kleuren], punten, s };
}

const stip = ([x, y], r = 5) => ({ vak: [x - r, y - r, 2 * r, 2 * r, r], vul: KLEUREN.wit, lijn: KLEUREN.inkt, dik: 2 });
const blok = ([x, y], r = 5.5) => ({ vak: [x - r, y - r, 2 * r, 2 * r, 1.5], vul: GEEL, lijn: KLEUREN.inkt, dik: 1.8 });
const rond = ([x, y], r) => [x - r, y - r, x + r, y + r];
const binnen = ([x, y], [x0, y0, x1, y1], rand = 0) => x > x0 + rand && x < x1 - rand && y > y0 + rand && y < y1 - rand;
const kaderVan = ([x, y, b, h]) => [x, y, x + b, y + h];

/** Het beeld waarin een gebied in een vak past. */
function beeldIn([x0, y0, x1, y1], [x, y, b, h]) {
    const k = Math.min(b / (x1 - x0), h / (y1 - y0));
    return { k, x: x + b / 2 - k * (x0 + x1) / 2, y: y + h / 2 - k * (y0 + y1) / 2 };
}

function heelNederland(bron) {
    const { data, naam } = bron, kader = [0, 120, BREED, 1482];
    const beeld = { k: 1.04, x: -22, y: 88 };
    const inHaven = l => l.groepen.includes('haven') || (l.groepen.includes('bentheim') && l.punten.every(p => binnen(p, GEBIEDEN.amsterdam, -12)));
    const { items, punten, s } = kaartlaag(bron, beeld, kader, { dik: 8, zij: 4, toonZij: l => !inHaven(l) });
    const plek = plaatser([0, 150, BREED, 1482], punten), namen = [];
    plek.bezet.push([20, 150, 400, 480], [0, 1168, 566, 1482]); // de inzet en de legenda

    const vensters = [[GEBIEDEN.rotterdam[0] - 6, GEBIEDEN.rotterdam[1] - 8, GEBIEDEN.rotterdam[2] + 32, GEBIEDEN.rotterdam[3] + 16], INZET].map(([x0, y0, x1, y1]) => {
        const a = s([x0, y0]), b = s([x1, y1]);
        return { vak: [...a, b[0] - a[0], b[1] - a[1]], lijn: KLEUREN.inkt, dik: 1.3, streep: '5 4' };
    });
    const plaatsen = data.plaatsen.filter(p => p.rang < 3).map(p => ({ ...p, s: s(p.w) }));
    const eind = data.eindpunten.filter(p => !p.gebied || p.kort).map(p => ({ ...p, s: s(p.w) }));
    for (const p of [...plaatsen.filter(x => x.rang === 1), ...eind]) plek.bezet.push(rond(p.s, 6));
    const stippen = [];
    const station = (p, grootte, vet) => {
        if (p.rang > 1 && plek.bezet.some(b => overlap(b, rond(p.s, 5)))) return;
        const t = plek.naam(naam(p.code), p.s, grootte, { vet, moet: p.rang === 1 });
        if (!t.length) return;
        namen.push(...t);
        stippen.push(stip(p.s, p.rang === 1 ? 5 : 4));
        if (p.rang > 1) plek.bezet.push(rond(p.s, 5));
    };
    plaatsen.filter(p => p.rang === 1).forEach(p => station(p, 16, true));
    eind.forEach(p => namen.push(...plek.naam(p.kort || p.naam, p.s, 13.5, { vet: true, kleur: KLEUREN.accent, moet: true })));
    const borden = data.groepen.flatMap(g => {
        const eigen = data.plaatsen.filter(p => p.groepen.length === 1 && p.groepen[0] === g.id);
        return plek.bord(g.naam, eigen.map(p => s(p.w)), 15.5, KLEUREN[g.id]);
    });
    plaatsen.filter(p => p.rang === 2).forEach(p => station(p, 13.5, false));
    return [{ vak: [0, 120, BREED, 1362], binnen: items }, ...vensters, ...stippen, ...eind.map(p => blok(p.s)), ...borden, ...namen];
}

const INZET = [...naarWereld(4.56, 52.515), ...naarWereld(5.07, 52.285)];

function amsterdam(bron) {
    const { data, naam } = bron, vak = [35, 160, 355, 315, 9], kader = kaderVan(vak), beeld = beeldIn(INZET, vak);
    const { items, punten, s } = kaartlaag(bron, beeld, kader, { dik: 9, zij: 2.6 });
    const plek = plaatser(kader, punten), titel = 'Amsterdam – IJmond';
    plek.bezet.push([kader[2] - tekstBreed(titel, 15, true) - 18, kader[1], kader[2], kader[1] + 30]);
    const bentheim = data.groepen.find(g => g.id === 'bentheim');
    const naambord = bord(bentheim.naam, kader[0] + 16, kader[3] - 40, 14, KLEUREN.bentheim);
    plek.bezet.push(kaderVan(naambord[0].vak));
    const eind = data.eindpunten.map(p => ({ ...p, s: s(p.w) })).filter(p => binnen(p.s, kader, 10));
    uitElkaar(eind.map(p => p.s), 15).forEach((p, i) => { eind[i].s = p; });
    const stations = ['BV', 'HLM', 'ASS', 'ASD', 'WP', 'ASB'].map(c => data.plaatsen.find(p => p.code === c)).filter(Boolean).map(p => ({ ...p, s: s(p.w) })).filter(p => binnen(p.s, kader, 8));
    for (const p of [...eind, ...stations]) plek.bezet.push(rond(p.s, 6));
    const namen = [...eind.flatMap(p => plek.naam(p.naam, p.s, 13, { vet: true, kleur: KLEUREN.accent, moet: true })), ...stations.flatMap(p => plek.naam(naam(p.code).replace(/^Amsterdam (?=.)| ArenA$/g, ''), p.s, 14, { vet: true, moet: true }))];
    return [{ vak, vul: KLEUREN.water }, { vak, binnen: items }, { vak, lijn: KLEUREN.inkt, dik: 2 }, tekst(titel, kader[2] - 12, kader[1] + 21, 15, { vet: true, anker: 'end' }),
        ...stations.map(p => stip(p.s)), ...eind.map(p => blok(p.s)), ...naambord, ...namen];
}

/** Schuift vakjes die elkaar raken uit elkaar. */
export function uitElkaar(punten, maat) {
    const p = punten.map(q => [...q]);
    for (let ronde = 0; ronde < 200; ronde++) {
        let raak = false;
        for (let i = 0; i < p.length; i++) for (let j = i + 1; j < p.length; j++) {
            const dx = p[j][0] - p[i][0], dy = p[j][1] - p[i][1], ox = maat - Math.abs(dx), oy = maat - Math.abs(dy);
            if (ox <= 1e-6 || oy <= 1e-6) continue;
            raak = true;
            const as = ox < oy ? 0 : 1, stap = (Math.min(ox, oy) / 2 + 0.01) * ((as ? dy : dx) < 0 ? -1 : 1);
            p[i][as] -= stap;
            p[j][as] += stap;
        }
        if (!raak) break;
    }
    return p;
}

function rotterdam(bron) {
    const { data, naam } = bron, vak = [20, 1494, 1008, 474, 10], kader = kaderVan(vak);
    // Van de Maasvlakte tot voorbij Kijfhoek
    const [x0, y0] = naarWereld(3.955, 52.0), k = 5.55, beeld = { k, x: kader[0] + 84 - x0 * k, y: kader[1] + 46 - y0 * k };
    const { items, punten, s } = kaartlaag(bron, beeld, kader, { dik: 9, zij: 3 });
    const plek = plaatser(kader, punten), haven = data.groepen.find(g => g.id === 'haven');
    plek.bezet.push([kader[0], kader[1], kader[0] + 620, kader[1] + 46]);
    const nummers = data.eindpunten.filter(p => p.groepen.includes('haven')).map((p, i) => ({ ...p, nr: i + 1 }));
    const gebieden = [...new Set(nummers.map(p => p.gebied))];
    const waar = uitElkaar(nummers.map(p => s(p.w)), 20);
    waar.forEach(p => plek.bezet.push(rond(p, 10)));

    const vork = data.lijnen.find(l => l.groepen.includes('haven') && l.soort === 'hoofd').punten[0];
    plek.bezet.push(rond(s(vork), 26)); // daar begint de havenkleur: dat moet te zien blijven

    // De lijst onderaan: vijf regels per kolom
    const lijst = [], boven = kader[3] - 104;
    let x = kader[0] + 20;
    for (const gebied of gebieden) {
        const leden = nummers.filter(p => p.gebied === gebied).map(p => [p.nr, p.naam.replace(`${gebied} emplacement`, 'Emplacement')]);
        lijst.push(tekst(gebied.toUpperCase(), x, boven, 12.5, { vet: true, kleur: KLEUREN.haven, halo: KLEUREN.land }));
        for (let i = 0; i < leden.length; i += 5) {
            const kolom = leden.slice(i, i + 5);
            kolom.forEach(([nr, t], j) => lijst.push(tekst(String(nr), x + 15, boven + 19 * (j + 1), 13, { vet: true, anker: 'end', halo: KLEUREN.land }), tekst(t, x + 23, boven + 19 * (j + 1), 13, { halo: KLEUREN.land })));
            x += Math.max(tekstBreed(gebied.toUpperCase(), 12.5, true), ...kolom.map(([, t]) => 23 + tekstBreed(t, 13))) + 18;
        }
    }
    plek.bezet.push([kader[0], boven - 14, x, kader[3]]);

    const stations = ['RTD', 'KFH', 'BRD'].map(c => data.plaatsen.find(p => p.code === c)).filter(Boolean).map(p => ({ ...p, s: s(p.w) })).filter(p => binnen(p.s, kader, 6));
    stations.forEach(p => plek.bezet.push(rond(p.s, 6)));
    const namen = stations.flatMap(p => plek.naam(naam(p.code), p.s, 15, { vet: true, moet: true }));
    for (const gebied of gebieden) {
        const [a, b, c] = omhullende(waar.filter((_, i) => nummers[i].gebied === gebied));
        namen.push(...plek.naam(gebied.toUpperCase(), [(a + c) / 2, b - 12], 15, { vet: true, kleur: KLEUREN.haven, afstand: 6, moet: true }));
    }
    const borden = ['bentheim', 'betuwe'].flatMap(id => {
        const g = data.groepen.find(q => q.id === id);
        const eigen = data.lijnen.filter(l => l.groepen.includes(id) && l.soort === 'hoofd').flatMap(l => l.punten.map(s)).filter(p => binnen(p, kader, 14));
        return eigen.length ? plek.bord(g.naam.replace(' Spots', ''), eigen, 13.5, KLEUREN[id]) : [];
    });
    const titel = 'Rotterdamse havens';
    return [{ vak, vul: KLEUREN.water }, { vak, binnen: items }, { vak, lijn: KLEUREN.inkt, dik: 2 }, tekst(titel, kader[0] + 20, kader[1] + 33, 22, { vet: true, kleur: KLEUREN.haven, halo: KLEUREN.land }),
        tekst(`Vanaf Barendrecht samen: ${haven.van.map(id => data.groepen.find(g => g.id === id).naam.replace(' Spots', '')).join(' en ')}`, kader[0] + 32 + tekstBreed(titel, 22, true), kader[1] + 32, 14, { kleur: KLEUREN.gedimd, halo: KLEUREN.land }),
        ...stations.map(p => stip(p.s)), ...waar.flatMap((p, i) => [blok(p, 9), tekst(String(nummers[i].nr), p[0], p[1] + 4.2, 11.5, { vet: true, anker: 'middle' })]), ...borden, ...namen, ...lijst];
}

function legenda({ data }) {
    const regel = 27, h = data.groepen.length * regel + 3 * 21 + 22, y0 = 1482 - h, items = [{ vak: [20, y0, 540, h, 10], vul: KLEUREN.wit }];
    const streep = (y, kleur, dik = 9) => ({ lijnen: [[[38, y], [70, y]]], lijn: kleur, dik });
    let y = y0 + 25;
    for (const g of data.groepen) {
        items.push(streep(y, KLEUREN[g.id]), tekst(g.naam, 86, y + 5.5, 15.5, { vet: true }));
        const x = 86 + 165, ruimte = 560 - x - 12;
        items.push(tekst(g.route, x, y + 4.5, Math.min(12, 12 * ruimte / tekstBreed(g.route, 12)), { kleur: KLEUREN.gedimd }));
        y += regel;
    }
    y -= 2;
    for (const [teken, t] of [[[streep(y, KLEUREN.overig, 3)], 'Andere goederenroute, geen eigen groep'],
        [[blok([54, y + 21])], 'Eindpunt: haven, terminal of emplacement'],
        [[streep(y + 39.2, KLEUREN.bentheim, 5), streep(y + 44.8, KLEUREN.ijssel, 5)], 'Kleuren naast elkaar: groepen delen het spoor']]) {
        items.push(...teken, tekst(t, 86, y + 4.5 + 21 * ((items.filter(i => i.klein).length)), 12.5, { kleur: KLEUREN.gedimd }));
        items.at(-1).klein = true;
    }
    return items;
}

/** Alle tekeningen van de poster. `naam` maakt van een stationscode een leesbare naam. */
export function posterItems(bron) {
    return [
        { vak: [0, 0, BREED, HOOG], vul: KLEUREN.water },
        ...heelNederland(bron),
        tekst('Goederentrein-spotgroepen', 35, 63, 38, { vet: true }),
        tekst('Zes groepen, hun routes en de eindpunten van de treinen', 35, 96, 18, { kleur: KLEUREN.gedimd }),
        ...amsterdam(bron), ...legenda(bron), ...rotterdam(bron),
        tekst('spotconverter.tijmenopstoom.nl · Spoor: ProRail (CC BY 4.0) en NS Spoorkaart-API · Stations: © OpenStreetMap-bijdragers · Landgrens: CBS/Kadaster via cartomap', 22, 1988, 11.5, { kleur: KLEUREN.gedimd })
    ];
}

async function posterPng(items) {
    const url = URL.createObjectURL(new Blob([naarSvg(items)], { type: 'image/svg+xml' }));
    try {
        const beeld = new Image();
        await new Promise((klaar, fout) => { beeld.onload = klaar; beeld.onerror = () => fout(new Error('De kaart kon niet getekend worden')); beeld.src = url; });
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(BREED * PNG_SCHAAL);
        canvas.height = Math.round(HOOG * PNG_SCHAAL);
        canvas.getContext('2d').drawImage(beeld, 0, 0, canvas.width, canvas.height);
        const blob = await new Promise(klaar => canvas.toBlob(klaar, 'image/png'));
        canvas.width = canvas.height = 0; // geheugen meteen vrij, dat is op een telefoon krap
        if (!blob) throw new Error('Te weinig geheugen voor de afbeelding');
        return blob;
    } finally {
        URL.revokeObjectURL(url);
    }
}

/** Maakt de poster ('png' of 'pdf') en biedt hem als download aan. */
export async function bewaarPoster(vorm, bron) {
    const items = posterItems(bron);
    const blob = vorm === 'pdf' ? new Blob([await posterPdf(items)], { type: 'application/pdf' }) : await posterPng(items);
    bewaarBestand(blob, `spotgroepen-kaart.${vorm}`);
}
