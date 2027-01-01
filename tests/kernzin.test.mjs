// kernzin.test.mjs — het antwoord in één zin op Radar en Patronen, en wat
// daarbij hoort: het verwachtingsbord, de grenswaarschuwing en de bronregel.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { laadTestData } from './helpers/data.mjs';
import { analyseRadar, radarKernzin, verdeelTreinen } from '../assets/js/radar.js';
import { besteDagen, bordKernzin, verwachtVandaag, werkOpBord } from '../assets/js/bord.js';
import { bronregelHtml, doelKaartHtml, margeInDoelkaart } from '../assets/js/weergave.js';
import { routeNotitiesHtml } from '../assets/js/ui.js';
import { analyzeTrajectory } from '../assets/js/routing.js';
import { parseMessage } from '../assets/js/parser.js';
import { vindDoel } from '../assets/js/message.js';

before(() => laadTestData());

const om = (u, m) => new Date(2027, 2, 10, u, m); // een woensdag
const zin = (chat, doel, naam, nu) => radarKernzin(verdeelTreinen(analyseRadar(chat, nu), doel, nu), naam);
const VL = '13:08 Vl ri Ehv RTB 193 726';
const VL2 = '13:23 Vl ri Ehv RFO 193 150';

test('radar: zonder doelstation de eerstvolgende trein', () => {
    assert.match(zin(VL, null, '', om(13, 9)), /^1 trein onderweg, om 13:\d\d in .+\.$/);
    assert.match(zin(`${VL}\n${VL2}`, null, '', om(13, 24)), /^2 treinen onderweg, de eerste om 13:\d\d in .+\.$/);
});

test('radar: met doelstation wie daar als eerste langskomt', () => {
    assert.equal(zin(VL, 'EHV', 'Eindhoven', om(13, 20)), '1 trein komt nog langs Eindhoven, om 13:46.');
    assert.equal(zin(`${VL2}\n${VL}`, 'EHV', 'Eindhoven', om(13, 24)), '2 treinen komen nog langs Eindhoven, de eerste om 13:46.');
    assert.equal(zin(VL, 'EHV', 'Eindhoven', om(13, 50)), '1 trein komt nog langs Eindhoven; die werd om 13:46 verwacht en kan elk moment komen.');
    assert.equal(zin(VL, 'BRN', 'Baarn', om(13, 20)), 'Geen van deze treinen komt nog langs Baarn. Wel onderweg: 1 trein.');
});

test('radar: trein aan de grens gespot: op zijn vroegst', () => {
    assert.match(zin('13:07 Bh ri Asd RFO 193 150', 'BRN', 'Baarn', om(13, 10)), /langs Baarn, op zijn vroegst om \d\d:\d\d\.$/);
});

test('radar: niets meer onderweg', () => {
    assert.equal(zin(VL, null, '', om(18, 0)), 'Geen van deze treinen is nog onderweg.');
    assert.equal(zin(VL, 'EHV', 'Eindhoven', om(18, 0)), 'Geen van deze treinen komt nog langs Eindhoven.');
});

test('radar: onbekende richting is niet hetzelfde als niet onderweg', () => {
    const los = '13:08 Vl RTB 193 726';
    assert.equal(zin(los, null, '', om(13, 10)), 'Geen trein met een bekende route is nog onderweg. Van 1 trein is de richting onbekend.');
    assert.equal(zin(los, 'EHV', 'Eindhoven', om(13, 10)), 'Geen trein met een bekende route komt nog langs Eindhoven. Van 1 trein is de richting onbekend.');
});

test('radar: een te late trein op het doorgetrokken stuk houdt zijn voorbehoud', () => {
    const t = { doorkomst: { time: '15:15', overMinuten: -5, aanname: true } };
    assert.match(radarKernzin({ langs: [t], onderweg: [] }, 'Amersfoort'), /kan elk moment komen, als hij doorrijdt\.$/);
});

const P = {
    _comment: 'tekst, geen patroon',
    a: { name: 'A', kans: [0, 0, 60, 0, 0, 0, 0], vensters: [{ van: '17:00', tot: '21:00' }, { van: '07:00', tot: '09:00' }], commonRouteCodes: ['AMF', 'DV', 'HGL', 'BH'] },
    b: { name: 'B', kans: [0, 10, 50, 24, 0, 0, 30], vensters: [{ van: '08:00', tot: '12:00' }], commonRouteCodes: ['VL', 'EHV'] },
    c: { name: 'C', kans: [0, 0, 0, 0, 0, 0, 50], vensters: [{ van: '22:00', tot: '02:00' }] },
    d: { name: 'D', vensters: [{ van: '08:00', tot: '12:00' }] } // niet gemeten: nooit op het bord
};
const bord = (d) => bordKernzin(verwachtVandaag(P, d));

