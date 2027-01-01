import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { laadTestData } from './helpers/data.mjs';
import { parseMessage } from '../assets/js/parser.js';

before(() => laadTestData());

test('gouden formule: tijd, station, richting, vervoerder, loc, lading', () => {
    const p = parseMessage('13:07 Bh ri Asd RFO 193 150 met keteltrein');
    assert.equal(p.timestamp, '13:07');
    assert.deepEqual(p.routeCodes, ['BH', 'ASD']);
    assert.equal(p.carrier, 'RFO');
    assert.equal(p.locomotive, '193 150');
    assert.equal(p.cargo, 'ketel');
    assert.equal(p.hasDirectionMarker, true);
});

test('tijd na station en kleine letters', () => {
    const p = parseMessage('utm 11:15 ri Amf');
    assert.equal(p.timestamp, '11:15');
    assert.deepEqual(p.routeCodes, ['UTM', 'AMF']);
});

test('spottersalias: rh wordt Rheine (RHEINE)', () => {
    const p = parseMessage('10:30 rh ri Amf 189 024');
    assert.deepEqual(p.routeCodes, ['RHEINE', 'AMF']);
    assert.equal(p.locomotive, '189 024');
});

test('voluit geschreven Salzbergen wordt SBG', () => {
    const p = parseMessage('10:30 Salzbergen ri Amf');
    assert.deepEqual(p.routeCodes, ['SBG', 'AMF']);
});

test('locnummer 189 024 wordt niet gekaapt door serie 18', () => {
    const p = parseMessage('12:00 Amf ri Dv 189 024');
    assert.equal(p.locomotive, '189 024');
});

test('losse lok en belading', () => {
    assert.equal(parseMessage('10:00 Amf ri Ut llt 193 726').llt, true);
    assert.equal(parseMessage('10:00 Amf ri Asd shuttle badl 193 726').belading, 'badl');
});

test("museummaterieel: Plan V, Mat '54, Mat '64, Mat '24, Hondekop", () => {
    assert.equal(parseMessage('11:15 utm ri Amf Plan V').stock, 'Plan V');
    assert.equal(parseMessage("11:15 utm ri Ut Mat '54").stock, "Mat '54");
    assert.equal(parseMessage('11:15 utm ri Amf mat 64').stock, "Mat '64");
    assert.equal(parseMessage("Utm 11:15 mat '24 ri apd").stock, "Mat '24");
    assert.equal(parseMessage('11:15 utm ri Amf hondekop').stock, 'Hondekop');
});

test("Mat '64 wordt niet als loc-serie 6400 gelezen", () => {
    const p = parseMessage('12:00 utm ri Amf mat 64');
    assert.equal(p.locomotive, null);
});

test('kopmaken en extrapolatie-markers', () => {
    assert.equal(parseMessage('11:21 Dvge maakt kop en vertrekt ri Zp').kopmaken, true);
    assert.equal(parseMessage('10:00 Amf ri Asd e.v. 193 726').extrapolate, true);
    assert.equal(parseMessage('10:00 Asdm ri Bkl e.v., tractie gemist.').extrapolate, true, 'leesteken erachter');
});

test('shuttlenaam voor het groepsbericht', () => {
    const p = parseMessage('10:00 Amf ri Bkl Katy shuttle 193 726');
    assert.equal(p.cargo, 'container');
    assert.match(p.cargoRaw, /shuttle/i);
});

test('stopwoorden worden geen stationscode', () => {
    const p = parseMessage('10:00 trein staat op en in de wacht bij Amf');
    assert.ok(!p.routeCodes.includes('EN'));
    assert.ok(!p.routeCodes.includes('OP'));
    assert.ok(p.routeCodes.includes('AMF'));
});

test('korte woord-codes matchen alleen exact geschreven (g, o, na, als)', () => {
    const p = parseMessage('10:00 hij ging na aankomst als eerste weg o zo snel bij Amf');
    assert.deepEqual(p.routeCodes, ['AMF']);
});

test('codes blijven herkend achter leestekens en schuine strepen', () => {
    const p = parseMessage('10:00 Amf. ri Asd/Zd');
    assert.ok(p.routeCodes.includes('AMF'));
    assert.ok(p.routeCodes.includes('ASD'));
});

// --- v5.3.0: formaten uit de chatanalyse (14 maanden groepsberichten) ---

test('tijdnotaties: 19.33, 11;45 en 11h23 worden herkend', () => {
    assert.equal(parseMessage('19.33 Amf ri Dv 193 726').timestamp, '19:33');
    assert.equal(parseMessage('11;45 Amf ri Dv 193 726').timestamp, '11:45');
    assert.equal(parseMessage('11h23 Amf ri Dv 193 726').timestamp, '11:23');
});

