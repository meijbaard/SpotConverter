// zoeker.test.mjs — stations zoeken op afkorting of naam, en de suggesties in
// het zoekveld voor het doelstation.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { laadTestData } from './helpers/data.mjs';
import { getStationByCode } from '../assets/js/state.js';
import { parseMessage } from '../assets/js/parser.js';
import { analyzeTrajectory } from '../assets/js/routing.js';
import { doelKaartHtml } from '../assets/js/weergave.js';
import { MAX_RECENT, leesRecent, netwerkCodes, normaliseer, suggesties, voegRecentToe, zoekStations } from '../assets/js/zoeker.js';

before(() => laadTestData());

const om = (u, m) => new Date(2027, 2, 10, u, m);
const codes = (q, opties = { alleenNetwerk: true }) => zoekStations(q, opties).resultaten.map(s => s.code);

test('normaliseer: hoofdletters, accenten, apostrof en leestekens', () => {
    assert.equal(normaliseer("  's-Hertogenbosch "), 's hertogenbosch');
    assert.equal(normaliseer('Mariënberg'), 'marienberg');
    assert.equal(normaliseer('Koppelpoort (Amersfoort)'), 'koppelpoort amersfoort');
    assert.equal(normaliseer(null), '');
});

test('de exacte afkorting staat bovenaan', () => {
    assert.equal(codes('brn')[0], 'BRN');
    assert.ok(codes('brn').includes('BRNA'));
    for (const c of ['AMF', 'HT', 'BH', 'UT', 'HMH', 'DVGE']) assert.equal(codes(c.toLowerCase())[0], c);
});

test('elk station in het netwerk is te vinden op zijn code en op zijn naam', () => {
    for (const code of netwerkCodes()) {
        // Rh is in de groep Rheine; Rheden staat er direct onder
        assert.equal(codes(code)[code === 'RH' ? 1 : 0], code, `code ${code}`);
        const naam = getStationByCode(code).name_long;
        assert.ok(codes(naam).slice(0, 2).includes(code), `naam ${naam}`);
    }
});

test('zoeken op naam: begin, losse woorden, korte naam en zonder accent', () => {
    assert.equal(codes('eindh')[0], 'EHV');
    assert.equal(codes('den bosch')[0], 'HT');
    assert.equal(codes('amersf goed')[0], 'AMFGE');
    assert.equal(codes('t hout')[0], 'HMH');
    assert.equal(codes("'t hout")[0], 'HMH');
    assert.equal(codes('visé').join(), codes('vise').join());
    assert.equal(codes('de lutte')[0], 'LUTTE');
});

test('namen en afkortingen betekenen hetzelfde als in een spotbericht', () => {
    const verwacht = {
        amsterdam: 'ASD', rotterdam: 'RTD', utrecht: 'UT', westhaven: 'AWH', rh: 'RHEINE', hbth: 'BH',
        kfhn: 'KFH', harselaar: 'BNVA', denbosch: 'HT', badbentheim: 'BH', shertogenbosch: 'HT',
        'amsterdam cs': 'ASD', 'utrecht cs': 'UT', 'rotterdam cs': 'RTD'
    };
    for (const [vraag, code] of Object.entries(verwacht)) assert.equal(codes(vraag)[0], code, vraag);
});

test('Stations-tab: grote stations eerst en een stuk uit de code werkt', () => {
    assert.equal(codes('amsterdam', {})[0], 'ASD');
    assert.ok(codes('wwp', {}).includes('AMFWWP'));
});

test('alleen het netwerk, tenzij de Stations-tab om alles vraagt', () => {
    assert.deepEqual(codes('berlin hbf'), []);
    assert.ok(codes('berlin hbf', {}).length > 0);
});

test('lege vraag, onzin en afkappen', () => {
    assert.deepEqual(zoekStations('   '), { resultaten: [], totaal: 0 });
    assert.deepEqual(zoekStations(undefined), { resultaten: [], totaal: 0 });
    assert.deepEqual(zoekStations('(.*'), { resultaten: [], totaal: 0 });
    assert.equal(zoekStations('qqqq').totaal, 0);
    const { resultaten, totaal } = zoekStations('a', { max: 5 });
    assert.equal(resultaten.length, 5);
    assert.ok(totaal > 5);
});

test('stations op de route gaan voor bij een gelijke treffer', () => {
    const zonder = codes('helm');
    const laatste = zonder[zonder.length - 1];
    assert.equal(codes('helm', { alleenNetwerk: true, voorrang: [laatste] })[0], laatste);
});

test('eerder gekozen: nieuwste vooraan, zonder dubbele, hooguit vijf', () => {
    let r = [];
    for (const c of ['BRN', 'AMF', 'HT', 'BRN', 'UT', 'EHV', 'VL']) r = voegRecentToe(r, c);
    assert.deepEqual(r, ['VL', 'EHV', 'UT', 'BRN', 'HT']);
    assert.equal(r.length, MAX_RECENT);
    assert.equal(voegRecentToe(r, ''), r);
});

test('eerder gekozen: kapotte opslag geeft een schone lijst', () => {
    assert.deepEqual(leesRecent(null), []);
    assert.deepEqual(leesRecent('{kapot'), []);
    assert.deepEqual(leesRecent('{"a":1}'), []);
    assert.deepEqual(leesRecent('["BRN","BESTAATNIET",5,null,"BRN","AMF"]'), ['BRN', 'AMF']);
});

test('suggesties: route met tijden, dan eerder gekozen zonder herhaling', () => {
    const analysis = analyzeTrajectory(parseMessage('13:08 Vl ri Ehv RTB 193 726'), { nu: om(13, 10) });
    const groepen = suggesties({ analysis, recent: ['HM', 'BRN'], nu: om(13, 10) });
    assert.deepEqual(groepen.map(g => g.titel), ['Op deze route', 'Eerder gekozen']);
    assert.deepEqual(groepen[0].items.find(i => i.code === 'HM'), { code: 'HM', naam: 'Helmond', tijd: '13:37' });
    assert.deepEqual(groepen[1].items.map(i => i.code), ['BRN']);
    assert.deepEqual(suggesties({ recent: [] }), []);
    assert.deepEqual(suggesties({ analysis: { journey: null }, recent: [] }), []);
});

test('doelkaart: een aangetikt station is te onthouden, ook zonder bewaard doelstation', () => {
    const a = analyzeTrajectory(parseMessage('13:08 Vl ri Ehv RTB 193 726'), { nu: om(13, 10) });
    const zonder = doelKaartHtml(a, 'HMH', { nu: om(13, 10), tijdelijk: true });
    assert.match(zonder, /data-onthoud="HMH">Onthoud als doelstation</);
    assert.match(zonder, /data-doel="">Ander station</);
    assert.match(doelKaartHtml(a, 'HMH', { nu: om(13, 10), tijdelijk: true, tijdelijkVoor: 'BRN' }), /Terug naar Baarn/);
    assert.doesNotMatch(doelKaartHtml(a, 'HMH', { nu: om(13, 10) }), /data-onthoud/);
});
