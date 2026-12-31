#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Chatarchief: voegt WhatsApp-exports en/of de eigen WhatsApp-database samen
tot één geanonimiseerd archief dat bij elke keer draaien aangroeit.

Het archief heeft de vorm van een gewone export, met 'Spotter' als afzender,
zodat analyse_chat.py en backtest.mjs er ongewijzigd op werken. Afzenders,
telefoonnummers, e-mailadressen, @vermeldingen en bekende namen van
groepsleden gaan eruit. Bijnamen en namen van buitenstaanders in de tekst
zijn niet te herkennen: het archief blijft dus privé en hoort niet in git.

Gebruik:
  python3 chatmining/archief.py --export oud.txt --export nieuw.txt
  python3 chatmining/archief.py --database                      (toont de groepen)
  python3 chatmining/archief.py --database --groep "Groepsnaam"

--database zonder pad gebruikt WhatsApp voor Mac. Een ChatStorage.sqlite uit
een onversleutelde iPhone-back-up kan met --database /pad/naar/bestand.
De database wordt alleen gekopieerd en gelezen, nooit gewijzigd.
"""
import argparse
import csv
import os
import re
import shutil
import sqlite3
import sys
import tempfile
from datetime import datetime, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

ROOT = Path(__file__).resolve().parent.parent
ARCHIEF = Path(__file__).resolve().parent / "_chat-archief.txt"
MAC_DATABASE = (Path.home() / "Library/Group Containers"
                / "group.net.whatsapp.WhatsApp.shared/ChatStorage.sqlite")
TIJDZONE = ZoneInfo("Europe/Amsterdam")
APPLE_EPOCH = datetime(2001, 1, 1, tzinfo=timezone.utc)

DATUM = r"\[(\d{1,2})-(\d{1,2})-(\d{2,4}),? (\d{1,2}):(\d{2})(?::(\d{2}))?\]"
# De afzender loopt tot de eerste dubbele punt met een spatie of stuurteken
KOP_RE = re.compile(r"^" + DATUM + r" ((?:[^:]|:(?![ \u200e\u200f]|$))+):\s?(.*)$")
KOP_ACHTIG_RE = re.compile(r"^" + DATUM)
CITAATKOP_RE = re.compile(r"\[\d{1,2}-\d{1,2}(?:-\d{2,4})?,? \d{1,2}:\d{2}(?::\d{2})?\] ?"
                          r"(?:(?:[^:\n]|:(?! ))+: )?")
STUURTEKENS = re.compile("[\u200b\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff]")
MEDIA_RE = re.compile(r"(?:^|\s)(?:afbeelding|video|sticker|gif|audio|document|contactkaart)"
                      r" weggelaten\s*$", re.I)
SYSTEEM_RE = re.compile(r"^(?:dit bericht is verwijderd|je hebt dit bericht verwijderd|"
                        r"<media weggelaten>|<bijlage: [^>]*>)\.?$", re.I)
CONTACT_RE = re.compile(
    r"[\w.+-]+@[\w-]+\.[\w.-]+"                      # e-mail
    r"|\+\d[\d ().-]{7,}\d"                          # +31 6 ...
    r"|\b(?:0031|31)[ -]?6(?:[ -]?\d){8}\b"
    r"|\b06(?:[ -]?\d){8}\b"
    r"|@[\u2068]?[^\W_][\w.-]*")                     # @vermelding

# Woorden die ook in een bijnaam kunnen staan maar in een spot iets betekenen
VAKWOORDEN = set("""trein treinen treinspotter spotter spotters spoor rail loc lok
van der den het een met ook niet richting goederen container ketel ketels shuttle
katy rzepin pcc volvo poznan lovosice brwinow praag pon onnen graan staal
rfo dbc hsl rtb rtbc lns lineas tcs pkp mtr metrans flp rrf rxp sbb cdc lte ers
ell captrain dpb bls txl ecco llt opz badl ladl""".split())


def beschermde_woorden():
    """Stationscodes en -namen: die mogen nooit als persoonsnaam verdwijnen."""
    woorden = set(VAKWOORDEN)
    with open(ROOT / "stations.csv", encoding="utf-8") as f:
        for rij in csv.DictReader(f):
            for veld in ("code", "name_short", "name_medium", "name_long"):
                woorden.update(w.lower() for w in re.findall(r"[^\W\d_]+", rij.get(veld) or ""))
    return woorden


def naamfilter(namen):
    """Regex op volledige namen en losse naamdelen (vanaf 3 letters)."""
    beschermd = beschermde_woorden()
    delen = set()
    for naam in namen:
        naam = STUURTEKENS.sub("", naam or "").strip(" ~\u00a0\u202f")
        woorden = re.findall(r"[^\W\d_]+", naam)
        if len(woorden) > 1:
            delen.add(naam)
        delen.update(w for w in woorden if len(w) >= 3 and w.lower() not in beschermd)
    if not delen:
        return None
    keuzes = "|".join(re.escape(d) for d in sorted(delen, key=lambda d: (-len(d), d)))
    return re.compile(rf"(?<!\w)(?:{keuzes})(?!\w)", re.I)


def anonimiseer(tekst, filter_re):
    if filter_re:
        # Eerst de vermeldingen met een volledige naam ("@Voor Achter")
        tekst = filter_re.sub("[naam]", tekst)
    tekst = CONTACT_RE.sub("[contact]", tekst)
    return tekst.replace("@[naam]", "[naam]")


def schoon(tekst):
    tekst = STUURTEKENS.sub("", tekst).replace("\u00a0", " ").replace("\u202f", " ")
    tekst = tekst.replace("\r", "").replace("<Dit bericht is bewerkt>", "")
    tekst = MEDIA_RE.sub("", tekst)
    # Geciteerde exportkop in een bericht: bevat een naam en zou bij het
    # teruglezen als nieuw bericht tellen
    tekst = CITAATKOP_RE.sub("", tekst)
    return "\n".join(r.rstrip() for r in tekst.split("\n")).strip()


def lees_export(pad):
    """Geeft ([(moment, tekst)], namen). Systeemregels vallen af."""
    berichten, namen, huidig = [], set(), None
    with open(pad, encoding="utf-8-sig") as f:
        for ruw in f:
            regel = ruw.rstrip("\r\n")
            kopregel = regel.lstrip("\u200e\u200f\ufeff").replace("\u202f", " ").replace("\u00a0", " ")
            kop = KOP_RE.match(kopregel)
            if kop:
                dag, maand, jaar, uur, minuut, sec, naam, rest = kop.groups()
                jaar = int(jaar) + (2000 if len(jaar) <= 2 else 0)
                namen.add(naam)
                huidig = None
                if not rest.startswith(("\u200e", "\u200f")):
                    huidig = [datetime(jaar, int(maand), int(dag), int(uur), int(minuut), int(sec or 0)), rest]
                    berichten.append(huidig)
            elif KOP_ACHTIG_RE.match(kopregel):
                huidig = None       # systeemregel zonder afzender
            elif huidig:
                huidig[1] += "\n" + regel
    return [(m, t) for m, t in berichten], namen


def open_kopie(pad, map_):
    """Kopieert de database met het WAL-bestand: daar staan de nieuwste berichten."""
    doel = Path(map_) / "chat.sqlite"
    shutil.copyfile(pad, doel)
    wal = Path(str(pad) + "-wal")
    if wal.exists():
        shutil.copyfile(wal, str(doel) + "-wal")
    return sqlite3.connect(doel)


def lees_database(pad, groepen):
    """Leest de gekozen groepen. Zonder keuze: (None, groepsnamen)."""
    with tempfile.TemporaryDirectory() as map_:
        db = open_kopie(pad, map_)
        try:
            sessies = db.execute("SELECT Z_PK, ZPARTNERNAME FROM ZWACHATSESSION "
                                 "WHERE ZCONTACTJID LIKE '%@g.us'").fetchall()
            if not groepen:
                return None, sorted(n for _, n in sessies if n)
            onbekend = [g for g in groepen if g not in {n for _, n in sessies}]
            if onbekend:
                raise ValueError(f"Groep niet gevonden: {', '.join(onbekend)}")
            berichten, namen = [], set()
            for pk, naam in sessies:
                if naam not in groepen:
                    continue
                # Type 0 = tekst, 1/2 = foto/video met bijschrift, 7 = link
                for sec, tekst in db.execute(
                        "SELECT m.ZMESSAGEDATE, COALESCE(m.ZTEXT, i.ZTITLE) FROM ZWAMESSAGE m "
                        "LEFT JOIN ZWAMEDIAITEM i ON i.Z_PK = m.ZMEDIAITEM "
                        "WHERE m.ZCHATSESSION = ? AND m.ZMESSAGETYPE IN (0, 1, 2, 7)", (pk,)):
                    if tekst and sec is not None:
                        moment = (APPLE_EPOCH + timedelta(seconds=int(sec))).astimezone(TIJDZONE)
                        berichten.append((moment.replace(tzinfo=None), tekst))
                for rij in db.execute("SELECT ZCONTACTNAME, ZFIRSTNAME FROM ZWAGROUPMEMBER "
                                      "WHERE ZCHATSESSION = ?", (pk,)):
                    namen.update(n for n in rij if n)
            # Zelfgekozen profielnamen, als deze databaseversie die tabel heeft
            if db.execute("SELECT 1 FROM sqlite_master WHERE name = 'ZWAPROFILEPUSHNAME'").fetchone():
                namen.update(n for (n,) in db.execute("SELECT ZPUSHNAME FROM ZWAPROFILEPUSHNAME") if n)
            return berichten, namen
        finally:
            db.close()


def sleutel(moment, tekst):
    """Zelfde seconde en zelfde cijfers = zelfde bericht. Bewust niet de hele
    tekst: welke namen eruit gefilterd zijn kan per bron verschillen."""
    return moment, re.sub(r"\D", "", tekst)


def schrijf(pad, berichten):
    # Naam past op _chat*.txt in .gitignore, ook als het schrijven afbreekt
    tijdelijk = Path(pad).with_suffix(".tmp.txt")
    with open(os.open(tijdelijk, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), "w", encoding="utf-8") as f:
        for moment, tekst in berichten:
            f.write(f"[{moment:%d-%m-%Y, %H:%M:%S}] Spotter: {tekst}\n")
    os.replace(tijdelijk, pad)


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--export", action="append", default=[], help="WhatsApp-export (mag vaker)")
    p.add_argument("--database", nargs="?", const=str(MAC_DATABASE), help="ChatStorage.sqlite")
    p.add_argument("--groep", action="append", default=[], help="exacte groepsnaam (mag vaker)")
    p.add_argument("--archief", default=str(ARCHIEF), help="archiefbestand (standaard: %(default)s)")
    a = p.parse_args()
    if not a.export and not a.database:
        p.error("geef --export en/of --database op")

    nieuw, namen = [], set()
    try:
        for pad in a.export:
            berichten, gevonden = lees_export(pad)
            if not berichten:
                raise ValueError(f"Geen berichten herkend in {pad}")
            nieuw += berichten
            namen |= gevonden
        if a.database:
            berichten, gevonden = lees_database(a.database, a.groep)
            if berichten is None:
                print("Kies een groep met --groep. Gevonden groepen:")
                print("\n".join(f"  {n}" for n in gevonden))
                return
            nieuw += berichten
            namen |= gevonden
        bestaand = lees_export(a.archief)[0] if Path(a.archief).exists() else []
    except PermissionError:
        sys.exit("Geen toegang. Geef Terminal op de Mac 'Volledige schijftoegang' "
                 "(Systeeminstellingen > Privacy en beveiliging) en probeer opnieuw.")
    except (OSError, ValueError, sqlite3.Error) as fout:
        sys.exit(f"Mislukt, archief niet gewijzigd: {fout}")

    filter_re = naamfilter(namen)
    archief = {sleutel(m, t): (m, t) for m, t in bestaand}
    vooraf = len(archief)
    for moment, ruw in nieuw:
        tekst = anonimiseer(schoon(ruw), filter_re)
        if tekst and not SYSTEEM_RE.match(tekst):
            archief.setdefault(sleutel(moment, tekst), (moment, tekst))
    if not archief:
        sys.exit("Geen berichten gevonden; er is niets geschreven.")
    regels = sorted(archief.values(), key=lambda b: b[0])
    schrijf(a.archief, regels)
    print(f"{len(regels) - vooraf} berichten toegevoegd, {len(regels)} in totaal "
          f"({regels[0][0]:%d-%m-%Y} t/m {regels[-1][0]:%d-%m-%Y}).")
    print(f"Archief: {a.archief}")


if __name__ == "__main__":
    main()
