#!/usr/bin/env python3
"""spotconverter_bezoekers.py — hoeveel mensen bezoeken SpotConverter?

Leest de toegangslogs van Nginx Proxy Manager (proxy-host-*_access.log, ook
gedraaide en gezipte versies) en telt per domein en per dag:

  bezoekers   unieke combinaties van IP-adres en browser op die dag
  bezoeken    paginaladingen (de app zelf of een html-pagina)
  terugkeer   bezoekers die op een eerdere dag in de periode ook al kwamen

Alleen tellingen, geen persoonsgegevens: IP-adressen en browsers worden in het
geheugen gehasht met een willekeurige sleutel die na het draaien weg is, en
nergens weggeschreven.

Wat niet meetelt: bots en crawlers, Uptime Kuma, de /healthz-controle,
foutpagina's en losse bestanden (js, css, json, afbeeldingen). Omdat de app een
PWA is met network-first navigatie, vraagt een bezoeker met verbinding de
pagina altijd op bij de server; wie offline opent, wordt niet geteld.

Gebruik:
  python3 spotconverter_bezoekers.py [--logs MAP] [--dagen 30] [--per dag|week|maand] [--json]

  --logs   map met de NPM-logs (standaard: $NPM_LOGS of ./data/logs)
  --dagen  hoeveel dagen terug (standaard 30; 0 = alles wat in de logs staat)
  --per    groepering van de tabel (standaard dag)
  --domein extra domein om te tellen (mag vaker)
"""
import argparse
import gzip
import hashlib
import json
import os
import re
import secrets
import sys
from collections import defaultdict
from datetime import datetime, timedelta, timezone
from pathlib import Path

DOMEINEN = ['spotconverter.markeijbaard.nl', 'spotconverter.tijmenopstoom.nl']

# Logformaat 'proxy' van Nginx Proxy Manager:
# [$time_local] $upstream_cache_status $upstream_status $status - $request_method
# $scheme $host "$request_uri" [Client $remote_addr] [Length ..] [Gzip ..]
# [Sent-to ..] "$http_user_agent" "$http_referer"
REGEL = re.compile(
    r'^\[(?P<tijd>[^\]]+)\]\s+\S+\s+\S+\s+(?P<status>\d{3})\s+-\s+'
    r'(?P<methode>[A-Z]+)\s+\S+\s+(?P<host>\S+)\s+"(?P<uri>[^"]*)"\s+'
    r'\[Client (?P<ip>[^\]]+)\].*?"(?P<ua>[^"]*)"\s+"(?P<ref>[^"]*)"\s*$'
)

BOT = re.compile(
    r'bot|crawl|spider|slurp|preview|monitor|uptime|kuma|curl|wget|python|'
    r'go-http|java/|okhttp|httpclient|headless|lighthouse|scan|fetch|feed|'
    r'facebookexternalhit|whatsapp|telegram|discord|skype',
    re.I,
)

# Paginaladingen: de app (/, /index.html, ?q=...) en de andere html-pagina's
PAGINA = re.compile(r'^/(?:[\w\-]+(?:\.html)?)?/?(?:\?.*)?$')
GEEN_PAGINA = re.compile(r'^/(?:healthz|sw\.js|manifest\.json|favicon\.ico|robots\.txt)', re.I)


def open_log(pad):
    if pad.suffix == '.gz':
        return gzip.open(pad, 'rt', encoding='utf-8', errors='replace')
    return open(pad, encoding='utf-8', errors='replace')


def logbestanden(map_):
    return sorted(p for p in Path(map_).glob('proxy-host-*_access.log*') if p.is_file())


def is_pagina(uri):
    pad = uri.split('?', 1)[0]
    if GEEN_PAGINA.match(pad):
        return False
    if pad.endswith('.html') or pad in ('', '/'):
        return True
    # pad zonder extensie (bv. /disclaimer bij try_files $uri.html)
    return PAGINA.match(uri) is not None and '.' not in pad.rsplit('/', 1)[-1]


def periode_sleutel(dag, per):
    if per == 'week':
        jaar, week, _ = dag.isocalendar()
        return f'{jaar}-W{week:02d}'
    if per == 'maand':
        return dag.strftime('%Y-%m')
    return dag.isoformat()


