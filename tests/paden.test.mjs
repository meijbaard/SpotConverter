// Padprofielen (paden.json) en de routes eromheen, met een vaste klok
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { laadTestData } from './helpers/data.mjs';
import { parseMessage } from '../assets/js/parser.js';
import { analyzeTrajectory } from '../assets/js/routing.js';
import { getState } from '../assets/js/state.js';
import {
    normaliseerProfielen, isVerouderd, padSegmenten, dichtstbijzijndPad,
    wachtTotVolgendPad, padLabel
} from '../assets/js/paden.js';

before(() => laadTestData());

// Vaste klok binnen dienstregeling 2027, ruim na de spottijden in de tests
const NU = new Date(2027, 2, 10, 18, 0);

function analyse(msg, nu = NU) {
    const analysis = analyzeTrajectory(parseMessage(msg), { nu });
    if (analysis.journey) {
        const codes = analysis.journey.map(s => s.code);
        assert.equal(new Set(codes).size, codes.length, `${msg}: geen station dubbel (${codes.join(' ')})`);
    }
    return analysis;
}

const codes = analysis => analysis.journey.map(s => s.code);
const tijdOp = (analysis, code) => analysis.journey.find(s => s.code === code)?.time;

function reisKm(stations) {
    const { distanceMatrix: m } = getState();
    let km = 0;
    for (let i = 0; i < stations.length - 1; i++) {
        km += m[stations[i]]?.[stations[i + 1]] || m[stations[i + 1]]?.[stations[i]] || 0;
    }
    return km;
}

// --- Venlo -> Eindhoven op het pad ---

test('13:08 Vl ri Ehv volgt exact de elf padtijden van pad .08', () => {
    const a = analyse('13:08 Vl ri Ehv');
    assert.deepEqual(a.journey.map(s => `${s.code} ${s.time}`), [
        'VL 13:08', 'BR 13:12', 'GKGF 13:18', 'HRT 13:20', 'DN 13:31', 'HMBH 13:35',
        'HM 13:37', 'HMH 13:38', 'HMBV 13:39', 'TGRA 13:44', 'EHV 13:46'
    ]);
    for (const s of a.journey) {
        assert.ok(s.pad, `${s.code} ligt op het profiel`);
        assert.equal(s.pad.id, 'vl-ehv');
        assert.equal(s.pad.start, 8);
        assert.equal(s.pad.afwijking, 0);
        assert.equal(s.pad.opSlot, true);
        assert.equal(s.pad.verouderd, false);
        assert.equal(s.pad.tussenpunt, false);
        assert.equal(s.viaPad, true);
        assert.equal(s.waitTime, 0);
    }
    assert.equal(padLabel(a.journey[0].pad), 'pad .08');
});

test('alle zes startminuten leveren hun eigen pad, ook over de uurgrens', () => {
    const verwacht = { 8: '13:46', 12: '13:50', 23: '14:01', 38: '14:16', 42: '14:20', 53: '14:31' };
    for (const [minuut, ehv] of Object.entries(verwacht)) {
        const a = analyse(`13:${String(minuut).padStart(2, '0')} Vl ri Ehv`);
        assert.equal(tijdOp(a, 'EHV'), ehv, `start .${minuut}`);
        assert.ok(a.journey.every(s => s.pad.start === Number(minuut) && s.pad.afwijking === 0 && s.pad.opSlot));
    }
});

test('13:31 Dn ri Ehv: halverwege instappen houdt pad .08', () => {
    const a = analyse('13:31 Dn ri Ehv');
    assert.equal(codes(a)[0], 'DN');
    assert.equal(tijdOp(a, 'EHV'), '13:46');
    assert.ok(a.journey.every(s => s.pad.start === 8 && s.pad.afwijking === 0));
});

test('13:10 Vl ri Ehv: twee minuten achter pad .08', () => {
    const a = analyse('13:10 Vl ri Ehv');
    assert.equal(tijdOp(a, 'EHV'), '13:48');
    for (const s of a.journey) {
        assert.equal(s.pad.start, 8);
        assert.equal(s.pad.afwijking, 2);
        assert.equal(s.pad.opSlot, true);
    }
    assert.equal(padLabel(a.journey[0].pad), 'pad .08 +2');
});

