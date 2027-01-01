// message.test.mjs — het groepsbericht: stations in groepsschrijfwijze,
// sitevermelding, oponthoud tot en met het doelstation en "volgens
// goederenpad" alleen als de doeltijd echt op een pad valt.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { laadTestData } from './helpers/data.mjs';
import { parseMessage } from '../assets/js/parser.js';
import { analyzeTrajectory } from '../assets/js/routing.js';
import { buildGroupMessage, berichtCode, foutUitleg, tijdVolgensPad } from '../assets/js/message.js';

before(() => laadTestData());

// Vast moment binnen dienstregeling 2027, zodat het Venlo-pad actueel is
const NU = new Date(2027, 2, 10, 13, 30);
const analyse = (msg, nu = NU) => analyzeTrajectory(parseMessage(msg), { nu });
const SITE = 'spotconverter.tijmenopstoom.nl';

test('berichtCode: hoofdletter en de rest klein, aliassen eerst', () => {
    assert.equal(berichtCode('BH'), 'Bh');
    assert.equal(berichtCode('ASD'), 'Asd');
    // Codes met spatie of haakjes: elk woord een hoofdletter
    assert.equal(berichtCode('BLP BNK'), 'Blp Bnk');
    assert.equal(berichtCode('HRIJ (HRY)'), 'Hrij (Hry)');
    assert.equal(berichtCode('HMH'), 'Hmh');
    assert.equal(berichtCode('RHEINE'), 'Rh');
    assert.equal(berichtCode('HBTH'), 'Bh');
});

test('groepsbericht: kopregel in groepsschrijfwijze', () => {
    const regels = buildGroupMessage(analyse('13:07 Bh ri Asd RFO 193 150 met keteltrein')).split('\n');
    assert.equal(regels[0], '13:07 Bh ri Asd RFO 193 150 met keteltrein');
});

test('groepsbericht: wachttijd Amersfoort, sitevermelding, geen padclaim op Asd', () => {
    const a = analyse('13:07 Bh ri Asd RFO 193 150 met keteltrein');
    const asd = a.journey.at(-1);
    assert.equal(asd.code, 'ASD');
    assert.equal(tijdVolgensPad(asd), false);
    const regel = buildGroupMessage(a).split('\n')[1];
    assert.equal(regel, `Verwacht Asd vanaf ${asd.time}, later bij oponthoud Bh, na ±7 min wachttijd Amf (berekend via ${SITE})`);
});

test('groepsbericht: oponthoud ná het doelstation wordt niet genoemd', () => {
    const a = analyse('13:07 Bh ri Asd RFO 193 150 met keteltrein');
    const hvs = a.journey.find(s => s.code === 'HVS');
    const regelHvs = buildGroupMessage(a, { targetCode: 'HVS' }).split('\n')[1];
    assert.match(regelHvs, new RegExp(`^Verwacht Hvs vanaf ${hvs.time}, later bij oponthoud Bh, na ±7 min wachttijd Amf`));

    const regelDv = buildGroupMessage(a, { targetCode: 'DV' }).split('\n')[1];
    assert.doesNotMatch(regelDv, /wachttijd/, 'Amersfoort ligt na Deventer');
    // Deventer valt op een padminuut uit goederenpaden.csv
    assert.ok(a.journey.find(s => s.code === 'DV').viaPad);
    assert.match(regelDv, new RegExp(`\\(volgens goederenpad, via ${SITE.replace(/\./g, '\\.')}\\)$`));
});

test('groepsbericht: Venlo -> Eindhoven op het profiel is "volgens goederenpad"', () => {
    const a = analyse('13:10 Vl ri Ehv');
    const ehv = a.journey.at(-1);
    assert.equal(ehv.pad?.id, 'vl-ehv');
    assert.equal(ehv.pad.opSlot, true);
    const bericht = buildGroupMessage(a);
    assert.equal(bericht, `13:10 Vl ri Ehv tractie onbekend\nVerwacht Ehv ±${ehv.time} (volgens goederenpad, via ${SITE})`);
});

test('groepsbericht: tussenstation met lange code als doel (Hmh)', () => {
    const a = analyse('13:10 Vl ri Ehv');
    const hmh = a.journey.find(s => s.code === 'HMH');
    assert.ok(hmh, 'Helmond Hout in de reis');
    assert.match(buildGroupMessage(a, { targetCode: 'HMH' }), new RegExp(`\\nVerwacht Hmh ±${hmh.time} \\(volgens goederenpad`));
});

test('groepsbericht: buiten het venster of verouderd geen padclaim', () => {
    // 13:31 ligt 7 min vóór pad .38 (venster: 2 vroeg, 5 laat)
    const buiten = analyse('13:31 Vl ri Ehv');
    const doel = buiten.journey.at(-1);
    assert.equal(doel.pad?.opSlot, false);
    assert.match(buildGroupMessage(buiten), /\(berekend via /);
    // Een spot ver na de geldigheid van het profiel: mogelijk verouderd
    const oud = analyse('13:10 Vl ri Ehv', new Date(2029, 0, 10, 13, 30));
    assert.equal(oud.journey.at(-1).pad?.verouderd, true);
    assert.match(buildGroupMessage(oud), /\(berekend via /);
});

test('groepsbericht: doorgetrokken eindpunt komt niet in het bericht', () => {
    const a = analyse('10:00 Bh ri Dv met containers');
    assert.ok(a.doorgetrokkenNaar, 'route is doorgetrokken');
    assert.notEqual(a.journey.at(-1).code, 'DV');
    const regel = buildGroupMessage(a).split('\n')[1];
    assert.match(regel, /^Verwacht Dv vanaf \d{2}:\d{2}/);
});

test('groepsbericht: zonder ETA alleen de kopregel', () => {
    const bericht = buildGroupMessage(analyse('13:10 Vl ri Ehv'), { includeEta: false });
    assert.equal(bericht, '13:10 Vl ri Ehv tractie onbekend');
});

test('foutUitleg: gerichte uitleg per reden', () => {
    assert.equal(analyse('Bh ri Asd').reden, 'geen-tijd');
    assert.match(foutUitleg('geen-tijd').titel, /tijd/i);
    const xyz = analyse('12:00 Xyz');
    assert.equal(xyz.reden, 'een-station');
    assert.equal(foutUitleg(xyz.reden, xyz.parsedMessage).titel, 'Geen station herkend');
    assert.equal(foutUitleg('een-station', { routeCodes: ['AMF'] }).titel, 'Maar één station herkend');
    assert.match(foutUitleg('buiten-netwerk').titel, /netwerk/);
    assert.match(foutUitleg('geen-verbinding').titel, /Geen route/);
    assert.ok(foutUitleg('iets-anders').tekst.length > 10);
    for (const r of ['geen-tijd', 'een-station', 'buiten-netwerk', 'geen-verbinding']) {
        assert.ok(foutUitleg(r).tekst.length < 260, `${r} blijft kort`);
    }
});

test('foutUitleg: alleen het doel herkend vraagt naar de spotplek', () => {
    const uitleg = m => foutUitleg('een-station', parseMessage(m)).titel;
    assert.equal(uitleg('13:07 Bosrandje ri Hgl RFO 193 150'), 'Waar is de trein richting Hgl gezien?');
    assert.equal(uitleg('13:07 Hgl ri Verweggistan RFO 193 150'), 'Maar één station herkend');
});
