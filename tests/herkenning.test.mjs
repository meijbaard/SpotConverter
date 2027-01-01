// herkenning.test.mjs — wat er in een bericht herkend is, gerichte
// foutmeldingen, en het aanvullen van een ontbrekende richting.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { updateState } from '../assets/js/state.js';
import { laadTestData } from './helpers/data.mjs';
import { parseMessage } from '../assets/js/parser.js';
import { analyzeTrajectory } from '../assets/js/routing.js';
import { analyseerSpot } from '../assets/js/richting.js';
import { foutDetails, herkendHtml, onderdelen, richtingKeuzes } from '../assets/js/herkenning.js';
import { foutUitleg } from '../assets/js/message.js';
import { geenRouteHtml } from '../assets/js/ui.js';
import { buildDienstregeling, stopTijden } from '../assets/js/dienstregeling.js';

before(() => laadTestData());

const nu = new Date(2027, 2, 10, 13, 10);
const analyse = msg => analyzeTrajectory(parseMessage(msg), { nu });
const kort = msg => Object.fromEntries(onderdelen(analyse(msg)).map(o => [o.label, `${o.staat}:${o.waarde}`]));
const uitleg = msg => { const a = analyse(msg); return foutUitleg(a.reden, a.parsedMessage, foutDetails(a)); };
const berichten = msg => richtingKeuzes(analyse(msg)).map(k => k.bericht);

test('onderdelen: een volledig bericht', () => {
    assert.deepEqual(kort('13:07 Bh ri Asd RFO 193 150 met keteltrein'), {
        Tijd: 'herkend:13:07', Station: 'herkend:Bad Bentheim', Richting: 'herkend:Amsterdam Centraal',
        Vervoerder: 'herkend:RFO', Loc: 'herkend:193 150', Lading: 'herkend:keteltrein'
    });
});

test('onderdelen: ontbreekt, nodig, materieel en losse lok', () => {
    const k = kort('Dv');
    assert.equal(k.Tijd, 'nodig:ontbreekt');
    assert.equal(k.Richting, 'nodig:ontbreekt');
    assert.equal(k.Loc, 'ontbreekt:niet gevonden');
    assert.deepEqual(Object.keys(kort('13:07 Ut ri Amf Plan V')), ['Tijd', 'Station', 'Richting', 'Materieel']);
    assert.equal(kort('13:07 Bh ri Hgl llt 193 150').Lading, 'herkend:losse lok');
});

test('onderdelen: via-station, ook als de trein er pal naast kopmaakt', () => {
    assert.equal(kort('13:07 Hgl ri Dv ri Ah').Via, 'herkend:Deventer');
});

test('alleen een richting: de spotplek ontbreekt', () => {
    const k = kort('13:07 ri Bh RFO');
    assert.equal(k.Station, 'nodig:ontbreekt');
    assert.equal(k.Richting, 'herkend:Bad Bentheim');
    assert.match(uitleg('13:07 ri Bh RFO').titel, /^Waar is de trein richting .* gezien/);
    assert.deepEqual(berichten('13:07 ri Bh RFO'), []);
});

test('niet herkend woord na de richting', () => {
    assert.match(uitleg('13:07 Bh ri Xyz RFO').titel, /„Xyz”/);
    assert.match(uitleg('13:07 Bh > Xyz').titel, /„Xyz”/);
    assert.match(uitleg('13:07 Bh naar Xyz').titel, /„Xyz”/);
    assert.match(uitleg('13:07 Bh ri het westen').titel, /„het westen”/);
    assert.match(uitleg('13:07 ri Bad Bentheim').titel, /^Waar is de trein richting .* gezien/);
    // Een vervoerder of lading na 'ri' is geen verkeerd geschreven station
    assert.equal(uitleg('13:07 Bh ri RFO 193 150').titel, 'De richting ontbreekt');
    assert.equal(uitleg('13:07 Bh ri keteltrein').titel, 'De richting ontbreekt');
});

test('foutmelding noemt de stations', () => {
    assert.match(foutUitleg('geen-verbinding', null, { stations: ['Hengelo', 'Zwolle'] }).tekst, /Hengelo → Zwolle/);
    assert.match(foutUitleg('buiten-netwerk', null, { buiten: ['Ergens'] }).tekst, /^Ergens ligt niet/);
});

