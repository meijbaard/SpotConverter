// Doorkomst in het waarschijnlijkste gat tussen de reizigerstreinen (gat.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { laadTestData } from './helpers/data.mjs';
import { updateState } from '../assets/js/state.js';
import { analyzeTrajectory, padMinuten } from '../assets/js/routing.js';
import { parseMessage } from '../assets/js/parser.js';
import { leesPatroon } from '../assets/js/reizigers.js';
import { maakLive } from '../assets/js/live.js';
import { besteVerschuiving, gatOp, naarGat, werkPadenBij } from '../assets/js/gat.js';
import { buildGroupMessage, vindDoel } from '../assets/js/message.js';
import { buildDienstregeling, dienstregelingTekst } from '../assets/js/dienstregeling.js';
import { doelKaartHtml, gatTekst, keuzeTijden } from '../assets/js/weergave.js';
import { inGat, onthoudGat, radarHtml } from '../assets/js/radar.js';

laadTestData();
const lees = naam => JSON.parse(readFileSync(new URL(`../${naam}`, import.meta.url), 'utf8'));
updateState('baanvakken', lees('baanvakken.json'));
const echt = lees('gaten.json');
// Vast model: binnen 3 minuten van een reizigerstrein rijdt niets, verder is elk gat even goed
const randen = [0, 3];
const gaten = {
    vanaf: -10, randen,
    gewichten: Object.fromEntries(['grens', 'twente', 'veluwe'].flatMap(d => ['oost', 'west'].map(r => [`${d}-${r}`, { na: [0, 1], tot: [0, 1] }]))),
    fouten: [{ tot: 9999, kans: Array.from({ length: 21 }, (_, i) => Math.exp(-(((i - 10) / 3) ** 2) / 2)) }]
};
const op = (uur, min, dag = 4) => new Date(2027, 0, dag, uur, min);
const klok = d => d.toTimeString().slice(0, 5);
/** Intercity's van Hengelo via Deventer naar Amersfoort; `tijden` is hun vertrek uit Deventer. */
const patroon = (...tijden) => leesPatroon({
    dagen: ['2027-01-04', '2027-01-05'], stations: ['HGL', 'AML', 'DV', 'APD', 'AMF'], plaatsen: {}, namen: [['Intercity', 'NS']], routes: [[0, 1, 2, 3, 4]],
    treinen: [[0, 0, [11, 1, 24, 2, 11, 1, 24, 0], tijden.flatMap(([u, m]) => [u * 60 + m - 38, 3]), tijden.map((_, i) => 1700 + i)]]
});
const zet = (reizigers, model = gaten) => { updateState('reizigers', reizigers); updateState('gaten', model); };
const spot = (bericht, uur = 13, dag = 4) => analyzeTrajectory(parseMessage(bericht), { nu: op(uur, 50, dag) });
const bij = (a, code) => a.journey.findIndex(s => s.code === code);
const BERICHT = '13:07 Hgl ri Amf RFO 193 150';
const berekendDv = () => { const a = spot(BERICHT); return a.journey[bij(a, 'DV')].finalTime; };
const rond = (d, m) => { const t = new Date(+d + m * 60000); return [t.getHours(), t.getMinutes()]; };

test('het gat: minuten na de vorige en tot de volgende trein', () => {
    assert.deepEqual(gatOp([[-10, -8], [5, 7]], 0), [8, 5]);
    assert.deepEqual(gatOp([[-1, 1]], 0), [0, 0]); // er staat er een
    assert.deepEqual(gatOp([], 0), [99, 99]);
});