test('13:30 Vl ri Ehv: buiten elk pad, rijdt door zonder wachttijd', () => {
    const a = analyse('13:30 Vl ri Ehv');
    assert.equal(tijdOp(a, 'EHV'), '14:08');
    assert.ok(a.journey.every(s => s.waitTime === 0), 'geen wachttijd');
    assert.ok(a.journey.every(s => s.pad.opSlot === false && s.viaPad === false), 'niet op een pad');
});

test('13:38 Hmh ri Ehv: spot op Helmond \'t Hout geeft een route op het pad', () => {
    const a = analyse('13:38 Hmh ri Ehv');
    assert.ok(a.journey, 'route gevonden');
    assert.deepEqual(codes(a), ['HMH', 'HMBV', 'TGRA', 'EHV']);
    assert.equal(tijdOp(a, 'EHV'), '13:46');
    assert.equal(a.journey[0].pad.start, 8);
});

test('Ehv ri Vl: tegenrichting zonder pad, ongeveer 38 minuten', () => {
    const a = analyse('13:00 Ehv ri Vl');
    assert.equal(codes(a)[0], 'EHV');
    assert.equal(codes(a).at(-1), 'VL');
    assert.ok(a.journey.every(s => s.pad === null && s.viaPad === false), 'nergens een pad');
    const minuten = (a.journey.at(-1).finalTime - a.journey[0].finalTime) / 60000;
    assert.ok(minuten >= 36 && minuten <= 40, `reistijd ${minuten} min`);
});

test('profiel buiten de geldigheid blijft werken maar heet verouderd', () => {
    const a = analyse('13:08 Vl ri Ehv', new Date(2028, 0, 12, 18, 0));
    assert.equal(tijdOp(a, 'EHV'), '13:46');
    assert.ok(a.journey.every(s => s.pad.verouderd === true));
});

// --- Andere routes ---

test('Bh ri Tb wacht niet in Amersfoort', () => {
    const a = analyse('13:00 Bh ri Tb');
    const amf = a.journey.find(s => s.code === 'AMF');
    assert.ok(amf, 'via Amersfoort');
    assert.equal(amf.waitTime, 0);
});

test('Vl ri Kfh komt Kijfhoek binnen via de zuidkant, niet via Meteren', () => {
    const a = analyse('13:00 Vl ri Kfh');
    const c = codes(a);
    let vorige = -1;
    for (const code of ['EHV', 'TB', 'BD', 'DDR', 'ZWD', 'KFHAZ', 'KFH']) {
        const i = c.indexOf(code);
        assert.ok(i > vorige, `${code} in volgorde (${c.join(' ')})`);
        vorige = i;
    }
    assert.ok(!c.includes('MBTWAZ') && !c.includes('MBTWAN'), 'niet via Meteren');
    assert.ok(!c.includes('KFHAN'), 'niet via de noordkant');
});

test('Ut ri Kfh bereikt Kijfhoek', () => {
    const a = analyse('13:00 Ut ri Kfh');
    assert.equal(codes(a)[0], 'UT');
    assert.equal(codes(a).at(-1), 'KFH');
});

test('Sto ri Kfh via de Gooilijn', () => {
    const a = analyse('13:00 Sto ri Kfh');
    const c = codes(a);
    assert.equal(c.at(-1), 'KFH');
    assert.ok(c.includes('AMF') && c.includes('HVS'), 'via Amersfoort en Hilversum');
});

test('Rtd ri Ht neemt het kortste toegestane pad, niet via Amersfoort', () => {
    const a = analyse('13:00 Rtd ri Ht');
    const c = codes(a);
    assert.equal(c[0], 'RTD');
    assert.equal(c.at(-1), 'HT');
    assert.ok(!c.includes('AMF') && !c.includes('UT'), 'niet via Amersfoort of Utrecht');
    assert.ok(!c.includes('KFH'), 'niet over het emplacement Kijfhoek');
    assert.ok(reisKm(c) <= 105, `${reisKm(c)} km`);
});