test('richtingKeuzes: per kant een plaats, op de juiste plek in het bericht', () => {
    assert.deepEqual(berichten('13:07 Bh RFO 193 150').sort(),
        ['13:07 Bh ri Hgl RFO 193 150', '13:07 Bh ri Rh RFO 193 150']);
    assert.ok(berichten('13:07 Bh ri Xyz RFO').includes('13:07 Bh ri Hgl RFO'));
    assert.ok(berichten('13:07 Bh ri').includes('13:07 Bh ri Hgl'));
    assert.ok(berichten('13:07 Lage Zwaluwe RTB').includes('13:07 Lage Zwaluwe ri Bd RTB'));
    assert.ok(berichten('13:07 Hgl').length >= 2);
    assert.deepEqual(berichten('13:07 Bh ri Asd'), []);
    for (const bericht of [...berichten('13:07 Hgl'), ...berichten('13:07 Amf'), ...berichten('13:07 Ut')]) {
        assert.ok(analyse(bericht).journey, bericht);
    }
});

test('tekst uit het bericht wordt ge-escapet', () => {
    const a = analyse('13:07 Bh ri Xyz "><img src=x onerror=alert(1)>');
    assert.doesNotMatch(herkendHtml(a) + geenRouteHtml(a), /<img/);
});

test('stopTijden: wachten, kopmaken en allebei', () => {
    const finalTime = new Date(2027, 2, 10, 15, 43);
    assert.equal(stopTijden({ finalTime }), null);
    assert.deepEqual(stopTijden({ finalTime, waitTime: 15 }), { aankomst: '15:28', vertrek: '15:43' });
    assert.deepEqual(stopTijden({ finalTime, kopmaken: true, kopMinuten: 35 }), { aankomst: '15:43', vertrek: '16:18' });
    assert.deepEqual(stopTijden({ finalTime, waitTime: 15, kopmaken: true, kopMinuten: 35 }), { aankomst: '15:28', vertrek: '16:18' });
});

test('dienstregeling en tijdlijn gebruiken dezelfde aankomst en vertrek', () => {
    const a = analyse('13:07 Hgl ri Dv ri Ah');
    const kop = a.journey.find(s => s.kopmaken);
    const { aankomst, vertrek } = stopTijden(kop);
    const rijen = buildDienstregeling(a, nu).rijen.filter(r => r.code === kop.code);
    assert.deepEqual(rijen.map(r => [r.type, r.tijd]), [['A', aankomst], ['V', vertrek]]);
});

test('ri, naar of > dat niet bij het station hoort, maakt de spotplek geen richting', () => {
    for (const msg of ['Trein naar huis 13:07 Bh RFO', '> Jan: 13:07 Bh RFO', 'RFO 193 150 richting onbekend 13:07 Bh',
        '13:07 Bh RFO <Dit bericht is bewerkt>\nMooie keteltrein', '<Dit bericht is bewerkt> Bh 13:07 RFO']) {
        assert.equal(kort(msg).Station, 'herkend:Bad Bentheim', msg);
        assert.equal(kort(msg).Richting, 'nodig:ontbreekt', msg);
        assert.equal(uitleg(msg).titel, 'De richting ontbreekt', msg);
        assert.equal(berichten(msg).length, 2, msg);
    }
    assert.match(berichten('13:07 Bh RFO <Dit bericht is bewerkt>\nMooie keteltrein').join(), /Bh ri Hgl RFO <Dit/);
});

test('een richting buiten het netwerk: de spotplek ontbreekt nog steeds', () => {
    assert.match(uitleg('13:07 ri Leuven RFO').titel, /^Waar is de trein richting .* gezien/);
});

