#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Valideer de samenhang van de databestanden. Exitcode 1 bij fouten.

Checks:
  - trajecten.json: geldige JSON, elke code bestaat in stations.csv,
    geen dubbele codes binnen één traject
  - elk trajectstation heeft coördinaten (waarschuwing) en elke
    opeenvolgende afstand is ingevuld (waarschuwing)
  - overige JSON-databestanden zijn geldige JSON
  - overgangen.json: trajectnamen in 'corridors' en 'mijden' bestaan
  - extrapolatie.json: trajectnamen in 'alleenOp' (globaal en per regel) bestaan
  - aliassen.json: elke afkorting en plaats verwijst naar een bestaand station,
    shuttles hebben een soort lading en patronen zijn geldige expressies
  - treinpatronen.json: zeven kansen van 0-100, bestaande stations, geldige tijdvakken
  - paden.json: codes liggen in het netwerk, opeenvolgende profielpunten liggen
    op één traject (fout) en direct naast elkaar (waarschuwing), minuten niet
    dalend, startminuten 0-59, 'geldig' als JJJJ-MM-DD of null, en de
    impliciete snelheid volgens afstanden.csv ligt tussen 20 en 130 km/u
    (waarschuwing)

Gebruik: python3 afstanden_check/valideer_data.py [--strikt]
  --strikt maakt van waarschuwingen fouten (voor CI).
