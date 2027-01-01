// groepenkaart.test.mjs — de kaart van de spotgroepen: gegevens, zoomen, tikken en namen.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { laadTestData } from './helpers/data.mjs';
import { getState } from '../assets/js/state.js';
import {
    afstandTotLijn, begrens, bereid, ernaast, groepNaam, infoHtml, kaartNaam, lijnenSvg, naarWereld, omhullende, passend, puntenSvg, raak, vlucht,
    zichtbareEindpunten, zoomRond
} from '../assets/js/groepenkaart.js';

const ruw = JSON.parse(readFileSync(new URL('../spotgroepen.json', import.meta.url), 'utf8'));
let data;
before(() => { laadTestData(); data = bereid(ruw); });

const MAAT = { b: 340, h: 480 };
const KADER = omhullende([naarWereld(3.35, 53.5), naarWereld(7.35, 50.72)]);
const scherm = (beeld, [x, y]) => [x * beeld.k + beeld.x, y * beeld.k + beeld.y];
const punt = naam => data.eindpunten.find(p => p.naam === naam);
const rond = (p, k) => ({ k, x: MAAT.b / 2 - p.w[0] * k, y: MAAT.h / 2 - p.w[1] * k });

test('spotgroepen.json: zes groepen en de Rotterdamse havens, elk met een doorlopende route langs echt spoor', () => {
    assert.deepEqual(ruw.groepen.map(g => g.id), ['bentheim', 'betuwe', 'haven', 'brabant', 'ijssel', 'limburg', 'zeeland']);
    const ids = new Set(ruw.groepen.map(g => g.id));
    for (const l of ruw.lijnen) {
        assert.ok(l.groepen.every(g => ids.has(g)));
        for (const [lon, lat] of l.punten) assert.ok(lon > 3.3 && lon < 7.3 && lat > 50.6 && lat < 53.6, `${lon},${lat}`);
    }
    // Hoofdroutes sluiten op elkaar aan: geen los stuk verder dan ± 300 m van de rest van de groep
    for (const id of ids) {
        const stukken = data.lijnen.filter(l => l.groepen.includes(id) && l.soort === 'hoofd').map(l => l.punten);
        const klaar = [stukken.shift()];
        for (let i = 0; i < klaar.length; i++) {
            for (let j = stukken.length - 1; j >= 0; j--) {
                const uiteinden = [stukken[j][0], stukken[j].at(-1)], ander = [klaar[i][0], klaar[i].at(-1)];
                const raakt = uiteinden.some(a => klaar[i].some(b => Math.hypot(a[0] - b[0], a[1] - b[1]) < 1.1))
                    || ander.some(a => stukken[j].some(b => Math.hypot(a[0] - b[0], a[1] - b[1]) < 1.1));
                if (raakt) klaar.push(...stukken.splice(j, 1));
            }
        }
        assert.equal(stukken.length, 0, `${id}: ${stukken.length} los stuk`);
    }
});

test('spotgroepen.json past bij trajecten.json en de stationslijst', () => {
    const { trajectories, stations } = getState();
    const netwerk = new Set(Object.values(trajectories).flat()), bekend = new Set(stations.map(s => s.code));
    for (const [code] of ruw.plaatsen) assert.ok(netwerk.has(code), `${code} niet in trajecten.json`);
    for (const p of ruw.eindpunten) if (p.code) assert.ok(bekend.has(p.code), `${p.code} niet in stations.csv`);
    const op = id => new Set(ruw.plaatsen.filter(p => p[4].includes(id)).map(p => p[0]));
    for (const naam of ['Brabantroute (Kijfhoek - Kaldenkirchen)', 'IJssellijn-groep (Zwolle - Essen)', 'Zeeuwselijn (Lage Zwaluwe - Sloehaven)']) {
        const id = { B: 'brabant', I: 'ijssel', Z: 'zeeland' }[naam[0]];
        assert.deepEqual(trajectories[naam].filter(c => !op(id).has(c)), [], `${naam}: draai spotgroepen/maak_groepskaart.py`);
    }
});

test('eindpunten liggen bij de lijn van hun groep', () => {
    for (const p of data.eindpunten.filter(x => x.groepen.length)) {
        const d = Math.min(...data.lijnen.filter(l => p.groepen.some(g => l.groepen.includes(g)))
            .map(l => afstandTotLijn(p.w, l.punten)));
        assert.ok(d < 2, `${p.naam} ligt ${(d * 0.28).toFixed(1)} km van de route`);
    }
});

