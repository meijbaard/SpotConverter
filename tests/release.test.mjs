// release.test.mjs — bewaakt dat een release overal hetzelfde versienummer
// draagt en dat de service worker de hele app-shell precachet.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { alleBeelden } from '../assets/js/beelden.js';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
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

test('de changelog levert de titel en tekst van de GitHub-release', () => {
    const maak = (...versie) => execFileSync('python3', ['-X', 'utf8', join(ROOT, 'beheer/releasetekst.py'), ...versie], { encoding: 'utf8' }).split('\n');
    const [titel, leeg, ...tekst] = maak();
    assert.match(titel, new RegExp(`^v${pakket.version.replaceAll('.', '\\.')} — .+`));
    assert.equal(leeg, '');
    assert.ok(tekst.join('').trim().length > 40 && !tekst.some(r => r.startsWith('#')));
    assert.match(maak('5.7.6')[0], /^v5\.7\.6 — /);
    assert.equal(maak('2.9.0')[2].startsWith('- '), true); // de laatste in de changelog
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
    const inOpslag = [...lijst('EXTRA_STATIC_URLS'), db.default];
    assert.deepEqual(alleBeelden(db).filter(naam => !inOpslag.includes(naam)), []);
    assert.deepEqual(inOpslag.filter(naam => !alleBeelden(db).includes(naam)), []);
    for (const naam of lijst('EXTRA_STATIC_URLS')) readFileSync(join(ROOT, 'assets/images', naam));
});

test('hooguit twintig tekeningen van Arthur, allemaal genoemd en in de kleine versie', () => {
    const { tekeningen } = JSON.parse(lees('materieel.json')).arthur;
    assert.ok(tekeningen.length <= 20);
    const png = readdirSync(join(ROOT, 'assets/images')).filter(f => f.endsWith('.png') && !/icoon|manifest/.test(f));
    assert.deepEqual(png.sort(), [...tekeningen].sort()); // eigen tekeningen zijn svg
    for (const naam of tekeningen) {
        const hoogte = readFileSync(join(ROOT, 'assets/images', naam)).readUInt32BE(20);
        assert.ok(hoogte <= 40, `${naam} is ${hoogte} hoog`);
    }
});

test('elk tabblad heeft een adres dat de server kent', () => {
    const paden = [...lees('assets/js/app.js').match(/const TABPADEN = \{([^}]*)\}/)[1].matchAll(/(\w+): '([^']*)'/g)];
    assert.deepEqual(paden.map(m => m[1]), [...lees('index.html').matchAll(/data-tab="(\w+)"/g)].map(m => m[1]));
    const server = lees('docker/nginx.conf').match(/location ~ \^\/\(([^)]*)\)\$ /)[1].split('|');
    assert.deepEqual(paden.map(m => m[2].slice(1)).filter(Boolean).sort(), server.sort());
});

test('de rooktest vraagt alleen afbeeldingen op die bestaan', () => {
    const paden = [...lees('docker/smoketest.sh').matchAll(/\/(assets\/[\w./-]+\.\w+)/g)].map(m => m[1]);
    assert.ok(paden.length);
    for (const pad of paden) assert.ok(existsSync(new URL(`../${pad}`, import.meta.url)), pad);
});
