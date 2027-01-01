// kleuren.test.mjs — contrast van de huisstijl, in licht en donker.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const css = readFileSync(join(ROOT, 'assets/css/spotconverter.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

const blok = kop => {
    const i = css.indexOf(`${kop} {`);
    assert.ok(i >= 0, `blok ${kop} ontbreekt`);
    return Object.fromEntries([...css.slice(i, css.indexOf('}', i)).matchAll(/--([a-z-]+):\s*([^;]+);/g)].map(m => [m[1], m[2].trim()]));
};
const licht = blok(':root');
const THEMAS = { licht, donker: { ...licht, ...blok(':root[data-thema="donker"]') } };

const helder = hex => {
    assert.match(hex, /^#[0-9a-f]{6}$/i, `geen volle hexkleur: ${hex}`);
    const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
        .map(v => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => {
    const [x, y] = [helder(a), helder(b)].sort((p, q) => q - p);
    return (x + 0.05) / (y + 0.05);
};

const GROEPEN = ['bentheim', 'betuwe', 'haven', 'brabant', 'ijssel', 'limburg', 'zeeland'].map(g => `groep-${g}`);

// [voorgrond, achtergronden]
const VLAKKEN = ['papier', 'vlak', 'wit', 'waas'];
const TEKST = [
    ['inkt', [...VLAKKEN, 'waas-diep', 'amber-zacht', 'waarschuwing']],
    ['gedimd', [...VLAKKEN, 'amber-zacht']],
    ['accent', VLAKKEN],
    ['accent-donker', [...VLAKKEN, 'waas-diep', 'kaart-land', 'kaart-zee']],
    ['danger', ['papier', 'wit']],
    ['op-vulling', ['vulling', 'vulling-hover', 'voet']],
    ['vulling-diep', ['op-vulling', 'vulling-licht']],
    ['op-voet', ['voet']],
    ['inkt', ['kaart-land', 'kaart-zee']],
    ...GROEPEN.map(g => ['op-groep', [g]]),
    ['op-voet-zacht', ['voet']],
    ['op-waarschuwing', ['waarschuwing']]
];
const VORM = [
    ['rand', ['wit']],
    ['amber-lijn', ['amber-zacht']],
    ['focus', VLAKKEN],
    ['focus', ['focus-tegen']],
    ['kaart-trein', ['kaart-land', 'kaart-zee']],
    ['groep-overig', ['kaart-land']],
    ...GROEPEN.map(g => [g, ['kaart-land', 'kaart-zee', 'wit', 'waas']])
];

for (const [naam, kleur] of Object.entries(THEMAS)) {
    test(`${naam}: tekst heeft minstens 4,5:1, randen en vormen minstens 3:1`, () => {
        const fout = [];
        for (const [lijst, grens] of [[TEKST, 4.5], [VORM, 3]]) {
            for (const [voor, achter] of lijst) for (const a of achter) {
                const c = contrast(kleur[voor], kleur[a]);
                if (c < grens) fout.push(`${voor} op ${a}: ${c.toFixed(2)}`);
            }
        }
        assert.deepEqual(fout, []);
    });
}

test('losse kleuren staan alleen in de variabelen', () => {
    const regels = css.slice(css.indexOf('* { box-sizing'));
    const naam = /[\s{;](?:color|background|background-color|fill|stroke|border(?:-[a-z]+)*|outline|box-shadow)\s*:[^;}]*\b(?:white|black|red|green|blue|gr[ae]y|yellow|orange|hsla?|oklch|lab)\b(?!-)/gi;
    assert.deepEqual([...regels.replace(/var\([^)]*\)/g, '').matchAll(naam)].map(m => m[0]), []);
    assert.deepEqual([...regels.matchAll(/#[0-9a-f]{3,8}\b(?=[^{}]*[;}])|rgba?\(\s*\d[^)]*\)/gi)].map(m => m[0]), []);
});
