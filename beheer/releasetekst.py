#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Titel en tekst van een GitHub-release, uit de changelog in README.md.

De eerste regel is de titel, daarna een lege regel en de tekst. Zonder versie geldt die
uit package.json. Staat de versie niet in de changelog, dan stopt het script met een fout.

Gebruik: python3 beheer/releasetekst.py [versie]
"""
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def sectie(readme, versie):
    """(titel, tekst) van het kopje '### vX — …' in de changelog."""
    stuk = re.search(rf"^### (v{re.escape(versie)}(?: [^\n]*)?)\n(.*?)(?=^##|\Z)", readme, re.M | re.S)
    if not stuk or not stuk[2].strip():
        raise SystemExit(f"v{versie} staat niet in de changelog van README.md")
    return stuk[1].strip(), stuk[2].strip().removesuffix("---").strip()


def main():
    versie = sys.argv[1] if len(sys.argv) > 1 else json.loads((ROOT / "package.json").read_text(encoding="utf-8"))["version"]
    titel, tekst = sectie((ROOT / "README.md").read_text(encoding="utf-8"), versie.removeprefix("v"))
    print(f"{titel}\n\n{tekst}")


if __name__ == "__main__":
    main()
