import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { laadTestData } from './helpers/data.mjs';
import { parseMessage } from '../assets/js/parser.js';
import { analyzeTrajectory } from '../assets/js/routing.js';
import { getState, updateState } from '../assets/js/state.js';
import { maakProjectie, treinPositie, kaartNaam, kaartSvg, routeLijn } from '../assets/js/kaart.js';
import { vatStationInfoSamen } from '../assets/js/stationinfo.js';

before(() => laadTestData());

test('projectie: alle routepunten vallen binnen de tekenruimte', () => {
    const punten = [
        { lon: 5.37, lat: 52.15 }, { lon: 6.16, lat: 52.26 }, { lon: 7.16, lat: 52.31 }
    ];
    const prj = maakProjectie(punten);
    for (const p of punten) {
        const x = prj.x(p.lon), y = prj.y(p.lat);
        assert.ok(x >= 0 && x <= 100, `x binnen bereik (${x})`);
        assert.ok(y >= 0 && y <= 78, `y binnen bereik (${y})`);
    }
});

test('treinpositie: halverwege twee stations ligt de stip halverwege', () => {
    const t0 = new Date(); t0.setHours(12, 0, 0, 0);
    const t1 = new Date(); t1.setHours(12, 20, 0, 0);
    const nu = new Date(); nu.setHours(12, 10, 0, 0);
    const punten = [
        { lon: 5.0, lat: 52.0, finalTime: t0 },
        { lon: 6.0, lat: 52.4, finalTime: t1 }
    ];
    const pos = treinPositie(punten, nu);
    assert.ok(pos, 'positie gevonden');
    assert.ok(Math.abs(pos.lon - 5.5) < 0.01);
    assert.ok(Math.abs(pos.lat - 52.2) < 0.01);
    assert.equal(treinPositie(punten, new Date(t1.getTime() + 3600000)), null, 'na aankomst geen stip');
});

test('kaartSvg: analyse Bh ri Asd levert een kaart met route en markers', () => {
    const analysis = analyzeTrajectory(parseMessage('13:07 Bh ri Asd RFO 193 150 met keteltrein'), null);
    const svg = kaartSvg(analysis.journey, { targetCode: 'BRN' });
    assert.match(svg, /^<svg/);
    assert.match(svg, /kaart-route/);
    assert.match(svg, /kaart-spot/);
    assert.match(svg, /kaart-doel/, 'doelstation Baarn gemarkeerd');
    assert.match(svg, />Baarn</, 'doelstation heeft altijd een naamlabel');
    assert.match(svg, /kaart-net/, 'achtergrondnet aanwezig (traject-fallback)');
});

test('kaartSvg: geen kaart zonder bruikbare journey', () => {
    assert.equal(kaartSvg(null), '');
    assert.equal(kaartSvg([]), '');
});

// Vastgelegd (ingekort) antwoord van places.ns-mlab.nl voor de samenvatting
const OVFIETS_SAMPLE = [{
    type: 'stationfacility', name: 'OV-fiets',
    locations: [
        { name: 'AMF - OV-fiets - Amersfoort Centraal', open: 'Yes', extra: { rentalBikes: '292' } },
        { name: 'AMF - OV-fiets - Amersfoort Mondriaanplein', open: 'Yes', extra: { rentalBikes: '83' } }
    ]
}];
const FACILITY_SAMPLE = [
    { name: 'Starbucks', stationFacilityType: 'FOOD_AND_DRINK' },
    { name: 'Kiosk', stationFacilityType: 'FOOD_AND_DRINK' },
    { name: 'Bruna', stationFacilityType: 'SHOP' },
    { name: 'SANIFAIR Toilet', stationFacilityType: 'SERVICE' },
    { name: 'Bagagekluizen', stationFacilityType: 'SERVICE' },
    { name: 'Lift', stationFacilityType: 'ASSISTANCE', identifiers: ['lift'] },
    { name: 'Wachtruimte', stationFacilityType: 'SERVICE' }
];

