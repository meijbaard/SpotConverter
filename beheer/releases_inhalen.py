#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Maakt een GitHub-release voor elke versie na v3.1.0 die er nog geen heeft.

Elke release hoort bij de commit op main waarmee die versie voor het eerst live ging, en
krijgt de tekst uit de changelog in README.md met de datum van toen. Wat er al staat blijft
zoals het is, dus opnieuw draaien kan altijd. Nieuwe versies krijgen hun release vanzelf
(de job 'release' in .github/workflows/pages.yml).

Nodig: de hele git-geschiedenis en de GitHub CLI (gh), ingelogd met schrijfrecht.

Gebruik: python3 beheer/releases_inhalen.py           # alleen tonen
         python3 beheer/releases_inhalen.py --maak
"""
import json
import re
import subprocess
import sys
import time

from releasetekst import ROOT, sectie

VANAF = (3, 1, 0)
# Waar de geschiedenis niet vanzelf het goede antwoord geeft
COMMITS = {"4.0.0": "4c129c4"}      # de voettekst stond in 2025 al even op 4.0.0
SAMEN = {"5.17.0": "5.16.0"}        # 5.16.0 is nooit apart uitgebracht
ZONDER_CHANGELOG = {"5.4.1": ("v5.4.1 — Werkzaamheden robuuster", """\
- Tijden van NS werken nu ook in Safari en op de iPhone
- Een aangepaste internationale dienstregeling telt niet meer als werkzaamheden: die gaf bij elke spot op de Bentheimroute een onterechte waarschuwing
- Alleen een waarschuwing als minstens twee stations van de route in het werkgebied liggen""")}
MAANDEN = "januari februari maart april mei juni juli augustus september oktober november december".split()


def draai(*opdracht, **opties):
    return subprocess.run(opdracht, capture_output=True, text=True, cwd=ROOT, **opties)


def git(*args):
    return draai("git", *args).stdout


def nummer(versie):
    return tuple(map(int, versie.split(".")))


def eerste_commits():
    """{versie: commit} van de eerste commit op main die zich zo noemt."""
    eerst = {}
    for commit in git("rev-list", "--first-parent", "--reverse", "origin/main").split():
        for bestand, patroon in (("sw.js", r"VERSION = 'v?([\d.]+)'"), ("index.html", r"Versie ([\d.]+\d)")):
            gevonden = re.search(patroon, git("show", f"{commit}:{bestand}"))
            if gevonden:
                eerst.setdefault(gevonden[1], commit)
                break
    return {**eerst, **{v: git("rev-parse", c).strip() for v, c in COMMITS.items()}}


def releasetekst(versie, readme, commit):
    titel, tekst = ZONDER_CHANGELOG.get(versie) or sectie(readme, versie)
    if versie in SAMEN:
        ook, erbij = sectie(readme, SAMEN[versie])
        tekst += f"\n\n**Ook in deze versie: {ook}**\n\n{erbij}"
    jaar, maand, dag = map(int, git("log", "-1", "--format=%cs", commit).strip().split("-"))
    return titel, f"{tekst}\n\n_Uitgebracht op {dag} {MAANDEN[maand - 1]} {jaar}._"


def main():
    if git("rev-parse", "--is-shallow-repository").strip() != "false":
        sys.exit("De git-geschiedenis is niet compleet: haal eerst alles op (git fetch --unshallow)")
    antwoord = draai("gh", "api", "repos/{owner}/{repo}/releases?per_page=100", "--paginate", "--jq", ".[].tag_name")
    if antwoord.returncode:
        sys.exit(f"De releases zijn niet op te halen: {antwoord.stderr.strip()}")
    bestaat = set(antwoord.stdout.split())

    readme = (ROOT / "README.md").read_text(encoding="utf-8")
    versies = set(re.findall(r"^### v(\d+\.\d+\.\d+)\b", readme, re.M)) | set(ZONDER_CHANGELOG)
    versies = sorted((v for v in versies if nummer(v) > VANAF and v not in SAMEN.values()), key=nummer)
    commits = eerste_commits()
    for versie in versies:
        if f"v{versie}" in bestaat:
            continue
        if versie not in commits:
            sys.exit(f"v{versie}: geen commit op main gevonden")
        commit = commits[versie]
        titel, tekst = releasetekst(versie, readme, commit)
        print(commit[:7], titel, flush=True)
        if "--maak" not in sys.argv:
            continue
        release = {"tag_name": f"v{versie}", "target_commitish": commit, "name": titel, "body": tekst,
                   "make_latest": "true" if versie == versies[-1] else "false"}
        uit = draai("gh", "api", "repos/{owner}/{repo}/releases", "--input", "-", "--jq", ".html_url", input=json.dumps(release))
        if uit.returncode:
            sys.exit(f"v{versie} is niet gelukt: {uit.stderr.strip()} {uit.stdout.strip()}")
        time.sleep(1)  # rustig aan, anders remt GitHub af


if __name__ == "__main__":
    main()
