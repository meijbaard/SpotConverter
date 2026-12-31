// Tests voor chatmining/eenstation.mjs, met verzonnen berichten.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { onderzoek, verslag, kenmerken } from '../chatmining/eenstation.mjs';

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
    assert.deepEqual(r.soort, { geenStation: 0, geenTrein: 1, doelOnbekend: 7, plekOnbekend: 1, zonderRichting: 1 });
    const uit = verslag(r);
    assert.match(uit, /verweggistan 6/);
    assert.doesNotMatch(uit, /geheimplek|bosrandje|zendertje/i);
});

test('eenstation: kenmerken bevatten de richting niet', () => {
    const basis = { station: 'HGL', tijdMin: 600, dagNr: 20000 };
    const parsed = { carrier: 'RFO', cargo: null, cargoRaw: null };
    assert.deepEqual(kenmerken({ ...basis, parsed: { ...parsed, routeCodes: ['HGL', 'BH'] } }),
        kenmerken({ ...basis, parsed: { ...parsed, routeCodes: ['HGL', 'AMF'] } }));
});
