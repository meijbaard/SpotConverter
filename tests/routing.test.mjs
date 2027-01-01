import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { laadTestData } from './helpers/data.mjs';
import { parseMessage } from '../assets/js/parser.js';
import { analyzeTrajectory, findFullTrajectory } from '../assets/js/routing.js';

before(() => laadTestData());

function route(msg) {
    const analysis = analyzeTrajectory(parseMessage(msg), null);
    if (!analysis.journey) return null;
    const codes = analysis.journey.map(s => s.code);
    assert.equal(new Set(codes).size, codes.length, `${msg}: geen station dubbel (${codes.join(' ')})`);
    return codes;
}

test('enkel traject: Amf richting Maasvlakte via de Gooilijn', () => {
    const codes = route('10:30 Amf ri Mvt');
    assert.ok(codes, 'route gevonden');
    assert.equal(codes[0], 'AMF');
    assert.equal(codes.at(-1), 'MVT');
    assert.ok(codes.includes('HVS'), 'via Hilversum');
    assert.ok(codes.includes('RTD'), 'via Rotterdam');
});

test('over knooppunt AMF: Bentheimroute naar Gooilijn', () => {
    const codes = route('13:07 Bh ri Asd RFO 193 150 met keteltrein');
    assert.ok(codes);
    assert.equal(codes[0], 'BH');
    assert.equal(codes.at(-1), 'ASD');
    assert.ok(codes.includes('AMF'), 'via Amersfoort');
});

test('omgekeerde richting: Asd terug naar Rheine', () => {
    const codes = route('09:00 Asd ri rh');
    assert.ok(codes);
    assert.equal(codes[0], 'ASD');
    assert.equal(codes.at(-1), 'RHEINE');
});

test('Spoorwegmuseum: UTM naar Amersfoort via Blauwkapel', () => {
    const codes = route('10:30 UTM ri Amf');
    assert.deepEqual(codes, ['UTM', 'BLOA', 'BHV', 'DLD', 'SDN', 'AMFVA', 'AMF']);
});

test('Spoorwegmuseum: UTM naar Utrecht Centraal', () => {
    const codes = route('10:30 UTM ri Ut');
    assert.deepEqual(codes, ['UTM', 'BLOA', 'UTO', 'UTOA', 'UT']);
});

test('drie trajecten: UTM naar Apeldoorn via Amersfoort', () => {
    const codes = route("Utm 11:15 mat '24 ri apd");
    assert.ok(codes);
    assert.equal(codes[0], 'UTM');
    assert.equal(codes.at(-1), 'APD');
    assert.ok(codes.includes('AMF'), 'via Amersfoort');
});

test('UTM naar Hilversum niet via Blauwkapel-Hollandsche Rading (verbinding vervallen)', () => {
    const codes = route('10:30 UTM ri Hvs');
    assert.ok(codes);
    assert.equal(codes[0], 'UTM');
    assert.equal(codes.at(-1), 'HVS');
    assert.ok(!codes.includes('HOR'), 'niet via Hollandsche Rading');
    assert.ok(codes.includes('BRN'), 'via Baarn');
});

test('UTM naar Baarn via de Soestlijn', () => {
    const codes = route('10:30 UTM ri Brn');
    assert.ok(codes);
    assert.ok(codes.includes('ST'), 'via Soest');
    assert.equal(codes.at(-1), 'BRN');
});

test('UTM naar Utrecht blijft via Overvecht werken, met kopmaken op Blauwkapel', () => {
    const analysis = analyzeTrajectory(parseMessage('10:30 UTM ri Ut'), null);
    assert.deepEqual(analysis.journey.map(s => s.code), ['UTM', 'BLOA', 'UTO', 'UTOA', 'UT']);
    const bloa = analysis.journey.find(s => s.code === 'BLOA');
    assert.equal(bloa.kopmaken, true, 'maakt kop op Blauwkapel');
});

test('UTM naar Amersfoort maakt geen kop', () => {
    const analysis = analyzeTrajectory(parseMessage('10:30 UTM ri Amf'), null);
    assert.ok(analysis.journey.every(s => !s.kopmaken));
});

test('Hilversum naar Utrecht blijft via Hollandsche Rading werken', () => {
    const codes = route('10:30 Hvs ri Ut');
    assert.deepEqual(codes, ['HVS', 'HVSP', 'HOR', 'UTO', 'UT']);
});

test('landelijk: Amsterdam naar Utrecht op eigen baanvak', () => {
    const codes = route('09:00 Asd ri Ut');
    assert.deepEqual(codes, ['ASD', 'ODS', 'DGRW', 'ASDM', 'ASA', 'DVD', 'ASB', 'ASHD', 'AC', 'BKL', 'BKLA', 'MAS', 'UTZL', 'UT']);
});

