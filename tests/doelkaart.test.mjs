// doelkaart.test.mjs — de kaart bovenaan het resultaat: welk station, welke
// tijd, de aftelling en wat er vóór het doelstation gebeurt.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { laadTestData } from './helpers/data.mjs';
import { parseMessage } from '../assets/js/parser.js';
import { analyzeTrajectory } from '../assets/js/routing.js';
import { buildGroupMessage, vindDoel } from '../assets/js/message.js';
import { aftelTekst, doelKaartHtml, isLiveReis, keuzeStations, overTekst } from '../assets/js/weergave.js';

before(() => laadTestData());

const om = (u, m) => new Date(2027, 2, 10, u, m);
const analyse = (msg, nu = om(13, 10)) => analyzeTrajectory(parseMessage(msg), { nu });
const VENLO = '13:08 Vl ri Ehv RTB 193 726 containertrein';

test('overTekst: rond nul, het uur en in het verleden', () => {
    assert.equal(overTekst(0.4), 'nu');
    assert.equal(overTekst(-0.4), 'nu');
    assert.equal(overTekst(12), 'over 12 min');
    assert.equal(overTekst(59.4), 'over 59 min');
    assert.equal(overTekst(59.6), 'over 1 u');
    assert.equal(overTekst(152), 'over 2 u 32 min');
    assert.equal(overTekst(-8), '8 min geleden');
});

test('doelkaart: station op de route met tijd, pad, aftelling en knoppen', () => {
    const a = analyse(VENLO);
    assert.equal(vindDoel(a, 'HMH').status, 'op-route');
    const html = doelKaartHtml(a, 'HMH', { nu: om(13, 10) });
    assert.match(html, /<strong>13:38<\/strong>/);
    assert.match(html, /✓ pad \.38/, 'de padminuut van dit station');
    assert.match(html, />over 28 min</);
    assert.match(html, /id="wa-copy-btn"/);
    assert.doesNotMatch(html, /ligt niet op deze route/);
    assert.doesNotMatch(html, /data-doel/);
});

test('doelkaart: al langs, en een oude spot zonder aftelling', () => {
    const a = analyse(VENLO);
    assert.match(doelKaartHtml(a, 'HMH', { nu: om(13, 46) }), /waarschijnlijk 8 min geleden langsgekomen/);
    const oud = doelKaartHtml(a, 'HMH', { nu: om(20, 0) });
    assert.match(oud, /13:38/);
    assert.doesNotMatch(oud, /data-aftel/);
    assert.equal(isLiveReis(a.journey, om(20, 0)), false);
});

test('doelkaart: station niet op de route wordt gezegd, met stations om te kiezen', () => {
    const a = analyse(VENLO);
    assert.equal(vindDoel(a, 'BRN').status, 'niet-op-route');
    const html = doelKaartHtml(a, 'BRN', { nu: om(13, 10) });
    assert.match(html, /<strong>Baarn<\/strong> ligt niet op deze route/);
    assert.match(html, /tabindex="-1">Eindhoven/);
    assert.match(html, /data-doel="HM"/);
    assert.doesNotMatch(html, /data-doel="EHV"/, 'het getoonde station staat er niet nog eens bij');
});

test('keuzestations: hooguit zes, in rijvolgorde, en alleen waar hij nog komt', () => {
    const a = analyse('13:07 Bh ri Asd RFO 193 150 met keteltrein', om(13, 10));
    const lijst = keuzeStations(a, { nu: om(13, 10) });
    assert.equal(lijst.length, 6);
    const volgorde = lijst.map(s => a.journey.indexOf(s));
    assert.deepEqual(volgorde, [...volgorde].sort((x, y) => x - y));
    const later = keuzeStations(a, { nu: om(14, 30) });
    assert.ok(later.length && later.every(s => s.finalTime > om(14, 30)));
});

test('doelkaart: doelstation is de spotplek, of er is niets gekozen', () => {
    const a = analyse(VENLO);
    assert.equal(vindDoel(a, 'VL').status, 'spotplek');
    assert.match(doelKaartHtml(a, 'VL', { nu: om(13, 10) }), /Hier gespot om <strong>13:08<\/strong>/);
    assert.equal(vindDoel(a, null).status, 'geen-keuze');
    assert.doesNotMatch(doelKaartHtml(a, null, { nu: om(13, 10) }), /ligt niet op/);
});

test('doelkaart: tijdelijk station heeft een weg terug', () => {
    const html = doelKaartHtml(analyse(VENLO), 'HMH', { nu: om(13, 10), tijdelijkVoor: 'BRN' });
    assert.match(html, /data-doel="">Terug naar Baarn</);
});

test('doelkaart: gespot op de grens geeft een vroegste tijd', () => {
    const a = analyse('13:07 Bh ri Asd RFO 193 150 met keteltrein');
    assert.equal(a.grensmarge?.gespot, true);
    const { station } = vindDoel(a, 'HGL');
    const html = doelKaartHtml(a, 'HGL', { nu: om(13, 10) });
    assert.match(html, /vanaf<\/span>/);
    assert.match(html, />op zijn vroegst over /);
    assert.match(html, /kan in .*blijven staan/);
    assert.match(aftelTekst(station.finalTime, new Date(station.finalTime.getTime() + 5 * 60000), true), /hij kan nog komen/);
});

test('doelkaart: alleen oponthoud tot en met het doelstation telt', () => {
    const journey = [
        { code: 'VL', name: 'Venlo', time: '13:08', finalTime: om(13, 8), waitTime: 0 },
        { code: 'HM', name: 'Helmond', time: '13:37', finalTime: om(13, 37), waitTime: 6, kopmaken: true },
        { code: 'EHV', name: 'Eindhoven', time: '13:46', finalTime: om(13, 46), waitTime: 9 }
    ];
    const a = { journey, parsedMessage: { routeCodes: ['VL', 'EHV'] } };
    const html = doelKaartHtml(a, 'HM', { nu: om(13, 10) });
    assert.match(html, /Wacht ±6 min in Helmond/);
    assert.match(html, /Maakt kop in Helmond/);
    assert.doesNotMatch(html, /±9 min/);
    assert.doesNotMatch(html, /werkzaamheden/);
    assert.match(doelKaartHtml(a, 'HM', { nu: om(13, 10), werkzaamheden: [{}] }), /Werkzaamheden onderweg/);
});

test('doelkaart: doorgetrokken eindpunt is niet het antwoord, net als in het bericht', () => {
    const a = analyse(VENLO);
    const door = { ...a, doorgetrokkenNaar: 'EHV', parsedMessage: { ...a.parsedMessage, routeCodes: ['VL', 'HM'] } };
    assert.equal(vindDoel(door, 'BRN').station.code, 'HM');
    assert.match(buildGroupMessage(door, { targetCode: 'BRN' }), /Verwacht Hm /);
});

test('doelkaart: tekst uit de data wordt ge-escaped', () => {
    const a = analyse(VENLO);
    const journey = a.journey.map(s => ({ ...s, name: '<img src=x>' }));
    assert.doesNotMatch(doelKaartHtml({ ...a, journey }, 'HMH', { nu: om(13, 10) }), /<img/);
    assert.doesNotMatch(doelKaartHtml(a, '<b>X</b>', { nu: om(13, 10) }), /<b>/);
});
