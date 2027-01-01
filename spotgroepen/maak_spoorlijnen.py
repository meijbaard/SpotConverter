#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Maakt spoorlijnen.json: het echte spoor tussen elk paar buurstations uit
trajecten.json, voor de kaart bij een spot (assets/js/kaart.js).

Zelfde bron en werkwijze als de kaart van de spotgroepen: de bewaarde
ProRail-kopie (CC BY 4.0), over de grens het spoornet van de NS. Een paar zonder
spoor komt er niet in; de kaart trekt daar een rechte lijn.

Ligt een punt op een zijtak naast de doorgaande route, dan zou de lijn heen en
terug lopen. Daarom staat bij zo'n punt ook het stuk tussen zijn twee buren erin,
met de sleutel van die buren: dat gebruikt de kaart dan in plaats van de omweg.

Gebruik: python3 spotgroepen/maak_spoorlijnen.py
Zonder netwerk en zonder dependencies, ongeveer een minuut. Opnieuw draaien na een
wijziging in trajecten.json (tests/kaart.test.mjs bewaakt dat).
"""
import json
import math

from maak_groepskaart import ROOT, bouw_spoor, lengte, naar_wgs, vereenvoudig

UIT = ROOT / "spoorlijnen.json"
NAUWKEURIG = 20   # meter; zoveel mag de lijn van het spoor afwijken
ZIJTAK = 500      # meter omweg waarboven een punt naast de doorgaande route ligt


def main():
    trajecten = json.loads((ROOT / "trajecten.json").read_text(encoding="utf-8"))
    plek, weg, recht, _, _ = bouw_spoor()
    paden = {}

    def pad(a, b):
        a, b = sorted((a, b))
        if (a, b) not in paden:
            ervoor = len(recht)
            p = weg(a, b) if a in plek and b in plek else None
            paden[a, b] = p if p and len(recht) == ervoor else None
        return paden[a, b]

    def eind(a, b):
        """Waar het stuk tussen a en b bij b uitkomt."""
        return pad(a, b)[-1 if a < b else 0]

    buren = {tuple(sorted(p)) for t in trajecten.values() for p in zip(t, t[1:])}
    lijnen = {p: pad(*p) for p in buren}
    naast = set()
    for t in trajecten.values():
        for a, b, c in zip(t, t[1:], t[2:]):
            if not (pad(a, b) and pad(b, c)) or tuple(sorted((a, c))) in buren:
                continue
            door = pad(a, c)
            # Haken de twee stukken bij b op verschillende plekken aan, dan telt die sprong mee
            om = lengte(pad(a, b)) + lengte(pad(b, c)) + math.dist(eind(a, b), eind(c, b))
            if door and om > lengte(door) + ZIJTAK:
                lijnen[tuple(sorted((a, c)))] = door
                naast.add(b)

    uit = {f"{a}|{b}": [naar_wgs(*p) for p in vereenvoudig(v, NAUWKEURIG)] for (a, b), v in sorted(lijnen.items()) if v}
    zonder = sorted(f"{a}-{b}" for (a, b), v in lijnen.items() if not v)
    regels = ",\n".join(f'  {json.dumps(k)}: {json.dumps(v, separators=(",", ":"))}' for k, v in uit.items())
    UIT.write_text('{\n "_comment": "Gemaakt door spotgroepen/maak_spoorlijnen.py; niet met de hand wijzigen.",\n'
                   ' "bron": "ProRail (CC BY 4.0) en NS",\n'
                   f' "recht": {json.dumps(zonder)},\n "lijnen": {{\n{regels}\n }}\n}}\n', encoding="utf-8")
    print(f"{len(uit)} stukken spoor; naast de route: {' '.join(sorted(naast)) or 'geen'}; recht: {' '.join(zonder) or 'geen'}")


if __name__ == "__main__":
    main()
