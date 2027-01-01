#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Maakt reizigerspatroon.json: de geplande reizigerstreinen van de komende dagen,
uit de treindienst bij het NDOV Loket (IFF-formaat, CC0, zonder sleutel). De webapp
legt daar een goederentrein naast.

Gebruik:
  python3 reizigers/haal_reizigerspatroon.py                 # ophalen en schrijven
  python3 reizigers/haal_reizigerspatroon.py --zip pad.zip   # eerder opgehaald bestand
  python3 reizigers/haal_reizigerspatroon.py --zelftest

Vorm van het bestand:
  dagen     de datums waar de bitjes bij 'ritten' naar verwijzen (bit 0 = de eerste)
  stations  stationscodes
  plaatsen  namen van eindbestemmingen die niet in stations.csv staan (buitenland)
  namen     [soort trein, vervoerder]
  routes    rijen volgnummers uit 'stations'; n = stopt daar, -n-1 = rijdt erlangs
  treinen   [naam, route, tijden, ritten, nummers]: 'tijden' heeft per halte na de eerste
            [rijtijd, stoptijd] achter elkaar; 'ritten' is [vertrekminuut, dagbits, ...];
            'nummers' heeft per rit het treinnummer, of een rij als dat onderweg wisselt
"""
import argparse
import csv
import io
import json
import re
import sys
import urllib.request
import zipfile
from collections import defaultdict
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
UIT = ROOT / "reizigerspatroon.json"
BRON = "https://data.ndovloket.nl/iff/ns-latest.zip"
DAGEN = 15                  # gisteren en twee weken vooruit
MINSTENS_TREINEN = 3000     # op de drukste dag; minder betekent een kapot of half bestand
GEEN_TREIN = re.compile(r"bus|metro|tram", re.I)


def regels(zf, naam):
    return zf.read(naam).decode("latin-1").splitlines()


def minuten(tijd):
    """'2503' -> 1503; na middernacht telt IFF door boven de 24 uur."""
    tijd = tijd.strip()
    return int(tijd[:2]) * 60 + int(tijd[2:4])


def tabel(zf, naam, sleutel, waarde):
    uit = {}
    for regel in regels(zf, naam)[1:]:
        velden = regel.split(",")
        if len(velden) > max(sleutel, waarde):
            uit[velden[sleutel].strip()] = velden[waarde].strip()
    return uit


def lees_voetnoten(zf):
    """voetnootnummer -> rij nullen en enen, één per dag van de dienstregeling."""
    uit, nummer = {}, None
    for regel in regels(zf, "footnote.dat")[1:]:
        if regel.startswith("#"):
            nummer = int(regel[1:])
        else:
            uit[nummer] = regel.strip()
    return uit


def lees_treinen(zf):
    trein = None
    for regel in regels(zf, "timetbls.dat")[1:]:
        soort, v = regel[0], regel[1:].split(",")
        if soort == "#":
            if trein:
                yield trein
            trein = {"vervoerder": None, "nummers": [], "voetnoot": None, "soort": None, "stops": []}
        elif soort == "%":
            # Wisselt een trein onderweg van vervoerder, dan telt de eerste
            trein["vervoerder"] = trein["vervoerder"] or v[0].strip()
            trein["nummers"].append(int(v[1].strip() or 0))
        elif soort == "-":
            if trein["voetnoot"] is None:
                trein["voetnoot"] = int(v[0])
        elif soort == "&":
            trein["soort"] = trein["soort"] or v[0].strip()
        elif soort in "><.":
            trein["stops"].append((v[0].strip().upper(), minuten(v[1]), minuten(v[1])))
        elif soort == "+":
            trein["stops"].append((v[0].strip().upper(), minuten(v[1]), minuten(v[2])))
        elif soort == ";":
            trein["stops"].append((v[0].strip().upper(), None, None))
    if trein:
        yield trein


def bouw(zf, vandaag, bekend):
    kop = regels(zf, "delivery.dat")[0].split(",")
    begin = datetime.strptime(kop[1], "%d%m%Y").date()
    vervoerders = tabel(zf, "company.dat", 0, 2)
    soorten = tabel(zf, "trnsmode.dat", 0, 1)
    plaatsen = {code.upper(): naam for code, naam in tabel(zf, "stations.dat", 1, 9).items()}
    voetnoten = lees_voetnoten(zf)
    lengte = max(len(v) for v in voetnoten.values())

    # Gisteren telt mee voor de ritten na middernacht; een nieuwe levering kan later beginnen
    eerste = max(vandaag - timedelta(days=1), begin)
    dagen = [eerste + timedelta(days=i) for i in range(DAGEN) if (eerste - begin).days + i < lengte]
    if not dagen:
        sys.exit("de dienstregeling in het bestand is voorbij; reizigerspatroon.json blijft zoals hij was")
    verschil = (eerste - begin).days

    # Ritten met dezelfde route en dezelfde rijtijden zijn één trein met meer vertrektijden
    groepen = defaultdict(lambda: defaultdict(int))
    per_dag = [0] * len(dagen)
    for trein in lees_treinen(zf):
        soort = soorten.get(trein["soort"], trein["soort"] or "Trein")
        if GEEN_TREIN.search(soort) or len(trein["stops"]) < 2:
            continue
        loopt = voetnoten[trein["voetnoot"]]
        bits = sum(1 << i for i in range(len(dagen)) if loopt[verschil + i] == "1")
        if not bits:
            continue
        start = vorige = trein["stops"][0][1]
        tijden = []
        for _, aan, af in trein["stops"][1:]:
            if aan is not None:
                tijden += [aan - vorige, af - aan]
                vorige = af
        route = tuple((code, aan is not None) for code, aan, _ in trein["stops"])
        naam = (soort, vervoerders.get(trein["vervoerder"], ""))
        groepen[(naam, route, tuple(tijden))][(start, tuple(dict.fromkeys(trein["nummers"])))] |= bits
        for i in range(len(dagen)):
            per_dag[i] += bits >> i & 1

    codes = sorted({code for _, route, _ in groepen for code, _ in route})
    nr = {code: i for i, code in enumerate(codes)}
    namen = sorted({naam for naam, _, _ in groepen})
    naam_nr = {naam: i for i, naam in enumerate(namen)}
    routes, treinen = {}, []
    for (naam, route, tijden), starts in sorted(groepen.items()):
        rij = tuple(nr[code] if stopt else -nr[code] - 1 for code, stopt in route)
        ritten = [x for rit in sorted(starts) for x in (rit[0], starts[rit])]
        nummers = [n[0] if len(n) == 1 else list(n) for _, n in sorted(starts)]
        treinen.append([naam_nr[naam], routes.setdefault(rij, len(routes)), list(tijden), ritten, nummers])
    eindpunten = {route[-1][0] for _, route, _ in groepen}
    return {
        "_comment": "Automatisch gemaakt door reizigers/haal_reizigerspatroon.py uit de treindienst van het NDOV Loket (CC0). Niet met de hand bewerken; de vorm staat in dat script.",
        "bron": "NDOV Loket",
        "opgehaald": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "dagen": [d.isoformat() for d in dagen],
        "stations": codes,
        "plaatsen": {c: plaatsen[c] for c in sorted(eindpunten) if c not in bekend and c in plaatsen},
        "namen": [list(n) for n in namen],
        "routes": [list(r) for r in routes],
        "treinen": treinen,
    }, per_dag


def stationcodes():
    with open(ROOT / "stations.csv", encoding="utf-8-sig", newline="") as f:
        return {r["code"].upper() for r in csv.DictReader(f)}


KOP = "@100,04012027,10012027,0001,Test\r\n"
ZELFTEST = {
    "delivery.dat": KOP,
    "company.dat": KOP + "100,NS        ,NS            ,0000\r\n",
    "trnsmode.dat": KOP + "IC  ,Intercity    \r\nBSN ,Snelbus ipv trein   \r\n",
    "stations.dat": KOP + "1,vl     ,02,02,NL  ,0000,  ,0,0,Venlo     \r\n0,ddorf  ,02,02,D   ,0000,  ,0,0,Düsseldorf Hbf   \r\n",
    "footnote.dat": KOP + "#00001\r\n1100000\r\n#00002\r\n0100000\r\n#00003\r\n0000000\r\n",
    "timetbls.dat": KOP
    + "#00000001\r\n%100,00001,      ,001,003,     \r\n%100,00009,      ,003,003,     \r\n-00001,000,999\r\n&IC  ,001,003\r\n"
      ">vl     ,0800\r\n?2    ,2    ,00001\r\n;br     \r\n.hrt    ,0810\r\n+ehv    ,0840,0842\r\n<ddorf  ,0900\r\n"
    + "#00000002\r\n%100,00002,      ,001,003,     \r\n-00002,000,999\r\n&IC  ,001,003\r\n"
      ">vl     ,2430\r\n;br     \r\n.hrt    ,2440\r\n+ehv    ,2510,2512\r\n<ddorf  ,2530\r\n"
    + "#00000003\r\n%100,00003,      ,001,003,     \r\n-00001,000,999\r\n&BSN ,001,003\r\n>vl     ,0800\r\n<ehv    ,0900\r\n"
    + "#00000004\r\n%100,00004,      ,001,003,     \r\n-00003,000,999\r\n&IC  ,001,003\r\n>vl     ,0900\r\n<ehv    ,1000\r\n",
}


def zelftest():
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        for naam, tekst in ZELFTEST.items():
            z.writestr(naam, tekst.encode("latin-1"))
    data, per_dag = bouw(zipfile.ZipFile(buf), date(2027, 1, 1), {"VL", "BR", "HRT", "EHV"})
    assert data["dagen"][0] == "2027-01-04" and len(data["dagen"]) == 7, data["dagen"]
    assert data["stations"] == ["BR", "DDORF", "EHV", "HRT", "VL"], data["stations"]
    assert data["namen"] == [["Intercity", "NS"]] and data["plaatsen"] == {"DDORF": "Düsseldorf Hbf"}
    assert data["routes"] == [[4, -1, 3, 2, 1]], data["routes"]
    assert data["treinen"] == [[0, 0, [10, 0, 30, 2, 18, 0], [480, 3, 1470, 2], [[1, 9], 2]]], data["treinen"]
    assert per_dag[:3] == [1, 2, 0], per_dag
    print("zelftest geslaagd")


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--zip")
    p.add_argument("--zelftest", action="store_true")
    a = p.parse_args()
    if a.zelftest:
        return zelftest()
    if a.zip:
        inhoud = Path(a.zip).read_bytes()
    else:
        req = urllib.request.Request(BRON, headers={"User-Agent": "SpotConverter-dataverversing"})
        with urllib.request.urlopen(req, timeout=120) as r:
            inhoud = r.read()
    with zipfile.ZipFile(io.BytesIO(inhoud)) as zf:
        data, per_dag = bouw(zf, date.today(), stationcodes())
    print("treinen per dag:", per_dag)
    # Bij de dienstregelingswissel kan de nieuwe levering er al staan voordat hij begint
    vandaag = date.today().isoformat()
    if data["dagen"][0] > vandaag and UIT.exists() and vandaag in json.loads(UIT.read_text(encoding="utf-8"))["dagen"]:
        print("de nieuwe dienstregeling begint later; reizigerspatroon.json blijft zoals hij was")
        return
    if max(per_dag) < MINSTENS_TREINEN:
        sys.exit("te weinig treinen; reizigerspatroon.json blijft zoals hij was")
    UIT.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    print(f"{len(data['treinen'])} treinen, {UIT.stat().st_size / 1000:.0f} kB")


if __name__ == "__main__":
    main()