test('de zuidkant van Kijfhoek is geen doorsteek tussen Betuweroute en Zwijndrecht', () => {
    const a = analyse('13:00 Ut ri Rsd');
    const c = codes(a);
    assert.equal(c.at(-1), 'RSD');
    assert.ok(!c.includes('KFHAZ'), c.join(' '));
});

test('Ddr ri Brgro: verboden doorsteek op KFHAZ blokkeert de route via het emplacement niet', () => {
    const a = analyse('13:00 Ddr ri Brgro');
    assert.ok(a.journey, a.reden);
    const c = codes(a);
    assert.equal(c.at(-1), 'BRGRO');
    assert.ok(c.indexOf('KFH') < c.indexOf('KFHAZ'), 'eerst door het emplacement');
});

test('Zwijndrecht naar de Betuweroute: door het emplacement, niet om via Utrecht', () => {
    // De kant ZWD-KFHAZ mag de route via de noordkant (BRD-KFHAN-KFH) niet verdringen
    for (const msg of ['10:00 Zwd ri Gdm', '10:00 Ddr ri Tl', '10:00 Ddzd ri Zv']) {
        const c = codes(analyse(msg));
        assert.ok(c.includes('KFH') && c.includes('BRPPD'), `${msg}: ${c.join(' ')}`);
        assert.ok(!c.includes('UT') && !c.includes('BD'), `${msg}: geen omweg (${c.join(' ')})`);
    }
    const a = analyse('10:00 Zwd ri Gdm');
    assert.ok(reisKm(codes(a)) <= 70, `${reisKm(codes(a))} km`);
});

test('Zwd ri Kfh ri Gdm: via-punt KFH blijft op de route en wordt niet als vervallen gemeld', () => {
    const a = analyse('10:00 Zwd ri Kfh ri Gdm');
    assert.ok(codes(a).includes('KFH'), codes(a).join(' '));
    assert.ok(!codes(a).includes('UT'), codes(a).join(' '));
    assert.ok(!a.opmerkingen.includes('via-punt-vervallen'));
});

test('Brabant naar Betuweroute-west: lus-vrije route via Kijfhoek', () => {
    for (const msg of ['10:00 Ht ri Brgro', '10:00 Ehv ri Brgro', '10:00 Vl ri Brgro', '10:00 Ht ri Brgnd']) {
        const a = analyse(msg);
        assert.ok(a.journey, `${msg}: ${a.reden}`);
        const c = codes(a);
        assert.ok(c.indexOf('KFH') < c.indexOf('KFHAZ'), `${msg}: eerst door het emplacement (${c.join(' ')})`);
    }
});

test('padprofiel: geldigheid volgens de dag waarop de trein het profiel in rijdt', () => {
    // Spot 23:40 op de laatste dag van de oude dienstregeling, Venlo na middernacht
    const nieuw = analyzeTrajectory(parseMessage('23:40 Rm ri Vl ri Ehv'),
        { nu: new Date(2026, 11, 12, 23, 50), spotDatum: new Date(2026, 11, 12) });
    const vlNieuw = nieuw.journey.find(s => s.code === 'VL');
    assert.equal(vlNieuw.finalTime.getDate(), 13);
    assert.equal(vlNieuw.pad.verouderd, false, 'op 13-12 geldt dienstregeling 2027');
    // En andersom op de laatste dag van dienstregeling 2027
    const oud = analyzeTrajectory(parseMessage('23:40 Rm ri Vl ri Ehv'),
        { nu: new Date(2027, 11, 11, 23, 50), spotDatum: new Date(2027, 11, 11) });
    assert.equal(oud.journey.find(s => s.code === 'VL').pad.verouderd, true, 'op 12-12-2027 verouderd');
});

// --- Extrapolatie ---