test('locnummer wordt nooit als tijd gelezen', () => {
    assert.equal(parseMessage('Amf ri Dv 193.150 met ketels').timestamp, null);
});

test('nieuwe locseries: 383, 386, 194 en RFO 1829', () => {
    assert.equal(parseMessage('10:00 Amf ri Bh CDC 383 017 met staaltrein').locomotive, '383 017');
    assert.equal(parseMessage('10:00 Amf ri Bh Metrans 386 034 met containers').locomotive, '386 034');
    assert.equal(parseMessage('11:52 RSN richting Bh RTB Cargo 194 174 met containers').locomotive, '194 174');
    assert.equal(parseMessage('12:15 Wdn ri Dv RFO 1829 met staaltrein').locomotive, '1829');
});

test('NVR-prefix 6193 190 wordt serie 193', () => {
    assert.equal(parseMessage('09:44 Amf ri Bh DPB 6193 190 met keteltrein').locomotive, '193 190');
});

test('onbekend locnummer (193 xxx) en Duitse schrijfwijze (193er)', () => {
    assert.equal(parseMessage('10:46 Hon ri Bh DBC 193xxx met ketels').locomotive, '193 xxx');
    assert.equal(parseMessage('11:02 Bn ri Aml Rtbc 193er met pcc').locomotive, '193');
});

test('dubbele tractie met plus', () => {
    const p = parseMessage('13:15 Hgl ri Dv Rfo 193 901 + 193-947 met keteltrein');
    assert.equal(p.locomotive, '193 901 + 193 947');
});

test('nieuwe vervoerders: Metrans, ERS, ELL en RTB Cargo', () => {
    assert.equal(parseMessage('10:00 Amf ri Bh Metrans 386 034').carrier, 'MTR');
    assert.equal(parseMessage('10:00 Amf ri Bh ERS 189 201 met containers').carrier, 'ERS');
    assert.equal(parseMessage('10:00 Amf ri Bh ELL 193 955 llt').carrier, 'ELL');
});

test('RTB als vervoerder wordt geen station Rotterdam Blaak', () => {
    const p = parseMessage('Om 11:52 RTB Cargo 194 174 met containers door RSN richting Bh');
    assert.equal(p.routeCodes[0], 'RSN');
    assert.equal(p.routeCodes.at(-1), 'BH');
    assert.ok(!p.routeCodes.includes('RTB'));
});

test('voluit geschreven richting: ri Hengelo en richting Bh', () => {
    const p = parseMessage('11:00 Wdn ri Hengelo 186 942 met containers');
    assert.deepEqual(p.routeCodes, ['WDN', 'HGL']);
});

test('ric als richtingswoord', () => {
    const p = parseMessage('12:02 door Ut ric Tbi 193 726 met ketels');
    assert.equal(p.hasDirectionMarker, true);
    assert.ok(p.routeCodes.includes('TBI'));
});

test('nieuwe ladingen: graan, gas, kalk en unit cargo', () => {
    assert.equal(parseMessage('10:00 Amf ri Bh LTE 193 933 met graantrein').cargo, 'graan');
    assert.equal(parseMessage('10:00 Amf ri Bh 193 321 met gasketels').cargo, 'gas');
    assert.equal(parseMessage('10:00 Amf ri Bh 193 321 met kalktrein').cargo, 'kalk');
    assert.equal(parseMessage('10:46 Hon ri Bh DBC 193 034 met uc Onnen').cargo, 'uc');
    for (const tekst of ['MVV', 'mvv trein', 'militair vervoer']) { // militair vervoer
        const p = parseMessage(`10:00 Amf ri Bh DBC 193 321 ${tekst}`);
        assert.deepEqual([p.cargo, p.routeCodes], ['militair', ['AMF', 'BH']], tekst);
    }
});

test('UC Onnen krijgt een eigen naam in het groepsbericht', () => {
    assert.equal(parseMessage('10:46 Hon ri Bh DBC 193 034 met uc Onnen').cargoRaw, 'UC Onnen');
});

test('spottersalias Amfge en ri NL', () => {
    assert.ok(parseMessage('15:24 aankomst Amfge 6418 met buffers').routeCodes.includes('AMFGE'));
    const nl = parseMessage('17:31 Salzbergen 193 321 met staaltrein ri NL');
    assert.equal(nl.routeCodes.at(-1), 'BH');
});