test('stationinfo: samenvatting telt fietsen en herkent voorzieningen', () => {
    const info = vatStationInfoSamen(OVFIETS_SAMPLE, FACILITY_SAMPLE);
    assert.deepEqual(info.ovfiets, { aantal: 375, locaties: 2, open: true });
    assert.deepEqual(info.eten, ['Starbucks', 'Kiosk']);
    assert.equal(info.winkels, 1);
    assert.equal(info.toilet, true);
    assert.equal(info.kluizen, true);
    assert.equal(info.lift, true);
    assert.equal(info.wachtruimte, true);
});

test('stationinfo: lege payloads geven een lege samenvatting', () => {
    const info = vatStationInfoSamen([], []);
    assert.equal(info.ovfiets, null);
    assert.deepEqual(info.eten, []);
});

test('Ama ligt tussen Hoevelaken en de Koppelpoort, niet aan de westkant van Amersfoort', () => {
    const c = JSON.parse(readFileSync(new URL('../afstanden_check/out_osm/osm_stations_coords.json', import.meta.url)));
    assert.ok(c.AMA.lon > c.KOPPELPOORT.lon && c.AMA.lon < c.HVL.lon);
});

test('kaart: plaatsnamen blijven in beeld en overlappen niet, elke soort punt heeft een eigen vorm', () => {
    for (const [bericht, doel] of [['13:07 Bh ri Asd RFO', 'AMF'], ['13:08 Vl ri Kfh', 'EHV'], ['13:07 Odz ri Hgl', null]]) {
        const journey = analyzeTrajectory(parseMessage(bericht), null).journey;
        const svg = kaartSvg(journey, { targetCode: doel, nu: new Date(+journey[0].finalTime + 60000) });
        const vakken = [...svg.matchAll(/<text class="kaart-label" x="([-\d.]+)" y="([-\d.]+)"(?: text-anchor="(\w+)")?>([^<]+)/g)]
            .map(([, x, y, eind, naam]) => {
                const b = naam.length * 3.4 * 0.58, l = eind === 'end' ? x - b : eind === 'middle' ? x - b / 2 : +x;
                return { naam, l, r: l + b, t: y - 2.7, o: +y + 0.6 };
            });
        assert.ok(vakken.length >= 2, bericht);
        vakken.forEach((a, i) => {
            assert.ok(a.l >= -0.1 && a.r <= 100.1, `${a.naam} valt buiten beeld`);
            for (const b of vakken.slice(i + 1)) {
                assert.ok(a.r <= b.l || a.l >= b.r || a.o <= b.t || a.t >= b.o, `${a.naam} over ${b.naam}`);
            }
        });
        assert.match(svg, /<circle class="kaart-spot"/);
        assert.match(svg, /<rect class="kaart-eind"/);
        assert.match(svg, /<path class="kaart-trein"/);
        if (doel) assert.match(svg, /<circle class="kaart-doel"/);
    }
});