test('extrapolatie: PCC naar Pernis, Brwinów naar Botlek, Volvo via Utrecht naar Roosendaal', () => {
    assert.equal(analyse('13:00 Bh ri Amf pcc shuttle').doorgetrokkenNaar, 'PS');
    assert.equal(analyse('13:00 Bh ri Amf Brwinów').doorgetrokkenNaar, 'BOT');
    assert.equal(analyse('13:00 Bh ri Amf brwinow').doorgetrokkenNaar, 'BOT');
    const volvo = analyse('13:00 Hgl ri Amf volvo autotrein');
    assert.equal(volvo.doorgetrokkenNaar, 'RSD');
    assert.ok(codes(volvo).includes('UT'), 'via Utrecht');
});

test('extrapolatie: via-punt dat een omweg is vervalt (Volvo ten zuiden van Utrecht)', () => {
    const a = analyse('10:00 Ehv ri Tb volvo');
    assert.equal(a.doorgetrokkenNaar, 'RSD');
    assert.ok(!codes(a).includes('UT'), codes(a).join(' '));
});

// --- paden.js los ---

test('isVerouderd: dienstregeling 2027 inclusief begin- en einddag', () => {
    const [profiel] = normaliseerProfielen({
        profielen: [{ id: 't', geldig: { van: '2026-12-13', tot: '2027-12-11' }, startminuten: [8], punten: [['A', 0], ['B', 5]] }]
    });
    assert.equal(isVerouderd(profiel, new Date(2026, 11, 12, 23, 59)), true);
    assert.equal(isVerouderd(profiel, new Date(2026, 11, 13, 0, 1)), false);
    assert.equal(isVerouderd(profiel, new Date(2027, 11, 11, 23, 59)), false);
    assert.equal(isVerouderd(profiel, new Date(2027, 11, 12, 0, 1)), true);
});

test('paden.json: vl-ehv geldt in dienstregeling 2027', () => {
    const profiel = getState().pathProfiles.find(p => p.id === 'vl-ehv');
    assert.deepEqual(profiel.geldig, { van: '2026-12-13', tot: '2027-12-11' });
});

test('padSegmenten: tussenknopen krijgen een tijd naar rato, tegenrichting telt niet', () => {
    const [profiel] = normaliseerProfielen({
        profielen: [{ id: 't', startminuten: [0], punten: [['A', 0], ['B', 10]] }]
    });
    const km = (a, b) => ({ 'A|X': 1, 'X|B': 3 })[`${a}|${b}`];
    const [seg] = padSegmenten(['A', 'X', 'B'], [profiel], km);
    assert.equal(seg.van, 0);
    assert.equal(seg.tot, 2);
    assert.equal(seg.minuten.get(1).aankomst, 2.5);
    assert.ok(!seg.profielPunt.has(1));
    assert.deepEqual(padSegmenten(['B', 'X', 'A'], [profiel], km), []);
});

test('dichtstbijzijndPad en wachtTotVolgendPad over de uurgrens', () => {
    const [profiel] = normaliseerProfielen({
        standaardVenster: { vroeg: 2, laat: 5 },
        profielen: [{ id: 't', startminuten: [53, 8], punten: [['A', 0], ['B', 5]] }]
    });
    assert.deepEqual(dichtstbijzijndPad(profiel, 55), { start: 53, afwijking: 2, opSlot: true });
    assert.deepEqual(dichtstbijzijndPad(profiel, 6), { start: 8, afwijking: -2, opSlot: true });
    assert.deepEqual(dichtstbijzijndPad(profiel, 60 + 1), { start: 8, afwijking: -7, opSlot: false });
    // Precies ertussen: het vroegere pad wint (de trein loopt achter)
    assert.deepEqual(dichtstbijzijndPad(profiel, 0.5), { start: 53, afwijking: 8, opSlot: false });
    assert.equal(wachtTotVolgendPad(profiel, 1), 7);
    assert.equal(wachtTotVolgendPad(profiel, 54), 14);
    assert.equal(padLabel({ start: 53, afwijking: 8, opSlot: false }), 'buiten pad (.53 +8)');
});

// --- Amersfoort -> Rotterdam: overdag een ander pad dan 's avonds en in het weekend ---

const MAANDAG = 4, ZATERDAG = 2;
const opDag = (msg, dag) => analyzeTrajectory(parseMessage(msg), { nu: new Date(2027, 0, dag, 23, 30), spotDatum: new Date(2027, 0, dag) }).journey;
const minuten = (journey, lijst) => lijst.split(' ').map(c => `${c} ${journey.find(s => s.code === c).time.slice(2)}`).join(', ');