test('zoomen houdt het punt onder de vinger op zijn plek en blijft binnen de grenzen', () => {
    const heel = passend(KADER, MAAT, 8);
    const na = zoomRond(heel, 3, 100, 200, heel.k);
    const w = [(100 - heel.x) / heel.k, (200 - heel.y) / heel.k];
    assert.ok(Math.hypot(scherm(na, w)[0] - 100, scherm(na, w)[1] - 200) < 1e-6);
    assert.equal(zoomRond(heel, 0.1, 0, 0, heel.k).k, heel.k);
    const weg = begrens({ ...na, x: 1e6, y: -1e6 }, MAAT, KADER, heel.k);
    assert.ok(weg.x + KADER[0] * weg.k <= MAAT.b / 2 + 1e-6 && weg.y + KADER[3] * weg.k >= MAAT.h / 2 - 1e-6);
});

test('havens: uitgezoomd één punt, ingezoomd de losse terminals', () => {
    const ver = zichtbareEindpunten(data, 0.4), dichtbij = zichtbareEindpunten(data, 4);
    assert.ok(ver.some(p => p.tekst === 'Maasvlakte') && !ver.some(p => p.naam === 'ECT Delta'));
    assert.ok(['ECT Delta', 'Eemhaven', 'Houtrak', 'Maasvlakte emplacement'].every(n => dichtbij.some(p => p.tekst === n)));
});

test('een gekozen terminal blijft zichtbaar bij uitzoomen', () => {
    const ver = zichtbareEindpunten(data, 0.4, 'betuwe', punt('ECT Delta'));
    assert.ok(ver.some(p => p.naam === 'ECT Delta'));
    assert.match(puntenSvg(data, rond(punt('ECT Delta'), 0.5), MAAT, { groep: 'betuwe', punt: punt('ECT Delta') }), /gk-naam-gekozen[^>]*>ECT Delta</);
});

test('een groepsnaam ligt nooit over het gekozen punt', () => {
    const maat = { b: 330, h: 434 }, heel = passend(KADER, maat, 8);
    for (const beeld of [heel, rond(punt('Pon'), 2), zoomRond(heel, 3, 165, 217, heel.k)]) {
        for (const p of data.plaatsen.filter(x => x.rang === 1)) {
            const x = p.w[0] * beeld.k + beeld.x, y = p.w[1] * beeld.k + beeld.y;
            if (x < 0 || y < 0 || x > maat.b || y > maat.h) continue;
            const svg = puntenSvg(data, beeld, maat, { punt: { ...p, soort: 'plaats' } });
            for (const [, bx, by, bb] of svg.matchAll(/<rect x="([\d.-]+)" y="([\d.-]+)" width="([\d.]+)" height="22"/g)) {
                assert.ok(x < +bx - 3 || x > +bx + +bb + 3 || y < +by - 3 || y > +by + 25, p.naam);
            }
        }
    }
});

test('hoofdroutes keren nergens om en lopen niet dubbel', () => {
    for (const l of data.lijnen.filter(x => x.soort === 'hoofd')) {
        // Om de 200 meter een punt; twee stappen vooruit mag de lijn niet terugkomen
        const p = [l.punten[0]];
        for (let i = 1; i < l.punten.length; i++) {
            const [a, b] = [l.punten[i - 1], l.punten[i]], n = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.7));
            for (let t = 1; t <= n; t++) p.push([a[0] + (b[0] - a[0]) * t / n, a[1] + (b[1] - a[1]) * t / n]);
        }
        for (let i = 2; i < p.length - 2; i++) {
            const u = [p[i][0] - p[i - 2][0], p[i][1] - p[i - 2][1]], v = [p[i + 2][0] - p[i][0], p[i + 2][1] - p[i][1]];
            const cos = (u[0] * v[0] + u[1] * v[1]) / (Math.hypot(...u) * Math.hypot(...v) || 1);
            assert.ok(cos > -0.5, `${l.groepen} keert om bij ${p[i].map(x => x.toFixed(1))}`);
        }
    }
    // Zelfde spoor bij Breda en Deventer: één lijn voor beide groepen
    for (const paar of [['brabant', 'ijssel'], ['bentheim', 'ijssel'], ['ijssel', 'zeeland'], ['brabant', 'zeeland'], ['brabant', 'limburg']]) {
        assert.ok(data.lijnen.some(l => paar.every(g => l.groepen.includes(g))), paar.join('+'));
    }
});

const losse = (...lijnen) => bereid({ groepen: ruw.groepen, eindpunten: [], plaatsen: [], lijnen: lijnen.map(([groepen, ...punten]) => ({ groepen, soort: 'hoofd', punten })) });

test('gedeeld traject: kleuren naast elkaar, of één kleur als een groep gekozen is', () => {
    const los = losse([['bentheim', 'ijssel'], [5, 52], [6, 52]]), svg = lijnenSvg(los);
    assert.equal(svg.match(/gk-naast/g).length, 2);
    assert.ok(!svg.includes('dasharray'));
    assert.ok(!/bentheim|gk-naast/.test(lijnenSvg(los, 'ijssel')));
    assert.match(lijnenSvg(los, 'betuwe'), /gk-dof/);
});