test('kaart: elke plaatsnaam staat het dichtst bij zijn eigen stip', () => {
    const { stationCoords } = getState();
    for (const [bericht, doel] of [['13:07 bh ri asd met volle katy shuttle', 'BRN'], ['13:07 Bh ri Asd RFO', 'AMF'], ['13:08 Vl ri Kfh', 'EHV'], ['13:07 bh ri dvge pcc shuttle', 'HGL']]) {
        const { journey } = analyzeTrajectory(parseMessage(bericht), null);
        const route = journey.filter(s => stationCoords[s.code]?.lon !== undefined)
            .map(s => ({ naam: kaartNaam(s.code), lon: Number(stationCoords[s.code].lon), lat: Number(stationCoords[s.code].lat) }));
        const prj = maakProjectie(route);
        const svg = kaartSvg(journey, { targetCode: doel, nu: new Date(0) });
        const stippen = [...svg.matchAll(/<circle class="kaart-\w+" cx="([\d.]+)" cy="([\d.]+)"/g)].map(m => [+m[1], +m[2]]);
        const eind = svg.match(/<rect class="kaart-eind" x="([\d.]+)" y="([\d.]+)"/);
        if (eind) stippen.push([+eind[1] + 1.5, +eind[2] + 1.5]);
        const labels = [...svg.matchAll(/<text class="kaart-label" x="([\d.]+)" y="([\d.]+)"(?: text-anchor="(\w+)")?>([^<]+)/g)];
        assert.ok(labels.length >= 6 && labels.length === stippen.length, bericht);
        for (const [, x, y, anker, naam] of labels) {
            const b = naam.length * 3.4 * 0.56, l = anker === 'end' ? x - b : anker === 'middle' ? x - b / 2 : +x;
            const afstand = ([px, py]) => Math.hypot(Math.max(l - px, 0, px - l - b), Math.max(y - 2.72 - py, 0, py - y - 0.68));
            const [dichtst, tweede] = [...stippen].sort((p, q) => afstand(p) - afstand(q));
            assert.equal(labels.filter(l => l[4] === naam).length, 1, `${naam} staat er twee keer`);
            assert.ok(route.some(s => s.naam === naam
                && Math.hypot(prj.x(s.lon) - dichtst[0], prj.y(s.lat) - dichtst[1]) < 0.1), `${naam} staat bij een andere stip (${bericht})`);
            assert.ok(afstand(tweede) > afstand(dichtst), naam);
        }
    }
});

test('spoorlijnen.json past bij trajecten.json: elk paar buurstations staat erin', () => {
    const lees = naam => JSON.parse(readFileSync(new URL(`../${naam}`, import.meta.url)));
    const { lijnen, recht } = lees('spoorlijnen.json');
    const mist = new Set();
    for (const t of Object.values(lees('trajecten.json'))) {
        t.slice(1).forEach((b, i) => {
            const [x, y] = [t[i], b].sort();
            if (!lijnen[`${x}|${y}`] && !recht.includes(`${x}-${y}`)) mist.add(`${x}-${y}`);
        });
    }
    assert.deepEqual([...mist], [], 'draai python3 spotgroepen/maak_spoorlijnen.py');
});

test('kaart: de route volgt het spoor, in beide richtingen, en slaat een zijtak over', () => {
    const punt = (code, lon, lat) => ({ code, lon, lat });
    const oud = getState().spoorlijnen;
    updateState('spoorlijnen', { lijnen: {
        'A|B': [[5, 52], [5.1, 52.1], [5.2, 52]], 'B|C': [[5.2, 52], [5.3, 52]], 'A|C': [[5, 52], [5.1, 52.1], [5.3, 52]]
    } });
    try {
        const [a, b, c, x] = [punt('A', 5.01, 52), punt('B', 5.2, 52), punt('C', 5.3, 52), punt('X', 5.5, 52)];
        assert.deepEqual(routeLijn([a, b]).stukken[0].punten, [[5, 52], [5.1, 52.1], [5.2, 52]]);
        assert.deepEqual(routeLijn([b, a]).stukken[0].punten, [[5.2, 52], [5.1, 52.1], [5, 52]]);
        assert.equal(routeLijn([a, b]).route[0].lon, 5, 'het station schuift naar het spoor');
        assert.deepEqual(routeLijn([a, b, c]).stukken.map(s => [s.van, s.tot]), [[0, 2]]);
        assert.deepEqual(routeLijn([a, b, c], new Set(['B'])).stukken.map(s => [s.van, s.tot]), [[0, 1], [1, 2]], 'kopmaken blijft zichtbaar');
        assert.deepEqual(routeLijn([c, x]).stukken[0].punten, [[5.3, 52], [5.5, 52]], 'zonder spoor een rechte lijn');

        // Halverwege de tijd is hij halverwege het spoor; staat hij stil, dan op het station
        const r = routeLijn([{ ...a, finalTime: new Date(0) }, { ...b, finalTime: new Date(20 * 60000), waitTime: 10 }]);
        assert.ok(treinPositie(r.route, new Date(5 * 60000), r.stukken).lat > 52.09);
        assert.equal(treinPositie(r.route, new Date(15 * 60000), r.stukken).lon, 5.2);
    } finally { updateState('spoorlijnen', oud); }
});
