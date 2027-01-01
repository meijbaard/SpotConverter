// meting.test.mjs — de bezoekcijfers: alleen vaste paden en namen gaan de deur uit.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { inhoud, magMeten, PAGINAS, TELLERS, vasteVerwijzer, vastPad } from '../assets/js/meting.js';

const lees = naam => readFileSync(new URL(`../${naam}`, import.meta.url), 'utf8');

test('elk adres wordt een vast pad', () => {
    for (const [adres, pad] of [['/', '/'], ['/index.html', '/'], ['/radar', '/radar'], ['/radar/', '/radar'], ['/bronnen.html', '/bronnen'],
        ['/13:07 Bh ri Asd', '/404'], ['/constructor', '/404'], ['/__proto__', '/404'], ['/stations/AMF', '/404']]) assert.equal(vastPad(adres), pad, adres);
});

test('de verwijzer is alleen de site', () => {
    assert.equal(vasteVerwijzer('https://www.google.com/search?q=13:07+Bh#x'), 'https://www.google.com/');
    assert.equal(vasteVerwijzer('https://naam:geheim@example.com/chat/123'), 'https://example.com/');
    assert.equal(vasteVerwijzer('https://spotconverter.tijmenopstoom.nl/?q=13:07'), '');
    for (const leeg of ['', 'onzin', 'android-app://com.whatsapp/']) assert.equal(vasteVerwijzer(leeg), '');
});

test('niets van wat Umami zelf verzamelt komt ongezien mee', () => {
    const eigen = { url: '/?q=GEHEIM', title: 'GEHEIM', referrer: 'https://x.nl/GEHEIM', hostname: 'GEHEIM', id: 'GEHEIM', tag: 'GEHEIM', language: 'nl-NL', screen: '390x844' };
    const uit = inhoud({ pad: '/', naam: 'analyse gelukt' }, eigen);
    assert.ok(!JSON.stringify(uit).includes('GEHEIM'));
    assert.deepEqual(Object.keys(uit).sort(), ['hostname', 'language', 'name', 'referrer', 'screen', 'title', 'url', 'website']);
});

test('alleen op het live adres, en niet bij "niet volgen"', () => {
    const hostname = 'spotconverter.tijmenopstoom.nl';
    assert.equal(magMeten({ hostname, navigator: {} }), true);
    for (const navigator of [{ doNotTrack: '1' }, { globalPrivacyControl: true }, { webdriver: true }]) assert.equal(magMeten({ hostname, navigator }), false);
    for (const ander of ['localhost', 'meijbaard.github.io', `x.${hostname}`]) assert.equal(magMeten({ hostname: ander, navigator: {} }), false);
});

test('elke teller in de code bestaat, en elke pagina laadt de meting', () => {
    const code = lees('assets/js/app.js') + lees('assets/js/ui.js');
    const namen = [...code.matchAll(/\btel\('([^']+)'\)/g)].map(m => m[1]);
    assert.ok(namen.length >= 3);
    for (const naam of namen) assert.ok(TELLERS.includes(naam), naam);
    for (const pad of Object.values({ b: 'beperkingen', c: 'bronnen', d: 'disclaimer', e: '404' })) {
        assert.ok(Object.hasOwn(PAGINAS, `/${pad}`));
        assert.match(lees(`${pad}.html`), /<script type="module" src="\/?assets\/js\/meting\.js">/);
    }
    for (const naam of TELLERS) assert.ok(naam.length <= 50); // langer kapt Umami af
});