test('naast elkaar: vaste afstand in pixels bij elke zoom, en aan de uiteinden terug naar het midden', () => {
    const recht = [[0, 0], [50, 0], [100, 0]];
    for (const k of [0.5, 4, 20]) {
        const p = ernaast(recht, [0, 3, 0], k);
        assert.ok(p.every(q => q.every(Number.isFinite)));
        assert.deepEqual([p[0][1], p.at(-1)[1]].map(Math.abs), [0, 0]);
        assert.ok(Math.abs(Math.max(...p.map(q => q[1])) * k - 3) < 1e-9);
    }
    // In een haakse bocht wordt de hoek niet eindeloos uitgerekt
    for (const [x, y] of ernaast([[0, 0], [50, 0], [50, 50]], [3, 3, 3], 1)) assert.ok(x >= -5 && x <= 55 && y >= -5 && y <= 55);
    assert.equal(ernaast([[1, 1], [1, 1]], [0, 2, 0], 1).length, 2);
    // Sluiten twee gedeelde stukken op elkaar aan, dan lopen de kleuren door; ook als de tweede andersom getekend is
    const los = losse([['bentheim', 'ijssel'], [5, 52], [6, 52]], [['ijssel', 'bentheim'], [7, 52], [6, 52]]);
    const [a, b] = los.lijnen.map(l => l.sporen);
    assert.ok(a[0][2] < 0 && a[1][2] > 0 && a[0][2] === -b[1][2] && a[1][2] === -b[0][2]);
    assert.ok(a[0][0] === 0 && b[0][0] === 0);
});

test('Rotterdamse havens: eigen kleur vanaf Barendrecht, bereikbaar vanaf twee routes', () => {
    const haven = data.lijnen.filter(l => l.groepen.includes('haven'));
    assert.ok(haven.length > 20 && haven.every(l => l.groepen.length === 1 && l.bij.includes('bentheim') && l.bij.includes('betuwe')));
    // De boog van Rotterdam sluit aan op het havenspoor, zonder omweg over Kijfhoek
    const begin = haven.find(l => l.soort === 'hoofd').punten[0];
    for (const id of ['bentheim', 'betuwe']) assert.ok(data.lijnen.some(l => l.groepen.includes(id) && [l.punten[0], l.punten.at(-1)].some(p => Math.hypot(p[0] - begin[0], p[1] - begin[1]) < 0.3)), id);
    assert.ok(!data.lijnen.some(l => l.groepen.includes('betuwe') && l.punten.some(p => p[0] < begin[0] - 1)));
    // Kies je een van de twee routes, dan doen de havens mee in hun eigen kleur
    for (const id of ['bentheim', 'betuwe']) assert.match(lijnenSvg(data, id), /class="gk-lijn gk-hoofd" style="stroke: var\(--groep-haven\)"/);
    assert.ok(!/class="gk-lijn gk-hoofd" style="stroke: var\(--groep-haven\)"/.test(lijnenSvg(data, 'brabant')));
    assert.match(infoHtml(data, { groep: 'haven' }), /Bentheimroute en de Betuweroute[\s\S]*Europoort/);
    assert.match(infoHtml(data, { groep: 'bentheim' }), /Hoogovens[\s\S]*ECT Delta/);
});

test('namen botsen niet en vallen niet buiten beeld', () => {
    for (const [p, k] of [[punt('Theemsweg'), 4], [punt('ECT Delta'), 12], [punt('Westhaven'), 9]]) {
        const svg = puntenSvg(data, rond(p, k), MAAT);
        const vakken = [...svg.matchAll(/<text class="gk-naam[^"]*" x="([\d.-]+)" y="([\d.-]+)" text-anchor="(\w+)">([^<]*)</g)].map(([, x, y, anker, t]) => {
            const b = t.replace(/&#?\w+;/g, "'").length * 7, l = anker === 'start' ? +x : anker === 'end' ? x - b : x - b / 2;
            return [l, y - 13, l + b, +y + 4, t];
        });
        assert.ok(vakken.length > 3);
        vakken.forEach((a, i) => {
            assert.ok(a[0] >= 0 && a[2] <= MAAT.b + 1, a[4]);
            for (const c of vakken.slice(i + 1)) assert.ok(a[2] <= c[0] + 1 || a[0] >= c[2] - 1 || a[3] <= c[1] + 1 || a[1] >= c[3] - 1, `${a[4]} over ${c[4]}`);
        });
    }
});