test('landelijk: Zwolle naar Groningen', () => {
    const codes = route('09:00 Zl ri Gn');
    assert.equal(codes[0], 'ZL');
    assert.equal(codes.at(-1), 'GN');
    assert.ok(codes.includes('ASN'), 'via Assen');
});

test('landelijk meertraject: Leeuwarden naar Den Haag Centraal', () => {
    const codes = route('09:00 Lw ri Gvc');
    assert.ok(codes);
    assert.equal(codes[0], 'LW');
    assert.equal(codes.at(-1), 'GVC');
});

test('landelijk: Oss (code O) via voluit getypte naam', () => {
    const codes = route('09:00 Oss ri Ht');
    assert.ok(codes);
    assert.equal(codes[0], 'O');
    assert.equal(codes.at(-1), 'HT');
});

test('richting Utrecht-corridor zuidwaarts: Amf naar Den Bosch', () => {
    const codes = route('10:30 Amf ri Ht');
    assert.ok(codes);
    assert.equal(codes[0], 'AMF');
    assert.equal(codes.at(-1), 'HT');
    assert.ok(codes.includes('UT'), 'via Utrecht');
});

test('doorgaand goederenverkeer mijdt de diesellijn via Raalte (via Deventer/Dvge)', () => {
    const codes = route('13:00 Hgl ri Zl 189 024');
    assert.ok(codes);
    assert.ok(!codes.includes('RAT'), 'niet via Raalte');
    assert.ok(codes.includes('DVGE'), 'via Deventer goederenemplacement');
    assert.equal(codes.at(-1), 'ZL');
});

test('spot op de Raalte-lijn zelf blijft gewoon werken', () => {
    const codes = route('13:00 Rat ri Zl');
    assert.deepEqual(codes, ['RAT', 'HNO', 'ZL']);
});

test('museumrit mag wel de kortste route via Raalte nemen', () => {
    const codes = route("13:00 Hgl ri Zl Mat '54");
    assert.ok(codes);
    assert.ok(codes.includes('RAT'), 'via Raalte (kortste route)');
    assert.equal(codes.at(-1), 'ZL');
});

test('onzin levert geen route op', () => {
    assert.equal(route('hallo dit is geen spotbericht'), null);
});

test('journey heeft oplopende tijden', () => {
    const analysis = analyzeTrajectory(parseMessage('10:30 Amf ri Mvt'), null);
    const times = analysis.journey.map(s => s.time);
    const sorted = [...times].sort();
    assert.deepEqual(times, sorted, 'tijden lopen op');
});

// --- v5.7.2: paduitlijning onafhankelijk van doelstationkeuze ---

test('tijden veranderen niet met de doelstationkeuze (10:42 Bh ri Bvhc)', () => {
    const parsed = parseMessage('10:42 Bh ri Bvhc RFO 193 150 met staaltrein');
    const tijden = target => analyzeTrajectory(parsed, target).journey.map(s => s.time);
    assert.deepEqual(tijden('BRN'), tijden('HVL'), 'Baarn vs Hoevelaken');
    assert.deepEqual(tijden('BRN'), tijden(null), 'met vs zonder doelstation');
});

test('paduitlijning ankert ook zonder doelstation (viaPad aanwezig)', () => {
    const analysis = analyzeTrajectory(parseMessage('10:42 Bh ri Bvhc RFO 193 150 met staaltrein'), null);
    assert.ok(analysis.journey.some(s => s.viaPad), 'minstens één station op pad');
});

test('padwachttijd valt vóór of op het ankerstation en tijden blijven oplopen', () => {
    const analysis = analyzeTrajectory(parseMessage('10:42 Bh ri Bvhc RFO 193 150 met staaltrein'), null);
    for (const [i, s] of analysis.journey.entries()) {
        if (s.waitTime > 0 && !s.grens) {
            assert.ok(['AMF', 'STO', 'BH'].includes(s.code) || i === 0,
                `padwachttijd (${s.code}) valt op een grens-/regelstation of het spotstation`);
        }
    }
    const tijden = analysis.journey.map(s => s.time);
    assert.deepEqual(tijden, [...tijden].sort(), 'tijden lopen op');
});

