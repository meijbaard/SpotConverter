// delen.test.mjs — tekst die van buiten de app komt: het deelmenu (share_target),
// links met een bericht, en de pagina's waar zo'n link op uit kan komen.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { isGroepschat, splitChat } from '../assets/js/radar.js';
import { laadTestData } from './helpers/data.mjs';

laadTestData();

const ROOT = new URL('../', import.meta.url);
const lees = pad => readFileSync(new URL(pad, ROOT), 'utf8');
const manifest = JSON.parse(lees('manifest.json'));

test('één spot gaat naar de analyse, meer berichten naar de radar', () => {
    for (const spot of [
        '13:07 Bh ri Asd RFO 193 150 met keteltrein',
        '13:07 Bh ri Asd RFO\n193 150 met keteltrein',
        '13:07 Bh ri Asd\n\nloc 1838 met ketels',
        '13:07 Bh ri Asd\n\n1838 met ketels',
        '13:07 Bh ri Asd RFO 193 150\n\nVerwacht Asd 14:35',
        '[10-03-2027, 13:08:12] X: 13:07 Bh ri Asd RFO 193 150'
    ]) assert.equal(isGroepschat(spot), false, spot);
    for (const chat of [
        '13:07 Bh ri Asd RFO 193 150\n\n13:50 Hgl RFO 193 150',
        '13:07 Bh ri Asd RFO 193 150\n13:50 Hgl ri Bh RTB 193 151',
        '[10-3, 13:08] X: 13:07 Bh ri Asd RFO 193 150\n[10-3, 13:51] Y: 13:50 Hgl RFO 193 150',
        '[13:08, 10-3-2027] X: 13:07 Bh ri Asd RFO 193 150\n[13:51, 10-3-2027] Y: 13:50 Hgl RFO 193 150',
        '[10-03-2027, 13:08:12] X: Bh ri Asd RFO 193 150\n[10-03-2027, 13:50:00] Y: Hgl RFO 193 150'
    ]) assert.equal(isGroepschat(chat), true, chat);
});

test('het deelmenu stuurt met POST, zodat een bericht nooit in een adres op de server komt', () => {
    const { action, method, enctype, params } = manifest.share_target;
    assert.equal(method, 'POST');
    assert.equal(enctype, 'multipart/form-data');
    assert.equal(params.text, 'text');
    assert.ok(lees('sw.js').includes(`url.pathname === '${action}'`));
    assert.ok(lees('docker/nginx.conf').includes(`location = ${action} {`));
});

test('snelkoppelingen wijzen naar een tabblad dat bestaat, en elk icoon is er', () => {
    const html = lees('index.html');
    for (const { url } of manifest.shortcuts) assert.ok(html.includes(`data-tab="${url.slice(1)}"`), url);
    for (const { src } of manifest.icons) assert.ok(existsSync(new URL(src, ROOT)), src);
});

test('elk tabblad is gekoppeld aan zijn knop', () => {
    const html = lees('index.html');
    const panelen = [...html.matchAll(/id="tab-(\w+)" role="tabpanel" aria-labelledby="knop-(\w+)"/g)];
    assert.equal(panelen.length, 5);
    for (const [, paneel, knop] of panelen) {
        assert.equal(paneel, knop);
        assert.ok(html.includes(`aria-controls="tab-${paneel}" id="knop-${knop}"`));
    }
});

test('de 404-pagina werkt op elk pad: alleen adressen vanaf de hoofdmap', () => {
    const adressen = [...lees('404.html').matchAll(/(?:href|src)="([^"]+)"/g)].map(m => m[1]);
    assert.deepEqual(adressen.filter(a => !/^(\/|https:|#)/.test(a)), []);
});

test('koppen zonder jaartal of met de tijd voorop geven het juiste verzendmoment', () => {
    const nu = new Date(2027, 0, 2, 10, 0);
    const moment = kop => splitChat(`${kop} X: hallo`, nu)[0].verzonden;
    assert.deepEqual(moment('[31-12, 23:58]'), new Date(2026, 11, 31, 23, 58));
    assert.deepEqual(moment('[1-1 9:05]'), new Date(2027, 0, 1, 9, 5));
    assert.deepEqual(moment('[9:05, 1-1-2027]'), new Date(2027, 0, 1, 9, 5));
    assert.deepEqual(moment('[01-01-27, 09:05:11]'), new Date(2027, 0, 1, 9, 5));
});