def tel(map_, domeinen, dagen, per, nu=None):
    sleutel = secrets.token_bytes(16)
    nu = nu or datetime.now(timezone.utc)
    grens = (nu - timedelta(days=dagen)).date() if dagen > 0 else None
    domeinen = [d.lower() for d in domeinen]

    # per domein: dag -> set(hash), dag -> aantal bezoeken
    bezoekers = {d: defaultdict(set) for d in domeinen}
    bezoeken = {d: defaultdict(int) for d in domeinen}
    regels = herkend = bots = 0
    bestanden = logbestanden(map_)

    for pad in bestanden:
        try:
            with open_log(pad) as f:
                for regel in f:
                    regels += 1
                    m = REGEL.match(regel)
                    if not m:
                        continue
                    host = m['host'].lower().split(':')[0]
                    if host not in bezoekers:
                        continue
                    herkend += 1
                    if m['methode'] != 'GET' or m['status'] not in ('200', '304'):
                        continue
                    if not is_pagina(m['uri']):
                        continue
                    ua = m['ua']
                    if not ua or ua == '-' or BOT.search(ua):
                        bots += 1
                        continue
                    try:
                        tijd = datetime.strptime(m['tijd'], '%d/%b/%Y:%H:%M:%S %z')
                    except ValueError:
                        continue
                    dag = tijd.date()
                    if grens and dag < grens:
                        continue
                    h = hashlib.blake2b(f"{m['ip']}|{ua}".encode(), key=sleutel,
                                        digest_size=12).digest()
                    bezoekers[host][dag].add(h)
                    bezoeken[host][dag] += 1
        except OSError as e:
            print(f'Kan {pad} niet lezen: {e}', file=sys.stderr)

    resultaat = {'bestanden': len(bestanden), 'regels': regels,
                 'regels_voor_domeinen': herkend, 'bots_overgeslagen': bots,
                 'per': per, 'domeinen': {}}
    for d in domeinen:
        rijen = defaultdict(lambda: {'bezoekers': set(), 'bezoeken': 0, 'terugkeer': set()})
        gezien = set()
        for dag in sorted(bezoekers[d]):
            k = periode_sleutel(dag, per)
            vandaag = bezoekers[d][dag]
            rijen[k]['bezoekers'] |= vandaag
            rijen[k]['bezoeken'] += bezoeken[d][dag]
            rijen[k]['terugkeer'] |= (vandaag & gezien)
            gezien |= vandaag
        resultaat['domeinen'][d] = {
            'totaal_unieke_bezoekers': len(gezien),
            'totaal_bezoeken': sum(bezoeken[d].values()),
            'rijen': [{'periode': k, 'bezoekers': len(v['bezoekers']),
                       'bezoeken': v['bezoeken'], 'terugkeer': len(v['terugkeer'])}
                      for k, v in sorted(rijen.items())],
        }
    # Beide domeinen samen (dezelfde persoon op beide telt één keer)
    alle = set()
    for d in domeinen:
        for s in bezoekers[d].values():
            alle |= s
    resultaat['samen_unieke_bezoekers'] = len(alle)
    return resultaat


def druk_af(r):
    print(f"Logbestanden: {r['bestanden']}  regels: {r['regels']}  "
          f"voor deze domeinen: {r['regels_voor_domeinen']}  bots overgeslagen: {r['bots_overgeslagen']}")
    for d, info in r['domeinen'].items():
        print(f'\n{d}')
        print('-' * len(d))
        if not info['rijen']:
            print('  geen bezoeken gevonden')
            continue
        print(f"  {r['per']:<12}{'bezoekers':>10}{'bezoeken':>10}{'terugkeer':>11}")
        for rij in info['rijen']:
            print(f"  {rij['periode']:<12}{rij['bezoekers']:>10}{rij['bezoeken']:>10}{rij['terugkeer']:>11}")
        print(f"  {'totaal':<12}{info['totaal_unieke_bezoekers']:>10}{info['totaal_bezoeken']:>10}")
    print(f"\nUnieke bezoekers op beide domeinen samen: {r['samen_unieke_bezoekers']}")
    print('bezoekers = unieke IP+browser; per week/maand telt iemand één keer per periode.')


def main(argv=None):
    p = argparse.ArgumentParser(description='Tel bezoekers van SpotConverter uit de NPM-logs.')
    p.add_argument('--logs', default=os.environ.get('NPM_LOGS', './data/logs'))
    p.add_argument('--dagen', type=int, default=30)
    p.add_argument('--per', choices=['dag', 'week', 'maand'], default='dag')
    p.add_argument('--domein', action='append', default=[])
    p.add_argument('--json', action='store_true')
    a = p.parse_args(argv)
    if not Path(a.logs).is_dir():
        p.error(f'map {a.logs} bestaat niet; geef --logs of zet NPM_LOGS')
    r = tel(a.logs, DOMEINEN + a.domein, a.dagen, a.per)
    if not r['bestanden']:
        p.error(f'geen proxy-host-*_access.log in {a.logs}')
    if a.json:
        print(json.dumps(r, indent=2, ensure_ascii=False))
    else:
        druk_af(r)


if __name__ == '__main__':
    main()