test('Amf ri Rtd in de avond en het weekend: de opgegeven minuten', () => {
    for (const [msg, dag] of [['20:44 Amf ri Rtd', MAANDAG], ['12:44 Amf ri Rtd', ZATERDAG]]) {
        const j = opDag(msg, dag);
        assert.equal(minuten(j, 'BRN ASDAR ASB ASHD AC ACO BKL BKLA HMLBA HMLA WD GDG GD HGWBR MDA MDO NWKI NWK CPS RTA RTNGO RTNG RTNGW RTN WSPL RTD'),
            'BRN :51, ASDAR :25, ASB :26, ASHD :28, AC :30, ACO :31, BKL :38, BKLA :39, HMLBA :43, HMLA :44, WD :46, GDG :56, GD :58, HGWBR :00, MDA :01, MDO :02, NWKI :04, NWK :05, CPS :07, RTA :10, RTNGO :12, RTNG :13, RTNGW :14, RTN :15, WSPL :19, RTD :21');
        assert.ok(j.every(s => s.waitTime === 0 && s.pad?.id === 'amf-rtd'), msg);
    }
});

test('Amf ri Rtd doordeweeks overdag: stil bij Asdar en Hmlba, daarna een half uur later', () => {
    const j = opDag('12:44 Amf ri Rtd', MAANDAG);
    assert.equal(minuten(j, 'VSPA ASDAR ASB ASHD AC ACO BKL BKLA HMLBA HMLA WD GD RTD'),
        'VSPA :21, ASDAR :46, ASB :47, ASHD :49, AC :52, ACO :53, BKL :01, BKLA :02, HMLBA :12, HMLA :14, WD :16, GD :28, RTD :51');
    assert.deepEqual(j.filter(s => s.waitTime).map(s => [s.code, s.waitTime, s.stop]), [['ASDAR', 24, true], ['HMLBA', 5, true]]);
    assert.ok(j.every(s => s.pad?.id === 'amf-rtd-dag' && s.pad.opSlot));
});

test('Welk pad geldt hangt af van de tijd waarop de trein er komt, niet van de spot', () => {
    assert.equal(opDag('19:44 Amf ri Rtd', MAANDAG)[0].pad.id, 'amf-rtd-dag');
    const laat = opDag('18:30 Bh ri Rtd', MAANDAG);
    assert.ok(laat.find(s => s.code === 'AMF').time > '20:00');
    assert.equal(laat.find(s => s.code === 'ASDAR').waitTime, 0);
});

test('Gespot terwijl hij bij Asdar stilstaat: de rest van de stop telt mee', () => {
    for (const tijd of ['12:22', '12:35']) {
        const j = opDag(`${tijd} Asdar ri Rtd`, MAANDAG);
        assert.deepEqual([j[0].time, j[0].staatTot, j.find(s => s.code === 'WD').time], [tijd, '12:46', '13:16']);
    }
    const weg = opDag('12:47 Asdar ri Rtd', MAANDAG);
    assert.deepEqual([weg[0].staatTot, weg.find(s => s.code === 'WD').time], [undefined, '13:17']);
    // In het weekend rijdt het pad er door; staat hij er toch, dan wacht hij op het volgende
    assert.equal(opDag('12:35 Asdar ri Rtd', ZATERDAG)[0].staatTot, '12:55');
    assert.equal(opDag('12:28 Asdar ri Rtd', ZATERDAG)[0].staatTot, undefined);
    for (const dag of [MAANDAG, ZATERDAG]) {
        assert.equal(opDag('12:35 Asdar vertrokken ri Rtd', dag)[0].staatTot, undefined, 'vertrokken is vertrokken');
        assert.ok(opDag('12:35 Asdar ri Rtd, nog niet vertrokken', dag)[0].staatTot);
    }
});