test('veldplaatsen: spot tussen twee stations rijdt de goede kant op, reistijd Bh-Hgl blijft gelijk', () => {
    const reis = m => analyzeTrajectory(parseMessage(m)).journey.map(s => s.code);
    assert.deepEqual(reis('10:00 De Lutte (Odz - Bh) ri Hgl 193 150').slice(0, 2), ['LUTTE', 'ODZ']);
    assert.deepEqual(reis('10:00 De Lutte (Odz - Bh) ri Bh 193 150'), ['LUTTE', 'GI', 'BH']);
    assert.equal(analyzeTrajectory(parseMessage('10:00 Bh ri Hgl 193 150')).journey.at(-1).time, '10:22');
});

test('Pon-trein rijdt tot Amfge; Amfge - Amfpon is een aparte rit', () => {
    const codes = m => analyzeTrajectory(parseMessage(m)).journey.map(s => s.code);
    for (const m of ['10:30 Bh ri Amf DBC 189 100 pon', '10:30 Bh ri Pon 189 100', '10:30 Bh ri Amfpon 189 100']) {
        assert.equal(codes(m).at(-1), 'AMFGE', m);
    }
    assert.deepEqual(codes('10:30 Amfge ri Amfpon 6418'), ['AMFGE', 'AMFPON']);
    assert.equal(codes('10:30 Amfpon ri Amfge 6418').join(), 'AMFPON,AMFGE');
});

test('gemeten zijlijnen verdringen de goederencorridors niet uit de routekeuze', () => {
    const reis = m => analyzeTrajectory(parseMessage(m)).journey.map(s => s.code);
    assert.ok(!reis('10:00 Awh ri Rsd 193 150').includes('SHL'));
    assert.ok(reis('10:00 Ddzd ri Zv 193 150').includes('BRPPD'));
});

test('trajecten van alle spotgroepen: volgorde en eindpunten', () => {
    const reis = m => analyzeTrajectory(parseMessage(m)).journey.map(s => s.code);
    const heeft = (m, ...codes) => {
        const r = reis(m), plek = codes.map(c => r.indexOf(c));
        assert.ok(plek.every((p, i) => p !== -1 && (!i || p > plek[i - 1])), `${m}: ${r.join(' ')}`);
    };
    assert.deepEqual(reis('10:00 Amf ri Brn 193 150').slice(0, 3), ['AMF', 'AMFGE', 'AMFGA']);
    heeft('10:00 Mvt ri Em 193 150', 'MVT', 'BOT', 'KFH', 'BRPPD', 'BRMET', 'BRCUP', 'ZVG', 'EM');
    heeft('10:00 Kfh ri Kn 193 150', 'KFH', 'DDR', 'BD', 'TB', 'EHV', 'VL', 'KN');
    heeft('10:00 Zl ri Esn 193 150', 'ZL', 'DV', 'AH', 'NM', 'O', 'HT', 'BD', 'ETN', 'RSD', 'ESN');
    heeft('10:00 Ehv ri Fvs 193 150', 'EHV', 'RM', 'STD', 'MT', 'FVS');
    heeft('10:00 Ehv ri Aw 193 150', 'STD', 'HRL', 'HZ', 'AW');
    heeft('10:00 Zlw ri Sloe 193 150', 'ZLW', 'RSD', 'LWD', 'SLOE');
    heeft('10:00 Ah ri Ehv 193 150', 'AH', 'NM', 'O', 'HT', 'EHV');
    assert.ok(!reis('10:00 Kfh ri Zv 193 150').includes('TL'), 'Betuweroute, niet de Tiellijn');
    assert.ok(!reis('10:00 Ddr ri Mdk 193 150').includes('BD'), 'Moerdijk takt af bij Lage Zwaluwe');
});

test('IJssellijn vanaf Bad Bentheim: naar Zwolle doorrijden, naar Arnhem kopmaken op Dvge', () => {
    const reis = m => analyzeTrajectory(parseMessage(m)).journey;
    const kop = m => reis(m).filter(s => s.kopmaken).map(s => s.code);
    assert.deepEqual(kop('10:00 Bh ri Zwolle 193 150'), []);
    assert.ok(reis('10:00 Bh ri Zwolle 193 150').some(s => s.code === 'DV'));
    for (const m of ['10:00 Bh ri Arnhem 193 150', '10:00 Ah ri Bh 193 150', '10:00 Bh ri Nm 193 150', '10:00 Bh ri Ehv 193 150']) {
        assert.deepEqual(kop(m), ['DVGE'], m);
        assert.ok(!reis(m).some(s => s.code === 'DV'), m);
    }
    assert.deepEqual(kop('10:00 Zl ri Ah 193 150'), []);
    const [dvge, zp] = reis('10:00 Bh ri Arnhem 193 150').filter(s => ['DVGE', 'ZP'].includes(s.code));
    assert.equal(dvge.kopMinuten, 35);
    assert.ok(zp.finalTime - dvge.finalTime > 40 * 60000, 'omlopen en remproef tellen mee');
    assert.deepEqual(analyzeTrajectory(parseMessage('10:00 Bh ri Dv ri Ah 193 150')).opmerkingen, []);
});