test('vrije-veldlocatie: Nieuwedijk (hon-Dvc) ri Bh start bij Holten', () => {
    const p = parseMessage('Nieuwedijk (hon-Dvc) DBC 193xxx met uc Onnen Ri bh 10:46');
    assert.equal(p.routeCodes[0], 'HON');
    assert.ok(!p.routeCodes.includes('DVC'));
    assert.equal(p.timestamp, '10:46');
});

test('vrije-veldlocatie: bn/hgl ri aml start bij Borne', () => {
    const p = parseMessage('11:02 bn/hgl Rtbc 193er+ Pcc shuttle ri aml');
    assert.equal(p.routeCodes[0], 'BN');
    assert.ok(!p.routeCodes.includes('HGL'));
});

test('paar áchter ri blijft gewoon twee richtingen (Asd/Zd)', () => {
    const p = parseMessage('10:00 Amf. ri Asd/Zd');
    assert.ok(p.routeCodes.includes('ASD'));
    assert.ok(p.routeCodes.includes('ZD'));
});

test('veldplaatsen langs de Bentheimroute: De Lutte, Gildehaus, Deurningen, Zenderen, Schüttorf', () => {
    const codes = m => parseMessage(m).routeCodes;
    assert.deepEqual(codes('10:00 de lutte ri Hgl RFO 193 150'), ['LUTTE', 'HGL']);
    assert.deepEqual(codes('10:00 Gildehaus ri Bh'), ['GI', 'BH']);
    assert.deepEqual(codes('10:00 Deurningen ri Hgl'), ['DEURNINGEN', 'HGL']);
    assert.deepEqual(codes('10:00 Zenderen ri Aml'), ['ZDR', 'AML']);
    assert.deepEqual(codes('10:00 Twello ri Dv'), ['TWL', 'DV']);
    assert.deepEqual(codes('10:00 Teuge ri Apd'), ['TUG', 'APD']);
    assert.deepEqual(codes('10:00 Assel ri Amf'), ['ASL', 'AMF']);
    assert.deepEqual(codes('10:00 Bathmen ri Dv'), ['BTH', 'DV']);
    assert.deepEqual(codes('10:00 Dijkerhoek ri Bh'), ['DIJKERHOEK', 'BH']);
    assert.deepEqual(codes('10:00 Willemsdorp ri Kfh DBC 189 024'), ['WLD', 'KFH']);
    assert.deepEqual(codes('10:00 Wld ri Bd'), ['WLD', 'BD']);
    assert.deepEqual(codes('10:00 Bh ri Amf, 11:00 door Dijkerhoek'), ['BH', 'AMF'], 'onderweg is een toelichting');
    assert.deepEqual(codes('10:00 Bh ri Barneveld RFO 193 150'), ['BH', 'BNC']);
    assert.deepEqual(codes('10:00 Harselaar ri Amf'), ['BNVA', 'AMF']);
    assert.deepEqual(codes('10:00 Schüttorf ri Bh'), ['SCHUTTORF', 'BH']);
    assert.deepEqual(codes('10:00 Bh ri Hgl, 10:12 door De Lutte'), ['BH', 'HGL'], 'toelichting is geen via-punt');
});

test('pon is lading, behalve als plaats bij ri; vervoerders en ladingwoorden zijn geen station', () => {
    const codes = m => parseMessage(m).routeCodes;
    assert.deepEqual(codes('10:30 Amf ri Bh DBC 189 100 pon'), ['AMF', 'BH']);
    assert.deepEqual(codes('10:30 Bh ri Pon DBC 189 100'), ['BH', 'AMFGE']);
    assert.deepEqual(codes('10:30 Pon ri Bh DBC 189 100'), ['AMFPON', 'BH']);
    assert.deepEqual(codes('10:30 Amfge ri Amfpon DBC 6418'), ['AMFGE', 'AMFPON']);
    assert.deepEqual(codes('10:30 Hgl RXP met zand'), ['HGL']);
    assert.deepEqual(codes('10:30 Hgl ri Bh RTB met ketels'), ['HGL', 'BH']);
    assert.deepEqual(codes('10:30 Rtb ri Rtd 193 150'), ['RTB', 'RTD']);
    assert.deepEqual(codes('za 10:30 Hgl ri Bh'), ['HGL', 'BH']);
});