test('verschuiven: weg van een trein, hooguit 8 minuten, en anders laten staan', () => {
    const schuif = (passages, voorspeld = 45) => besteVerschuiving(gaten, 'veluwe-west', voorspeld, passages);
    assert.ok(Math.abs(schuif([[0, 1]])) >= 3);
    assert.equal(schuif([[-15, -15], [15, 15]]), 0);       // ruim in een gat
    assert.equal(schuif([]), 0);                           // geen trein in de buurt
    assert.equal(schuif([[-60, -50], [50, 60]]), 0);
    assert.equal(schuif([[0, 1]], 10), 0);                 // kort na de spot
    assert.equal(schuif([[-20, 20]]), 0);                  // nergens plek
    assert.ok(schuif([[-2, 5]], 11) >= -3);                // niet sneller dan haalbaar
    assert.equal(besteVerschuiving(gaten, 'onbekend', 45, [[0, 1]]), 0);
    for (const groep in echt.gewichten) for (let t = -12; t <= 12; t++) {
        const x = besteVerschuiving(echt, groep, 45, [[t, t + 1], [t + 30, t + 31]]);
        assert.ok(Math.abs(x) <= 8 && Math.abs(x) !== 1);
        if (x) assert.ok(Math.min(...gatOp([[t, t + 1], [t + 30, t + 31]], x)) >= 2);
    }
});

test('de hele reis schuift mee en blijft op volgorde', () => {
    const d = berekendDv();
    zet(patroon(rond(d, 1), rond(d, 31)));
    const a = spot(BERICHT), i = bij(a, 'DV');
    const g = naarGat(a, i);
    assert.ok(g.gat && Math.abs(g.gat.minuten) >= 2);
    assert.equal(+g.journey[i].finalTime - a.journey[i].finalTime, g.gat.minuten * 60000);
    assert.equal(g.journey.at(-1).finalTime - a.journey.at(-1).finalTime, g.gat.minuten * 60000);
    assert.equal(g.journey[0].time, '13:07');
    assert.equal(+g.gat.berekend, +d);
    assert.equal(a.journey[i].time, klok(d)); // het origineel blijft zoals het was
    for (let n = 1; n < g.journey.length; n++) {
        assert.ok(g.journey[n].finalTime - g.journey[n].waitTime * 60000 >= g.journey[n - 1].finalTime, g.journey[n].code);
        assert.equal(g.journey[n].time, klok(g.journey[n].finalTime));
    }
    // Ook bij wachten onderweg en in de andere richting, met de echte gewichten
    zet(patroon(...Array.from({ length: 40 }, (_, k) => [10 + Math.floor(k / 4), 7 + 15 * (k % 4)])), echt);
    for (let m = 0; m < 60; m += 5) for (const [b, doel] of [[`13:${String(m).padStart(2, '0')} Hgl ri Amf`, 'AMF'], [`13:${String(m).padStart(2, '0')} Sto ri Bh`, 'HGL']]) {
        const r = naarGat(spot(b), bij(spot(b), doel));
        r.journey.forEach((s, n) => assert.ok(!n || s.finalTime - s.waitTime * 60000 >= +r.journey[n - 1].finalTime, `${b} ${s.code}`));
    }
});

test('overal dezelfde tijd: doelkaart, groepsbericht, dienstregeling en radar', () => {
    const d = berekendDv();
    zet(patroon(rond(d, 1), rond(d, 31)));
    const a = spot(BERICHT), g = werkPadenBij(naarGat(a, bij(a, 'DV')));
    const { station } = vindDoel(g, 'DV');
    assert.notEqual(station.time, klok(d));
    const kaart = doelKaartHtml(g, 'DV', { nu: op(13, 10) });
    assert.ok(kaart.includes(`<strong>${station.time}</strong>`) && kaart.includes(`berekend: ${klok(d)}`));
    assert.match(buildGroupMessage(g, { targetCode: 'DV' }), new RegExp(`Verwacht Dv ±${station.time}`));
    assert.ok(dienstregelingTekst(buildDienstregeling(g, op(13, 10), { targetCode: 'DV' })).includes(station.time));
    assert.ok(radarHtml(BERICHT, 'DV', op(13, 10)).includes(`<strong>${station.time}</strong>`));
});

