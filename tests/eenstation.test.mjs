// Tests voor chatmining/eenstation.mjs, met verzonnen berichten.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { onderzoek, verslag } from '../chatmining/eenstation.mjs';
import { kenmerken, analyseerSpot } from '../assets/js/richting.js';
import { parseMessage } from '../assets/js/parser.js';
import { updateState } from '../assets/js/state.js';
import { buildGroupMessage } from '../assets/js/message.js';
import { routeNotitiesHtml } from '../assets/js/ui.js';

const bericht = (i, tijd, tekst) => {
    const d = new Date(Date.UTC(2026, 0, 1 + i));
    const dag = `${String(d.getUTCDate()).padStart(2, '0')}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-2026`;
    return `[${dag}, ${tijd}:30] Zendertje Qwx: ${tijd} ${tekst}`;
};

test('eenstation: vindt een echt verband terug op nieuwere berichten', () => {
    const regels = [];
    for (let i = 0; i < 120; i++) {
        regels.push(bericht(i, '08:10', 'Hgl ri Bh LNS 186 200 volvo'));
        regels.push(bericht(i, '18:40', 'Hgl ri Amf RTB 193 150 pcc'));
    }
    const r = onderzoek(regels.join('\n'));
    assert.ok(r.oefenen > 150 && r.toets.alles.n >= 50);
    assert.equal(r.toets.alles.drempels[2].goed, 1);
});

test('eenstation: zonder verband scoort het model niet beter dan gokken', () => {
    const regels = [];
    for (let i = 0; i < 300; i++) {
        // Richting hangt af van een pseudo-willekeurig getal, niet van de kenmerken
        regels.push(bericht(i, '12:10', `Hgl ri ${(i * 7919) % 101 < 50 ? 'Bh' : 'Amf'} RFO 193 150`));
    }
    const m = onderzoek(regels.join('\n')).toets.alles;
    assert.ok(m.drempels[0].goed < 0.7);
});

test('eenstation: verdeelt de oorzaken en toont alleen vaak voorkomende woorden', () => {
    const regels = [];
    for (let i = 0; i < 6; i++) regels.push(bericht(i, '10:00', 'Hgl ri Verweggistan RFO 193 150'));
    regels.push(bericht(7, '10:00', 'Hgl ri Geheimplek RFO 193 150'));
    regels.push(bericht(8, '10:00', 'Hgl RFO 193 150'));
    regels.push(bericht(9, '10:00', 'Bosrandje ri Hgl RFO 193 150'));
    regels.push(bericht(10, '10:00', 'mooi weer te Hgl'));
    const r = onderzoek(regels.join('\n'));
    assert.deepEqual(r.soort, { geenStation: 0, geenTrein: 1, doelOnbekend: 7, land: 0, plekOnbekend: 1, zonderRichting: 1 });
    const uit = verslag(r);
    assert.match(uit, /verweggistan 6/);
    assert.doesNotMatch(uit, /geheimplek|bosrandje|zendertje/i);
});

test('eenstation: kenmerken bevatten de richting niet', () => {
    const basis = { station: 'HGL', tijdMin: 600, weekdag: 2 };
    const parsed = { carrier: 'RFO', cargo: null, cargoRaw: null };
    assert.deepEqual(kenmerken({ ...basis, parsed: { ...parsed, routeCodes: ['HGL', 'BH'] } }),
        kenmerken({ ...basis, parsed: { ...parsed, routeCodes: ['HGL', 'AMF'] } }));
});

