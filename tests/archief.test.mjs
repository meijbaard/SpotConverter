// Tests voor chatmining/archief.py. Alle namen en berichten zijn verzonnen.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { leesExport } from '../chatmining/backtest.mjs';

const script = join(dirname(fileURLToPath(import.meta.url)), '..', 'chatmining', 'archief.py');

function werkmap(t) {
    const map = mkdtempSync(join(tmpdir(), 'archief-'));
    t.after(() => rmSync(map, { recursive: true, force: true }));
    const archief = join(map, '_chat-archief.txt');
    return {
        map, archief,
        draai: (...args) => execFileSync('python3', [script, '--archief', archief, ...args], { encoding: 'utf8' }),
        lees: () => readFileSync(archief, 'utf8')
    };
}

const EXPORT = [
    '[03-03-2026, 10:32:15] Zendertje Qwx: 10:30 Hgl ri Amf RFO 193 150',
    'met keteltrein, dank @Vlmzq Amersfoort',
    '[03-03-2026, 10:33:00] Vlmzq Amersfoort: Top zendertje! Bel 06-12345678 of +31 6 1234 5678, a.b@voorbeeld.nl',
    '[03-03-2026, 10:34:00] Vlmzq Amersfoort: ‎afbeelding weggelaten',
    '[03-03-2026, 10:35:00] Zendertje Qwx heeft iemand toegevoegd',
    '[03-03-2026, 10:36:00] Vlmzq Amersfoort: 10:35 Amersfoort 91 80 6193 150-1',
    ''
].join('\n');

test('archief: anonimiseert, houdt treingegevens heel en is leesbaar voor de backtest', t => {
    const w = werkmap(t);
    writeFileSync(join(w.map, 'a.txt'), EXPORT);
    w.draai('--export', join(w.map, 'a.txt'));
    const tekst = w.lees();
    assert.doesNotMatch(tekst, /zendertje|qwx|vlmzq|12345678|1234 5678|voorbeeld/i);
    const berichten = leesExport(tekst);
    assert.equal(berichten.length, 3);
    assert.match(berichten[0].tekst, /^10:30 Hgl ri Amf RFO 193 150\nmet keteltrein/);
    assert.equal(berichten[2].tekst, '10:35 Amersfoort 91 80 6193 150-1', 'stationsnaam en UIC-nummer blijven');
});

test('archief: overlappende exports en opnieuw draaien geven geen dubbelen', t => {
    const w = werkmap(t);
    writeFileSync(join(w.map, 'a.txt'), EXPORT);
    writeFileSync(join(w.map, 'b.txt'), EXPORT + '[04-03-2026, 09:00:00] Zendertje Qwx: 08:59 Dv\n');
    w.draai('--export', join(w.map, 'a.txt'));
    w.draai('--export', join(w.map, 'b.txt'), '--export', join(w.map, 'a.txt'));
    const eerste = w.lees();
    assert.equal(leesExport(eerste).length, 4);
    w.draai('--export', join(w.map, 'b.txt'));
    assert.equal(w.lees(), eerste);
});

const MAAK_DB = `
import sqlite3, sys
from datetime import datetime, timezone
db = sqlite3.connect(sys.argv[1])
db.executescript('''
CREATE TABLE ZWACHATSESSION (Z_PK INTEGER, ZPARTNERNAME TEXT, ZCONTACTJID TEXT);
CREATE TABLE ZWAMESSAGE (Z_PK INTEGER, ZCHATSESSION INTEGER, ZMESSAGEDATE REAL, ZTEXT TEXT, ZMESSAGETYPE INTEGER, ZMEDIAITEM INTEGER);
CREATE TABLE ZWAMEDIAITEM (Z_PK INTEGER, ZTITLE TEXT);
CREATE TABLE ZWAGROUPMEMBER (ZCHATSESSION INTEGER, ZCONTACTNAME TEXT, ZFIRSTNAME TEXT);
INSERT INTO ZWACHATSESSION VALUES (1,'Spotgroep','1@g.us'),(2,'Familie','2@g.us'),(3,'Iemand','3@s.whatsapp.net');
INSERT INTO ZWAMEDIAITEM VALUES (1,'11:20 Dv 186 200');
INSERT INTO ZWAGROUPMEMBER VALUES (1,'Zendertje Qwx','Zendertje');
''')
s = lambda *a: datetime(*a, tzinfo=timezone.utc).timestamp() - 978307200
db.executemany('INSERT INTO ZWAMESSAGE VALUES (?,?,?,?,?,?)', [
 (1,1,s(2026,3,3,9,32,15)+.7,'10:30 Hgl ri Amf RFO 193 150\\nmet keteltrein, dank @Vlmzq Amersfoort',0,None),
 (2,1,s(2026,7,1,9,21,0),None,1,1),
 (3,1,s(2026,7,1,9,22,0),'[01-07-2026, 11:00] Buiten Staander: 10:59 Amf, zei Zendertje',0,None),
 (4,1,s(2026,7,1,9,23,0),'systeem',6,None),
 (5,2,s(2026,7,1,9,24,0),'geheim',0,None)])
db.commit()
`;

test('archief: database sluit aan op een export, alleen de gekozen groep, zomertijd klopt', t => {
    const w = werkmap(t);
    const db = join(w.map, 'ChatStorage.sqlite');
    execFileSync('python3', ['-c', MAAK_DB, db]);
    const vooraf = readFileSync(db);
    const lijst = w.draai('--database', db);
    assert.match(lijst, /Spotgroep/);
    assert.doesNotMatch(lijst, /Iemand/);
    assert.ok(!existsSync(w.archief), 'zonder groepskeuze wordt niets bewaard');

    writeFileSync(join(w.map, 'a.txt'), EXPORT);
    w.draai('--export', join(w.map, 'a.txt'));
    w.draai('--database', db, '--groep', 'Spotgroep');
    const tekst = w.lees();
    assert.doesNotMatch(tekst, /geheim|systeem|zendertje|Buiten Staander/i);
    assert.equal(leesExport(tekst).length, 5, 'overlap met de export telt één keer');
    assert.match(tekst, /\[01-07-2026, 11:21:00\] Spotter: 11:20 Dv 186 200/);
    assert.deepEqual(readFileSync(db), vooraf, 'database blijft ongewijzigd');
});

test('archief: een fout laat het bestaande archief staan', t => {
    const w = werkmap(t);
    writeFileSync(join(w.map, 'a.txt'), EXPORT);
    w.draai('--export', join(w.map, 'a.txt'));
    const vooraf = w.lees();
    writeFileSync(join(w.map, 'leeg.txt'), 'geen export');
    const r = spawnSync('python3', [script, '--archief', w.archief, '--export', join(w.map, 'leeg.txt')]);
    assert.notEqual(r.status, 0);
    assert.equal(w.lees(), vooraf);
});