test('waar niets te schuiven valt blijft alles zoals het was', () => {
    const vol = Array.from({ length: 96 }, (_, k) => [Math.floor(k / 4), (k % 4) * 15]);
    zet(patroon(...vol));
    const gelijk = (bericht, doel, opties, anders = {}) => {
        const a = { ...spot(bericht), ...anders };
        assert.equal(naarGat(a, bij(a, doel), opties), a, `${bericht} ${doel}`);
    };
    gelijk('13:07 Bh ri Amf', 'DV');                 // vanaf de grens
    gelijk('13:07 Hgl ri Bh', 'BH');                 // voorbij Oldenzaal
    gelijk('13:07 Hgl ri Asd', 'BRN');               // op de Gooilijn
    gelijk('13:08 Vl ri Ehv', 'EHV');                // aangeleverd pad
    gelijk('13:07 Brn ri Bh', 'DV');                 // gespot buiten de lijn
    gelijk(BERICHT, 'DV', { gezien: false });        // aangekondigd
    gelijk(BERICHT, 'DV', {}, { naVertrek: true });  // staat stil
    gelijk(BERICHT, 'DV', {}, { parsedMessage: { stock: 'Plan V' } });
    const ver = spot(BERICHT, 13, 20);               // dag niet in de dienstregeling
    assert.equal(naarGat(ver, bij(ver, 'DV')), ver);
    for (const [p, m] of [[null, gaten], [patroon(...vol), null]]) { zet(p, m); gelijk(BERICHT, 'DV'); }
});

test('een vertraagde trein telt met zijn echte tijd, een uitgevallen trein niet', () => {
    const d = berekendDv();
    const gepland = new Date(+d + 1 * 60000);
    zet(patroon(rond(d, 1)));
    const a = spot(BERICHT), i = bij(a, 'DV');
    const live = (later, vervalt = false) => maakLive([{ soort: 'vertrek', code: 'DV', nummer: 1700, gepland: +gepland, echt: +gepland + later * 60000, vervalt }], op(13, 20));
    const zonder = naarGat(a, i).gat;
    assert.ok(zonder);
    const laat = naarGat(a, i, { live: live(20) }), uit = naarGat(a, i, { live: live(0, true) });
    assert.ok(!laat.gat && !uit.gat, 'de trein staat niet meer in de weg');
    assert.equal(naarGat(a, i, { live: live(0) }).gat.minuten, zonder.minuten);
    // Wat in beeld staat verspringt niet voor één minuut
    const naast = zonder.minuten + 1;
    assert.equal(naarGat(a, i, { vast: naast }).gat.minuten, naast);
    assert.equal(naarGat(a, i, { vast: -zonder.minuten }).gat.minuten, zonder.minuten);
});

test('over middernacht', () => {
    const a0 = spot('23:30 Hgl ri Amf', 23), i = bij(a0, 'DV'), d = a0.journey[i].finalTime;
    assert.equal(d.getDate(), 5);
    zet(patroon([24 + d.getHours(), d.getMinutes() + 1]));
    const g = naarGat(a0, i);
    assert.ok(g.gat && g.journey.every((s, n) => !n || s.finalTime >= g.journey[n - 1].finalTime));
});

test('geen vinkje op een padminuut waar een reizigerstrein rijdt', () => {
    const pad = (minuut, trein) => {
        zet(patroon(trein));
        const a = spot(`13:${minuut} Hgl ri Amf`), i = bij(a, 'DV');
        const journey = a.journey.map((s, n) => (n === i ? { ...s, finalTime: op(14, 8), viaPad: true } : s));
        return werkPadenBij({ ...a, journey }).journey[i].viaPad;
    };
    assert.equal(pad('20', [14, 20]), true);   // paden .07, .10 en .37
    assert.equal(pad('20', [14, 9]), false);   // vertrek .09, aankomst .07: beide paden bezet
    assert.equal(pad('20', [15, 40]), true);
});

test('de uitleg noemt alleen treinen die er zijn', () => {
    const basis = { berekend: op(13, 44), voor: op(13, 40), na: op(14, 2) };
    assert.match(gatTekst(basis), /tussen de reizigerstreinen van 13:40 en 14:02\. .*13:44/);
    assert.match(gatTekst({ ...basis, na: null }), /na de reizigerstrein van 13:40/);
    assert.match(gatTekst({ ...basis, voor: null }), /vóór de reizigerstrein van 14:02/);
});