test('Het pad geldt niet vanaf Utrecht of Alphen, niet terug en niet voor museummaterieel', () => {
    for (const msg of ['12:00 Ut ri Gd', '12:14 Apn ri Kfh', '12:00 Rtd ri Amf', '12:40 Bkl ri Asd', '12:35 Asdm ri Ut mat 54']) {
        assert.ok(opDag(msg, MAANDAG).every(s => !s.pad), msg);
    }
});

test('De dienstregeling noemt de vertrektijd van een vaste stop, niet de spottijd', async () => {
    const { buildDienstregeling } = await import('../assets/js/dienstregeling.js');
    const a = analyzeTrajectory(parseMessage('12:25 Asdar ri Rtd RTB 193 515'), { nu: new Date(2027, 0, MAANDAG, 23, 30), spotDatum: new Date(2027, 0, MAANDAG) });
    assert.equal(buildDienstregeling(a).rijen[0].tijd, '12:46');
});

test('Halverwege gespot rond 6 en 20 uur: hetzelfde pad als vanaf Amersfoort', () => {
    for (const [vertrek, dag] of [['19:14', MAANDAG], ['19:44', MAANDAG], ['20:14', MAANDAG], ['20:44', MAANDAG], ['05:44', MAANDAG], ['06:14', MAANDAG], ['19:44', ZATERDAG], ['13:14', MAANDAG]]) {
        const heel = opDag(`${vertrek} Amf ri Rtd`, dag);
        for (const code of ['HVS', 'WP', 'ASDAR', 'ASB', 'AC', 'BKL', 'HMLBA', 'WD', 'GD']) {
            const punt = heel.find(s => s.code === code);
            const deel = opDag(`${punt.time} ${code} ri Rtd`, dag);
            assert.equal(deel.at(-1).time, heel.at(-1).time, `${vertrek} dag ${dag}, gespot ${code} ${punt.time}`);
        }
    }
    assert.equal(opDag('20:22 Asdar ri Rtd', MAANDAG)[0].staatTot, '20:46');
    assert.equal(opDag('06:25 Asdar ri Rtd', MAANDAG)[0].staatTot, undefined);
});

test('Elke trein volgt het pad waar het ligt: uit Amsterdam wacht hij bij Asdar', () => {
    const bij = (msg, dag) => {
        const j = opDag(msg, dag), s = j.find(s => s.code === 'ASDAR');
        return [s.time, s.waitTime, j.find(s => s.code === 'BKL').time];
    };
    for (const [msg, dag, ...verwacht] of [
        ['Asdm 20:35 onbekende Vectron met bonte keteltrein richting Bkl e.v., tractie gemist.', MAANDAG, '20:46', 6, '21:01'],
        ['Asdm 20:35 onbekende Vectron met bonte keteltrein richting Bkl e.v., tractie gemist.', ZATERDAG, '20:55', 15, '21:08'],
        ['20:35 Asdm ri Rtd', MAANDAG, '20:46', 6, '21:01'],
        ['20:35 Asd ri Ut', MAANDAG, '20:46', 2, '21:01'],
        // rond het vertrek van .16/.46 en .25/.55: net te laat rijdt hij er achteraan
        ['12:10 Asdm ri Bkl', MAANDAG, '12:16', 1, '12:31'],
        ['12:12 Asdm ri Bkl', MAANDAG, '12:17', 0, '12:32'],
        ['12:16 Asdm ri Bkl', MAANDAG, '12:46', 25, '13:01'],
        ['12:20 Asdm ri Bkl', ZATERDAG, '12:25', 0, '12:38'],
        ['12:25 Asdm ri Bkl', ZATERDAG, '12:30', 0, '12:43'],
        // de overgang tussen dagpad en avondpad
        ['06:20 Asdm ri Bkl', MAANDAG, '06:25', 0, '06:38'],
        ['06:33 Asdm ri Bkl', MAANDAG, '06:55', 17, '07:08'],
        ['06:27 Wp ri Bkl', MAANDAG, '06:55', 16, '07:08'],
        ['20:34 Asdm ri Bkl', MAANDAG, '20:46', 7, '21:01'],
        ['20:27 Wp ri Bkl', MAANDAG, '20:46', 8, '21:01'],
        ['20:44 Asdm ri Bkl', MAANDAG, '20:49', 0, '21:04'],
        ['12:18 Asdm ri Bkl', ZATERDAG, '12:25', 2, '12:38'],
        // ook een trein uit het Gooi die naast het pad rijdt
        ['12:30 Brn ri Rtd', MAANDAG, '13:16', 15, '13:31']
    ]) assert.deepEqual(bij(msg, dag), verwacht, `${msg} (dag ${dag})`);
    const label = (msg, dag, code) => padLabel(opDag(msg, dag).find(s => s.code === code).pad);
    assert.equal(label('20:35 Asdm ri Bkl', MAANDAG, 'ASDAR'), 'pad .46');
    assert.equal(label('20:35 Asdm ri Bkl', MAANDAG, 'BKL'), 'pad .01');
    assert.equal(label('12:14 Asdm ri Bkl', MAANDAG, 'BKL'), 'pad .31 +3');
    assert.equal(label('12:35 Asdar ri Bkl', MAANDAG, 'ASDAR'), 'pad .46', 'gespot terwijl hij er staat');
    const rtd = opDag('20:35 Asdm ri Rtd', MAANDAG);
    assert.equal(rtd.at(-1).time, opDag('19:44 Amf ri Rtd', MAANDAG).at(-1).time, 'daarna hetzelfde pad als uit Amersfoort');
});

