#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Maakt spotgroepen.json: de routes van de zes spotgroepen en hun eindpunten,
voor de interactieve kaart (assets/js/groepenkaart.js).

De routes komen uit trajecten.json. De ligging volgt het echte spoor uit de
bewaarde ProRail-kopie (afstanden_check/prorail/, CC BY 4.0). Over de grens, waar
ProRail geen spoor heeft, is het spoornet uit spoorkaart.json (NS) de bron en
anders een rechte lijn tussen twee stations.

Gebruik: python3 spotgroepen/maak_groepskaart.py [--controleer]
Zonder netwerk en zonder dependencies. --controleer schrijft niets en faalt als
spotgroepen.json niet meer klopt met trajecten.json. Draai het script opnieuw na
een wijziging in trajecten.json of in de lijsten hieronder.
"""
import heapq
import itertools
import json
import math
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "afstanden_check"))
from bewaar_prorail import lees  # noqa: E402
import meet_spoorafstanden as meet  # noqa: E402
from meet_spoorafstanden import Spoornet, lijnen, naar_rd  # noqa: E402

UIT = ROOT / "spotgroepen.json"
AFWIJKING = 12     # meter; zoveel mag een vereenvoudigde lijn van het spoor afwijken
ZOEK = 800         # zo ver mag een punt van het spoor liggen
RUIM = 80          # meter; lukt het niet met KOPPEL, dan mogen lijnen zo ver uit elkaar eindigen
# Aansluitingen waar de hartlijnen van ProRail net niet tot elkaar reiken (29 tot 350 meter);
# zonder deze stukjes zou de route een omweg met een haarspeldbocht zoeken
LASSEN = [
    [[4.9844, 52.3384], [4.9847, 52.3385]],  # Diemen: boog van Weesp naar Diemen Zuid
    [[4.5408, 51.8665], [4.5440, 51.8641]],  # Barendrecht Vork: van Kijfhoek naar Waalhaven
    [[4.7451, 51.5937], [4.7441, 51.5935]],  # Breda: van Lage Zwaluwe
    [[4.8682, 52.3891], [4.8732, 52.3894]],  # Singelgracht: van Amsterdam Centraal naar Sloterdijk
]
# Punten die in onze coördinaten niet op het spoor liggen: reken met dit punt van ProRail
ANDERS = {"RWHV": "WHZ"}
# Punten die naast de doorgaande route liggen (op een zijtak of een verbindingsboog);
# langs zo'n punt zou de lijn heen en terug lopen
OVERSLAAN = {
    "Bentheimroute": {"BNV"},
    "Betuweroute-havenspoorlijn (Kijfhoek - Maasvlakte)": {"BRD", "BRDA", "BRDVA"},
    "Brabantroute (Kijfhoek - Kaldenkirchen)": {"BDPB"},
    "Limburgroute (Eindhoven - Vise)": {"BHA"},
    "Betuweroute (Kijfhoek - Emmerich)": {"KFHAZ", "MBTWAN"},
    "Limburgroute (Eindhoven - Aachen)": {"HRLW", "EGH", "HANG"},
    "Zeeuws-Vlaanderen (Terneuzen - Gent)": {"AXA"},
    "Gooilijn-Rotterdam Haven (Havens in passeervolgorde)": {"BRDVA"},
}
DEEL = 25          # meter; spoor dat zo dicht bij elkaar ligt, geldt als hetzelfde
DEEL_MIN = 16      # punten (± 300 m); korter samen is een kruising, geen gedeeld traject

HAVENSPOOR = ("Betuweroute-havenspoorlijn (Kijfhoek - Maasvlakte)",)
HAVENBOOG = ("Gooilijn-Rotterdam Haven (Havens in passeervolgorde)", "RLB", "WHZAN")

# Per groep: hoofdroute en zijtakken als (traject, van, tot), zonder van/tot het hele
# traject; op `label` komt de groepsnaam in de lijn te staan. `havens` zijn gebieden (GEOCODE_NAAM) waarvan al het spoor getekend wordt.
GROEPEN = [
    {"id": "bentheim", "naam": "Bentheimroute Spots",
     "label": "HON BTH BKL HVS HWZB RTN", "route": "Bad Bentheim – Hoogovens / Maasvlakte / Kijfhoek / Tilburg",
     "hoofd": [("Bentheimroute", "BH", "AMF"), ("Gooilijn-Beverwijk", "AMF", "BV"), ("Gooilijn-Kijfhoek (noord)",),
               ("Tilburg/Sloe-route", "AMF", "TB"), HAVENBOOG],
     "zij": [("Gooilijn-Beverwijk", "BV", "BVHC"), ("Gooilijn-Amsterdam", "ASS", "AWHVG"), ("Haven Amsterdam Houtrak",),
             ("Ponlijn (Amersfoort Goederen - Pon)",)],
     "havens": ["Amsterdam Westhaven (gebied)", "Amsterdam Hemhaven (gebied)", "Amsterdam Houtrakpolder (gebied)",
                "Beverwijk Hoogovens, Van Gelder"]},
    {"id": "betuwe", "naam": "Betuweroute Spots",
     "label": "BROPO BRGND BRVALW", "route": "Maasvlakte – Kijfhoek – Zevenaar – Emmerich",
     "hoofd": [("Betuweroute (Kijfhoek - Emmerich)",), HAVENSPOOR],
     "zij": [], "havens": []},
    # Geen spotgroep maar een gebied: het havenspoor vanaf Barendrecht, waar treinen van de
    # Bentheimroute (over Rotterdam) en van de Betuweroute (over Kijfhoek) samenkomen
    {"id": "haven", "naam": "Rotterdamse havens", "van": ["bentheim", "betuwe"],
     "label": "ERP BOT PS", "route": "Barendrecht – Waalhaven – Botlek – Europoort – Maasvlakte",
     "hoofd": [], "zij": [],
     "havens": ["Maasvlakte 2", "Maasvlakte Zuid", "Rotterdam Maasvlakte", "Rotterdam Europoort 1",
                "Rotterdam Europoort 2", "Rotterdam Europoort 3", "Rotterdam Europoort 4", "Botlek", "Pernis",
                "Rotterdam Eemhaven", "Rotterdam Waalhaven Oost", "Waalhaven Zuid aansl. Noord - Waalhaven Zuid"]},
    {"id": "brabant", "naam": "Brabantroute Spots",
     "label": "HMBV BET DDZD HRT", "route": "Kijfhoek – Breda – Eindhoven – Venlo – Kaldenkirchen",
     "hoofd": [("Brabantroute (Kijfhoek - Kaldenkirchen)",)], "zij": [("Haven Blerick ECT",)], "havens": []},
    {"id": "ijssel", "naam": "De IJssellijn Spots",
     "label": "OST DR RVS O ETN", "route": "Zwolle – Arnhem – Den Bosch – Roosendaal – Essen",
     "hoofd": [("IJssellijn-groep (Zwolle - Essen)",)], "zij": [], "havens": []},
    {"id": "limburg", "naam": "Limburgroute Spots",
     "label": "HZE RM EC BK SBK", "route": "Eindhoven – Sittard – Visé / Heerlen – Aachen",
     "hoofd": [("Limburgroute (Eindhoven - Vise)",), ("Limburgroute (Eindhoven - Aachen)",)],
     "zij": [("Haven Born",), ("Haven Chemelot",), ("Haven Maastricht Beatrixhaven", "BHA", "MTTRIX")], "havens": []},
    {"id": "zeeland", "naam": "Zeeuwselijn Spots",
     "label": "RB KRG BZL ODB", "route": "Lage Zwaluwe – Roosendaal – Sloehaven",
     "hoofd": [("Zeeuwselijn (Lage Zwaluwe - Sloehaven)",)],
     "zij": [("Haven Moerdijk",), ("Haven Sloe-Frankrijkweg",), ("Haven Sloe-Thermfos",),
             ("Haven Sloe-Cobalfret",)], "havens": []},
]
# Goederenroutes zonder eigen groep
OVERIG = [("Amersfoort - Zwolle",), ("Zwolle - Groningen", "ZL", "GN"), ("Haven Wijster VAM",), ("Haven Onnen",),
          ("Groningen - Delfzijl",), ("Groningen - Roodeschool", "GN", "UST"), ("Haven Eemshaven",),
          ("Groningen - Bad Nieuweschans", "GN", "ZB"), ("Zuidbroek - Veendam",), ("Coevorden - Laarwald",),
          ("Haven Coevorden Euroterminal",), ("Haven Oosterhout",), ("Haven Budel",),
          ("Zeeuws-Vlaanderen (Terneuzen - Gent)",), ("Haven Sluiskil - Terneuzen Zuidzijde",)]

# Eindpunten: naam, stationscode of [lon, lat] (het eind van het havenspoor bij
# ProRail), groep ('' = geen) en gebied. Punten in een gebied verschijnen pas bij
# inzoomen; `kort` is de naam op de landkaart van het punt dat het gebied aanduidt.
ASD = ("bentheim", "Haven van Amsterdam")
EINDPUNTEN = [
    ("Hoogovens", "BVHC", "bentheim", ""), ("Pon", "AMFPON", "bentheim", ""),
    ("Tilburg Industrie", "TBI", "bentheim", ""),
    ("Houtrak", "HRP", *ASD), ("Westhaven", "AWHVO", *ASD), ("Petroleumhaven", [4.8481, 52.4151], *ASD),
    ("CUP Valburg", "BRCUP", "betuwe", ""),
    ("Maasvlakte emplacement", "MVT", "haven", "Maasvlakte", "Maasvlakte"),
    ("Maasvlakte Oost", [4.0536, 51.9419], "haven", "Maasvlakte"), ("ECT Delta", [4.0527, 51.9528], "haven", "Maasvlakte"),
    ("Europahaven Noord", "MVTEN", "haven", "Maasvlakte"), ("Yangtzehaven Zuid", "MVTYZ", "haven", "Maasvlakte"),
    ("Yangtzehaven Noord", "MVTYN", "haven", "Maasvlakte"), ("Amaliahaven West", "MVTAHW", "haven", "Maasvlakte"),
    ("Merwedeweg", [4.1010, 51.9572], "haven", "Europoort"), ("Elbeweg", [4.1214, 51.9603], "haven", "Europoort"),
    ("Europoort Oost", [4.1898, 51.9313], "haven", "Europoort"), ("Europoort emplacement", "ERP", "haven", "Europoort"),
    ("Botlek West", [4.2430, 51.8932], "haven", "Botlek"), ("Theemsweg", "BOTTH", "haven", "Botlek"),
    ("Botlek Noord", [4.3006, 51.8930], "haven", "Botlek"), ("Botlek Oost", [4.3157, 51.8879], "haven", "Botlek"),
    ("Botlek emplacement", "BOT", "haven", "Botlek"), ("Pernis West", [4.3390, 51.8927], "haven", "Pernis"),
    ("Pernis Oost", [4.3690, 51.8944], "haven", "Pernis"), ("Pernis emplacement", "PS", "haven", "Pernis"),
    ("RSC Waalhaven", "RSCW", "haven", "Waalhaven"), ("Waalhaven Zuid", "RWHV", "haven", "Waalhaven"),
    ("Eemhaven", [4.4330, 51.8986], "haven", "Waalhaven"), ("Waalhaven Oost", [4.4598, 51.8915], "haven", "Waalhaven"),
    ("Acht", "AT", "brabant", ""), ("Venlo Greenport", "GKGF", "brabant", ""), ("Blerick", "BRECT", "brabant", ""),
    ("Born", "BON", "limburg", ""), ("Chemelot", "LUTDSM", "limburg", ""), ("Beatrixhaven", "MTTRIX", "limburg", ""),
    ("Moerdijk", "MDK", "zeeland", ""), ("Sloehaven", "SLOE", "zeeland", ""),
    ("Eemshaven", "EEM", "", ""), ("Delfzijl", "DZ", "", ""), ("Onnen", "ONN", "", ""), ("Veendam", "VDM", "", ""),
    ("Wijster (VAM)", "VAM", "", ""), ("Coevorden", "COETA", "", ""), ("Oosterhout", "OTW", "", ""),
    ("Budel", "BDL", "", ""), ("Dow Sluiskil", "SLUDOW", "", ""), ("Terneuzen", "TNZ", "", ""),
    ("Sas van Gent", "SVG", "", ""),
]
# Namen die als eerste een plek op de kaart krijgen; de andere stations volgen bij inzoomen
PLAATSEN = [
    "BH HGL DV APD AMF ASD HLM UT RTD KFH HT TB BD EHV VL ZL AH NM RSD STD EM GN MT HRL ESN FVS AHBF KN",
    "BV WP GD DDR ZP ZVO RM GS O ASS ASB AML HVS BRN WT MP HGV ASN ZLW BGN HM HZ GDM STO WLD OST VP BRMET",
]


class Net(Spoornet):
    def knoop(self, p):
        """Het dichtstbijzijnde punt op het spoor, of None."""
        return min(self.nabij(p, ZOEK), default=(0, None))[1]

    def pad(self, a, b, grens):
        """De weg langs het spoor tussen twee knopen als lijst punten, of None."""
        rij, vorige, klaar = [(0, a, None)], {}, set()
        while rij:
            d, q, van = heapq.heappop(rij)
            if q in klaar:
                continue
            klaar.add(q)
            vorige[q] = van
            if q == b:
                uit = []
                while q is not None:
                    uit.append(self.punten[q])
                    q = vorige[q]
                return uit[::-1]
            if d > grens:
                return None
            for r, w in self.buren[q]:
                if r not in klaar:
                    heapq.heappush(rij, (d + w, r, q))
        return None


def naar_wgs(x, y):
    """Rijksdriehoek naar (lon, lat): omkering van naar_rd met een paar Newton-stappen."""
    lat, lon = 52.15517440 + (y - 463000) / 111200, 5.38720621 + (x - 155000) / 68500
    for _ in range(6):
        px, py = naar_rd(lat, lon)
        lat += (y - py) / 111200
        lon += (x - px) / (111320 * math.cos(math.radians(lat)))
    return round(lon, 4), round(lat, 4)


def vereenvoudig(punten, afwijking=AFWIJKING):
    """Douglas-Peucker in meters."""
    houd, stapel = {0, len(punten) - 1}, [(0, len(punten) - 1)]
    while stapel:
        i, j = stapel.pop()
        (ax, ay), (bx, by) = punten[i], punten[j]
        dx, dy = bx - ax, by - ay
        lengte2 = dx * dx + dy * dy
        verst, waar = 0, None
        for k in range(i + 1, j):
            px, py = punten[k][0] - ax, punten[k][1] - ay
            f = max(0, min(1, (px * dx + py * dy) / lengte2)) if lengte2 else 0
            d = math.hypot(px - f * dx, py - f * dy)
            if d > verst:
                verst, waar = d, k
        if verst > afwijking:
            houd.add(waar)
            stapel += [(i, waar), (waar, j)]
    return [punten[k] for k in sorted(houd)]


class Raster:
    """Onthoudt waar spoor ligt, om snel te vragen of een punt erop ligt."""

    def __init__(self, punten=()):
        self.vak = {}
        self.voeg(punten)

    def voeg(self, punten):
        for x, y in punten:
            self.vak.setdefault((int(x // DEEL), int(y // DEEL)), []).append((x, y))

    def bij(self, p):
        cx, cy = int(p[0] // DEEL), int(p[1] // DEEL)
        return any(math.dist(p, q) <= DEEL for i in (cx - 1, cx, cx + 1) for j in (cy - 1, cy, cy + 1)
                   for q in self.vak.get((i, j), ()))


def reeksen(waarden):
    """[(waarde, van, tot)] voor elke reeks gelijke waarden achter elkaar."""
    uit, van = [], 0
    for i in range(1, len(waarden) + 1):
        if i == len(waarden) or waarden[i] != waarden[van]:
            uit.append((waarden[van], van, i))
            van = i
    return uit


def strijk(waarden, kortst):
    """Voegt reeksen korter dan `kortst` bij hun langste buur, de kortste eerst."""
    r = [[w, tot - van] for w, van, tot in reeksen(waarden)]
    while len(r) > 1:
        i = min(range(len(r)), key=lambda k: r[k][1])
        if r[i][1] >= kortst:
            break
        buur = max((k for k in (i - 1, i + 1) if 0 <= k < len(r)), key=lambda k: r[k][1])
        r[buur][1] += r[i][1]
        del r[i]
        for k in range(len(r) - 1, 0, -1):
            if r[k][0] == r[k - 1][0]:
                r[k - 1][1] += r.pop(k)[1]
    return [w for w, n in r for _ in range(n)]


def verdicht(pad):
    """Punten om de ± 20 meter, zoals in het spoornet."""
    uit = [pad[0]]
    for a, b in zip(pad, pad[1:]):
        n = max(1, int(math.dist(a, b) // meet.STAP))
        uit += [(a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n) for i in range(1, n + 1)]
    return uit


def haarspelden(pad):
    """Punten waar de route over 200 meter bijna omkeert."""
    uit = []
    for i in range(10, len(pad) - 10):
        (ax, ay), (bx, by), (cx, cy) = pad[i - 10], pad[i], pad[i + 10]
        u, v = (bx - ax, by - ay), (cx - bx, cy - by)
        lang = math.hypot(*u) * math.hypot(*v)
        if lang and (u[0] * v[0] + u[1] * v[1]) / lang < -0.3 and not (uit and math.dist(uit[-1], pad[i]) < 500):
            uit.append(pad[i])
    return uit


def zijde(a, b, p, richting):
    """Waar gaat route b heen ten opzichte van a, voorbij punt p in `richting`?

    1 is links, -1 rechts, 0 onbekend: een van beide houdt op of ze blijven samen."""
    def verder(pad):
        i = min(range(len(pad)), key=lambda k: math.dist(pad[k], p))
        if math.dist(pad[i], p) > 2 * DEEL:
            return []
        voor, terug = pad[i:], pad[i::-1]
        def mee(stuk_):
            q = stuk_[min(8, len(stuk_) - 1)]
            return (q[0] - p[0]) * richting[0] + (q[1] - p[1]) * richting[1]
        return max((voor, terug), key=mee)
    va, vb = verder(a), verder(b)
    if not va or not vb:
        return 0
    bij_b = Raster(vb)
    for i, q in enumerate(va):
        if i < 8 or bij_b.bij(q):
            continue
        # Pas op enige afstand is te zien aan welke kant b ligt
        ax, ay = va[i - 8]
        bx, by = va[min(i + 15, len(va) - 1)]
        ver = math.dist((bx, by), p)
        r = min(vb, key=lambda s: abs(math.dist(s, p) - ver))
        if abs(math.dist(r, p) - ver) > 200:
            return 0  # b houdt hier op
        kruis = (bx - ax) * (r[1] - ay) - (by - ay) * (r[0] - ax)
        return (kruis > 0) - (kruis < 0)
    return 0


def volgorde(groepen, punten, hoofd):
    """De groepen op gedeeld spoor van links naar rechts, zo dat ze aan de uiteinden uit
    elkaar gaan zonder elkaar te kruisen."""
    k = min(8, len(punten) - 1)
    einden = [(punten[-1], (punten[-1][0] - punten[-1 - k][0], punten[-1][1] - punten[-1 - k][1]), 1),
              (punten[0], (punten[0][0] - punten[k][0], punten[0][1] - punten[k][1]), -1)]
    wens = {}
    for a, b in itertools.combinations(groepen, 2):
        for p, richting, teken in einden:
            for pa, pb in itertools.product(hoofd[a], hoofd[b]):
                kant = zijde(pa, pb, p, richting)
                if kant:
                    wens[a, b] = wens.get((a, b), 0) + kant * teken
                    break
    def kruisingen(rij):
        # Positief: b ligt links van a en hoort dus eerder in de rij
        return sum(max(0, w if rij.index(a) < rij.index(b) else -w) for (a, b), w in wens.items())
    return list(min(itertools.permutations(groepen), key=kruisingen))


def lengte(pad):
    return sum(math.dist(a, b) for a, b in zip(pad, pad[1:]))


def stuk(trajecten, traject, van=None, tot=None, alles=False):
    codes = trajecten[traject]
    codes = codes[codes.index(van) if van else 0:codes.index(tot) + 1 if tot else None]
    return [c for c in codes if alles or c not in OVERSLAAN.get(traject, ())]


def bouw_spoor():
    """De ligging van alle punten en weg(a, b): de punten langs het spoor ertussen.

    Ook gebruikt door maak_spoorlijnen.py. Geeft (plek, weg, recht, spoor, netten)."""
    coords = json.loads((ROOT / "afstanden_check/out_osm/osm_stations_coords.json").read_text(encoding="utf-8"))
    plek = {c: naar_rd(float(p["lat"]), float(p["lon"])) for c, p in coords.items()}
    for f in lees("dienstregelpunten")["features"]:
        x = f["properties"]
        if x.get("AFKORTING") and x.get("LATITUDE"):
            plek[x["AFKORTING"].upper()] = naar_rd(x["LATITUDE"], x["LONGITUDE"])

    spoor = [(f["properties"]["GEOCODE_NAAM"], [naar_rd(lat, lon) for lon, lat, *_ in pad])
             for f in lees("spoorhartlijnen")["features"] for pad in lijnen(f["geometry"])]
    ns = json.loads((ROOT / "spoorkaart.json").read_text(encoding="utf-8"))["lijnen"]
    pro = [pad for _, pad in spoor] + [[naar_rd(lat, lon) for lon, lat in las] for las in LASSEN]
    over = [[naar_rd(lat, lon) for lon, lat in pad] for pad in ns]
    netten = [Net(pro), Net(over), Net(pro + over)]
    meet.KOPPEL = RUIM
    netten.append(Net(pro))
    for code, punt in ANDERS.items():
        plek[code] = plek[punt]
    # Kijfhoek zelf staat niet bij ProRail: het midden tussen de twee aansluitingen
    door = netten[0].pad(netten[0].knoop(plek["KFHAN"]), netten[0].knoop(plek["KFHAZ"]), 12000)
    plek["KFH"] = door[len(door) // 2]
    recht = []

    def weg(a, b):
        afstand = math.dist(plek[a], plek[b])
        beste = None
        # Bij een omweg ook de andere netten proberen: mogelijk mist er een boog. Die tellen
        # alleen als ze een veel kortere weg geven
        for net in netten:
            p, q = net.knoop(plek[a]), net.knoop(plek[b])
            if p is None or q is None:
                continue
            pad = net.pad(p, q, max(1500, afstand * 2.2))
            if pad and (beste is None or lengte(pad) < 0.75 * lengte(beste)):
                beste = pad
            if beste and lengte(beste) < 1.3 * afstand + 200:
                break
        if beste:
            return beste
        recht.append(f"{a}-{b}")
        return [plek[a], plek[b]]

    return plek, weg, recht, spoor, netten


def maak():
    trajecten = json.loads((ROOT / "trajecten.json").read_text(encoding="utf-8"))
    plek, weg, recht, spoor, netten = bouw_spoor()

    # Eerst alle paden los, punt voor punt langs het spoor
    def route(keuze):
        codes = stuk(trajecten, *keuze)
        punten = []
        for a, b in zip(codes, codes[1:]):
            punten += weg(a, b)[1 if punten else 0:]
        return punten

    hoofd = {g["id"]: [route(k) for k in g["hoofd"]] for g in GROEPEN}
    # Het havenspoor begint waar de boog van Rotterdam en die van Kijfhoek samenkomen
    boog, spoorlijn = hoofd["bentheim"][-1], hoofd["betuwe"][-1]
    op_spoor = Raster(spoorlijn)
    i = next(k for k in range(len(boog)) if all(op_spoor.bij(p) for p in boog[k:]))
    j = min(range(len(spoorlijn)), key=lambda k: math.dist(spoorlijn[k], boog[i]))
    hoofd["bentheim"][-1], hoofd["betuwe"][-1] = boog[:i] + [spoorlijn[j]], spoorlijn[:j + 1]
    hoofd["haven"] = [spoorlijn[j:]]
    ligging = {i: Raster(p for pad in paden for p in pad) for i, paden in hoofd.items()}
    bochten = [(i, *naar_wgs(*q)) for i, paden in hoofd.items() for pad in paden for q in haarspelden(pad)]

    # Ook een zijtak kan een stuk over de hoofdroute van een andere groep lopen
    mee = {g["id"]: Raster(p for pad in hoofd[g["id"]] + [route(k) for k in g["zij"]] for p in pad) for g in GROEPEN}

    # Gedeeld spoor herkennen we aan de ligging: groepen kunnen er andere punten op noemen.
    # Wat al getekend is voor een groep, tekenen we niet nog eens
    uit, getekend = [], {g["id"]: Raster() for g in GROEPEN}
    alles = Raster()

    def bewaar(groepen, soort, punten):
        if len(punten) > 1:
            if len(groepen) > 1:
                groepen = volgorde(groepen, punten, hoofd)
            uit.append({"groepen": groepen, "soort": soort, "punten": [naar_wgs(*p) for p in vereenvoudig(punten)]})
            alles.voeg(punten)
            for g in groepen:
                getekend[g].voeg(punten)

    for g in GROEPEN:
        for pad in hoofd[g["id"]]:
            samen = strijk([tuple(i for i in ligging if i == g["id"] or mee[i].bij(p)) for p in pad], DEEL_MIN)
            over_ = strijk([getekend[g["id"]].bij(p) for p in pad], DEEL_MIN // 2)
            for (groepen, klaar), van, tot in reeksen(list(zip(samen, over_))):
                if not klaar:
                    bewaar(list(groepen), "hoofd", pad[max(0, van - 1):tot + 1])

    def rest(groepen, soort, pad, raster):
        for klaar, van, tot in reeksen(strijk([raster.bij(p) for p in pad], 3)):
            if not klaar:
                bewaar(groepen, soort, pad[max(0, van - 1):tot + 1])

    for g in GROEPEN:
        for keuze in g["zij"]:
            rest([g["id"]], "zij", route(keuze), getekend[g["id"]])
        for naam, pad in spoor:
            if naam in g["havens"]:
                rest([g["id"]], "zij", verdicht(pad), getekend[g["id"]])
    for keuze in OVERIG:
        rest([], "overig", route(keuze), alles)

    eindpunten = []
    for naam, waar, groepen, gebied, *kort in EINDPUNTEN:
        lon, lat = naar_wgs(*plek[waar]) if isinstance(waar, str) else waar
        punt = {"naam": naam, "lon": lon, "lat": lat, "groepen": groepen.split()}
        if isinstance(waar, str):
            punt["code"] = waar
        if gebied:
            punt["gebied"] = gebied
        if kort:
            punt["kort"] = kort[0]
        eindpunten.append(punt)

    rang = {c: i + 1 for i, rij in enumerate(PLAATSEN) for c in rij.split()}
    plaatsen = []
    bij, naast = {}, set()
    for g in GROEPEN:
        for keuze in g["hoofd"]:
            if keuze == HAVENBOOG:
                continue
            mee = stuk(trajecten, *keuze)
            for c in stuk(trajecten, *keuze, alles=True):
                bij.setdefault(c, set()).update([g["id"]] if c in mee else [])
                if c not in mee:
                    naast.add(c)
    for keuze in OVERIG:
        for c in stuk(trajecten, *keuze):
            bij.setdefault(c, set())
    for c, groepen in bij.items():
        # Ook hier telt de ligging: een station op gedeeld spoor hoort bij beide groepen
        knoop = netten[0].knoop(plek[c])
        if knoop is not None and ligging["haven"].bij(netten[0].punten[knoop]):
            groepen.clear()
            groepen.add("haven")  # voorbij Barendrecht: bij de havens, niet bij één groep
        if (groepen or c in naast) and knoop is not None:
            groepen |= {i for i in ligging if ligging[i].bij(netten[0].punten[knoop])}
        if c in naast and not groepen:
            continue  # ligt op een zijtak waar geen groep langs komt
        plaatsen.append([c, *naar_wgs(*plek[c]), rang.get(c, 3), [g["id"] for g in GROEPEN if g["id"] in groepen]])
    plaatsen.sort(key=lambda p: p[3])

    return {
        "_comment": "Gemaakt door spotgroepen/maak_groepskaart.py; niet met de hand wijzigen.",
        "bron": "Ligging spoor: ProRail (CC BY 4.0) en NS Spoorkaart-API",
        "groepen": [{k: g[k] for k in ("id", "naam", "route", "van") if k in g} | {"label": g["label"].split()} for g in GROEPEN],
        "lijnen": uit, "eindpunten": eindpunten, "plaatsen": plaatsen,
    }, recht, bochten


def tekst(data):
    """JSON met één lijn, punt of plaats per regel, zodat een wijziging leesbaar is."""
    delen = []
    for k, v in data.items():
        if isinstance(v, list):
            regels = ",\n  ".join(json.dumps(x, ensure_ascii=False, separators=(",", ":")) for x in v)
            delen.append(f' "{k}": [\n  {regels}\n ]')
        else:
            delen.append(f' "{k}": {json.dumps(v, ensure_ascii=False)}')
    return "{\n" + ",\n".join(delen) + "\n}\n"


def main():
    data, recht, bochten = maak()
    nieuw = tekst(data)
    punten = sum(len(x["punten"]) for x in data["lijnen"])
    print(f"{len(data['lijnen'])} lijnen, {punten} punten, {len(data['eindpunten'])} eindpunten, {len(nieuw) // 1024} kB")
    print("Zonder spoor (rechte lijn):", ", ".join(recht) or "geen")
    # Een trein keert niet op de doorgaande route: zet het punt op de zijtak in OVERSLAAN
    print("Haarspeldbochten in een hoofdroute:", "; ".join(f"{g} bij {lon}, {lat}" for g, lon, lat in bochten) or "geen")
    if "--controleer" in sys.argv:
        if not UIT.exists() or UIT.read_text(encoding="utf-8") != nieuw:
            sys.exit("spotgroepen.json is verouderd: draai spotgroepen/maak_groepskaart.py")
        return
    UIT.write_text(nieuw, encoding="utf-8")
    print("Geschreven: spotgroepen.json")


if __name__ == "__main__":
    main()