test('gaten.json bevat alleen aantallen en past bij de code', () => {
    assert.equal(Object.keys(echt.gewichten).length, 6);
    for (const g of Object.values(echt.gewichten)) for (const k of ['na', 'tot']) assert.ok(g[k].length === echt.randen.length && g[k].every(v => v > 0));
    for (const f of echt.fouten) assert.ok(f.kans.length === 111 && f.kans.every(v => v > 0 && v < 1));
});

test('wachten op een vast pad na het doelstation vangt het verschil op', () => {
    zet(patroon(...Array.from({ length: 40 }, (_, k) => [10 + Math.floor(k / 4), 7 + 15 * (k % 4)])));
    let gezien = 0;
    for (let m = 0; m < 60; m++) {
        const a = spot(`13:${String(m).padStart(2, '0')} Odz ri Asd RFO 193 150`), i = bij(a, 'DV'), amf = bij(a, 'AMF');
        const g = naarGat(a, i);
        if (!g.gat || !(a.journey[amf].waitTime >= Math.abs(g.gat.minuten))) continue;
        gezien++;
        assert.equal(+g.journey[amf].finalTime, +a.journey[amf].finalTime);
        assert.equal(g.journey[amf].waitTime, a.journey[amf].waitTime - g.gat.minuten);
        assert.equal(+g.journey.at(-1).finalTime, +a.journey.at(-1).finalTime);
    }
    assert.ok(gezien);
});

test('de radar schuift onder dezelfde voorwaarden als de analyse', () => {
    const d = berekendDv();
    zet(patroon(rond(d, 1), rond(d, 31)));
    const analyse = nu => inGat(spot(BERICHT), 'DV', { nu });
    const radar = (tekst, nu) => radarHtml(tekst, 'DV', nu);
    for (const nu of [op(13, 10), op(12, 50)]) {
        const a = analyse(nu);
        assert.equal(!!a.gat, nu.getHours() === 13); // een tijd in de toekomst is een aankondiging
        assert.ok(radar(BERICHT, nu).includes(`<strong>${vindDoel(a, 'DV').station.time}</strong>`));
    }
    // Het materieel uit een eerdere melding telt ook
    const plan = '12:50 Odz ri Amf 186 237 plan v\n13:07 Hgl ri Amf 186 237';
    const los = spot('13:07 Hgl ri Amf 186 237');
    assert.ok(naarGat(los, bij(los, 'DV')).gat);
    assert.ok(radar(plan, op(13, 10)).includes(`<strong>${vindDoel(los, 'DV').station.time}</strong>`));
});

test('een trein op enkelspoor haalt het vinkje van het dubbelspoor ernaast niet weg', () => {
    const p = leesPatroon({ dagen: ['2027-01-04'], stations: ['ZP', 'DV', 'DVGE'], plaatsen: {}, namen: [['Intercity', 'NS']], routes: [[0, -3, 1]], treinen: [[0, 0, [12, 1], [14 * 60, 1]]] });
    zet(p);
    const a = spot('13:52 Zp ri Bh'), i = bij(a, 'DVGE');
    const pad = padMinuten(a.journey.map(s => s.code), i)[0];
    assert.ok(pad !== undefined);
    const tijd = op(14, pad);
    const journey = a.journey.map((s, n) => (n === i ? { ...s, finalTime: tijd, viaPad: true } : s));
    assert.equal(werkPadenBij({ ...a, journey }).journey[i].viaPad, true);
});

test('een minuut later gespot is nooit zes minuten eerder aan het eind', () => {
    zet(patroon(...Array.from({ length: 40 }, (_, k) => [10 + Math.floor(k / 4), 7 + 15 * (k % 4)])), echt);
    let gewacht = 0;
    for (let m = 0; m < 60; m++) for (const van of ['Aml', 'Hgl', 'Odz']) {
        const a = spot(`13:${String(m).padStart(2, '0')} ${van} ri Asd RFO 193 150`), g = naarGat(a, bij(a, 'DV')), n = bij(a, 'AMF');
        if (!g.gat || g.gat.minuten > 0) continue;
        const paden = padMinuten(a.journey.map(s => s.code), n);
        const na = s => Math.min(...paden.map(p => (s.finalTime.getMinutes() - p + 60) % 60));
        assert.ok(na(g.journey[n]) <= 7, `${van} ${m}: ${g.journey[n].time} valt vóór het pad`);
        if (!a.journey[n].waitTime && g.journey[n].waitTime) gewacht++;
    }
    assert.ok(gewacht);
});