test('Opnieuw gemeld terwijl hij bij Asdar wacht: daarna dezelfde tijden', () => {
    for (const dag of [MAANDAG, ZATERDAG]) for (let m = 0; m < 1440; m += 7) {
        if (dag === MAANDAG && m >= 380 && m < 440) continue; // rond 6:50 gaat het avondpad over in het dagpad
        const klok = x => `${String(Math.floor(x / 60)).padStart(2, '0')}:${String(x % 60).padStart(2, '0')}`;
        const j = opDag(`${klok(m)} Asdm ri Rtd`, dag), s = j.find(s => s.code === 'ASDAR');
        if (!s.waitTime || s.time < klok(m)) continue;
        const weg = Number(s.time.slice(0, 2)) * 60 + Number(s.time.slice(3));
        for (let w = weg - s.waitTime + 1; w < weg; w += 3) {
            if (w < 0) continue;
            const k = opDag(`${klok(w)} Asdar ri Rtd`, dag);
            assert.deepEqual([k[0].staatTot, k.at(-1).time], [s.time, j.at(-1).time], `dag ${dag}: ${klok(m)} Asdm, daarna ${klok(w)} Asdar`);
        }
    }
});

test('Een latere trein komt nooit eerder aan, en wie tegelijk bij Asdar is vertrekt tegelijk', () => {
    const min = d => +d / 60000;
    for (const dag of [MAANDAG, ZATERDAG]) {
        const weg = new Map(), aan = new Map();
        for (const van of ['Asdm', 'Wp', 'Asdar']) {
            let vorige = -Infinity;
            for (let m = 0; m < 1440; m++) {
                const j = opDag(`${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')} ${van} ri Bkl`, dag);
                const s = j.find(s => s.code === 'ASDAR'), eind = min(j.at(-1).finalTime);
                assert.ok(eind >= vorige - 1, `dag ${dag}: ${j[0].time} ${van} is ${j.at(-1).time} in Bkl, de trein ervoor was er later`);
                vorige = eind;
                const aankomst = min(s.finalTime) - (van === 'Asdar' ? 0 : s.waitTime), vertrek = min(s.finalTime) + (s.staatNog || 0);
                if (dag === MAANDAG && s.finalTime.getHours() === 6 && j[0].time >= '06:30') continue; // rond 6:50 gaat het avondpad over in het dagpad
                const eerder = weg.get(aankomst);
                if (eerder !== undefined) assert.ok(Math.abs(eerder - vertrek) <= 1, `dag ${dag}: ${j[0].time} ${van} vertrekt anders bij Asdar (${s.time}) dan ${aan.get(aankomst)}`);
                else { weg.set(aankomst, vertrek); aan.set(aankomst, `${j[0].time} ${van}`); }
            }
        }
    }
});
