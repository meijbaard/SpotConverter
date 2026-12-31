#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Bewaar de open spoordata van ProRail lokaal, voor als de dienst ooit stopt.

Haalt de lagen hieronder compleet op en zet ze als gecomprimeerde GeoJSON
(WGS84, zes decimalen) in afstanden_check/prorail/. overzicht.json noemt per laag
het aantal objecten en de sha256 van de uitgepakte inhoud. Er wordt pas iets
vervangen als een laag volledig binnen is; een lege of onvolledige laag laat de
bewaarde versie staan.

Bron: ProRail, "Deze mapservice kan met een bronvermelding vrijelijk gebruikt
worden. Er zijn geen gebruiksrestricties."

Gebruik: python3 afstanden_check/bewaar_prorail.py [--controleer]
--controleer leest alleen de bewaarde bestanden na, zonder netwerk.
"""
import gzip
import hashlib
import json
import sys
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import date
from pathlib import Path

MAP = Path(__file__).resolve().parent / "prorail"
DIENST = "https://maps.prorail.nl/arcgis/rest/services/"
BASIS = "ProRail_basiskaart/FeatureServer/"
GEBIED = "Gebiedsindelingen_ProRail/MapServer/"
LAGEN = {
    "overwegen": BASIS + "0",
    "stations": BASIS + "1",
    "dienstregelpunten": GEBIED + "20",
    "dienstregelpunt_spoor": GEBIED + "22",
    "hectometerpunten": BASIS + "3",
    "spoorhartlijnen": BASIS + "6",
    "wissels": BASIS + "7",
    "kruisingen": BASIS + "8",
    "spoortakdelen": BASIS + "9",
    "hoofdspoor_goederen": GEBIED + "42",
    "goederenlijnen": "Goederenlijnen/MapServer/11",
}
STAP = 1000


def vraag(laag, **velden):
    url = f"{DIENST}{laag}/query?{urllib.parse.urlencode({'where': '1=1', **velden})}"
    with urllib.request.urlopen(url, timeout=120) as r:
        data = json.load(r)
    if data.get("error"):
        raise RuntimeError(f"{laag}: {data['error']}")
    return data


def haal(laag):
    ids = vraag(laag, returnIdsOnly="true", f="json")
    sleutel, nummers = ids["objectIdFieldName"], sorted(ids["objectIds"] or [])
    objecten = []
    for i in range(0, len(nummers), STAP):
        deel = nummers[i:i + STAP]
        objecten += vraag(laag, where=f"{sleutel}>={deel[0]} AND {sleutel}<={deel[-1]}", outFields="*",
                          outSR=4326, geometryPrecision=6, f="geojson")["features"]
    if not nummers or len(objecten) != len(nummers):
        raise RuntimeError(f"{laag}: {len(objecten)} van {len(nummers)} objecten ontvangen")
    for o in objecten:
        # Lege velden en namen van bewerkers horen niet in het archief
        o["properties"] = {k: v for k, v in o["properties"].items()
                           if v not in (None, "") and "user" not in k.lower() and "editor" not in k.lower()}
    return {"type": "FeatureCollection", "features": objecten}


def lees(naam):
    """De bewaarde laag als GeoJSON."""
    return json.loads(gzip.decompress((MAP / f"{naam}.geojson.gz").read_bytes()))


def controleer():
    overzicht = json.loads((MAP / "overzicht.json").read_text(encoding="utf-8"))
    fouten = 0
    for naam, o in overzicht["lagen"].items():
        inhoud = gzip.decompress((MAP / f"{naam}.geojson.gz").read_bytes())
        goed = (hashlib.sha256(inhoud).hexdigest() == o["sha256"]
                and len(json.loads(inhoud)["features"]) == o["aantal"])
        fouten += not goed
        print(f"{'ok  ' if goed else 'FOUT'} {naam}: {o['aantal']} objecten, opgehaald {o['opgehaald']}")
    return fouten


def main():
    if "--controleer" in sys.argv:
        sys.exit(1 if controleer() else 0)
    MAP.mkdir(exist_ok=True)
    pad = MAP / "overzicht.json"
    lagen = json.loads(pad.read_text(encoding="utf-8"))["lagen"] if pad.exists() else {}
    fouten = 0
    with ThreadPoolExecutor(4) as pool:
        taken = {naam: pool.submit(haal, laag) for naam, laag in LAGEN.items()}
    for naam, taak in taken.items():
        try:
            data = taak.result()
        except Exception as fout:  # de vorige bewaarde versie blijft staan
            print(f"{naam}: niet bijgewerkt ({fout})")
            fouten += 1
            continue
        inhoud = json.dumps(data, ensure_ascii=False, separators=(",", ":")).encode()
        som = hashlib.sha256(inhoud).hexdigest()
        if lagen.get(naam, {}).get("sha256") == som:
            print(f"{naam}: ongewijzigd")
            continue
        bestand = MAP / f"{naam}.geojson.gz"
        bestand.write_bytes(gzip.compress(inhoud, 9, mtime=0))
        lagen[naam] = {"aantal": len(data["features"]), "opgehaald": date.today().isoformat(),
                       "bron": DIENST + LAGEN[naam], "sha256": som}
        print(f"{naam}: {len(data['features'])} objecten, {bestand.stat().st_size / 1e6:.2f} MB")
    pad.write_text(json.dumps({
        "bron": "ProRail (maps.prorail.nl), vrij te gebruiken met bronvermelding",
        "bewerking": "Omgezet naar WGS84 met zes decimalen; lege velden en namen van bewerkers weggelaten",
        "lagen": lagen}, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    sys.exit(1 if fouten else 0)


if __name__ == "__main__":
    main()
