// vormregels.test.mjs — bewaakt de vaste maten en iconen van de huisstijl.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { icoon } from '../assets/js/iconen.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const lees = pad => readFileSync(join(ROOT, pad), 'utf8');
const css = lees('assets/css/spotconverter.css').replace(/\/\*[\s\S]*?\*\//g, '');
const regels = css.slice(css.indexOf('* { box-sizing'));
const PAGINAS = ['index.html', 'bronnen.html', 'disclaimer.html', 'beperkingen.html'];
const JS = readdirSync(join(ROOT, 'assets/js')).filter(n => n.endsWith('.js')).map(n => `assets/js/${n}`);

/** Waarden van een eigenschap die niet in de toegestane vorm staan. */
const buiten = (eigenschap, mag) =>
    [...regels.matchAll(new RegExp(`[\\s{;]${eigenschap}:\\s*([^;}]+)`, 'g'))]
        .map(m => m[1].trim()).filter(w => !mag.test(w));

test('lettermaten komen uit de vaste set', () => {
    // px alleen in de kaart: dat zijn eenheden van de tekening, geen pixels
    assert.deepEqual(buiten('font-size', /^(var\(--letter-[a-z]+\)|2\.6px|3\.4px)$/), []);
});

test('regelafstanden en hoeken komen uit de vaste set', () => {
    assert.deepEqual(buiten('line-height', /^var\(--regel(-[a-z]+)?\)$/), []);
    assert.deepEqual(buiten('border-radius', /^(var\(--(hoek|rond|rond-klein|pill)\)|50%|0)$/), []);
});

test('elke gebruikte CSS-variabele bestaat', () => {
    const bekend = new Set([...css.matchAll(/(--[a-z-]+)\s*:/g)].map(m => m[1]));
    const onbekend = [...css.matchAll(/var\((--[a-z-]+)/g)].map(m => m[1]).filter(v => !bekend.has(v));
    assert.deepEqual(onbekend, []);
});

test('geen emoji in de interface', () => {
    // ✓ en de pijltjes zijn gewone tekens in de tekstkleur, geen emoji
    const emoji = /[\p{Emoji_Presentation}\u{FE0F}\u{1F000}-\u{1FAFF}\u{2600}-\u{26FF}]/u;
    for (const pad of [...JS, ...PAGINAS]) {
        lees(pad).split('\n').forEach((r, i) => assert.ok(!emoji.test(r), `${pad}:${i + 1} ${r.trim().slice(0, 80)}`));
    }
});

test('elk gebruikt icoon bestaat en is versiering voor een schermlezer', () => {
    const namen = JS.flatMap(p => [...lees(p).matchAll(/icoon\('([a-z]+)'\)/g)].map(m => m[1]));
    assert.ok(namen.length > 3);
    for (const n of namen) assert.match(icoon(n), /aria-hidden="true"/);
    assert.throws(() => icoon('bestaat-niet'));
});

test('elke pagina heeft een skiplink, het thema vóór de stylesheet en een themaknop', () => {
    for (const p of PAGINAS) {
        const html = lees(p);
        assert.match(html, /class="skiplink" href="#inhoud"/, p);
        assert.match(html, /<main id="inhoud"/, p);
        assert.match(html, /data-thema-knop/, p);
        assert.ok(html.indexOf('thema.js') < html.indexOf('spotconverter.css'), p);
    }
});