test('bord: kernzin volgt de klok', () => {
    assert.equal(bord(om(8, 30)), 'Vandaag rijden doorgaans 2 vaste treinen. Nu mogelijk onderweg: A en B.');
    assert.equal(bord(om(6, 0)), 'Vandaag rijden doorgaans 2 vaste treinen. Vanaf 07:00: A.');
    assert.equal(bord(om(13, 0)), 'Vandaag rijden doorgaans 2 vaste treinen. Vanaf 17:00: A.');
    assert.equal(bord(om(22, 0)), 'Vandaag rijden doorgaans 2 vaste treinen. Hun gebruikelijke tijden zijn voor vandaag voorbij.');
    assert.equal(bord(new Date(2027, 2, 11, 9, 0)), 'Voor vandaag zijn geen vaste treinen bekend.');
    assert.match(bord(new Date(2027, 2, 14, 23, 0)), /Nu mogelijk onderweg: C\.$/);
    assert.deepEqual(verwachtVandaag(P, om(9, 0)).map(p => p.name), ['A', 'B']);
    // zondag: C geregeld, B alleen misschien
    assert.match(bord(new Date(2027, 2, 14, 23, 0)), /^Vandaag rijdt doorgaans 1 vaste trein, en misschien nog 1\./);
    assert.deepEqual(besteDagen(P.b), [['woensdag', 50], ['zondag', 30]]);
});

test('bord: alleen werk op de route van een verwachte trein', () => {
    const werk = (titel, stations, van = om(1, 0), tot = om(23, 0)) => ({ titel, stations, van: van.toISOString(), tot: tot.toISOString() });
    const lijst = [
        werk('Utrecht - Leiden', ['UT', 'WD', 'LEDN']),
        werk('Almelo - Hengelo', ['AML', 'AMRI', 'BN', 'HGL']), // tussenstations van de route van A
        werk('Vorige week', ['AML', 'HGL'], new Date(2027, 2, 1), new Date(2027, 2, 3)),
        werk('Randstation', ['AMF', 'UT'])
    ];
    const raak = werkOpBord(lijst, verwachtVandaag(P, om(9, 0)), om(9, 0));
    assert.deepEqual(raak.map(w => [w.titel, w.treinen]), [['Almelo - Hengelo', ['A']]]);
});

test('grenswaarschuwing: één keer, in de doelkaart of anders in de tijdlijn', () => {
    const a = analyzeTrajectory(parseMessage('13:07 Bh ri Asd RFO 193 150'), { nu: om(13, 10) });
    assert.ok(a.grensmarge);
    for (const doel of ['BRN', 'HGL', null, 'BH', 'EHV']) {
        const metMarge = !margeInDoelkaart(a, vindDoel(a, doel).index);
        const samen = doelKaartHtml(a, doel, { nu: om(13, 10) }) + routeNotitiesHtml(a, { metMarge });
        assert.equal(samen.split('kan in Bad Bentheim blijven staan').length - 1, 1, `doel ${doel}`);
    }
});

test('bronregel: peildatum uit het bestand, oud of afwezig wordt gemeld', () => {
    assert.match(bronregelHtml(om(4, 0).toISOString(), om(12, 0)), /bijgewerkt op 10 maart\./);
    assert.match(bronregelHtml(om(4, 0).toISOString(), new Date(2027, 2, 20)), /10 maart \(mogelijk verouderd\)/);
    assert.match(bronregelHtml(new Date(2026, 11, 31, 12).toISOString(), new Date(2027, 0, 1)), /31 december 2026/);
    for (const leeg of [null, 'onzin']) assert.match(bronregelHtml(leeg), /nu niet beschikbaar/);
});

test('index.html: div, section en details sluiten netjes', () => {
    const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8').replace(/<!--[\s\S]*?-->/g, '');
    const open = [];
    for (const [, slot, naam] of html.matchAll(/<(\/?)(div|section|details|main|footer|header|nav)\b[^>]*>/g)) {
        if (slot) assert.equal(open.pop(), naam); else open.push(naam);
    }
    assert.deepEqual(open, []);
});