test('richting: spot met één station krijgt een geschatte route, duidelijk als schatting', () => {
    const regels = [];
    for (let i = 0; i < 160; i++) {
        regels.push(bericht(i, '08:10', 'Hgl ri Bh LNS 186 200 volvo'));
        regels.push(bericht(i, '18:40', 'Hgl ri Amf RTB 193 150 pcc'));
        regels.push(bericht(i, '12:20', `Hgl ri ${i % 2 ? 'Bh' : 'Amf'} DBC 189 100 staal`));
    }
    const nu = new Date(2026, 5, 10, 19, 0);
    const analyse = m => analyseerSpot(parseMessage(m), { nu });
    try {
        updateState('richtingkennis', null);
        assert.equal(analyse('18:40 Hgl RTB 193 150 pcc').reden, 'een-station', 'zonder model geen schatting');

        updateState('richtingkennis', JSON.parse(JSON.stringify(onderzoek(regels.join('\n')).model)));
        const west = analyse('18:40 Hgl RTB 193 150 pcc');
        assert.equal(west.richtingSchatting.richting, 'west');
        assert.equal(west.journey.at(-1).code, 'PS', 'PCC rijdt door naar Pernis');
        assert.deepEqual(west.parsedMessage.routeCodes, ['HGL']);
        assert.match(routeNotitiesHtml(west), /richting geschat: westwaarts/i);
        const bericht2 = buildGroupMessage(west);
        assert.doesNotMatch(bericht2.split('\n')[0], / ri /, 'de schatting staat niet als melding in het bericht');
        assert.match(bericht2, /richting geschat/);

        const oost = analyse('08:10 Hgl LNS 186 200 volvo');
        assert.equal(oost.richtingSchatting.richting, 'oost');
        assert.equal(oost.journey.at(-1).code, 'BH');

        assert.equal(analyse('12:20 Hgl DBC 189 100 staal').reden, 'een-station', 'te onzeker: geen route');
        assert.equal(analyse('18:40 mooi weer te Hgl').reden, 'een-station', 'geen trein: geen route');
        assert.equal(analyse('18:40 Bosrandje ri Hgl RTB 193 150 pcc').reden, 'een-station', 'Hgl is het doel, niet de spotplek');
        assert.equal(analyse('18:40 Hgl ri Bh RTB 193 150 pcc').richtingSchatting, undefined, 'gemelde richting gaat voor');
    } finally {
        updateState('richtingkennis', null);
    }
});

test('richting: een land als richting geeft een route zonder te schatten', () => {
    updateState('richtingkennis', null);
    const analyse = m => analyseerSpot(parseMessage(m), { nu: new Date(2026, 5, 10, 14, 0) });

    const west = analyse('13:07 Bh ri NL RFO 193 150 pcc');
    assert.equal(west.journey[0].code, 'BH');
    assert.equal(west.journey.at(-1).code, 'PS');
    assert.equal(west.richtingSchatting, undefined);
    assert.match(buildGroupMessage(west), /^13:07 Bh ri NL RFO 193 150/);

    const zonderLading = analyse('13:07 Hgl ri nl RFO 193 150');
    assert.equal(zonderLading.journey.at(-1).code, 'AMF');
    assert.ok(!zonderLading.journey.some(s => s.code === 'BH'), 'niet terug naar Bh');
    assert.match(routeNotitiesHtml(zonderLading), /ri NL.*zonder eindpunt/);

    for (const doel of ['Osnabrück', 'osnabruck', 'Duitsland']) {
        const oost = analyse(`13:07 Hgl ri ${doel} RFO 193 150`);
        assert.equal(oost.journey?.at(-1).code, 'BH', doel);
        assert.equal(analyse(`13:07 Bh ri ${doel} RFO 193 150`).journey?.at(-1).code, 'RHEINE', doel);
    }
    // Voorbij de grens blijft NL gewoon Bh, en buiten de Bentheimroute zegt een land niets
    assert.deepEqual(parseMessage('17:31 Salzbergen 193 321 ri NL').routeCodes, ['SBG', 'BH']);
    assert.equal(parseMessage('13:07 Kfh ri Duitsland RFO 193 150').richtingLand, null);
    assert.equal(parseMessage('13:07 Bh ri Asd, morgen ri NL').richtingLand, null, 'een echt doel gaat voor');
});

test('eenstation: vertelt hoe berichten zonder herkende spotplek eruitzien', () => {
    const regels = [];
    for (let i = 0; i < 6; i++) regels.push(bericht(i, '10:00', 'Bosrandje ri Hgl RFO 193 150'), bericht(i, '11:00', 'Bh ri NL RFO 193 150'));
    const r = onderzoek(regels.join('\n'));
    assert.equal(r.soort.land, 6);
    assert.match(verslag(r), /één onbekend woord tussen tijd en ri 6/);
    assert.match(verslag(r), /Het doel van die berichten: hgl 6/);
});