test('PCC ri Dvge gaat via Zutphen en Arnhem, ri Dv of Amf over de Veluwe', () => {
    const reis = m => analyzeTrajectory(parseMessage(m)).journey;
    const codes = m => reis(m).map(s => s.code);
    for (const m of ['16:26 Hgl ri Dvge 193 564 pcc shuttle', '16:26 Hgl ri Zp 193 564 pcc shuttle']) {
        const r = codes(m);
        assert.ok(r.includes('ZP') && r.includes('AH') && !r.includes('AMF'), `${m}: ${r.join(' ')}`);
        assert.deepEqual(reis(m).filter(s => s.kopmaken).map(s => s.code), ['DVGE'], m);
    }
    for (const doel of ['Dv', 'Amf']) {
        const r = codes(`16:26 Hgl ri ${doel} 193 564 pcc shuttle`);
        assert.ok(r.includes('AMF') && !r.includes('AH'), r.join(' '));
        assert.equal(r.at(-1), 'PS');
    }
    // Andere treinen ri Dvge rijden over de Veluwe
    for (const lading of ['pon', 'Kąty shuttle', 'Rzepin shuttle']) {
        const r = codes(`16:26 Hgl ri Dvge 189 100 ${lading}`);
        assert.ok(r.includes('AMF') && !r.includes('AH'), `${lading}: ${r.join(' ')}`);
    }
    // Uit Zutphen naar Dvge: door naar Bad Bentheim
    for (const m of ['09:19 Ahpr ri Dvge 193 498 pcc shuttle', '09:19 Zp ri Dvge 193 498 pcc shuttle']) assert.equal(codes(m).at(-1), 'BH', m);
});

test('Velperbroek en Presikhaaf: juiste kant van de splitsing', () => {
    const codes = m => analyzeTrajectory(parseMessage(m)).journey.map(s => s.code);
    assert.deepEqual(codes('11:21 Va ri Zp 193 150').slice(0, 3), ['VA', 'AHPR', 'VP']);
    assert.deepEqual(codes('11:21 Ah ri Zv 193 150').slice(0, 4), ['AH', 'AHP', 'VA', 'WTV']);
    assert.ok(!codes('12:18 Ahpr ri Dvge 193 150').includes('AH'));
});

test('diesellijn Zutphen - Hengelo: alleen voor spots op de lijn zelf', () => {
    const codes = m => analyzeTrajectory(parseMessage(m)).journey.map(s => s.code);
    assert.ok(codes('10:00 Hgl ri Zp 193 150').includes('DVGE'));
    assert.deepEqual(codes('10:00 Lc ri Zp 193 150'), ['LC', 'ZP']);
});

test('ri Asd uit het Gooi en door naar het zuiden gaat via Diemen Zuid, niet via Asd', () => {
    const reis = m => analyzeTrajectory(parseMessage(m), { nu: new Date(2026, 5, 10, 14, 0) });
    const codes = a => a.journey.map(s => s.code);
    for (const [trein, doel] of [['katy shuttle', 'MDK'], ['volvo', 'RSD'], ['pcc shuttle', 'PS'], ['rzepin shuttle', 'TBI'], ['containers', 'KFH']]) {
        const a = reis(`vetrokken bh 13:07 ri asd met volle ${trein}`);
        assert.ok(codes(a).includes('DMNZ') && !codes(a).includes('ASD'), trein);
        assert.equal(codes(a).at(-1), doel);
        assert.equal(a.gemeldVia, 'DMNZ');
    }
    // Zonder vervolg, of door naar de westkant, is Asd gewoon Asd
    for (const m of ['13:07 Bh ri Asd RFO 193 150', '13:07 Bh ri Asd RFO met staaltrein']) {
        const a = reis(m);
        assert.ok(codes(a).includes('ASD'), m);
        assert.equal(a.gemeldVia, null);
    }
});

test('Muiderpoort ligt aan twee lijnen: naar Utrecht direct over Amstel', () => {
    assert.deepEqual(route('20:35 Asdm ri Bkl e.v., tractie gemist.').slice(0, 4), ['ASDM', 'ASA', 'DVD', 'ASB']);
    assert.deepEqual(route('20:35 Ut ri Asd').slice(-5), ['ASA', 'ASDM', 'DGRW', 'ODS', 'ASD']);
    assert.ok(route('20:35 Asdm ri Amf').includes('WGMW'), 'naar het Gooi via Watergraafsmeer');
    assert.ok(!route('20:35 Amf ri Asa').includes('ASDM'), 'uit het Gooi niet doorsteken bij Muiderpoort');
});

