import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';

const map = new URL('../afstanden_check/prorail/', import.meta.url);

test('bewaarde ProRail-data is compleet en onbeschadigd', () => {
    const { lagen } = JSON.parse(readFileSync(new URL('overzicht.json', map)));
    assert.equal(Object.keys(lagen).length, 10);
    for (const [naam, laag] of Object.entries(lagen)) {
        const inhoud = gunzipSync(readFileSync(new URL(`${naam}.geojson.gz`, map)));
        assert.equal(createHash('sha256').update(inhoud).digest('hex'), laag.sha256, naam);
        assert.ok(laag.aantal > 0, naam);
    }
});