test('vervoerders, afkortingen en gewone woorden zijn geen station', () => {
    const codes = m => parseMessage(m).routeCodes;
    for (const staart of ['DB 193 150', 'DB Cargo 193 150', 'NS 1700', 'BR 193 150', 'br 189 050', 'DT 193 150', '193 150 DT',
        '193 150 BR', 'ES 64', 'GV', '193 150 vs 189 050', 'PS mooie trein', '193 150 Was te laat', '193 150. Op tijd. Na de wissel',
        '193 150 En hij had vertraging', 'wit met logo', 'LNG', '193 150 Ma']) {
        assert.deepEqual(codes(`10:00 Hgl ri Amf ${staart}`), ['HGL', 'AMF'], staart);
    }
    assert.deepEqual(codes('Op 10:00 En Hgl ri Amf 193 150 Na'), ['HGL', 'AMF']);
    assert.deepEqual(codes('Za 10:00 Hgl ri Amf 193 150'), ['HGL', 'AMF']);
    assert.deepEqual(codes('10:00 DB 193 150 Hgl ri Amf'), ['HGL', 'AMF']);
    assert.deepEqual(codes('10:00 BR 193 150 door Hgl ri Amf'), ['HGL', 'AMF']);
    assert.deepEqual(codes('10:00 Hgl 193 150 DT ri Amf'), ['HGL', 'AMF']);
    assert.equal(parseMessage('Op 10:00 Hgl ri Amf').spotLocation.code, 'HGL');
    assert.equal(parseMessage('10:00 Hgl ri Amf DB 193 150').carrier, 'DBC');
    assert.equal(parseMessage('10:00 Db ri Ut 193 150').carrier, null);
});

test('dezelfde codes blijven station waar ze als plaats staan', () => {
    const codes = m => parseMessage(m).routeCodes;
    assert.deepEqual(codes('13:08 Br ri Ehv 193 150'), ['BR', 'EHV']);
    assert.deepEqual(codes('13:08 Br 193 150 ri Ehv'), ['BR', 'EHV']);
    assert.deepEqual(codes('13:08 BR ri Vl'), ['BR', 'VL']);
    assert.deepEqual(codes('13:08 Ehv ri Br 193 150'), ['EHV', 'BR']);
    assert.deepEqual(codes('10:00 Db ri Ut DB 193 150'), ['DB', 'UT']);
    assert.deepEqual(codes('10:00 Ut ri DB 193 150'), ['UT', 'DB']);
    assert.deepEqual(codes('10:00 Hgl > Es 193 150'), ['HGL', 'ES']);
    assert.deepEqual(codes('7:22 Rsn ri Dvge-Ah-BR. Gaten in de trein'), ['RSN', 'DVGE', 'AH', 'BR']);
    assert.deepEqual(codes('9:02 Dvge ri Zp-Ah-Ps'), ['DVGE', 'ZP', 'AH', 'PS']);
    assert.deepEqual(codes('10:00 Hrt - Br ri Vl'), ['BR', 'VL']);
    assert.deepEqual(codes('10:00 Na ri Emn'), ['NA', 'EMN']);
    assert.deepEqual(codes('10:00 Ehv via Br ri Vl'), ['EHV', 'BR', 'VL']);
    assert.deepEqual(codes('10:00 Br 193 150'), ['BR']);
    assert.deepEqual(codes('10:00 Dt'), ['DT']);
});

test('voluit geschreven plaatsen tellen vooraan en na ri, niet in een treinnaam', () => {
    const codes = m => parseMessage(m).routeCodes;
    assert.deepEqual(codes('10:00 Roosendaal ri Venlo 193 150'), ['RSD', 'VL']);
    assert.deepEqual(codes('10:00 Den Bosch ri Lage Zwaluwe 193 150'), ['HT', 'ZLW']);
    assert.deepEqual(codes('10:00 Hgl ri Bh 193 150 Rotterdam shuttle'), ['HGL', 'BH']);
    assert.deepEqual(codes('10:00 Wgmn ri Bh 193 150'), ['WGM', 'BH']);
});

test('spotplekken Koppelpoort, Eempolder en Olst', () => {
    const codes = m => parseMessage(m).routeCodes;
    assert.deepEqual(codes('10:00 Koppelpoort ri Bh 193 150'), ['KOPPELPOORT', 'BH']);
    assert.deepEqual(codes('10:00 Eempolder ri Amf 193 150'), ['EEMPOLDER', 'AMF']);
    assert.deepEqual(codes('10:00 Weideweg ri Amf 193 150'), ['EEMPOLDER', 'AMF']);
    assert.deepEqual(codes('10:00 Olst ri Zl 193 150'), ['OST', 'ZL']);
    assert.deepEqual(codes('10:00 Amf (Koppelpoort) ri Bh 193 150'), ['AMF', 'BH']);
});

const lees = bericht => {
    const p = parseMessage(bericht);
    return [p.timestamp, p.routeCodes.join('>'), p.herkomst];
};