test('wat in beeld staat geldt ook voor de radar en het zoekveld', () => {
    const d = berekendDv();
    zet(patroon(rond(d, 1), rond(d, 31)));
    const a = spot(BERICHT), nu = op(13, 10), eerst = inGat(a, 'DV', { nu }).gat.minuten;
    const naast = eerst + Math.sign(eerst);
    onthoudGat(a, 'DV', naast);
    const g = inGat(a, 'DV', { nu });
    assert.equal(g.gat.minuten, naast);
    assert.ok(radarHtml(BERICHT, 'DV', nu).includes(`<strong>${vindDoel(g, 'DV').station.time}</strong>`));
    onthoudGat(a, 'DV', eerst);
});

test('tijden bij de keuzestations lopen nooit terug', () => {
    const s = (m, u = 8) => ({ time: `0${u}:${m}`, finalTime: op(u, m) });
    assert.deepEqual(keuzeTijden([s(25), s(19), s(26)]), ['08:25', '', '08:26']);
});

test('verschuiven voor het pad Amersfoort - Rotterdam: in Amersfoort past hij op een pad of wacht hij', () => {
    for (const vertrek of ['13:00', '13:02', '13:03', '13:04', '13:10', '13:25', '13:40']) {
        const a = spot(`${vertrek} Hgl ri Rtd RFO 193 150`), i = bij(a, 'DV'), dv = a.journey[i].finalTime;
        for (let naast = -6; naast <= 6; naast++) {
            zet(patroon(...[-30, 0, 30].map(m => rond(dv, naast + m))), echt);
            const b = naarGat(a, i);
            if (!b.gat) continue;
            const amf = b.journey[bij(b, 'AMF')];
            assert.ok(amf.pad.opSlot, `${vertrek} ${naast}: ${klok(amf.finalTime)} ${JSON.stringify(amf.pad)}`);
            // Bij Asdar vertrekt hij op een padminuut: dat vangt een klein verschil op
            const asdar = b.journey[bij(b, 'ASDAR')];
            assert.ok([16, 46].includes(asdar.finalTime.getMinutes()), klok(asdar.finalTime));
            assert.equal(b.journey.at(-1).finalTime - a.journey.at(-1).finalTime, asdar.finalTime - a.journey[bij(a, 'ASDAR')].finalTime);
        }
    }
});

test('verschoven rond 20 uur: vanaf Amersfoort hetzelfde pad als een trein die daar dan gespot is', () => {
    let gewisseld = 0;
    for (let m = 0; m < 40; m++) {
        const a = spot(`${klok(op(17, 50 + m))} Hgl ri Rtd RFO 193 150`, 20), i = bij(a, 'DV'), dv = a.journey[i].finalTime;
        for (const naast of [-6, -4, -2, 2, 4, 6]) {
            zet(patroon(...[-30, 0, 30].map(x => rond(dv, naast + x))), echt);
            const b = naarGat(a, i);
            if (!b.gat) continue;
            const amf = b.journey[bij(b, 'AMF')], los = spot(`${amf.time} Amf ri Rtd RFO 193 150`, 22);
            if (amf.pad.id !== a.journey[bij(a, 'AMF')].pad.id) gewisseld++;
            for (const code of ['HVS', 'WP', 'ASDAR', 'BKL', 'HMLBA', 'WD', 'RTD']) {
                const x = b.journey[bij(b, code)], y = los.journey[bij(los, code)];
                assert.ok(Math.abs(x.finalTime - y.finalTime) <= 60000 && x.pad.id === y.pad.id && x.waitTime === y.waitTime,
                    `${a.journey[0].time} ${naast}: ${code} ${x.time} (${x.pad.id}, w${x.waitTime}) tegen ${y.time} (${y.pad.id}, w${y.waitTime}), Amf ${amf.time}`);
            }
        }
    }
    assert.ok(gewisseld > 0);
});
