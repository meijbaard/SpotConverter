// release.test.mjs — bewaakt dat een release overal hetzelfde versienummer
// draagt en dat de service worker de hele app-shell precachet.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const lees = pad => readFileSync(join(ROOT, pad), 'utf8');

// README loopt nog achter (5.7.0) en wordt bij de release bijgewerkt. Zet deze
// constante dan op true, zodat de README-controle hieronder meedoet.
const README_CONTROLEREN = true;

const sw = lees('sw.js');
const pakket = JSON.parse(lees('package.json'));

function swVersie() {
    const m = sw.match(/^const VERSION = '([^']+)';/m);
    assert.ok(m, "sw.js bevat geen regel const VERSION = '...'");
    return m[1];
}

function precacheUrls() {
    const blok = sw.match(/^const PRECACHE_URLS = \[([\s\S]*?)^\];/m);
    assert.ok(blok, 'sw.js bevat geen PRECACHE_URLS-lijst');
    return [...blok[1].matchAll(/'([^']+)'/g)].map(m => m[1]);
}

test('package.json heeft een versie x.y.z', () => {
    assert.match(pakket.version, /^\d+\.\d+\.\d+$/);
});

test('VERSION in sw.js is v + de versie uit package.json', () => {
    assert.equal(swVersie(), `v${pakket.version}`);
});

test('footer van index.html noemt dezelfde versie', () => {
    const m = lees('index.html').match(/Versie (\d+\.\d+\.\d+)/);
    assert.ok(m, 'geen "Versie x.y.z" in index.html');
    assert.equal(m[1], pakket.version);
});

test('README noemt dezelfde versie, in de kop en in de changelog', t => {
    if (!README_CONTROLEREN) {
        t.skip('README wordt bij de release bijgewerkt; zet README_CONTROLEREN op true');
        return;
    }
    const readme = lees('README.md');
    const kop = readme.match(/\*\*Versie:\*\* (\d+\.\d+\.\d+)/);
    assert.ok(kop, 'geen "**Versie:** x.y.z" in README.md');
    assert.equal(kop[1], pakket.version);
    assert.ok(readme.includes(`### v${pakket.version}`),
        `geen changelogkop "### v${pakket.version}" in README.md`);
});

test('elk assets/js/*.js staat in PRECACHE_URLS', () => {
    const urls = new Set(precacheUrls());
    const ontbreekt = readdirSync(join(ROOT, 'assets/js'))
        .filter(f => f.endsWith('.js'))
        .map(f => `assets/js/${f}`)
        .filter(pad => !urls.has(pad));
    assert.deepEqual(ontbreekt, [], `ontbreekt in PRECACHE_URLS: ${ontbreekt.join(', ')}`);
});

test('index.html haalt elke module vooraf op, en alleen modules die bestaan', () => {
    const html = lees('index.html');
    const vooraf = [...html.matchAll(/rel="modulepreload" href="([^"]+)"/g)].map(m => m[1]).sort();
    const modules = readdirSync(join(ROOT, 'assets/js'))
        .filter(f => f.endsWith('.js') && !html.includes(`<script src="assets/js/${f}"`))
        .map(f => `assets/js/${f}`).sort();
    assert.deepEqual(vooraf, modules);
});

test('elke URL in PRECACHE_URLS bestaat', () => {
    const weg = precacheUrls()
        .filter(url => url !== './')
        .filter(url => { try { readFileSync(join(ROOT, url)); return false; } catch { return true; } });
    assert.deepEqual(weg, [], `bestaat niet: ${weg.join(', ')}`);
});

function lijst(naam) {
    const blok = sw.match(new RegExp(`^const ${naam} = \\[([\\s\\S]*?)\\]`, 'm'));
    assert.ok(blok, `sw.js bevat geen ${naam}`);
    return [...blok[1].matchAll(/'([^']+)'/g)].map(m => m[1]);
}

test('elk databestand dat api.js laadt gaat bij de installatie in de opslag', () => {
    const geladen = [...lees('assets/js/api.js').matchAll(/\$\{BASE_URL\}\/([^`]+)`/g)].map(m => m[1]).sort();
    assert.ok(geladen.length > 10);
    assert.deepEqual([...lijst('DATA_URLS'), ...lijst('EXTRA_DATA_URLS')].sort(), geladen);
});

test('elke tekening uit materieel.json gaat in de opslag', () => {
    const db = JSON.parse(lees('materieel.json'));
    const nodig = new Set([db.exact, db.types, db.namen, db.wagons].flatMap(groep => Object.values(groep)));
    assert.deepEqual([...nodig].filter(naam => !lijst('EXTRA_STATIC_URLS').includes(naam)), []);
    for (const naam of lijst('EXTRA_STATIC_URLS')) readFileSync(join(ROOT, 'assets/images', naam));
});