test('rollen: herkomst en terloops genoemde stations horen niet in de route', () => {
    for (const [bericht, route, herkomst] of [
        ['13:07 Hgl ri Amf uit Bh RFO 193 150', 'HGL>AMF', 'BH'],
        ['13:07 Hgl RFO 193 150 van Bh naar Kfh', 'HGL>KFH', 'BH'],
        ['Van Bh ri Amf 13:07 Hgl RFO 193 150', 'HGL>AMF', 'BH'],
        ['13:07 Hgl vanuit Rotterdam ri Bh', 'HGL>BH', 'RTD'],
        ['13:07 Hgl ri Amf, om 14:10 in Dv', 'HGL>AMF', null],
        ['13:07 Hgl ri Amf wordt ingehaald in Dv', 'HGL>AMF', null],
        ['Ri Bh 13:07 Hgl RFO 193 150', 'HGL>BH', null]
    ]) assert.deepEqual(lees(bericht), ['13:07', route, herkomst], bericht);
});

test('rollen: via staat vóór de richting, en een herkomst zonder spotplek is de spotplek', () => {
    assert.equal(lees('13:07 Bh ri Kfh via Dv en Amf')[1], 'BH>DV>AMF>KFH');
    assert.equal(lees('13:07 Bh via Dv ri Amf')[1], 'BH>DV>AMF');
    assert.deepEqual(lees('Vertrokken uit Dvge 13:07 ri Amf'), ['13:07', 'DVGE>AMF', null]);
    // Aaneengeschreven richtingen en een tweede 'ri' blijven allemaal route
    assert.equal(lees('13:07 Bh ri Dvge-Ah-Kfh')[1], 'BH>DVGE>AH>KFH');
    assert.equal(lees('13:07 Zwd ri Kfh ri Gdm')[1], 'ZWD>KFH>GDM');
});

test('tijden zonder teken ertussen of met een u, maar geen locnummer als tijd', () => {
    for (const b of ['13.07u Hgl ri Amf', '13:07uur Hgl ri Amf', '1307 Hgl ri Amf', 'Hgl 1307u ri Amf', '13u07 Hgl ri Amf']) assert.equal(lees(b)[0], '13:07', b);
    for (const b of ['1829 Hgl ri Amf', 'Hgl ri Amf 1303', '193 150 Hgl ri Amf']) assert.equal(lees(b)[0], null, b);
});

test('richting met een pijl, r.i., ri: of rtg', () => {
    for (const ri of ['->', '→', 'r.i.', 'ri:', 'rtg', 'naar']) {
        const p = parseMessage(`13:07 Hgl ${ri} Amf RFO 193 150`);
        assert.deepEqual([p.routeCodes.join('>'), p.hasDirectionMarker], ['HGL>AMF', true], ri);
        assert.equal(p.originalMessage, `13:07 Hgl ${ri} Amf RFO 193 150`);
    }
});

test('ladingen op woordstam, extra locseries en vervoerders', () => {
    const p = tekst => parseMessage(`13:07 Hgl ri Amf ${tekst}`);
    for (const [tekst, soort] of [['ketelwagens', 'ketel'], ['containerwagens', 'container'], ['met kolen', 'bulk'], ['autotrein', 'auto'], ['huckepack', 'trailer']]) assert.equal(p(tekst).cargo, soort, tekst);
    for (const [tekst, loc] of [['E186 942', '186 942'], ['BR193 150', '193 150'], ['BR 232 109', '232 109'], ['145 023', '145 023'], ['met 145 wagens', null]]) assert.equal(p(tekst).locomotive, loc, tekst);
    assert.equal(p('Rotterdam Rail Feeding').carrier, 'RRF');
    assert.deepEqual(parseMessage('Rotterdam Rail Feeding 13:07 Hgl ri Amf').routeCodes, ['HGL', 'AMF']);
    assert.equal(p('CD Cargo').carrier, 'CDC');
    assert.deepEqual(parseMessage('13:07 constructor Hgl ri Amf').routeCodes, ['HGL', 'AMF']);
});

test('de Osnabrück-shuttle is de Nosta, Osnabrück als richting niet', () => {
    for (const naam of ['Osnabrück shuttle', 'osnabruck-shuttle', 'Nosta shuttle']) {
        const p = parseMessage(`13:07 Bh ri Amf RTB 193 515 ${naam}`);
        assert.deepEqual([p.cargo, p.cargoRaw], ['container', 'Nosta shuttle'], naam);
    }
    assert.notEqual(parseMessage('13:07 Amf ri Osnabrück RTB 193 515 containers').cargoRaw, 'Nosta shuttle');
});
