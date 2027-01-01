// kaartposter.test.mjs — de kaart van de spotgroepen als poster: indeling, SVG en PDF.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import { laadTestData } from './helpers/data.mjs';
import { bereid, kaartNaam, naarWereld } from '../assets/js/groepenkaart.js';
import { BREED, HOOG, KLEUREN, naarSvg, posterItems, posterPdf, tekstBreed, uitElkaar } from '../assets/js/kaartposter.js';

const lees = naam => JSON.parse(readFileSync(new URL(`../${naam}`, import.meta.url), 'utf8'));
let items, teksten, data;
const plat = lijst => lijst.flatMap(i => i.binnen ? plat(i.binnen) : [i]);
before(() => {
    laadTestData();
    data = bereid(lees('spotgroepen.json'));
    const wereld = lijnen => lijnen.map(l => l.map(p => naarWereld(...p)));
    items = posterItems({ data, net: wereld(lees('spoorkaart.json').lijnen), land: [], naam: kaartNaam });
    teksten = plat(items).filter(i => i.tekst !== undefined);
});

const vak = ({ tekst, x, y, grootte, vet, anker = 'start' }) => {
    const b = tekstBreed(tekst, grootte, vet), l = anker === 'start' ? x : anker === 'end' ? x - b : x - b / 2;
    return [l, y - grootte * 0.7, l + b, y];
};

test('poster: titel, alle groepen met hun route, en alle terminals met een nummer', () => {
    const t = teksten.map(i => i.tekst);
    assert.ok(t.includes('Goederentrein-spotgroepen'));
    for (const g of data.groepen) assert.ok(t.includes(g.naam) && t.includes(g.route), g.naam);
    const haven = data.eindpunten.filter(p => p.groepen.includes('haven'));
    for (let nr = 1; nr <= haven.length; nr++) assert.equal(t.filter(x => x === String(nr)).length, 2, `nummer ${nr} op de kaart en in de lijst`);
    for (const p of data.eindpunten.filter(x => !x.gebied)) assert.ok(t.includes(p.naam), p.naam);
    assert.ok(t.some(x => x.includes('ProRail (CC BY 4.0)') && x.includes('OpenStreetMap')));
});

test('poster: alle tekst valt op het blad en namen staan niet over elkaar', () => {
    const vakken = teksten.map(i => [i.tekst, vak(i)]);
    for (const [t, [a, b, c, d]] of vakken) assert.ok(a >= 0 && c <= BREED && b >= 0 && d <= HOOG, t);
    for (let i = 0; i < vakken.length; i++) for (let j = i + 1; j < vakken.length; j++) {
        const [s, a] = vakken[i], [t, b] = vakken[j];
        assert.ok(a[0] >= b[2] || a[2] <= b[0] || a[1] >= b[3] || a[3] <= b[1], `${s} over ${t}`);
    }
});

test('poster: een naambord ligt niet over een naam, nummer of ander bord', () => {
    const alles = plat(items), borden = alles.filter((i, n) => i.vak && i.vak[4] === i.vak[3] / 2 && i.vak[2] > 60 && alles[n + 1]?.tekst);
    assert.ok(borden.length >= 10);
    for (const b of borden) for (const t of teksten) {
        const [x0, y0, x1, y1] = vak(t), [x, y, w, h] = b.vak;
        if (t === alles[alles.indexOf(b) + 1]) continue;
        assert.ok(x0 >= x + w || x1 <= x || y0 >= y + h || y1 <= y, `${alles[alles.indexOf(b) + 1].tekst} over ${t.tekst}`);
    }
});

test('poster: kleuren gelijk aan het lichte thema', () => {
    const css = readFileSync(new URL('../assets/css/spotconverter.css', import.meta.url), 'utf8');
    const naam = { land: 'kaart-land', kust: 'kaart-kust', spoor: 'kaart-spoor', water: 'kaart-zee', accent: 'accent-donker', inkt: 'inkt', gedimd: 'gedimd', wit: 'wit' };
    for (const [k, hex] of Object.entries(KLEUREN)) assert.equal(css.match(new RegExp(`--${naam[k] || `groep-${k}`}: (#[0-9a-f]{6})`))[1], hex, k);
});

test('svg: geen ongeldige getallen, en tekst wordt veilig gezet', () => {
    const svg = naarSvg(items);
    assert.ok(!/NaN|undefined|Infinity/.test(svg));
    assert.match(naarSvg([{ tekst: 'a<b & "c"', x: 0, y: 0, grootte: 10, kleur: '#000000' }]), /a&lt;b &amp; &quot;c&quot;/);
});

test('pdf: geldige opbouw met leesbare tekst', async () => {
    const pdf = Buffer.from(await posterPdf(items)), tekst = pdf.toString('latin1');
    assert.ok(tekst.startsWith('%PDF-1.4') && tekst.endsWith('%%EOF\n'));
    const xref = +tekst.match(/startxref\n(\d+)/)[1];
    assert.equal(tekst.slice(xref, xref + 4), 'xref');
    [...tekst.slice(xref).matchAll(/(\d{10}) 00000 n/g)].forEach((m, i) => assert.equal(tekst.slice(+m[1], +m[1] + 7), `${i + 1} 0 obj`));
    const lang = +tekst.match(/\/Length (\d+) \/Filter/)[1], begin = tekst.indexOf('stream\n') + 7;
    const inhoud = inflateSync(pdf.subarray(begin, begin + lang)).toString('latin1');
    assert.ok(inhoud.includes('(Goederentrein-spotgroepen)') && inhoud.includes('(Vis\\351)') && !/NaN|undefined/.test(inhoud));
    assert.equal(inhoud.match(/\bq\n/g).length, inhoud.match(/\bQ\n/g).length);
});

test('genummerde vakjes schuiven uit elkaar en blijven in de buurt', () => {
    const uit = uitElkaar([[0, 0], [5, 2], [8, 9], [100, 100]], 20);
    for (let i = 0; i < 4; i++) for (let j = i + 1; j < 4; j++) assert.ok(Math.abs(uit[i][0] - uit[j][0]) >= 19.99 || Math.abs(uit[i][1] - uit[j][1]) >= 19.99);
    assert.deepEqual(uit[3], [100, 100]);
});