"""
import csv, datetime, json, os, re, sys

BASIS = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(BASIS)

fouten, waarschuwingen = [], []

# Grenzen voor de snelheid die een padprofiel impliciet opgeeft (km/u)
PAD_MIN_KMH, PAD_MAX_KMH = 20, 130
DATUM = re.compile(r"^\d{4}-\d{2}-\d{2}$")


def laad_json(pad):
    try:
        with open(pad, encoding="utf-8") as f:
            return json.load(f)
    except Exception as e:
        fouten.append(f"{os.path.basename(pad)}: ongeldige JSON ({e})")
        return None


def km_tussen(matrix, a, b):
    km = matrix.get(a, {}).get(b) or matrix.get(b, {}).get(a) or "0"
    try:
        return float(km) if km.strip() else 0
    except ValueError:
        return 0


def stuk_op_traject(trajecten, a, b):
    """Kortste stuk van een traject dat a en b verbindt, als rij codes; None
    als geen enkel traject ze allebei bevat."""
    beste = None
    for route in trajecten.values():
        if a in route and b in route:
            i, j = route.index(a), route.index(b)
            stuk = route[min(i, j):max(i, j) + 1]
            if beste is None or len(stuk) < len(beste):
                beste = stuk
    return beste


def controleer_stops(trajecten):
    """Vaste stops in snelheden.json: bekende punten, samen op een traject."""
    for regel in (laad_json(os.path.join(ROOT, "snelheden.json")) or {}).get("stops", []):
        tag = f"snelheden.json stops [{regel.get('naam')}]"
        codes = [c for c, _ in regel.get("punten", [])]
        if not codes or not any(all(c in t for c in codes) for t in trajecten.values()):
            fouten.append(f"{tag}: {codes} liggen niet samen op een traject")
        if any(not isinstance(m, (int, float)) or not 0 < m <= 60 for _, m in regel.get("punten", [])):
            fouten.append(f"{tag}: minuten moeten tussen 0 en 60 liggen")
        if not set(regel.get("dagen", [])) <= set(range(7)) or not regel.get("van", "") < regel.get("tot", ""):
            fouten.append(f"{tag}: dagen of tijden kloppen niet")


def controleer_paden(trajecten, matrix, netwerk):
    pad = os.path.join(ROOT, "paden.json")
    if not os.path.exists(pad):
        return
    paden = laad_json(pad)
    if paden is None:
        return
    profielen = paden.get("profielen")
    if not isinstance(profielen, list):
        fouten.append("paden.json: 'profielen' ontbreekt of is geen lijst")
        return

    ids = set()
    for nr, prof in enumerate(profielen):
        pid = prof.get("id") or f"#{nr}"
        tag = f"paden.json [{pid}]"
        if pid in ids:
            fouten.append(f"{tag}: dubbel id")
        ids.add(pid)

        geldig = prof.get("geldig") or {}
        for sleutel in ("van", "tot"):
            waarde = geldig.get(sleutel)
            if waarde is None:
                continue
            if not isinstance(waarde, str) or not DATUM.match(waarde):
                fouten.append(f"{tag}: geldig.{sleutel} '{waarde}' is geen JJJJ-MM-DD")
                continue
            try:
                datetime.date.fromisoformat(waarde)
            except ValueError:
                fouten.append(f"{tag}: geldig.{sleutel} '{waarde}' is geen bestaande datum")
        if isinstance(geldig.get("van"), str) and isinstance(geldig.get("tot"), str) \
                and geldig["van"] > geldig["tot"]:
            fouten.append(f"{tag}: geldig.van ligt na geldig.tot")

        interval = prof.get("interval", 60)
        if not isinstance(interval, int) or interval <= 0 or 60 % interval:
            fouten.append(f"{tag}: interval {interval} is geen deler van 60")
        startminuten = prof.get("startminuten") or []
        if not startminuten:
            fouten.append(f"{tag}: geen startminuten")
        for m in startminuten:
            if not isinstance(m, int) or not 0 <= m <= 59:
                fouten.append(f"{tag}: startminuut {m} ligt niet tussen 0 en 59")

        # Net als de app (paden.js) hoofdletterongevoelig
        for code in prof.get("regelpunten") or []:
            code = str(code).upper()
            if code not in netwerk:
                fouten.append(f"{tag}: regelpunt {code} ligt op geen enkel traject")

        punten = prof.get("punten") or []
        if len(punten) < 2:
            fouten.append(f"{tag}: minder dan twee punten")
            continue
        # [code, minuten] of [code, aankomst, vertrek]
        rij = []
        for p in punten:
            if not isinstance(p, list) or len(p) not in (2, 3) \
                    or not all(isinstance(x, (int, float)) for x in p[1:]):
                fouten.append(f"{tag}: ongeldig punt {p}")
                rij = None
                break
            code = str(p[0]).upper()
            aankomst, vertrek = p[1], p[-1]
            if code not in netwerk:
                fouten.append(f"{tag}: {code} ligt op geen enkel traject")
            if vertrek < aankomst:
                fouten.append(f"{tag}: {code} vertrekt ({vertrek}) vóór aankomst ({aankomst})")
            rij.append((code, aankomst, vertrek))
        if rij is None:
            continue
        if len({c for c, _, _ in rij}) != len(rij):
            fouten.append(f"{tag}: dubbele codes in de punten")

        for (a, _, vertrek_a), (b, aankomst_b, _) in zip(rij, rij[1:]):
            minuten = aankomst_b - vertrek_a
            if minuten < 0:
                fouten.append(f"{tag} {a}-{b}: minuten dalen ({vertrek_a} -> {aankomst_b})")
                continue
            stuk = stuk_op_traject(trajecten, a, b)
            if stuk is None:
                fouten.append(f"{tag} {a}-{b}: liggen niet samen op één traject")
                continue
            if len(stuk) > 2:
                waarschuwingen.append(f"{tag} {a}-{b}: niet aaneengesloten, ertussen "
                                      f"{', '.join(stuk[1:-1])}")
            km = sum(km_tussen(matrix, x, y) for x, y in zip(stuk, stuk[1:]))
            if km == 0:
                waarschuwingen.append(f"{tag} {a}-{b}: geen afstand, snelheid niet te controleren")
            elif minuten == 0:
                waarschuwingen.append(f"{tag} {a}-{b}: {km} km in 0 minuten")
            else:
                kmh = km * 60 / minuten
                if not PAD_MIN_KMH <= kmh <= PAD_MAX_KMH:
                    waarschuwingen.append(f"{tag} {a}-{b}: {km} km in {minuten} min = "
                                          f"{kmh:.0f} km/u (buiten {PAD_MIN_KMH}-{PAD_MAX_KMH})")


def controleer_aliassen(stations):
    """aliassen.json: verwijzingen naar stations, shuttles en patronen."""
    aliassen = laad_json(os.path.join(ROOT, "aliassen.json")) or {}
    for groep in ("afkortingen", "plaatsen", "codes"):
        for naam, code in aliassen.get(groep, {}).items():
            if code not in stations:
                fouten.append(f"aliassen.json {groep}: {naam} -> {code} staat niet in stations.csv")
    for shuttle in aliassen.get("shuttles", []):
        patroon, naam = shuttle if isinstance(shuttle, list) else (shuttle, shuttle)
        try:
            re.compile(patroon)
        except re.error as e:
            fouten.append(f"aliassen.json shuttles: {patroon} is geen geldig patroon ({e})")
        if naam not in aliassen.get("ladingen", {}):
            fouten.append(f"aliassen.json shuttles: {naam} heeft geen soort in 'ladingen'")
    for code in aliassen.get("voorbehoud", {}).get("veldplaatsen", []):
        if code not in stations:
            fouten.append(f"aliassen.json veldplaatsen: {code} staat niet in stations.csv")
    patronen = aliassen.get("locseries", {}).get("patronen", []) + [p for p, _ in aliassen.get("materieel", [])]
    for patroon in patronen:
        try:
            re.compile(patroon)
        except re.error as e:
            fouten.append(f"aliassen.json: patroon {patroon} is ongeldig ({e})")


def controleer_patronen(stations):
    """treinpatronen.json: zeven kansen van 0-100, bestaande stations, geldige tijden."""
    patronen = laad_json(os.path.join(ROOT, "treinpatronen.json")) or {}
    for sleutel, p in patronen.items():
        if sleutel.startswith("_"):
            continue
        kans = p.get("kans")
        if kans is not None and (len(kans) != 7 or any(not 0 <= k <= 100 for k in kans)):
            fouten.append(f"treinpatronen.json {sleutel}: 'kans' moet zeven getallen van 0 t/m 100 zijn")
        for code in p.get("commonRouteCodes", []):
            if code not in stations:
                fouten.append(f"treinpatronen.json {sleutel}: {code} staat niet in stations.csv")
        for v in p.get("vensters", []):
            if not all(re.match(r"^([01]\d|2[0-3]):[0-5]\d$", v.get(t, "")) for t in ("van", "tot")):
                fouten.append(f"treinpatronen.json {sleutel}: ongeldig tijdvak {v}")


def main():
    strikt = "--strikt" in sys.argv

    stations = set()
    with open(os.path.join(ROOT, "stations.csv"), encoding="utf-8") as f:
        for r in csv.DictReader(f):
            code = r["code"].strip()
            if code:
                stations.add(code)

    trajecten = laad_json(os.path.join(ROOT, "trajecten.json")) or {}
    coords = laad_json(os.path.join(BASIS, "out_osm", "osm_stations_coords.json")) or {}

    handmatig = set()
    hand_pad = os.path.join(BASIS, "out_osm", "osm_stations_not_found_withlatlon.csv")
    if os.path.exists(hand_pad):
        with open(hand_pad, encoding="utf-8") as f:
            handmatig = {r["code"].strip() for r in csv.DictReader(f)}

    matrix = {}
    with open(os.path.join(ROOT, "afstanden.csv"), encoding="utf-8") as f:
        rows = list(csv.reader(f))
    kolommen = [h.strip().upper() for h in rows[0][1:]]
    for row in rows[1:]:
        matrix[row[0].strip().upper()] = dict(zip(kolommen, row[1:]))

    for naam, route in trajecten.items():
        for code in route:
            if code not in stations:
                fouten.append(f"trajecten.json [{naam}]: code {code} bestaat niet in stations.csv")
            if code not in coords and code not in handmatig:
                waarschuwingen.append(f"[{naam}] {code}: geen coördinaten")
        dubbel = {c for c in route if route.count(c) > 1}
        if dubbel:
            fouten.append(f"trajecten.json [{naam}]: dubbele codes {sorted(dubbel)}")
        for a, b in zip(route, route[1:]):
            km = matrix.get(a, {}).get(b) or matrix.get(b, {}).get(a) or "0"
            if not km.strip() or float(km) == 0:
                waarschuwingen.append(f"[{naam}] {a}-{b}: geen afstand (fallback wordt gebruikt)")

    for bestand in ["extrapolatie.json", "materieel.json", "treinpatronen.json",
                    "manifest.json", "overgangen.json",
                    "richtingkennis.json"]:
        laad_json(os.path.join(ROOT, bestand))

    overgangen = laad_json(os.path.join(ROOT, "overgangen.json")) or {}
    alle_traject_codes = {c for route in trajecten.values() for c in route}
    for drietal in overgangen.get("verboden", []):
        for code in drietal:
            if code not in alle_traject_codes:
                waarschuwingen.append(f"overgangen.json: {code} ligt op geen enkel traject")

    namen = set(trajecten)
    for i, groep in enumerate(overgangen.get("corridors", [])):
        for naam in groep:
            if naam not in namen:
                fouten.append(f"overgangen.json corridors[{i}]: traject '{naam}' bestaat niet")
    for naam in overgangen.get("mijden", []):
        if naam not in namen:
            fouten.append(f"overgangen.json mijden: traject '{naam}' bestaat niet")

    extrapolatie = laad_json(os.path.join(ROOT, "extrapolatie.json")) or {}
    for naam in overgangen.get("alleenLokaal", []):
        if naam not in namen:
            fouten.append(f"overgangen.json alleenLokaal: traject '{naam}' bestaat niet")

    extrapolatie = laad_json(os.path.join(ROOT, "extrapolatie.json")) or {}

    alleen_op = [("alleenOp", extrapolatie.get("alleenOp"))]
    alleen_op.append(("east.alleenOp", (extrapolatie.get("east") or {}).get("alleenOp")))
    for regel in extrapolatie.get("west", []):
        alleen_op.append((f"west [{regel.get('label', '?')}].alleenOp", regel.get("alleenOp")))
    for plek, lijst in alleen_op:
        for naam in lijst or []:
            if naam not in namen:
                fouten.append(f"extrapolatie.json {plek}: traject '{naam}' bestaat niet")

    baanvakken = laad_json(os.path.join(ROOT, "baanvakken.json")) or {}
    buren = {frozenset(p) for route in trajecten.values() for p in zip(route, route[1:])}
    for rij in baanvakken.get("dubbelspoor", []):
        for a, b in zip(rij, rij[1:]):
            if frozenset((a, b)) not in buren:
                fouten.append(f"baanvakken.json: {a}-{b} zijn geen buren in trajecten.json")
    laad_json(os.path.join(ROOT, "reizigerspatroon.json"))

    controleer_patronen(stations)
    controleer_aliassen({code.upper() for code in stations})
    controleer_stops(trajecten)
    controleer_paden(trajecten, matrix, alle_traject_codes)

    for w in waarschuwingen:
        print(f"WAARSCHUWING: {w}")
    for f_ in fouten:
        print(f"FOUT: {f_}")
    print(f"\n{len(trajecten)} trajecten, {len(fouten)} fouten, {len(waarschuwingen)} waarschuwingen")

    if fouten or (strikt and waarschuwingen):
        sys.exit(1)


if __name__ == "__main__":
    main()
