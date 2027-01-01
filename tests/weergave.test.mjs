// weergave.test.mjs — de pure HTML-bouwstenen van de tijdlijn: padbadge,
// legenda, uitleg bij geen route en de kanttekeningen bij de route.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { laadTestData } from './helpers/data.mjs';
import { parseMessage } from '../assets/js/parser.js';
import { analyzeTrajectory } from '../assets/js/routing.js';
import { buildGroupMessage } from '../assets/js/message.js';
import { projectTrain } from '../assets/js/radar.js';
import { padBadgeHtml, tijdlijnBadgeHtml, legendaHtml, geenRouteHtml, routeNotitiesHtml } from '../assets/js/ui.js';

before(() => laadTestData());

const NU = new Date(2027, 2, 10, 13, 30);
const analyse = msg => analyzeTrajectory(parseMessage(msg), { nu: NU });
const pad = extra => ({ id: 'x', naam: 'Venlo → Eindhoven', bron: 'opgegeven', start: 8, afwijking: 2, opSlot: true, verouderd: false, tussenpunt: false, ...extra });

test('badge: pad op een profiel toont minuut en afwijking', () => {
    const html = padBadgeHtml({ pad: pad(), viaPad: true });
    assert.match(html, /class="badge badge-pad"/);
    assert.match(html, />✓ pad \.08 \+2</);
    assert.match(html, /title="Venlo → Eindhoven"/);
});

test('badge: afgeleid of verouderd pad is de zwakke variant', () => {
    assert.match(padBadgeHtml({ pad: pad({ bron: 'afgeleid' }) }), /badge-pad-zwak/);
    const oud = padBadgeHtml({ pad: pad({ verouderd: true }) });
    assert.match(oud, /badge-pad-zwak/);
    assert.match(oud, /title="mogelijk verouderd/);
});

test('badge: oude uitlijning zonder profiel blijft "✓ pad", anders ±', () => {
    assert.equal(padBadgeHtml({ pad: null, viaPad: true }), '<span class="badge badge-pad">✓ pad</span>');
    assert.match(padBadgeHtml({ pad: null, viaPad: false }), /badge-schatting">±</);
    const buiten = padBadgeHtml({ pad: pad({ opSlot: false, afwijking: -7, start: 38 }), viaPad: false });
    assert.match(buiten, /badge-schatting/);
    assert.match(buiten, /title="buiten pad \(\.38 -7\)/);
});

test('badge: tekst uit de data wordt ge-escaped', () => {
    const html = padBadgeHtml({ pad: pad({ naam: '<b>"x"</b>' }) });
    assert.doesNotMatch(html, /<b>/);
    assert.match(html, /&lt;b&gt;&quot;x&quot;/);
});

test('tijdlijn: Venlo -> Eindhoven krijgt overal de padbadge', () => {
    const a = analyse('13:10 Vl ri Ehv');
    const min = s => String((s.finalTime.getMinutes() + 58) % 60).padStart(2, '0');
    for (const s of a.journey.slice(1)) assert.ok(padBadgeHtml(s).includes(`✓ pad .${min(s)} +2`), s.code);
    const legenda = legendaHtml(a.journey);
    assert.match(legenda, /✓ pad \.08 \+2/);
    // Alle stations staan op het pad: geen ± en geen oude ✓-uitleg
    assert.doesNotMatch(legenda, /±/);
    assert.doesNotMatch(legenda, /uitgelijnd op vaste goederenpaden/);
});

test('legenda: trein buiten het pad noemt alleen ±', () => {
    const a = analyse('13:50 Vl ri Ehv RFO 193 150');
    assert.equal(a.journey[0].pad.opSlot, false, 'spot op .53 -3 valt buiten het venster');
    const legenda = legendaHtml(a.journey);
    assert.match(legenda, /±/);
    assert.doesNotMatch(legenda, /uitgelijnd op vaste goederenpaden/);
    assert.doesNotMatch(legenda, /✓/);
});

test('tijdlijn: spotstation buiten het pad krijgt geen ±-badge', () => {
    const a = analyse('13:50 Vl ri Ehv RFO 193 150');
    assert.equal(tijdlijnBadgeHtml(a.journey[0], true), '<span class="badge badge-gespot">gespot</span>');
    assert.match(tijdlijnBadgeHtml(a.journey[1], false), /badge-schatting/);
    const op = analyse('13:10 Vl ri Ehv');
    assert.match(tijdlijnBadgeHtml(op.journey[0], true), /gespot.*✓ pad \.08/);
});

test('legenda: zonder profiel de oude uitleg', () => {
    const legenda = legendaHtml(analyse('13:07 Bh ri Asd RFO 193 150').journey);
    assert.match(legenda, /uitgelijnd op vaste goederenpaden/);
    assert.doesNotMatch(legenda, /\.08/);
});

test('geen route: uitleg per reden', () => {
    assert.match(geenRouteHtml(analyse('12:00 Xyz')), /Geen station herkend/);
    assert.match(geenRouteHtml(analyse('Bh ri Asd')), /Geen tijd gevonden/);
    assert.match(geenRouteHtml({ reden: 'geen-verbinding', parsedMessage: null }), /Geen route tussen deze stations/);
});

test('route: doorgetrokken eindpunt als aanname', () => {
    const a = analyse('10:00 Bh ri Dv met containers');
    assert.ok(a.doorgetrokkenNaar);
    assert.match(routeNotitiesHtml(a), /Doorgetrokken naar <strong>[^<]+<\/strong> \(aanname\)/);
    assert.equal(routeNotitiesHtml(analyse('13:10 Vl ri Ehv')), '');
});

test('grensmarge: spot in Bad Bentheim richting Nederland', () => {
    const a = analyse('13:00 Bh ri Hgl RFO 193 150');
    assert.deepEqual(a.grensmarge, { code: 'BH', gespot: true, helft: 15, kwart: 45 });
    assert.match(routeNotitiesHtml(a), /kan in Bad Bentheim blijven staan.*minstens 15 minuten later/);
    const hgl = a.journey.at(-1).time;
    const bericht = buildGroupMessage(a);
    assert.ok(bericht.includes(`vanaf ${hgl}, later bij oponthoud`), bericht);
    assert.ok(!bericht.includes('±'));
});

test('grensmarge: spot vóór de grens houdt ± en noemt beide kanten', () => {
    const a = analyse('13:00 Sbg ri Hgl RFO 193 150');
    assert.equal(a.grensmarge.gespot, false);
    assert.match(routeNotitiesHtml(a), /10 minuten eerder.*15 minuten later/);
    assert.match(buildGroupMessage(a), /±/);
    assert.equal(projectTrain({ rit: a }, NU).grensmarge.code, 'BH');
});

test('grensmarge: niet oostwaarts, niet voorbij de grens, niet als eindpunt en niet voor museummaterieel', () => {
    for (const m of ['13:00 Hgl ri Rheine 193 150', '13:00 Bh ri Rheine 193 150', '13:00 Hgl ri Amf 193 150', '13:00 Sbg ri Bh 193 150', "13:00 Bh ri Hgl Mat '54"]) {
        const a = analyse(m);
        assert.ok(a.journey, m);
        assert.equal(a.grensmarge, null, m);
    }
});