const via = (van, naar) => findFullTrajectory([van, naar]).stations;

test('aansluitingen liggen op beide lijnen: geen omweg langs het station', () => {
    for (const [van, naar, buur] of [
        ['HMLA', 'UT', 'VTN'], ['UTVR', 'AH', 'UTZA'], ['UTZA', 'AH', 'BNK'], ['BKLA', 'UT', 'MAS'],
        ['MDA', 'GVC', 'ZTMO'], ['VGA', 'EHV', 'VG'], ['TGRA', 'WT', 'GP'], ['APDA', 'ZP', 'KBK'],
        ['RDWA', 'ZD', 'HRPA'], ['HRPA', 'ZD', 'ZD'], ['HRLW', 'MT', 'KMR'], ['COA', 'ZL', 'COETA'],
        ['UHM', 'RD', 'RDA'], ['RDA', 'RD', 'RD'],
    ]) {
        assert.equal(via(van, naar)[1], buur, `${van} ri ${naar}`);
        assert.equal(via(naar, van).at(-2), buur, `${naar} ri ${van}`);
    }
});

test('van zijlijn naar zijlijn keert de trein op het station naast de aansluiting', () => {
    assert.ok(via('HMBV', 'WT').includes('EHV'), 'Venlo - Weert via Eindhoven');
    assert.ok(via('LAR', 'ZL').includes('CO'), 'Laarwald - Zwolle via Coevorden');
    assert.ok(via('HMLBA', 'UT').includes('BKL'), 'Harmelen - Utrecht via Breukelen');
});

test('Amsterdam - Zwolle over de Flevolijn en de Hanzelijn', () => {
    const codes = via('ASD', 'ZL');
    assert.deepEqual(codes.slice(codes.indexOf('WP')),
        ['WP', 'AMPO', 'ALMM', 'ALM', 'ALMP', 'ALMB', 'ALMO', 'LLS', 'DRON', 'ZLSH', 'ZL']);
});

test('vaste stops bij Asdar en Hmla: alleen doordeweeks overdag en richting Woerden', () => {
    const reis = (msg, dag) => analyzeTrajectory(parseMessage(msg), { nu: new Date(2027, 0, dag, 23, 0), spotDatum: new Date(2027, 0, dag) }).journey;
    const wacht = journey => journey.filter(s => s.waitTime).map(s => [s.code, s.waitTime]);
    const duur = (journey, code) => Math.round((journey.find(s => s.code === code).finalTime - journey[0].finalTime) / 60000);
    const MAANDAG = 4, ZATERDAG = 2;

    const overdag = reis('12:14 Amf ri Rtd', MAANDAG);
    assert.deepEqual(wacht(overdag), [['ASDAR', 20], ['HMLA', 8]]);
    assert.ok(Math.abs(duur(overdag, 'WD') - 90) <= 2, `anderhalf uur: ${duur(overdag, 'WD')}`);
    for (const [msg, dag] of [['12:14 Amf ri Rtd', ZATERDAG], ['20:14 Amf ri Rtd', MAANDAG]]) {
        const door = reis(msg, dag);
        assert.deepEqual(wacht(door), [], msg);
        assert.ok(Math.abs(duur(door, 'WD') - 62) <= 2, `${msg}: ${duur(door, 'WD')}`);
    }
    // Vertrekt hij voor achten bij de ArenA, dan wacht hij ook na achten nog in Harmelen
    assert.deepEqual(wacht(reis('19:20 Wp ri Rtd', MAANDAG)), [['ASDAR', 20], ['HMLA', 8]]);
    // Voorbij de ArenA gespot: alleen Harmelen; op de plek zelf geen extra wachttijd
    assert.deepEqual(wacht(reis('12:40 Asdar ri Rtd', MAANDAG)), [['HMLA', 8]]);
    assert.deepEqual(wacht(reis('12:40 Ac ri Rtd', MAANDAG)), [['HMLA', 8]]);
    // Andere richting, van Amsterdam Centraal en uit Utrecht: geen stops
    for (const msg of ['12:00 Rtd ri Amf', '12:40 Asd ri Rtd', '12:00 Amf ri Asd', '12:00 Ut ri Rtd', '12:00 Ut ri Gd']) {
        assert.deepEqual(wacht(reis(msg, MAANDAG)), [], msg);
    }
});
