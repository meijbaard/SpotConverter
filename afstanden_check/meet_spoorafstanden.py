#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Meet afstanden tussen buurstations langs het spoor, met de open data van
ProRail (Basiskaart, CC-BY 4.0), en vervang daarmee de geschatte waarden in
afstanden.csv.

Handmatig ingevulde afstanden en de trajecten in GEIJKT blijven staan. Als geschat geldt een waarde die
gelijk is aan hemelsbreed x 1,2 (de oude formule van genereer_afstanden.py) of
die een decimaal heeft (een eerdere uitkomst van dit script). Is een paar niet
betrouwbaar te meten (geen aansluitend spoor in de data, of een omweg van meer
dan 35%, bij havensporen 300%), dan wordt een geschatte waarde hemelsbreed x 1,05: de mediane
verhouding op de wel gemeten paren.

Gebruik: python3 afstanden_check/meet_spoorafstanden.py [--dry-run]
Heeft netwerktoegang tot maps.prorail.nl nodig; geen dependencies.
Kortere of langere afstanden verschuiven de rijtijden: kijk daarna ook naar
snelheden.json en draai chatmining/backtest.mjs.
"""
import csv
import heapq
import json
import math
import sys
import urllib.parse
import urllib.request
from collections import defaultdict
from pathlib import Path

from genereer_afstanden import SPOORFACTOR, haversine_km

BASIS = Path(__file__).resolve().parent
ROOT = BASIS.parent
DIENST = "https://maps.prorail.nl/arcgis/rest/services/"
OUDE_FACTOR = 1.2
MAX_OMWEG = 1.35
MAX_OMWEG_HAVEN = 4  # havensporen (trajecten 'Haven ...') draaien vaak om
# Op deze trajecten zijn afstand, snelheid en padminuten samen geijkt op de
# groepsspots; daar blijven de afstanden staan zoals ze zijn
GEIJKT = ("Bentheimroute", "Gooilijn-", "Zwijndrecht - Kijfhoek")
CEL = 40          # rastercel in meters
STAP = 20         # punten op het spoor om de zoveel meter
KOPPEL = 25       # lijnen die zo dicht bij elkaar komen sluiten op elkaar aan
ZOEK = 250        # zo ver mag een station van het spoor liggen


def haal(laag, velden):
    vraag = urllib.parse.urlencode({"where": "1=1", "outFields": velden, "outSR": 28992, "f": "json"})
    with urllib.request.urlopen(f"{DIENST}{laag}/query?{vraag}", timeout=120) as r:
        data = json.load(r)
    if data.get("error") or not data.get("features") or data.get("exceededTransferLimit"):
        raise RuntimeError(f"Onvolledig antwoord van {laag}")
    return data["features"]


def naar_rd(lat, lon):
    """WGS84 naar Rijksdriehoek in meters (benadering, ruim binnen een meter)."""
    p, l = 0.36 * (lat - 52.15517440), 0.36 * (lon - 5.38720621)
    x = (155000 + 190094.945 * l - 11832.228 * p * l - 114.221 * p**2 * l - 32.391 * l**3
         - 0.705 * p - 2.340 * p**3 * l - 0.608 * p * l**3 - 0.008 * l**2 + 0.148 * p**2 * l**3)
    y = (463000 + 309056.544 * p + 3638.893 * l**2 + 73.077 * p**2 - 157.984 * p * l**2
         + 59.788 * p**3 + 0.433 * l - 6.439 * p**2 * l**2 - 0.032 * p * l + 0.092 * l**4 - 0.054 * p * l**4)
    return x, y


class Spoornet:
    def __init__(self, lijnen):
        self.punten, self.lijn = [], []
        self.buren, self.raster = defaultdict(list), defaultdict(list)
        nr = 0
        for f in lijnen:
            for pad in (f.get("geometry") or {}).get("paths", []):
                nr += 1
                vorige = self._punt(pad[0][:2], nr)
                for a, b in zip(pad, pad[1:]):
                    lengte = math.dist(a[:2], b[:2])
                    n = max(1, int(lengte // STAP))
                    for s in range(1, n + 1):
                        nu = self._punt((a[0] + (b[0] - a[0]) * s / n, a[1] + (b[1] - a[1]) * s / n), nr)
                        self._koppel(vorige, nu, lengte / n)
                        vorige = nu
        for i, p in enumerate(self.punten):
            for d, j in self.nabij(p, KOPPEL):
                if j > i and self.lijn[i] != self.lijn[j]:
                    self._koppel(i, j, d)

    def _punt(self, p, nr):
        self.punten.append(tuple(p))
        self.lijn.append(nr)
        self.raster[int(p[0] // CEL), int(p[1] // CEL)].append(len(self.punten) - 1)
        return len(self.punten) - 1

    def _koppel(self, i, j, d):
        self.buren[i].append((j, d))
        self.buren[j].append((i, d))

    def nabij(self, p, straal):
        r, cx, cy = int(straal // CEL) + 1, int(p[0] // CEL), int(p[1] // CEL)
        for i in range(cx - r, cx + r + 1):
            for j in range(cy - r, cy + r + 1):
                for q in self.raster.get((i, j), ()):
                    d = math.dist(p, self.punten[q])
                    if d <= straal:
                        yield d, q

    def km(self, a, b, grens_km):
        """Kortste afstand langs het spoor in km, of None."""
        bij_a, bij_b = list(self.nabij(a, ZOEK)), list(self.nabij(b, ZOEK))
        if not bij_a or not bij_b:
            return None
        doel = {q for d, q in bij_b if d <= min(bij_b)[0] + 20}
        rij = [(0, q) for d, q in bij_a if d <= min(bij_a)[0] + 20]
        klaar = set()
        while rij:
            d, q = heapq.heappop(rij)
            if q in klaar:
                continue
            if q in doel:
                return d / 1000
            if d > grens_km * 1000:
                return None
            klaar.add(q)
            for r, w in self.buren[q]:
                if r not in klaar:
                    heapq.heappush(rij, (d + w, r))
        return None


def main():
    trajecten = json.loads((ROOT / "trajecten.json").read_text(encoding="utf-8"))
    coords = json.loads((BASIS / "out_osm" / "osm_stations_coords.json").read_text(encoding="utf-8"))
    coords = {c: {"lat": float(p["lat"]), "lon": float(p["lon"])} for c, p in coords.items()}
    plek = {c: naar_rd(p["lat"], p["lon"]) for c, p in coords.items()}
    for f in haal("Gebiedsindelingen_ProRail/MapServer/20", "AFKORTING,LATITUDE,LONGITUDE"):
        x = f["attributes"]
        if x["AFKORTING"] and x["LATITUDE"]:
            plek[x["AFKORTING"].upper()] = naar_rd(x["LATITUDE"], x["LONGITUDE"])
    net = Spoornet(haal("ProRail_basiskaart/FeatureServer/6", "GEOSUBCODE"))

    with open(ROOT / "afstanden.csv", encoding="utf-8") as f:
        rijen = list(csv.reader(f))
    kolom = {c: i for i, c in enumerate(rijen[0])}
    rij = {r[0]: r for r in rijen[1:]}

    paren = {tuple(sorted(p)) for route in trajecten.values() for p in zip(route, route[1:])}
    paren -= {tuple(sorted(p)) for naam, route in trajecten.items() if naam.startswith(GEIJKT)
              for p in zip(route, route[1:])}
    haven = {tuple(sorted(p)) for naam, route in trajecten.items() if naam.startswith("Haven")
             for p in zip(route, route[1:])}
    gemeten = geschat = behouden = 0
    voor = na = 0.0
    for a, b in sorted(paren):
        if a not in coords or b not in coords:
            continue
        oud = rij[a][kolom[b]]
        hemelsbreed = haversine_km(coords[a], coords[b])
        if "." not in oud and float(oud or 0) != max(1, round(hemelsbreed * OUDE_FACTOR)):
            behouden += 1
            continue
        km = net.km(plek[a], plek[b], max(8, hemelsbreed * 2)) if a in plek and b in plek else None
        recht = math.dist(plek[a], plek[b]) / 1000
        if km is None or not recht * 0.97 - 0.3 <= km <= recht * (MAX_OMWEG_HAVEN if (a, b) in haven else MAX_OMWEG) + 0.3:
            km = hemelsbreed * SPOORFACTOR
            geschat += 1
        else:
            gemeten += 1
        nieuw = f"{max(0.3, km):.1f}"
        voor, na = voor + float(oud or 0), na + float(nieuw)
        rij[a][kolom[b]] = rij[b][kolom[a]] = nieuw

    print(f"Gemeten: {gemeten}, geschat: {geschat}, handmatig behouden: {behouden}")
    print(f"Vervangen afstanden samen: {voor:.0f} -> {na:.0f} km")
    if "--dry-run" in sys.argv:
        print("Dry-run: er is niets weggeschreven.")
        return
    with open(ROOT / "afstanden.csv", "w", encoding="utf-8", newline="") as f:
        csv.writer(f, lineterminator="\n").writerows(rijen)
    print("Geschreven: afstanden.csv")


if __name__ == "__main__":
    main()