test('tikken: eindpunt, station, route, en niets op zee', () => {
    const ect = punt('ECT Delta'), dichtbij = rond(ect, 12);
    assert.equal(raak(data, dichtbij, [MAAT.b / 2 + 5, MAAT.h / 2]).punt.naam, 'ECT Delta');
    const heel = passend(KADER, MAAT, 8);
    assert.equal(raak(data, heel, scherm(heel, naarWereld(7.158, 52.31))).punt.code, 'BH');
    assert.equal(raak(data, heel, [20, 60]), null);
    // Op een gedeeld traject wisselt een volgende tik van groep
    const l = data.lijnen.filter(x => x.groepen.length > 1 && x.punten.length > 6).sort((a, b) => b.punten.length - a.punten.length)[0];
    const beeld = rond({ w: l.punten[3] }, 20), midden = [MAAT.b / 2, MAAT.h / 2];
    const zonderPunten = { ...data, plaatsen: [], eindpunten: [] };
    const eerste = raak(zonderPunten, beeld, midden).groep;
    assert.notEqual(raak(zonderPunten, beeld, midden, { groep: eerste }).groep, eerste);
});

test('uitleg: groep met eindpunten per gebied, punt met doelstationknop alleen in het netwerk', () => {
    const groep = infoHtml(data, { groep: 'betuwe' });
    for (const t of ['Betuweroute Spots', 'Europoort', 'Botlek', 'ECT Delta', 'CUP Valburg']) assert.ok(groep.includes(t), t);
    const bn = data.plaatsen.find(p => p.code === 'BRN');
    assert.match(infoHtml(data, { punt: bn }, () => true), /Baarn[\s\S]*Bentheimroute[\s\S]*data-gk-doel="BRN"/);
    assert.ok(!infoHtml(data, { punt: bn }, () => false).includes('data-gk-doel'));
    assert.match(infoHtml(data, { punt: punt('Veendam') }), /Geen eigen spotgroep/);
});

test('leesbare namen op de kaart', () => {
    assert.deepEqual(['ASD', 'HT', 'AHBF', 'BRMET', 'HGLO'].map(kaartNaam), ['Amsterdam', 'Den Bosch', 'Aachen', 'Meteren', 'Hengelo Oost']);
    assert.deepEqual(ruw.groepen.map(groepNaam), ['Bentheimroute', 'Betuweroute', 'Rotterdamse havens', 'Brabantroute', 'IJssellijn', 'Limburgroute', 'Zeeuwselijn']);
});

test('vlucht: begint en eindigt precies goed, schokt niet en zoomt onderweg iets uit', () => {
    const maat = { b: 1000, h: 700 };
    const midden = ({ k, x, y }) => [(maat.b / 2 - x) / k, (maat.h / 2 - y) / k];
    const beeld = ([x, y], k) => ({ k, x: maat.b / 2 - x * k, y: maat.h / 2 - y * k });
    const rotterdam = beeld([200, 600], 8), amsterdam = beeld([420, 420], 9), heel = beeld([500, 500], 0.7);
    for (const [van, naar] of [[heel, rotterdam], [rotterdam, amsterdam], [amsterdam, heel], [heel, beeld([500, 500], 3)], [heel, heel]]) {
        const { duur, op } = vlucht(van, naar, maat);
        assert.ok(duur >= 250 && duur <= 1400);
        assert.deepEqual(op(1), naar);
        const start = op(0);
        assert.ok(Math.abs(start.k - van.k) < 1e-6 && Math.hypot(midden(start)[0] - midden(van)[0], midden(start)[1] - midden(van)[1]) < 1e-6);
        const bijna = op(0.9999);
        assert.ok(Math.abs(bijna.k / naar.k - 1) < 1e-3 && Math.hypot(midden(bijna)[0] - midden(naar)[0], midden(bijna)[1] - midden(naar)[1]) < 0.1);
        for (let t = 0; t <= 1; t += 0.05) assert.ok(Object.values(op(t)).every(Number.isFinite));
    }
    assert.ok(vlucht(rotterdam, amsterdam, maat).op(0.5).k < 8);
});

test('tikken op gedeeld spoor kiest de kleur onder je vinger', () => {
    const k = 15;
    let goed = 0, alles = 0;
    for (const l of data.lijnen.filter(x => x.sporen)) l.sporen.forEach((spoor, i) => {
        const lijn = ernaast(l.punten, spoor, k);
        for (let j = 1; j < lijn.length - 1; j++) {
            const p = raak(data, { k, x: 0, y: 0 }, lijn[j].map(v => v * k));
            if (!p?.groep) continue; // een station of eindpunt gaat voor
            alles++;
            if (p.groep === l.groepen[i]) goed++;
        }
    });
    assert.ok(alles > 50 && goed / alles > 0.9, `${goed} van ${alles}`);
});