test('alleen een richting: ook zonder "ri" geen geschatte route vanaf dat station', () => {
    const { model } = JSON.parse(readFileSync(new URL('../richtingkennis.json', import.meta.url), 'utf8'));
    updateState('richtingkennis', model);
    try {
        assert.ok(analyseerSpot(parseMessage('13:07 Bh RFO 193 PCC'), { nu }).richtingSchatting, 'model schat hier wel');
        assert.equal(analyseerSpot(parseMessage('Trein naar Bh 13:07 RFO 193 PCC'), { nu }).journey, null);
        const [, , richting] = onderdelen(analyseerSpot(parseMessage('Trein naar huis 13:07 Bh RFO 193 PCC'), { nu }));
        assert.equal(richting.noot, 'geschat');
        // De gemelde richting is niet herkend: dan niet de andere kant op gokken
        assert.equal(analyseerSpot(parseMessage('13:07 Bh naar Duitsland RFO 193 PCC'), { nu }).journey, null);
    } finally {
        updateState('richtingkennis', null);
    }
});

test('samengestelde namen en letters met accenten blijven heel', () => {
    for (const [naam, rest] of [['Łódź', ' RFO'], ['Bergen op Zoom', ' RFO'], ['Hoek van Holland', ' RFO'], ["'s-Gravendeel", ' RFO']]) {
        assert.equal(uitleg(`13:07 Bh ri ${naam}${rest}`).titel, `„${naam}” is niet herkend als station`);
        assert.ok(berichten(`13:07 Bh ri ${naam}${rest}`).includes(`13:07 Bh ri Hgl${rest}`), naam);
    }
});

test('aanvullen laat lading en materieel na ri staan', () => {
    for (const rest of ['Plan V', "Mat '64", 'Hondekop', 'Unit cargo', 'Poznań shuttle RFO', 'Kąty RFO']) {
        assert.ok(berichten(`13:07 Bh ri ${rest}`).includes(`13:07 Bh ri Hgl ${rest}`), rest);
    }
});

test('aanvullen laat de rest van de zin en een naam uit twee woorden heel', () => {
    assert.ok(berichten('13:07 Bh ri Polen van RFO 193 150').includes('13:07 Bh ri Hgl van RFO 193 150'));
    assert.ok(berichten('13:07 Bh ri Polen op spoor 3 RFO').includes('13:07 Bh ri Hgl op spoor 3 RFO'));
    assert.ok(berichten('13:07 Utrecht Centraal RFO').every(b => b.startsWith('13:07 Utrecht Centraal ri ')));
    assert.ok(berichten('13:07 Utrecht Centraal RFO').length);
});

test('spotplek twee keer genoemd: de knoppen blijven', () => {
    assert.equal(berichten('13:07 Bh RFO, Bh is druk').length, 2);
});

test('onbekende richting met een via-station: het via-station is niet de richting', () => {
    const k = kort('13:07 Bh ri Den Haag via Hgl');
    assert.equal(k.Richting, 'let-op:„Den Haag”');
    assert.equal(k.Via, 'herkend:Hengelo');
    for (const msg of ['13:07 Dv ri Polen (Bh) RFO', '13:07 Hgl Bh RFO 193 150 naar verwachting 15 min later']) {
        assert.equal(kort(msg).Richting, 'herkend:Bad Bentheim', msg);
        assert.equal(kort(msg).Via, undefined, msg);
    }
});

test('een land als richting staat als richting in de rij, niet als onbekend woord', () => {
    const rij = msg => Object.fromEntries(onderdelen(analyseerSpot(parseMessage(msg), { nu })).map(o => [o.label, `${o.staat}:${o.waarde}`]));
    assert.equal(rij('13:07 Bh ri NL RFO').Richting, 'herkend:NL');
    assert.equal(rij('13:07 Hgl ri Duitsland RFO').Richting, 'herkend:Duitsland');
    assert.ok(analyseerSpot(parseMessage('13:07 Hgl ri Duitsland RFO'), { nu }).journey);
    // Alleen een land: dan ontbreekt de spotplek
    const alleen = analyseerSpot(parseMessage('13:07 ri NL RFO'), { nu });
    assert.equal(alleen.journey, null);
    assert.equal(rij('13:07 ri NL RFO').Station, 'nodig:ontbreekt');
});

test('onderdelen: "uit Bh" staat erbij als herkomst, niet als via-station', () => {
    const delen = onderdelen(analyse('13:07 Hgl ri Amf uit Bh RFO 193 150'));
    assert.match(delen.find(d => d.label === 'Komt uit').waarde, /Bentheim/);
    assert.equal(delen.some(d => d.label === 'Via'), false);
});
