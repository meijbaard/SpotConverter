#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Gereden reizigerstreinen op de Bentheimroute, als invoer voor gaten.mjs.

Leest de maandbestanden 'services-jjjj-mm.csv.gz' uit het archief van Rijden de Treinen
(https://www.rijdendetreinen.nl/open-data/treinarchief, CC BY 4.0) en schrijft per maand
{datum: [[soort, [[station, gepland aan, gepland weg, echt aan, echt weg], ...]], ...]},
in minuten van de dag. Uitgevallen haltes en bussen tellen niet mee.

Gebruik: python3 chatmining/gereden_treinen.py /map/met/uitvoer services-2026-*.csv.gz
"""
import csv
import gzip
import json
import re
import sys
from datetime import datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
STATIONS = set(json.loads((ROOT / "trajecten.json").read_text(encoding="utf-8"))["Bentheimroute"])

DATUM, SOORT, STATION = 1, 2, 9
AAN, AAN_LAAT, AAN_UIT, WEG, WEG_LAAT, WEG_UIT = 11, 12, 13, 14, 15, 16


def minuten(tekst, dag):
    return (datetime.fromisoformat(tekst).replace(tzinfo=None) - dag).total_seconds() / 60


def halte(rij, dag):
    """Eén halte, of None als de trein er niet kwam."""
    aan = rij[AAN] if rij[AAN_UIT] != "true" else ""
    weg = rij[WEG] if rij[WEG_UIT] != "true" else ""
    if not aan and not weg:
        return None
    a = minuten(aan or weg, dag)
    w = minuten(weg or aan, dag)
    return [rij[STATION], a, w, a + float((aan and rij[AAN_LAAT]) or 0), w + float((weg and rij[WEG_LAAT]) or 0)]


def rit(rijen):
    soort = rijen[0][SOORT]
    if "bus" in soort.lower():
        return None
    dag = datetime.fromisoformat(rijen[0][DATUM])
    haltes = [h for h in (halte(r, dag) for r in rijen if r[STATION] in STATIONS) if h]
    return [soort, haltes] if len(haltes) > 1 else None


def lees(pad):
    dagen, rijen = {}, []

    def klaar():
        gereden = rit(rijen) if rijen else None
        if gereden:
            dagen.setdefault(rijen[0][DATUM], []).append(gereden)

    with gzip.open(pad, "rt", encoding="utf-8", newline="") as bestand:
        lezer = csv.reader(bestand)
        next(lezer)
        for rij in lezer:
            if rijen and rij[0] != rijen[0][0]:
                klaar()
                rijen = []
            rijen.append(rij)
        klaar()
    return dagen


def main():
    if len(sys.argv) < 3:
        sys.exit("Gebruik: python3 chatmining/gereden_treinen.py /map/met/uitvoer services-2026-*.csv.gz")
    uit = Path(sys.argv[1])
    uit.mkdir(parents=True, exist_ok=True)
    for pad in sys.argv[2:]:
        maand = re.search(r"\d{4}-\d{2}", Path(pad).name)
        if not maand:
            sys.exit(f"Geen maand in de bestandsnaam: {Path(pad).name}")
        dagen = lees(pad)
        (uit / f"{maand[0]}.json").write_text(json.dumps(dagen, separators=(",", ":")), encoding="utf-8")
        print(maand[0], len(dagen), "dagen,", sum(map(len, dagen.values())), "treinen")


if __name__ == "__main__":
    main()
