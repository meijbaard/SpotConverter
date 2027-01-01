import { test } from 'node:test';
import assert from 'node:assert/strict';
import { meetPatronen, samenvatting } from '../chatmining/patronen.mjs';

test('patronen: kans per weekdag, tijdvak, en onbekende woorden zonder afzender', () => {
    const regels = [];
    for (let d = 2; d <= 29; d++) { // maandag 2 maart 2026, vier weken
        const dag = `${String(d).padStart(2, '0')}-03-2026`;
        for (let i = 0; i < 10; i++) regels.push(`[${dag}, 08:0${i}:00] Zendertje: 08:0${i} Hgl ri Amf RFO 193 150`);
        if ((d - 2) % 7 === 5) regels.push(`[${dag}, 13:08:00] Zendertje: 13:07 Hgl ri Amf RFO 193 150 katy shuttle`);
        regels.push(`[${dag}, 14:08:00] Zendertje: 14:07 Hgl ri Verweggistan RFO 999 123 wenen shuttle`);
    }
    const r = meetPatronen(regels.join('\n'), { patronen: { KATY: { name: 'Katy', zoek: ['katy'] } } });
    assert.deepEqual(r.actieveDagen, [4, 4, 4, 4, 4, 4, 4]);
    assert.deepEqual(r.systemen[0].kans, [0, 0, 0, 0, 0, 100, 0]);
    assert.deepEqual(r.systemen[0].doelen, [['AMF', 4]]);
    assert.deepEqual(r.nieuw, [['wenen', 28]]);
    assert.deepEqual(r.naRi, [['verweggistan', 28]]);
    assert.deepEqual(r.series, [['999', 28]]);
    assert.doesNotMatch(samenvatting(r), /Zendertje/);
});
