# SpotConverter

![Deploy SpotConverter](https://github.com/meijbaard/SpotConverter/actions/workflows/pages.yml/badge.svg)

Webapp voor treinspotters: plak een WhatsApp-spotbericht en krijg direct de route, geschatte doorkomsttijden, materieelinfo en een deelbaar groepsbericht terug.

**Live:** https://spotconverter.tijmenopstoom.nl · **Versie:** 5.29.1 · **Licentie:** MIT

```
13:07 Bh ri Asd RFO 193 150 met keteltrein
```
⬇️
> Tijdlijn Bad Bentheim → Amsterdam met doorkomsttijden per station, betrouwbaarheidsbadges, materieelplaatjes en een kant-en-klaar groepsbericht: `13:07 BH ri ASD RFO 193 150 met keteltrein — Verwacht BRN ±15:21 …`

---

## Inhoud

- [Wat kan de tool](#wat-kan-de-tool)
- [Gebruik](#gebruik)
- [Installeren als app (PWA)](#installeren-als-app-pwa)
- [Lokaal ontwikkelen](#lokaal-ontwikkelen)
- [Architectuur](#architectuur)
- [Data & configuratie](#data--configuratie)
- [Datascripts](#datascripts)
- [Deploy](#deploy)
- [Roadmap](#roadmap)
- [Bijdragen](#bijdragen)
- [Bronvermeldingen](#bronvermeldingen)
- [Changelog](#changelog)

---

## Wat kan de tool

- 🔍 **Spot-analyse** — herkent tijd, station, richting, vervoerder, locnummer(s), lading, `llt`, `badl/ladl` (beladen/leeg aan de loc) en `(opz)` in vrije berichttekst; incl. NVR-prefixen (`6193 190`), onbekende nummers (`193 xxx`), vrije-veldlocaties (`Nieuwedijk (Hon - Dvc)`) en voluit geschreven richtingen
- 📡 **Groepsradar** — plak een stuk groepschat (meerdere berichten): de radar herkent welke meldingen bij dezelfde trein horen, toont per trein de laatste positie, de komende doorkomsten met aftelklok en de afwijking t.o.v. het model; één tik op "Volledige analyse" opent de trein met tijdlijn, kaart en groepsbericht
- 🏃 **"Haal ik hem nog?"** — bij een trein die nu onderweg is: per komend station een aftelklok, en met één tik op je locatie de haalbaarheid per fiets of auto (volledig op het apparaat)
- 📋 **Verwachtingsbord** — welke vaste systemen (Katy, PCC, Volvo, Lovosice, …) rijden vandaag doorgaans, met tijdvenster — afgeleid uit 14 maanden groepsspots
- 🗺️ **Routekaart** — elke analyse toont de route op een kaart van het spoornet (inline SVG, geen tiles of libraries), met spot-, doel- en eindpunt en bij een live trein de geschatte actuele positie; de spoorgeometrie komt uit de NS Spoorkaart-API (met schematische fallback)
- 🚉 **Doelstation-info** — live OV-fietsaantallen en voorzieningen (koffie, winkels, toilet, kluizen, lift) van je doelstation, via de publieke NS places-dienst — geen sleutel nodig
- 🚧 **Werkzaamheden-waarschuwing** — loopt de berekende route door een werkgebied (NS-opendata), dan waarschuwen analyse, radar en verwachtingsbord dat omleiding of uitval waarschijnlijk is
- 🛤️ **Landelijke routeherkenning** — de trajecten vormen samen een spoorweggraaf die heel Nederland dekt (70 baanvakken, van Roodeschool tot Vlissingen). Benoemde goederencorridors winnen waar ze de rit dekken; daarbuiten zoekt een kortste-padalgoritme de route over willekeurig veel trajecten (bijv. Leeuwarden → Den Haag)
- ⏱️ **Doorkomsttijden** — berekend uit afstanden (75 km/u, per traject anders), rijtijden van vaste goederenpaden en uitlijning op padminuten, inclusief wachttijden; tussen Oldenzaal en Amersfoort verschoven naar het waarschijnlijkste gat tussen de reizigerstreinen; elke tijd toont ✓ pad of ± schatting
- 🧭 **Route-extrapolatie** — voorspelt de eindbestemming uit lading of shuttlenaam, ook zonder `e.v.` in het bericht
- 💬 **Groepsbericht-generator** — bouwt een bericht volgens de Gouden Formule, optioneel met verwachte doorkomst; kopieer met één tik of deel direct via WhatsApp
- 🚂 **Materieelvisualisatie** — loc- en wagonafbeeldingen op basis van het herkende materieel, met directe links naar treinposities.nl
- 🚆 **Reizigerstreinen rond je doorkomst** — de treinen van alle vervoerders vlak voor en na jouw goederentrein, met actuele vertraging en uitval van NS, en waar de tijd zeker genoeg is of hij ertussen past
- 🕐 **Somda-doorkomststaat** — bij elke analyse de dienstregeling rond jouw verwachte doorkomst op het doelstation, via de officiële embedbare feed van [somda.nl](https://somda.nl/feeds/)
- 📄 **Dienstregeling als PDF** — elke analyse levert ook een doorkomststaat in klassieke stijl (Courier, kader, V/D/A per station, materieel en rijsnelheid), te downloaden als PDF — gegenereerd in de browser, zonder externe bibliotheken
- 📊 **Extra's** — stationszoeker en bekende treinpatronen
- 📱 **Offline & installeerbaar** — PWA met service worker; werkt ook langs het spoor met slecht bereik. De app rekent in je browser: geen account, geen cookies

---

## Gebruik

1. Open **https://spotconverter.tijmenopstoom.nl**
2. Plak je spotbericht (of tik **📋 Plak** voor het klembord, of **Voorbeeld**)
3. Zoek optioneel je doelstation op naam of afkorting — dan zie je de verwachte doorkomsttijd daar; je keuze wordt onthouden
4. Kopieer of deel het gegenereerde groepsbericht

**Wat de tool herkent in `13:07 Bh ri Asd RFO 193 150 met keteltrein`:**

| Onderdeel | Waarde |
|---|---|
| Tijdstip | `13:07` |
| Spotlocatie | `Bh` (Bad Bentheim) |
| Richting | `ri Asd` (Amsterdam Centraal) |
| Vervoerder | `RFO` (RailForceOne) |
| Locomotief | `193 150` |
| Lading | `keteltrein` |

---

## Installeren als app (PWA)

### iPhone

1. Open de site in **Safari** → deelicoon → **"Zet op beginscherm"**

**Siri Shortcut (kopiëren in WhatsApp → direct geanalyseerd):**

1. Opdrachten-app → **+** → voeg toe: *"Haal inhoud van klembord op"* en *"Open URL"*
2. URL: `https://spotconverter.tijmenopstoom.nl/#q=[Klembord]` (tik "Klembord" als variabele aan). Een oudere opdracht met `?q=` blijft werken, maar stuurt het bericht mee naar de server; met `#q=` blijft het op je toestel
3. Noem hem "SpotConverter". Gebruik: kopieer een spot in WhatsApp → *"Hey Siri, SpotConverter"* → de analyse staat klaar

### Android

Chrome → menu (⋮) → **"App installeren"**. Daarna staat SpotConverter in het deelmenu van Android: deel een spotbericht en de analyse staat klaar; deel je meer berichten, dan openen ze in de radar. Houd je het app-icoon ingedrukt, dan ga je direct naar de radar, het verwachtingsbord of de kaart.

---

## Lokaal ontwikkelen

Er is geen build-stap; wel is een lokale webserver nodig omdat data via `fetch` wordt geladen:

```bash
python3 -m http.server 8000
```

Open daarna http://localhost:8000.

> 💡 De service worker cachet de app-shell. Zie je een oude versie na een codewijziging, ververs dan twee keer of wis de SW-cache via devtools. Databestanden (CSV/JSON) zijn altijd network-first.

---

## Architectuur

```text
bericht ─→ parser.js ─→ routing.js ─→ ui.js
             │              │            │
       stations.csv   trajecten.json   materieel.json
       (tokenizer +   (spoorweggraaf)  (visualisatie)
        opzoektabel)  afstanden.csv
                      paden.json
                      goederenpaden.csv
                      extrapolatie.json
```

```text
/
├── index.html
├── sw.js                   # service worker (offline & caching)
├── assets/
│   ├── css/spotconverter.css   # huisstijl "Perron" (flessengroen + crème)
│   ├── fonts/              # Bricolage Grotesque, Figtree en Caveat (zelf gehost, woff2)
│   └── js/
│       ├── app.js          # initialisatie & event handling
│       ├── state.js        # centrale state
│       ├── api.js          # data laden (CSV/JSON)
│       ├── beelden.js      # kiest loc- en wagontekeningen bij een spot
│       ├── parser.js       # berichtparser (incl. spottersaliassen zoals RH → Rheine)
│       ├── routing.js      # routeanalyse & ETA-berekening
│       ├── richting.js     # schat de richting bij een spot met één station
│       ├── message.js      # groepsbericht-generator
│       ├── weergave.js     # doelkaart, aftelling en badges (zonder DOM)
│       ├── zoeker.js       # stations zoeken en suggesties (zonder DOM)
│       ├── herkenning.js   # wat er in een bericht herkend is of ontbreekt (zonder DOM)
│       ├── doelkiezer.js   # zoekveld voor het doelstation
│       ├── bord.js        # verwachtingsbord: wat rijdt vandaag en nu (zonder DOM)
│       ├── groepenkaart.js # interactieve kaart van de zes spotgroepen
│       ├── kaartposter.js  # de kaart als poster: PNG en PDF
│       ├── meting.js      # bezoekcijfers (Umami), alleen vaste paden en namen
│       ├── iconen.js      # lijniconen (inline SVG)
│       ├── thema.js       # lichte of donkere weergave, vóór de stylesheet geladen
│       ├── radar.js        # groepsradar (meerdere berichten -> actieve treinen)
│       ├── gat.js          # schuift een doorkomst naar het waarschijnlijkste gat
│       ├── live.js         # actuele treintijden van NS, via /live/ op de eigen server
│       ├── dienstregeling.js # doorkomststaat (V/D/A-rijen, materieel, snelheid)
│       ├── pdfstaat.js     # PDF-generator (Courier, kader, logo; geen dependencies)
│       └── ui.js           # rendering (incl. somda-doorkomststaat)
├── afstanden_check/        # datascripts (coördinaten, afstanden, validatie)
├── chatmining/             # chatarchief, meetlat en kandidaat-data-updates (output in .gitignore)
├── tests/                  # node --test suite (parser, routering & dienstregeling)
├── beheer/                 # bezoekers tellen uit serverlogs, GitHub-releases maken
├── docker/
│   ├── nginx.conf          # serverblok van de container (mime, gzip, cache, 404)
│   └── smoketest.sh        # rooktest op het gebouwde image (draait in CI)
├── Dockerfile              # nginx + de repo; geen build-stap, geen RUN
├── .dockerignore           # wat er níét in de webroot hoort
├── .github/workflows/      # publiceren naar Pages + GHCR, CI (tests & datavalidatie)
├── *.csv / *.json          # datasets (zie hieronder)
├── CNAME                   # spotconverter.tijmenopstoom.nl (alleen voor Pages)
└── .nojekyll
```

Vaste volgorde in de analyse: de parser tokenizet het bericht en zoekt stationscodes op (alle herkende codes tellen als via-punt) → de routering bouwt uit de trajecten een spoorweggraaf en kiest per segment: één benoemd traject als dat kan, anders twee trajecten met gedeeld overstapstation (km-gescoord), anders het kortste pad → tijden worden berekend uit de afstandsmatrix en uitgelijnd op goederenpaden waar die bestaan.

---

## Data & configuratie

Alle kennis zit in data, niet in code:

| Bestand | Inhoud |
|---|---|
| `stations.csv` | Stationscodes en namen (NL + DE), incl. aansluitingen en emplacementen |
| `trajecten.json` | Baanvakken/corridors als geordende stationscodelijsten — samen de landelijke spoorweggraaf; elk gedeeld station is automatisch een knooppunt |
| `overgangen.json` | Verboden doorrijverbindingen (vervallen of nog niet gebruikte bogen), bijv. Blauwkapel → Hollandsche Rading en de boog bij Meteren; plus `corridors`: trajectcombinaties die bij de routekeuze voorrang krijgen boven het kortste pad |
| `afstanden.csv` | Afstandsmatrix in km — grotendeels gegenereerd, zie [Datascripts](#datascripts) |
| `paden.json` | Goederenpaden als profiel: geordende punten met rijtijden en de startminuten per uur, plus geldigheid. Binnen een profiel rekent de app met deze rijtijden in plaats van met afstand en snelheid (nu: Venlo → Eindhoven) |
| `goederenpaden.csv` | Vaste passage-minuten per station en rijrichting (Gooilijn + hele Bentheimroute, afgeleid uit 14 maanden groepsspots) |
| `snelheden.json` | Rekensnelheid per traject (Bentheimroute 70 km/u, Venlo – Eindhoven 82 km/u) en grensoponthoud (BH 15 min) met de gemeten spreiding (`grensmarge`), gekalibreerd op de kettinganalyse |
| `extrapolatie.json` | Regels lading/shuttle → voorspelde bestemming; `alleenOp` beperkt het doortrekken tot de Bentheimroute en de Gooilijn |
| `heatmap_treinpassages.json` | Leeg en niet meer in gebruik; vangnet voor een oudere versie in de browseropslag die het bestand nog opvraagt. Mag bij een volgende release weg |
| `aliassen.json` | Afkortingen, plaatsnamen, vervoerders, locseries en ladingen die de parser kent; nieuwe woorden horen hier, niet in de code |
| `treinpatronen.json` | Vaste treinen met de kans per weekdag en tijdvensters (basis voor het verwachtingsbord) |
| `werkzaamheden.json` | Geplande werkzaamheden (NS-opendata) — automatisch ververst door de werkzaamheden-workflow |
| `reizigerspatroon.json` | Geplande reizigerstreinen van de komende twee weken (NDOV Loket, CC0) — twee keer per week ververst door de workflow `reizigerspatroon.yml`; ontbreekt hij, dan blijft de lijst weg |
| `baanvakken.json` | Baanvakken met gewoon dubbelspoor: alleen daar geeft de app een oordeel of een goederentrein tussen de reizigerstreinen past |
| `spoorkaart.json` | Spoorgeometrie (NS Spoorkaart-API) — maandelijks ververst door de spoorkaart-workflow; ontbreekt hij, dan tekent de kaart lijnen tussen de trajectstations |
| `spoorlijnen.json` | Het echte spoor tussen elk paar buurstations, voor de route op de kaart bij een spot — gemaakt door `spotgroepen/maak_spoorlijnen.py`, niet met de hand wijzigen |
| `spotgroepen.json` | Routes en eindpunten van de zes spotgroepen, voor het tabblad Kaart — gemaakt door `spotgroepen/maak_groepskaart.py`, niet met de hand wijzigen |
| `gaten.json` | In welke gaten tussen de reizigerstreinen goederentreinen op de Bentheimroute rijden en hoe ver de berekening er meestal naast zit — gemaakt door `chatmining/gaten.mjs --schrijf`; ontbreekt hij, dan blijft de berekende tijd staan |
| `richtingkennis.json` | Aantallen waaruit de app de rijrichting schat bij een spot met één station — gemaakt door `chatmining/eenstation.mjs --schrijf` |
| `materieel.json` | Koppeling vervoerder/loctype → afbeelding |

**Nieuw traject toevoegen — drie stappen, geen code:**

1. Voeg de stationscodelijst toe aan `trajecten.json` (deelt het een station met een bestaand traject, dan is het automatisch aangesloten op het netwerk)
2. Draai `python3 afstanden_check/haal_coords.py` (coördinaten voor nieuwe stations) en `python3 afstanden_check/genereer_afstanden.py` (afstanden)
3. Controleer met `python3 afstanden_check/valideer_data.py` en `npm test`

**Nieuwe extrapolatieregel (bijv. een nieuwe shuttle):** voeg een entry toe aan de `west`-lijst in `extrapolatie.json`; de eerste regel die matcht wint.

---

## Datascripts

**`chatmining/analyse_chat.py`** — leest een WhatsApp-groepsexport (`_chat.txt`) en genereert kandidaat-updates voor de datasets: padminuten-suggesties voor `goederenpaden.csv`, dag-/uurstatistieken per systeem en een leesbaar rapport. Output in `chatmining/out/` (staat in `.gitignore`); de export zelf en persoonsgegevens komen nooit in de repo. Werkwijze: script draaien, diff beoordelen, gewenste data overnemen, `npm test`.

```bash
python3 chatmining/analyse_chat.py /pad/naar/_chat.txt
```

**`chatmining/archief.py`** — voegt groepsexports en/of je eigen WhatsApp-database (WhatsApp voor Mac, of `ChatStorage.sqlite` uit een onversleutelde iPhone-back-up) samen tot één geanonimiseerd archief dat steeds aangroeit, zonder dubbele berichten. Afzenders, telefoonnummers, e-mailadressen en bekende namen van groepsleden gaan eruit; andere namen in de tekst kunnen blijven staan, dus het archief blijft lokaal (`chatmining/_chat-archief.txt`, in `.gitignore`). Gebruik het alleen met instemming van de groep. `analyse_chat.py` en `backtest.mjs` lezen het archief als een gewone export.

```bash
python3 chatmining/archief.py --export /pad/naar/_chat.txt
python3 chatmining/archief.py --database                       # toont de groepen
python3 chatmining/archief.py --database --groep "Groepsnaam"
```

**`chatmining/backtest.mjs`** — de meetlat voor de rekenmotor. Haalt een groepsexport door de echte app-code en meet parserdekking, lussen en de nauwkeurigheid op strikte locketens (dezelfde loc later op dezelfde dag elders gemeld), met een placebocontrole, en vergelijkt rekenregels voor het oponthoud aan de grens bij Bad Bentheim, en toetst welke kenmerken (soort melding, vervoerder, lading, dagdeel, …) dat oponthoud voorspellen. Telt ook per lading of de trein via Zutphen/Arnhem of via Amersfoort rijdt. Alleen aggregaten; afzenders worden bij het inlezen weggegooid. Draai hem vóór en na elke wijziging aan `routing.js` of de datasets.

```bash
node chatmining/backtest.mjs /pad/naar/_chat.txt
```

**`chatmining/patronen.mjs`** — meet per weekdag hoe vaak de vaste treinen uit `treinpatronen.json` gezien zijn, in welk tijdvak en welke kant op, en telt treinnamen, bestemmingen, locseries en ladingen die de app nog niet kent. De uitvoer bevat alleen aantallen en losse woorden:

```bash
node chatmining/patronen.mjs chatmining/_chat-archief.txt
```

**`chatmining/eenstation.mjs`** — onderzoekt spots met maar één herkend station: welke doelen de parser mist, en hoe goed de rijrichting te schatten is uit station, tijd, dag, vervoerder en lading (geleerd van oudere berichten, getoetst op nieuwere). Met `--schrijf` komt het model (alleen aantallen, geen berichten) in `richtingkennis.json`, waar de app het gebruikt.

```bash
node chatmining/eenstation.mjs chatmining/_chat-archief.txt --schrijf
```

**`chatmining/gaten.mjs`** — leert in welke gaten tussen de reizigerstreinen goederentreinen rijden, en toetst dat met de code van de app op maanden die niet voor het leren zijn gebruikt. Nodig zijn de maandbestanden uit het [treinarchief van Rijden de Treinen](https://www.rijdendetreinen.nl/open-data/treinarchief); `gereden_treinen.py` maakt ze klein. Met `--schrijf` komt het model (alleen aantallen) in `gaten.json`. Ververs het alleen als de toets beter is dan de regel zonder verschuiven.

```bash
python3 chatmining/gereden_treinen.py /map/treinen services-2026-*.csv.gz
```

```bash
node chatmining/gaten.mjs chatmining/_chat-archief.txt /map/treinen --schrijf
```

In `afstanden_check/` (allemaal zonder externe dependencies, tenzij vermeld):

**`valideer_trajecten_geometrie.py`** — legt trajecten.json langs de echte spoorgeometrie (spoorkaart.json): ligt elk station op het spoor, ligt er spoor tussen opeenvolgende stations, en klopt de geregistreerde afstand met de hemelsbrede? Diagnostisch hulpmiddel (niet in CI): de NS-kaart dekt alleen het reizigersnet, dus haven- en goederenlijnen geven verwachte meldingen.

**`valideer_data.py`** — controleert de samenhang van alle databestanden: bestaan alle trajectcodes, zijn er coördinaten en afstanden, is de JSON geldig. Draait ook in CI bij elke push (`.github/workflows/test.yml`), samen met `npm test`.

**`haal_coords.py`** — zoekt coördinaten op voor trajectstations die nog geen coördinaten hebben (Nominatim, met rate limit). Schrijft naar `out_osm/osm_stations_found.csv` en de coords-JSON.

**`genereer_afstanden.py`** — geen dependencies, geen netwerk. Vult ontbrekende afstanden tussen opeenvolgende trajectstations aan (hemelsbreed × 1,05 spoorfactor; handmatig ingevulde waarden blijven altijd staan) en schrijft samengevoegde coördinaten terug naar `out_osm/osm_stations_coords.json` voor de webapp.

```bash
python3 afstanden_check/genereer_afstanden.py --dry-run   # eerst kijken
python3 afstanden_check/genereer_afstanden.py             # dan schrijven
python3 afstanden_check/meet_spoorafstanden.py            # schattingen vervangen door spoorlengte (rekent met de bewaarde ProRail-data)
python3 afstanden_check/bewaar_prorail.py                 # kopie van de open spoordata verversen
python3 afstanden_check/bewaar_prorail.py --controleer    # bewaarde kopie nalezen, zonder netwerk
```

**`osm_station_check.py`** — zoekt stations uit `trajecten.json` op in OpenStreetMap (Nominatim) en slaat coördinaten op. Vereist `pip install pandas requests tqdm`; respecteer de rate limit (`--sleep 0.8`).

```bash
python3 osm_station_check.py --trajecten trajecten.json --stations stations.csv --out out_osm --resume
```

Stations die Nominatim niet kent (aansluitingen, emplacementen) staan met handmatig opgezochte coördinaten in `out_osm/osm_stations_not_found_withlatlon.csv`; die winnen bij overlap.

---

## Werkzaamheden (NS-opendata)

`.github/workflows/werkzaamheden.yml` draait vier keer per dag `werkzaamheden/haal_werkzaamheden.py`: dat haalt geplande werkzaamheden op uit de NS Reisinformatie API (`/disruptions?type=MAINTENANCE`), filtert op bekende stations en de komende drie weken, en commit `werkzaamheden.json` alleen bij een inhoudelijke wijziging (de push triggert daarna de Pages-deploy). De app blijft volledig client-side: de API-sleutel staat uitsluitend als GitHub-secret.

**Eenmalige setup:**

1. Maak een gratis account op [apiportal.ns.nl](https://apiportal.ns.nl) en abonneer je op het product **Reisinformatie API**
2. Kopieer de *primary key* en zet hem in de repo als secret: *Settings → Secrets and variables → Actions → New repository secret*, naam `NS_API_KEY`
3. Start de workflow één keer handmatig (*Actions → Werkzaamheden verversen → Run workflow*) om de eerste echte vulling op te halen

Na een wijziging in `trajecten.json` maak je ook `spoorlijnen.json` opnieuw met `python3 spotgroepen/maak_spoorlijnen.py`. De kaart van de spotgroepen komt uit `spotgroepen/maak_groepskaart.py`: dat legt de trajecten uit `trajecten.json` langs het spoor in de bewaarde ProRail-kopie. Draai het opnieuw als een groepstraject wijzigt of om een groep of eindpunt toe te voegen (ongeveer een halve minuut; `--controleer` kijkt alleen of het bestand nog klopt). Groepen delen een lijn als hun spoor op dezelfde plek ligt, ook als ze er andere stations noemen. Het script meldt haarspeldbochten: daar ligt een punt op een zijtak, en dat hoort in `OVERSLAAN`.

De reizigerstreinen komen twee keer per week uit de treindienst van het NDOV Loket (`.github/workflows/reizigerspatroon.yml` met `reizigers/haal_reizigerspatroon.py`). Daar is geen sleutel voor nodig.

**Actuele treintijden** komen van de NS Reisinformatie API. De browser vraagt ze aan onze eigen server (`/live/vertrek/AMF`, `/live/aankomst/AMF`); die geeft het verzoek door met de sleutel erbij en bewaart het antwoord 30 seconden (`docker/nginx.conf`, `assets/js/live.js`). De sleutel zit niet in het image en niet in GitHub. Hij staat op de server in het bestand `geheim/ns-sleutel`, met alleen de sleutel erin, en de map is gekoppeld in `docker-compose.yml`:

```yaml
    volumes:
      - ./geheim:/etc/nginx/geheim:ro
```

De gebruiker waaronder de container draait moet het bestand kunnen lezen, en de container moet naar buiten mogen (niet alleen aan een intern Docker-netwerk hangen). De container leest het bestand bij de start (`docker/40-ns-sleutel.sh`): na het plaatsen of vervangen van de sleutel dus `docker compose up -d --force-recreate`. In `docker logs spotconverter-site` staat of hij gevonden is, nooit de sleutel zelf. Samen doen alle bezoekers hooguit 120 vragen per minuut aan NS.

Zonder dat bestand, en op GitHub Pages, blijft de geplande dienstregeling staan.

Voor de routekaart geldt hetzelfde patroon: `.github/workflows/spoorkaart.yml` haalt maandelijks de spoorgeometrie op (`spoorkaart/haal_spoorkaart.py`) — daarvoor moet het product **Spoorkaart-API** aan dezelfde sleutel gekoppeld zijn. Zonder abonnement meldt de workflow dat en houdt de app de schematische fallback.

Zonder secret slaat de workflow zichzelf netjes over. Parser testen zonder API kan met `python3 werkzaamheden/haal_werkzaamheden.py --zelftest`.

## Deploy

Commit & push naar `main` publiceert. `.github/workflows/pages.yml` levert daarna aan **twee** kanten af:

| Doel | Wat | Waar het landt |
|---|---|---|
| GitHub Pages | de repo als Pages-artefact | reserve: het domein wijst naar de VPS, niet naar Pages |
| GHCR | een nginx-image met de repo erin | `ghcr.io/meijbaard/spotconverter:main`; de VPS draait dit op `spotconverter.tijmenopstoom.nl` en verwijst `spotconverter.markeijbaard.nl` door |

De VPS haalt dat image zelf op en draait het als container `spotconverter-site`. Beide doelen staan los van elkaar: gaat het publiceren van het image mis, dan wordt Pages gewoon bijgewerkt, en andersom. Zolang dat zo blijft, is terugvallen op Pages één DNS-wijziging. De serverkant staat in [`homemachines/spotconverter/`](https://github.com/meijbaard/homemachines); de achtergrond bij de verhuizing in [HOMESERVER-MIGRATIE.md](HOMESERVER-MIGRATIE.md).

Er is geen build-stap: de repo *ís* de site. Wat er in het image belandt is dus precies wat `.dockerignore` overlaat — de HTML, `assets/`, de CSV- en JSON-bestanden in de root en `afstanden_check/out_osm/osm_stations_coords.json`. De Python-scripts, de testsuite en de documentatie blijven erbuiten.

Het image lokaal bouwen en nalopen:

```bash
docker build -t spotconverter:test .
./docker/smoketest.sh spotconverter:test
```

Die rooktest draait ook in de workflow, vóór het publiceren: hij start de container met dezelfde beperkingen als de server (`read_only`, tmpfs) en controleert de pagina's, elk bestand uit `PRECACHE_URLS` in `sw.js`, alle databestanden, de mime-types, gzip, de cachekoppen, de 404-pagina en of er geen broncode in de webroot is beland. Faalt er iets, dan komt het image niet in GHCR.

> ⚠️ Verhoog bij elke release `VERSION` in `sw.js` (en het versienummer in de footer van `index.html`), anders blijven bezoekers op de geprecachte oude app-shell hangen.

### Branches

| Branch | Waarvoor | Gaat naar |
|---|---|---|
| `main` | wat live staat | – |
| `beta` | dagelijkse en wekelijkse wijzigingen | `main`, één keer per maand |
| `alpha` | een compleet nieuwe opzet, los van de huidige versie | `beta`, alleen na een apart besluit |

- **Nieuw werk** begint op een eigen branch vanaf `beta` en gaat met een pull request naar `beta`. GitHub stelt zelf `main` voor, dus kies de doelbranch bewust.
- **Spoedfouten** gaan direct naar `main`, met een eigen versienummer, en daarna meteen naar `beta`.
- **Bijwerken**: `main` gaat in `beta` vóór nieuw werk begint en na elke release, `beta` in `alpha` zolang daar gewerkt wordt. Zo komen ook de ververste gegevens mee; die worden alleen op `main` opgehaald.
- **Samenvoegen tussen deze drie** gaat met een gewone merge (*Create a merge commit*), niet met squash. Anders raken ze hun gedeelde geschiedenis kwijt en botst elke volgende maand.
- De tests draaien op alle drie. Live zetten kan alleen vanaf `main`, ook als je de workflow met de hand start.
- **Testversie**: elke wijziging op `beta` wordt na de tests een eigen image, `ghcr.io/meijbaard/spotconverter:beta` (`.github/workflows/beta.yml`). Dat is bedoeld voor `test.tijmenopstoom.nl`. Bezoek daar telt niet mee in de cijfers. De voettekst noemt het volgnummer, bijvoorbeeld "5.29.0 · test 9": de negende wijziging sinds de live versie.

### Een nieuwe versie uitbrengen

Op `beta` staat altijd het nummer van de volgende versie. In de loop van de maand komen er regels bij in het logboek.

1. Zet bij de eerste wijziging na een release het nieuwe nummer in `package.json`, `sw.js`, de voettekst van `index.html` en de kop van deze README. Een test controleert dat ze gelijk zijn.
2. Beschrijf de versie in de [changelog](#changelog) onder een kopje `### vX.Y.Z — Titel`.
3. Voeg `beta` aan het eind van de maand samen naar `main`, met een gewone merge. Na de tests en de publicatie maakt de job `release` in `pages.yml` vanzelf een [GitHub-release](https://github.com/meijbaard/SpotConverter/releases), met die titel en tekst.

Ontbreken er oudere releases, start dan bij *Actions* de workflow **Releases inhalen**. Zonder vinkje toont hij alleen wat er zou gebeuren. Hetzelfde kan op je eigen computer, met de [GitHub CLI](https://cli.github.com):

```bash
python3 beheer/releases_inhalen.py --maak
```

---

## Roadmap

De stip op de horizon: **SpotConverter werkt voor elk station in Nederland.** Zie [roadmap.md](roadmap.md) voor de fasen (UX & fundament → netwerkroutering & landelijke dekking → community) en de tips voor spotters.

---

## Bijdragen

Issues en pull requests welkom via [GitHub Issues](https://github.com/meijbaard/SpotConverter/issues). Een pull request gaat naar `beta`, zie [Branches](#branches). Denk aan: correcties/uitbreidingen van de datasets, routeherkenning, UX en bugfixes. Datawijzigingen zijn laagdrempelig — zie [Data & configuratie](#data--configuratie).

---

## Bronvermeldingen

- **[Rijden de Treinen](https://www.rijdendetreinen.nl/open-data)** (open data, CC BY 4.0) — basislijst van stations, de eerste versie van de afstanden, en het treinarchief waaruit `gaten.json` is geleerd
- **[NS Reisinformatie API](https://apiportal.ns.nl)** — actuele treintijden (via onze server) en werkzaamheden
- **[NS Spoorkaart-API](https://apiportal.ns.nl)** — achtergrond van de routekaart
- **[NDOV Loket](https://data.ndovloket.nl)** (CC0) — dienstregeling van de reizigerstreinen
- **Nico Spilt** — spottersafkortingen
- **[treinposities.nl](https://treinposities.nl/)** — vervoerders- en locomotiefdatabase
- **[ProRail spoorkaart](https://www.prorail.nl/siteassets/homepage/reizen/documenten/pr_spoorkaart_nl2024_web.pdf)** — basis voor trajecten.json
- **[ProRail Basiskaart](https://data.overheid.nl/dataset/prorail-basiskaart)** (open data, CC BY 4.0) — kopie van 31 december 2026 in `afstanden_check/prorail/` (GeoJSON, gzip); hartlijnen van het spoor voor de afstanden, de kaart van de spotgroepen en de spotplekken Bathmen, Teuge en Assel, en de overwegen voor Eempolder
- **[ProRail Gebiedsindelingen](https://maps.prorail.nl/arcgis/rest/services/Gebiedsindelingen_ProRail/MapServer)** (vrij te gebruiken met bronvermelding) — dienstregelpunten, in dezelfde map; 56 daarvan staan in `stations.csv`
- **[michaeldittrich.de](https://www.michaeldittrich.de/abkuerzungen/index.php)** — Duitse stationsafkortingen
- **[Arthur's Treinenpagina](https://www.arthurstreinenpagina.nl)** — twintig tekeningen van locs en treinstellen (de namen staan in `materieel.json`). De Vectrons, de neutrale loc en de wagons zijn eigen tekeningen uit `tekeningen/maak_tekeningen.py`
- **OpenStreetMap / Nominatim** — stationscoördinaten (© OSM-bijdragers)

---

## Licentie

MIT © 2025–2026 Mark Eijbaard

---

## Changelog

### v5.29.1 — Duidelijker padminuut

- Het vinkje bij een station noemt nu de minuut waarop het goederenpad **op dat station** langskomt. Eerst stond overal de vertrekminuut van het begin van het pad: naast 20:46 bij de ArenA stond "pad .44", alsof de trein 2 minuten te laat was
- De dienstregeling noemt bij een trein die onderweg op het pad komt het station waar dat is ("vanaf Amsterdam ArenA, pad .46"), en niet meer een vertrek uit Amersfoort

### v5.29.0 — Januari 2027

- **Willemsdorp** (Wld) is een spotplek tussen Dordrecht Zuid en Lage Zwaluwe, ook als doelstation te kiezen en te zien op de kaart. Ligging en afstanden komen uit de gegevens van ProRail
- **Amsterdam Muiderpoort** ligt nu ook op de lijn Amsterdam - Utrecht. Een trein van Muiderpoort richting Breukelen gaat direct door naar Amstel, en niet meer eerst terug naar Centraal
- Hetzelfde is hersteld bij de aansluitingen **Harmelen, Breukelen, Utrecht Zuid, Moordrecht, Vught, Tongelre, Apeldoorn, Radarweg, Houtrakpolder, Coevorden en Roodeschool**, en bij Utrecht Vaartsche Rijn, Heerlen Woonboulevard en Uithuizermeeden
- **Flevolijn**: Almere Poort en Almere Parkwijk stonden verwisseld. Amsterdam - Zwolle loopt nu via Almere, Lelystad en de Hanzelijn
- **Volgorde langs het spoor** hersteld: uit Amersfoort eerst Barneveld aansluiting en dan Barneveld-Voorthuizen, en uit Sittard eerst Maastricht Noord en dan de aansluiting Beatrixhaven
- **Beatrixhaven** is alleen vanuit Maastricht te bereiken en **Delden Servo** alleen vanuit Delden. Treinen van de andere kant maken daar eerst kop
- **Zaanstraat** (Zst) en de lijnwerkplaats (Asdwpl) zijn dezelfde plek en staan nog maar één keer in de tijdlijn
- **`e.v.`** wordt ook herkend als er een komma of ander leesteken achter staat
- **Het echte goederenpad van Amersfoort naar Rotterdam**, met de minuten per station zoals een spotter ze doorgaf. Er zijn er twee: doordeweeks overdag staat de trein bij de Amsterdam ArenA (Asdar, 24 minuten) en bij Harmelen (Hmlba, 5 minuten) stil en duurt het anderhalf uur tot Woerden, in de avond en het weekend een uur en twee minuten. De app kiest zelf welk pad geldt. In Rotterdam Centraal kan het tot 8 minuten later worden
- **Het pad geldt voor elke trein die er komt**, ook uit Amsterdam richting Breukelen, Utrecht of Rotterdam: die wacht bij Asdar op het volgende pad. Museum- en reizigersmaterieel valt erbuiten
- **Asdar, de Hoge Gouwebrug (Hgwbr), de IVO-wissels bij Nieuwerkerk (Nwki) en de Westelijke splitsing in Rotterdam (Wspl)** zijn nu ook spotplek en doelstation
- Gespot terwijl hij bij de ArenA of in Harmelen stilstaat? De tijdlijn zegt dan tot hoe laat hij daar meestal staat, en de tijden erna houden daar rekening mee
- **De route op de kaart volgt het echte spoor** van ProRail, met alle bochten, in plaats van rechte lijnen van station naar station. Ook de stip van de trein rijdt daarover mee
- **Contact** in de voettekst gaat rechtstreeks naar het contactformulier van Tijmen op Stoom

### v5.28.0 — Doorkomst in het waarschijnlijkste gat

- **De tijd schuift naar het gat tussen de reizigerstreinen waar een goederentrein waarschijnlijk rijdt**, tussen Oldenzaal en Amersfoort en hooguit 8 minuten. De doelkaart zegt tussen welke treinen, met de eerder berekende tijd erbij. De hele reis, het groepsbericht, de dienstregeling en de radar gaan mee. Bij vertraging rekent hij met de actuele tijden; op de radar alleen voor de trein die je net hebt geopend
- In de meting op andere maanden dan waaruit het geleerd is zat daarna 41% van de tijden er hooguit 3 minuten naast, tegen 35% ervoor (333 voorspelde doorkomsten). Het aandeel dat ruim te laat voorspeld werd bleef ongeveer gelijk: 5%. Bij treinen vanaf de grens is de berekening te onzeker om te schuiven; die tijden blijven zoals ze waren
- Geen **✓ pad** meer op een vaste goederentijd waar die dag al een reizigerstrein dezelfde kant op rijdt
- **Meetlat**: `chatmining/gaten.mjs` leert en toetst de gaten, met de gereden treinen uit `chatmining/gereden_treinen.py`

### v5.27.1 — Bezoek tellen na een update

- Wie de site al eerder had bezocht werd bij de eerste keer na een update niet geteld, en een vernieuwde pagina ook niet. Nu wel

### v5.27.0 — Kaart als poster, havens en bezoekcijfers

- De **Rotterdamse havens** hebben op de kaart een eigen kleur vanaf Barendrecht. Daar komen twee routes samen: de Bentheimroute over Rotterdam, met een eigen boog, en de Betuweroute over Kijfhoek
- Waar groepen hetzelfde spoor gebruiken lopen hun kleuren **naast elkaar** in plaats van om en om, bij elke zoom even breed
- De kaart is **op te slaan als poster**, als PNG of als PDF: heel Nederland met een inzet van Amsterdam, de Rotterdamse havens met genummerde terminals en een legenda. Je browser maakt hem zelf, ook zonder internet
- De **1831** krijgt zijn eigen blauwe tekening, ook als RFO niet in het bericht staat
- De hoofdpagina noemt nu ook de **live treintijden**
- **Bezoekcijfers** met onze eigen Umami, zonder cookies: pagina's, tabbladen en zes tellers zoals "analyse gelukt". Berichten, stations, locnummers, tijden en locatie gaan nooit mee, en wie "niet volgen" aan heeft staan telt niet mee (`assets/js/meting.js`)

### v5.26.0 — Actuele treintijden

- **Vertraging en uitval** van de reizigerstreinen rond je doorkomst staan in de lijst, met de actuele tijden van NS. Ze verversen elke minuut, en het oordeel of de goederentrein ertussen past rekent ermee. Komt de trein pas over meer dan anderhalf uur of is er geen internet, dan zie je de geplande dienstregeling
- De tijden lopen via onze eigen server. Die stuurt niets over jou mee naar NS
- **Bronnen & spelregels** bijgewerkt: wat we van ProRail gebruiken staat er nu per onderdeel, en per bron staat erbij wie de gegevens ophaalt
- De laag met goederenlijnen is uit de bewaarde ProRail-kopie gehaald: de app gebruikte hem niet en er staan geen voorwaarden bij

### v5.25.2 — Graantrein en Nosta op het verwachtingsbord

- **Graantrein** en **Nosta** hebben nu een kans per weekdag en staan dus op het verwachtingsbord: de graantrein is op 55% van de vrijdagen gezien, de Nosta op 61% van de zaterdagen en 52% van de donderdagen
- **Volvo-trein** opnieuw gemeten: vaker gezien dan eerder geteld, op donderdag 62% en vrijdag 64%

### v5.25.1 — Osnabrück-shuttle is de Nosta

- De **Osnabrück-shuttle** wordt herkend als Nosta shuttle en rijdt dus door naar Sloehaven. Alleen "ri Osnabrück" blijft een richting

### v5.25.0 — Reizigerstreinen rond jouw doorkomst

- **Welke treinen rijden er vlak voor en na jouw goederentrein?** Bij elke analyse staat een lijst met de geplande reizigerstreinen rond je doorkomst, van alle vervoerders, ook de treinen die doorrijden. Werkt ook offline
- **Past hij ertussen?** Op een bekend pad en in de eerste tien minuten na de spot zie je of de goederentrein ruim, krap of te krap tussen de reizigerstreinen rijdt. Alleen op gewoon dubbelspoor: Venlo–Eindhoven en Oldenzaal–Deventer–Amersfoort
- De doorkomststaat van Somda staat eronder, uitklapbaar

### v5.24.1 — Militair vervoer en 64xx

- **64xx, 16xx, 17xx, 18xx en 193 3xx** worden herkend als loc met een deels onbekend nummer, en krijgen dezelfde tekening als het volledige nummer
- **MVV** wordt herkend als militair vervoer

### v5.24.0 — Wat SpotConverter niet zeker weet

- Nieuwe pagina **beperkingen.html**: waar tijd, route, herkenning, radar en verwachtingsbord naast de werkelijkheid kunnen zitten, met gemeten cijfers. Te vinden onderaan elke pagina en bij elke analyse ("Hoe zeker is dit?")

### v5.23.1 — Nieuwe foto en het juiste icoon

- Nieuwe foto van Oma Stoomlok op de startpagina, ook bij gedeelde links
- Onder de naam staat in handschrift "by tijmenopstoom.nl"
- De iconen hebben nieuwe bestandsnamen, zodat browsers het oude groene icoon niet uit hun cache blijven tonen

### v5.23.0 — Delen, toegankelijkheid en een nieuwe 404-pagina

- **Delen met SpotConverter** (Android, als app geïnstalleerd): de app staat in het deelmenu. Eén spot opent de analyse, meer berichten openen de radar. De app bewaart en verstuurt de tekst niet
- **Snelkoppelingen** op het app-icoon naar radar, verwachtingsbord en kaart, en een icoon dat op Android goed in een cirkel past
- **Bericht in een link** kan nu met `#q=`: anders dan bij `?q=` gaat het bericht dan niet naar de server
- **Toegankelijker**: tabbladen met de pijltjestoetsen, schermlezers horen alleen het antwoord in plaats van de hele analyse, en de volgorde voor het toetsenbord is op mobiel gelijk aan wat je ziet
- **WhatsApp-koppen** zonder jaartal of met de tijd voorop (`[11:55, 29-8-2026]`) worden nu ook herkend
- **404-pagina** in de eigen stijl, ook donker, met links naar de app
- Duidelijkere teksten bij de knoppen, lege vakken en meldingen

### v5.22.1 — Betere Vectrons en de Kameel

- **Vectrons** opnieuw getekend met de echte verhoudingen: neus, dakuitrusting, deuren, draaistellen en opschriften. De RFO is de Shark, met haai
- De **Kameel** (NS 20, DE20) wordt herkend en heeft een eigen tekening

### v5.22.0 — Tijmen op Stoom, en locs in de goede kleuren

- SpotConverter staat op **spotconverter.tijmenopstoom.nl**, in de kleuren en met het logo van Tijmen op Stoom. Het oude adres verwijst door
- **Elk tabblad heeft een eigen adres**: `/radar`, `/stations`, `/patronen` en `/kaart`. Je kunt ze delen en bewaren, en de terugknop werkt
- **Vectrons** in de kleuren van ELL, RFO, Railpool en DB Cargo, en een witte en een rode. Zonder vervoerder is hij wit, of rood bij de nummers 193 3xx. De gele van NS verschijnt alleen nog als het bericht NS noemt
- **Nieuw**: RFO 1800, V100 van RRF en VolkerRail, ICE, Mat '46, De Karel, Plan V RRReis, motorpost en stopmachine
- **Wagons** opnieuw getekend als echte types, op dezelfde schaal als de locs: containers, trailers, auto's, ketels, gas, schuifwanden, staal, kolen, graan en kalk
- **Twee locs** zie je nu allebei, en een onbekende serie krijgt een neutrale grijze loc in plaats van een gele NS 1607
- De link naar Arthur's treinenpagina gaat bij de 1600, 1700, 1800, 186 en 189 naar de serie zelf

### v5.21.0 — Van de radar naar de volledige analyse

- **Volledige analyse** bij elke trein in de radar: één tik opent de doelkaart, de tijdlijn, de route op de kaart en het groepsbericht, met dezelfde tijden als in de radar. Een knop brengt je terug naar dezelfde trein
- De analyse gebruikt **alle meldingen van de trein**: staat de richting of lading alleen in een eerdere melding, dan telt die mee. Wat de app alleen vermoedt, komt niet als melding in het groepsbericht
- Staat de trein **stil**, dan zie je hoe lang het na vertrek nog rijden is in plaats van een kloktijd
- **Kaart**: bij Rotterdam, Amsterdam, een groep, een eindpunt of de zoomknoppen beweegt de kaart er vloeiend heen. Rotterdam en Amsterdam gaan naar de havens. Wie op het apparaat weinig beweging kiest, springt er meteen heen

### v5.20.0 — Berichten beter begrepen

- **Waar een trein vandaan komt** hoort niet meer bij de route: "Hgl ri Amf uit Bh" rijdt van Hengelo naar Amersfoort, en niet eerst terug naar Bad Bentheim. De app toont het als "Komt uit"
- **Terloops genoemde stations** ("ri Amf, ingehaald in Dv", "volgt na trein uit Almelo") zijn geen tussenpunt meer, en "ri Kfh via Dv en Amf" gaat in de goede volgorde
- **Tijden** als `13.07u` en `1307` vooraan, en richtingen als `->`, `→`, `r.i.`, `ri:` en `rtg` worden herkend
- **Ladingen** op woordstam (ketelwagens, containertrein, kolen, staalrollen), meer **locseries** (145, 152, 203, 232, 266 en andere, mits met nummer; ook E186 942 en BR193 150) en **vervoerders** (Strukton, Hectorrail, KombiRail, voluit geschreven RailForce One en Rotterdam Rail Feeding)
- Alle afkortingen, vervoerders, locseries en ladingen staan in één bestand: `aliassen.json`
- **Verwachtingsbord** met de kans per weekdag, gemeten over juli t/m december 2026: de Katy shuttle is op 91% van de vrijdagen gezien, de PCC op 74% van de zaterdagen. Treinen zonder vaste dag staan er niet meer op
- Tilburg-shuttles (Rzepin) rijden door naar Tilburg Industrieterrein; walsdraad en Shimmns-wagens tellen als staal; Euro9000 (2019) wordt als loc herkend
- **Meetlat**: `chatmining/patronen.mjs` telt per weekdag hoe vaak de vaste treinen rijden en welke woorden de app nog niet kent

### v5.19.0 — Sneller beginnen, grotere kaart

- **Meteen te gebruiken**: er is geen laadscherm meer. Je kunt direct plakken of typen; het antwoord verschijnt zodra de gegevens binnen zijn. Op een trage 3G-verbinding duurt dat ongeveer 5 seconden in plaats van ruim 10
- De **kaartachtergrond** komt na het antwoord; tot die tijd tekent de kaart de lijnen tussen stations. De openingsfoto is veel lichter
- Lukt het laden niet, dan zie je waarom en kun je het **opnieuw proberen**
- **Tabblad Kaart** is breder en hoger: op een computer vult de kaart het scherm, met de knoppen en uitleg ernaast; op een telefoon loopt hij van rand tot rand
- Radar en Spot zitten elkaar niet meer in de weg als je in allebei typt, en een bericht dat niet te verwerken is geeft een melding

### v5.18.0 — Radar weet of een trein stilstaat

- **"Staat in Dvge"**: de radar toont hoe lang het na vertrek nog rijden is naar je doelstation, in plaats van af te tellen alsof de trein al rijdt
- **"193 515 vertrokken"** mag zonder station: de klok start op de plek waar hij stond
- **"Verwacht"** is geen waarneming en verschuift de tijden van een gespotte trein niet; de verwachte tijd staat er wel bij

### v5.17.1 — Radar volgt een trein door

- **Vervolgmelding zonder richting** ("14:10 Rsn RFO 193 150") houdt de richting en de lading van de eerdere melding. Eerst raakte de radar de trein dan kwijt
- **Zonder locnummer** koppelt de radar alleen als de melding op de verwachte rit past, en zegt erbij dat het mogelijk dezelfde trein is. Een trein de andere kant op of een tijd die niet kan, blijft apart
- **Locnummers**: viercijferige nummers (1616) en de tweede loc van een trein tellen mee
- **Backtest** meet hoe vaak de radar de goede meldingen koppelt (onderdeel h)
### v5.17.0 — Kaart van de spotgroepen

- Nieuw tabblad **Kaart** met de routes van de zes spotgroepen en de eindpunten van de treinen, tot en met de losse terminals in de havens van Rotterdam en Amsterdam
- **Interactief**: schuif en zoom (ook met twee vingers of het toetsenbord), licht één groep uit, en tik op een route, station of eindpunt voor uitleg. Een station op de kaart kun je meteen als doelstation kiezen
- Trajecten die groepen delen hebben wisselende kleuren. Alle lijnen volgen het echte spoor, en de kaart werkt ook offline

### v5.16.0 — Het antwoord eerst

- **Radar en Patronen beginnen met één zin**: "2 treinen komen nog langs Baarn, de eerste om 21:18" en "Vandaag rijden doorgaans 6 vaste treinen. Nu mogelijk onderweg: …"
- **Minder tegelijk op je scherm**: de dienstregeling, treinen die al voorbij zijn, de lijst met patronen en de extra uitleg op de startpagina staan dichtgeklapt
- De waarschuwing over oponthoud aan de grens staat nog maar **één keer** in beeld
- Het verwachtingsbord staat op tijd, laat zien wat nu rijdt en noemt alleen **werkzaamheden op de route van een verwachte trein**, met de naam erbij
- Onder elk resultaat staat hoe oud de gegevens over **werkzaamheden** zijn

### v5.15.3 — Plaatsnamen bij hun eigen stip

- **Routekaart**: elke naam staat strak tegen zijn eigen stip en ruim van die van een ander. Eerst kon "Hengelo" bij de stip van Wierden staan. Waar het te vol wordt, valt het kleinste station weg
- **Namen voluit** op de kaart: Duivendrecht, Lage Zwaluwe en Moerdijk in plaats van "Duivendrt", "Lage Zwalu" en "MDK"

### v5.15.2 — Via Diemen

- **"Ri Asd" en door naar het zuiden** (Katy, Volvo, PCC, Rzepin, Lovosice, …) rijdt vanuit het Gooi via Diemen Zuid. De route ging eerst Amsterdam Centraal in en daarna terug

### v5.15.1 — Radar loopt door

- **Aftelling in de radar** loopt vanzelf door, elke halve minuut en zodra je de app weer opent. Een trein die je doelstation voorbij is zakt vanzelf naar beneden
- Tijden zonder datum blijven horen bij de dag waarop je ze plakte, ook als het scherm lang open staat

### v5.15.0 — Beter leesbaar langs het spoor

- **Donkere weergave**: volgt je toestel, of kies zelf met de knop rechtsboven. De keuze blijft op je toestel
- **Meer contrast, grotere letters en knoppen**: tekst heeft overal minstens 4,5:1 contrast, knoppen zijn minstens 44 pixels hoog. Op mobiel scrolt de kop mee, zodat er meer ruimte is voor het antwoord
- **Kleur alleen waar die iets betekent**: amber is "let op", een groen label is een echt goederenpad. "Gespot" en de aftelling zijn neutraal
- **Kaart zonder kleurraadsel**: ring = gespot, gevuld = doelstation, vierkant = eindpunt, driehoek = nu. Plaatsnamen overlappen niet meer en vallen niet meer buiten beeld
- Lijniconen in plaats van emoji, een zichtbare focusrand op elke knop en een link "Naar de inhoud" voor toetsenbordgebruikers
### v5.14.0 — Radar: eerst wat bij jou langskomt

- **Doelstation in de radar**: treinen die nog langs je doelstation komen staan bovenaan, de eerste voorop, met de verwachte tijd daar. Daaronder de andere treinen onderweg, en onderaan wat al voorbij is of geen route heeft
- **Net te laat?** Een trein die er volgens de berekening al had moeten zijn blijft een kwartier staan (langer bij oponthoud aan de grens), want treinen komen vaker later dan eerder
- **"ri NL"** en "ri Duitsland" geven ook in de radar een route

### v5.13.1 — Radar en spotveld kennen de datum

- **Radar rond middernacht**: treinen staan op echte volgorde, dus 23:50 vóór 00:10, en meldingen aan weerszijden van middernacht worden weer één trein
- **Oudere chat in de radar**: de datum uit de WhatsApp-kop telt mee. Dezelfde loc op twee dagen is niet meer één trein, en een trein van gisteren rijdt niet meer "nu"
- **WhatsApp-kop in het spotveld** ("[03-03-2026, 13:20:05] Naam: …") wordt overgeslagen. Eerder telde de verzendtijd als spottijd en kon een naam als station gelezen worden

### v5.13.0 — Zien wat er herkend is

- Boven het resultaat staat **wat er in je bericht herkend is**: tijd, station, richting, via, vervoerder, loc en lading. Wat ontbreekt is gestippeld; een station dat niet op de route of niet in het netwerk ligt valt op
- **Gerichtere meldingen** als er geen route is: het woord na „ri” dat niet herkend is, het station buiten het netwerk, of de stations zoals ze gelezen zijn
- Ontbreekt de richting, dan staan er **knoppen per kant** („ri Hengelo”) die je bericht aanvullen
- De tijdlijn toont **aankomst en vertrek** waar de trein wacht of kopmaakt; de dienstregeling telt het kopmaken nu ook mee als hij er eerst wacht

### v5.12.2 — Dijkerhoek en Barneveld

- **Dijkerhoek** is een spotplek op de Bentheimroute, tussen Holten en Bathmen
- **"ri Barneveld"** voluit geschreven wordt herkend als Barneveld Centrum

### v5.12.1 — Een land als richting

- **"Bh ri NL"** en "Hgl ri Duitsland" (of Osnabrück) geven op de Bentheimroute nu een route. NL werd altijd als Bad Bentheim gelezen, dus "Bh ri NL" had maar één station en "Hgl ri NL" reed de verkeerde kant op
- **Duidelijker uitleg** als alleen de richting herkend is: de app vraagt dan waar de trein gezien is
- **eenstation.mjs** laat zien hoe berichten zonder herkende spotplek eruitzien

### v5.12.0 — Heatmap weg

- De **Heatmap-tab is verwijderd**: hij toonde per uur het totaal aantal meldingen in de groepschat over ruim een jaar, geen treinen, en gaf zo geen bruikbaar antwoord. Wat er vandaag doorgaans rijdt staat nog op de Patronen-tab

### v5.11.1 — Offline vanaf het eerste bezoek

- **Offline na één bezoek**: de databestanden, de kaart en de tekeningen gaan bij de installatie al in de opslag. Eerder werkte de app pas na het tweede bezoek zonder bereik
- **Slecht bereik**: komt een databestand of de pagina niet binnen 3 seconden, dan gebruikt de app de opgeslagen kopie. Dat geldt ook bij een storing op de server
- **Melding** bovenaan als de app met opgeslagen gegevens rekent, met de datum ervan
- **Informatiepagina's** (bronnen en disclaimer) openen offline als zichzelf in plaats van als de startpagina

### v5.11.0 — Zoekveld voor het doelstation

- **Zoeken in plaats van bladeren**: typ een naam of afkorting ("amf", "den bosch", "amersf goed") en kies uit de beste treffers. Alleen stations waar de app een route over kan rekenen doen mee, inclusief spotplekken
- **Voordat je typt** staan de stations op de route van je spot er al, met de verwachte tijd, en daaronder de vijf stations die je eerder koos
- **Afkortingen uit de groep** werken ook hier: "rh" is Rheine, "rotterdam" is Rotterdam Centraal, "denbosch" mag aan elkaar
- **Geen vast doelstation meer**: dat was Baarn. Koos je nooit zelf een station, dan kies je Baarn nu één keer; een eerder gekozen station blijft staan. Een station dat je in de doelkaart aantikt kun je daar meteen onthouden
- De **Stations-tab** zoekt op dezelfde manier: de exacte afkorting staat bovenaan ("brn" geeft Baarn vóór Baarn aansluiting) en er staan hooguit zestig resultaten

### v5.10.1 — Foute afkortingen

- **Vervoerders en vaktaal zijn geen station meer**: DB, NS, BR (Baureihe), DT, GV, ES, VS, ST, BF en PS tellen alleen als plaats waar ze ook als plaats staan (als spotplek, na "ri" of "via", of met een streepje aan een ander station vast). "Hgl ri Amf DB 193 150" reed eerst door naar Driebergen-Zeist
- **Gewone woorden met een hoofdletter** (Op, En, Na, Was, Had, …) zijn alleen een station als ze naast "ri" staan
- **DB 193 150** en **DB Cargo** worden herkend als vervoerder DBC

### v5.10.0 — Doelkaart: het antwoord bovenaan

- **Doelkaart** direct onder de invoer: de verwachte tijd op je doelstation, een aftelling die doorloopt, en wat er onderweg nog tussen zit (wachten, kopmaken, werkzaamheden, marge aan de grens)
- **Kopieer en Deel** zitten in de kaart in plaats van helemaal onderaan; het groepsbericht zelf klap je uit. De tekst van het bericht is niet veranderd
- **Doelstation niet op de route**: de kaart zegt dat nu en biedt stations op de route aan. Zo'n keuze geldt alleen voor die spot; je bewaarde doelstation blijft staan
- Na Plak, Voorbeeld of een gedeelde link schuift de app naar het antwoord; lukt kopiëren niet, dan verschijnt de tekst om zelf te kopiëren
- De doorkomststaat van somda gaat altijd over hetzelfde station als de kaart en het bericht

### v5.9.4 — Amersfoort aansluiting op de kaart

- **Amersfoort aansluiting** (Ama) stond op de plek van de aansluiting Vlasakkers, aan de andere kant van Amersfoort. De routekaart liep daardoor een stuk terug; de tijden veranderen niet

### v5.9.3 — Doelstation-info bij een storing

- **Melding in plaats van een leeg blok**: in december gaf NS een tijd lang lege lijsten voor OV-fiets en voorzieningen, en het blok verdween zonder uitleg. Nu staat er dat de gegevens niet op te halen zijn; dat geldt ook bij een fout of een antwoord dat langer dan 6 seconden duurt
- **OV-fiets en voorzieningen los van elkaar**: valt één van de twee weg, dan blijft de andere staan
- **Actuele stand blijft actueel**: na twee minuten haalt een nieuwe analyse de aantallen opnieuw op; eerder bleef het eerste antwoord staan tot je de app herlaadde

### v5.9.2 — PCC via Arnhem

- **PCC ri Dvge** rijdt in de voorspelling via Zutphen en Arnhem verder, met kopmaken op Dvge; PCC ri Dv of ri Amf gaat via Amersfoort. Een trein uit Zutphen naar Dvge rijdt door naar Bad Bentheim
- **Andere treinen ri Dvge of ri Dv** gaan via Amersfoort; shuttles naar Tilburg liepen bij die doelen onterecht via Arnhem
- **Hgl ri Zp** gaat via Dvge in plaats van over de diesellijn via Goor
- **Velperbroek** (Va) doet mee en Presikhaaf ligt nu op de lijn naar Zutphen, niet op die naar Zevenaar
- **Meetlat**: `chatmining/backtest.mjs` telt per lading en per gemeld doel of de trein via Zutphen/Arnhem of via Amersfoort reed

### v5.9.1 — Eempolder en Pon

- **Eempolder** ligt nu bij de overweg Weideweg (A.P. Hilhorstweg), met de plek uit de ProRail Basiskaart; "Weideweg" en "Hilhorstweg" worden ook herkend
- **Pon-treinen** rijden in de voorspelling tot Amfge. Amfge – Amfpon is een aparte rit, die telt als hij zelf gespot wordt
- **Richtingkennis** opnieuw geleerd, nu Amfge een eigen punt is

### v5.9.0 — Tijdmarge aan de grens

- **Tijdmarge bij Bad Bentheim**: treinen uit Duitsland staan daar soms niet en soms ruim een half uur stil. Bij een spot in Bad Bentheim, Salzbergen of Rheine richting Nederland staat die spreiding nu bij de verwachte doorkomst en in de radar; de berekende tijden zelf zijn niet veranderd
- **Groepsbericht** bij een spot in Bad Bentheim: "Verwacht HGL vanaf 10:22, later bij oponthoud BH" in plaats van "±10:22"
- **Meetlat**: `chatmining/backtest.mjs` meet het oponthoud aan de grens. Een andere vaste wachttijd en een vast halfuurpad voorspelden het niet beter dan de huidige regel (73 ritten, afgesteld en gemeten op verschillende dagen)
- **Nieuwe spotplekken**: De Lutte, Gildehaus, Deurningen, Zenderen, Schüttorf, Bathmen, Teuge, Assel, Koppelpoort en Eempolder worden herkend en staan in de tijdlijn; ook Twello, Harselaar en Olst worden als naam gelezen. In het archief noemden honderden spots zo'n plaats zonder dat er een route uit kwam
- **Spot met één station**: ontbreekt de richting, dan schat de app die op de Bentheimroute en Gooilijn uit station, tijd, dag, vervoerder en lading, met erbij hoe vaak zo'n schatting klopt. Is de schatting te onzeker, dan vraagt de app om de richting. Werkt zodra `richtingkennis.json` gevuld is
- **Afstanden langs het spoor**: buiten de Bentheimroute en Gooilijn zijn 380 afstanden gemeten op de ProRail Basiskaart (`afstanden_check/meet_spoorafstanden.py`); de oude schatting (hemelsbreed × 1,2) was zo'n 12% te lang. De rekensnelheid ging daar mee van 75 naar 66 km/u, dus de tijden veranderen weinig
- **Pon**: "pon" is weer lading in plaats van een station. Nieuw is de lijn Amfge – Amfpon (kopmaken, 30 km/u), en Pon-autotreinen naar het westen lopen daarheen door. Ook zand, bulk, RXP, MTR en RTB worden niet meer als station gelezen (RTB nog wel als spotplek of doel)
- **56 dienstregelpunten van ProRail** toegevoegd aan `stations.csv`
- **Trajecten voor alle zes spotgroepen** (van 72 naar 115): de hele Betuweroute t/m Emmerich, IJssellijn Zwolle – Essen, Brabantroute t/m Kaldenkirchen, Limburgroute t/m Visé en Aachen, Zeeuwselijn t/m Sloehaven, en de aftakkingen naar havens en terminals (Maasvlakte, Botlek, Waalhaven, Westhaven, Moerdijk, Sloe, Terneuzen, Eemshaven, Onnen, Wijster, Coevorden, Born, Chemelot). Volgorde en afstanden zijn gemeten op de ProRail Basiskaart
- **Routes gecorrigeerd**: Breda – Roosendaal rijdt rechtstreeks, Moerdijk takt af bij Lage Zwaluwe, Sloehaven bij Lewedorp, en Amfge ligt tussen Amf en Amfga
- **IJssellijn vanaf Bad Bentheim**: naar Zwolle rijdt de trein door in Deventer, naar Arnhem en verder maakt hij kop op Dvge (35 minuten voor omlopen en remproef)
- **Plaatsnamen voluit** ("Roosendaal ri Venlo") worden herkend vooraan in het bericht en na "ri"
- **Chatarchief** `chatmining/archief.py`: exports en de eigen WhatsApp-database geanonimiseerd samenvoegen

### v5.8.0 — Goederenpaden als profiel & Venlo–Eindhoven

Naar aanleiding van een melding van een gebruiker over de lijn Venlo–Eindhoven, en geijkt op een nieuwe groepsexport (19.938 berichten, sep 2025 – dec 2026).

- **Padprofielen** (`paden.json`, `assets/js/paden.js`): een goederenpad is nu een rij punten met rijtijden en startminuten per uur. Binnen een profiel rekent de app met die rijtijden; een trein die 2 min achter zijn slot rijdt, blijft 2 min achter. Eerste profiel: **Venlo → Eindhoven** (vertrek .08/.12/.23/.38/.42/.53, 38 min), geldig in dienstregeling 2027. 13:08 Vl → Ehv geeft nu 13:46 in plaats van 13:59
- **Venlo – Eindhoven compleet**: Gekkengraaf (Gkgf, aansluiting railterminal Greenport), Helmond Brouwhuis (Hmbh), **Helmond 't Hout (Hmh)** en Tongelre aansluiting (Tgra) in het netwerk; afstanden langs het spoor (52 km); tegenrichting Ehv → Vl op 82 km/u
- **Badge met pad**: "✓ pad .08 +2" (slot en afwijking); afgeleide of mogelijk verouderde paden krijgen een lichtere badge. Ook in de radar ("loopt +2 op pad .08"), de dienstregeling en de PDF
- **Routekeuze**: de nog niet gebruikte boog bij Meteren is verboden — Venlo → Kijfhoek gaat via Eindhoven, Tilburg, Breda, Dordrecht en de zuidkant van Kijfhoek (nieuw: Zwijndrecht – Kijfhoek aansluiting zuid). Voorrang voor de bekende corridors staat nu als data in `overgangen.json`; andere reizen nemen het kortste pad, zonder lussen
- **Doortrekken alleen waar het hoort**: extrapolatieregels gelden op de Bentheimroute en de Gooilijn (`alleenOp`), korte termen matchen alleen aan een woordbegin, via-punten achter de trein of met een grote omweg vervallen. Nieuwe regels: PCC → Pernis, Volvo → Roosendaal, Brwinów → Botlek
- **Bentheimroute 70 km/u** in plaats van 60 (dat getal was inclusief wachten); het wachten op Amersfoort (west) en Stroe (oost) geldt alleen als de trein daarna de corridor volgt
- **Gerichte foutmelding** per oorzaak (geen tijd, één station, buiten het netwerk, geen verbinding) in plaats van één algemene melding; een doorgetrokken route staat er als "doorgetrokken naar … (aanname)"
- **Groepsbericht** schrijft stations zoals de groep: "Bh ri Asd"; wachtstations alleen tot het doelstation; "(volgens goederenpad)" alleen als de doeltijd echt uit een pad komt
- **Deploy na databot-commits**: de site wordt weer bijgewerkt als de werkzaamheden of de spoorkaart ververst zijn, en alleen als de tests slagen
- **Locatie op de homeserver**: "Check vanaf mijn locatie" werkt weer (Permissions-Policy `geolocation=(self)`)
- **Meetlat** `chatmining/backtest.mjs`, datavalidatie voor paden/corridors/extrapolatie (strikt in CI), release-test op gelijke versienummers en volledige precache; 152 tests
- De aankondigingsbanner uit 5.7.6 is weg

### v5.7.6 — Aankondiging nieuwe versie

- Tijdelijke banner onder de kop: er komt een verbeterde versie, verwacht vóór de kerst

### v5.7.5 — Paduitlijning alleen op de regelstations

- Wachttijden voor een goederenpad vallen alleen nog op Amersfoort (westwaarts) en Stroe (oostwaarts), plus het grensoponthoud in Bad Bentheim

### v5.7.4 — Padwachttijd op grens-, regel- of spotstation

- De wachttijd valt op het eerste echte wachtpunt, niet midden op de corridor; het spotstation houdt zijn gespotte tijd

### v5.7.3 — Herpadering op Amersfoort en Stroe

- Een doorgaande trein pakt bij Amersfoort (west) of Stroe (oost) een nieuw pad, met extra wachttijd als hij buiten de marge valt

### v5.7.2 — Paduitlijning onafhankelijk van het doelstation

- Het gekozen doelstation verandert de tijden niet meer; binnen 7 min achter een padminuut geldt als hetzelfde pad

### v5.7.1 — Somda-staat vergroten

- Een tik op de doorkomststaat opent hem schermvullend; tik of Esc sluit weer

### v5.7.0 — Landingspagina, volledige footer & informatiepagina's

- De startpagina is nu ook een **landingspagina**: onder het invoerblok een foto van Oma Stoomlok (met naamsvermelding en link) en de sectie "Wat kan SpotConverter?" met negen functiekaartjes — die verdwijnt zodra je een spot plakt en komt terug bij een leeg invoerveld
- **Volledige footer** in flessengroen met vier kolommen (merk, onderdelen, informatie, contact), versie/licentie en bronvermelding; de onderdeel-links activeren direct het juiste tabblad
- Nieuwe pagina **disclaimer.html**: wat de berekeningen wel en niet zijn, veiligheid langs het spoor, en een privacyverklaring (geen tracking, alles client-side, welke externe diensten je browser benadert)
- Nieuwe pagina **bronnen.html**: alle openbare bronnen met de regels waaronder ze gebruikt worden en links ernaartoe


### v5.6.1 — Stroe definitief & passende staat

- **Stroe voor de derde en laatste keer**: 52.186, 5.692 — bevestigd via Nominatim én interpolatie op de NS-spoorgeometrie (de fix in v5.6.0 zat te zuidelijk); de buren-afstandscheck over de hele corridor is nu schoon
- Het **doelstation krijgt altijd een naamlabel** op de kaart; het overlapfilter geldt alleen nog voor de optionele IC-labels
- De **doorkomststaat past zonder horizontaal scrollen** in de brede kolom: minder witruimte, en toelichtingen tussen haakjes ("Oosterdoksluis (brug tussen …)") worden in staat en PDF ingekort tot de kale stationsnaam


### v5.6.0 — Leesbare kaart & twee kolommen

- **Kaart met context**: omtrek van Nederland als ondergrond (`nl_omtrek.json`, CBS/cartomap-gegeneraliseerd), plaatsnamen bij spot-, doel-, eindpunt en de grotere stations op de route, en beter zichtbare netlijnen
- **Coördinatenfix Stroe (2)**: de eerdere correctie gebruikte de verkeerde breedtegraad (52.34 i.p.v. 52.055), wat een knik in de routekaart gaf — nu definitief goed, met een buren-afstandscheck als opsporingsmethode
- **Analyse in twee kolommen** op brede schermen: links het grote werk (tijdlijn, kaart, doorkomststaat), rechts het compacte (treininfo, werkzaamheden, doelstation-info, somda, groepsbericht); op mobiel één kolom met de tijdlijn direct na de treininfo


### v5.5.0 — Routekaart & doelstation-info

- 🗺️ **Routekaart** bij elke analyse: het spoornet als inline SVG in de huisstijl (geen kaart-libraries of tiles), route in flessengroen, markers voor spot/doel/eindpunt en een pulserende stip voor de geschatte actuele positie van een live trein. Achtergrondgeometrie uit de NS Spoorkaart-API via de nieuwe maandelijkse workflow (`spoorkaart.yml` + `spoorkaart/haal_spoorkaart.py`); zonder `spoorkaart.json` schakelt de kaart terug naar lijnen tussen de trajectstations
- 🚉 **Doelstation-info**: kies een doelstation en zie live het aantal OV-fietsen, koffie/eten, winkels, toilet, kluizen, wachtruimte en lift — rechtstreeks client-side uit de publieke NS places-dienst (open CORS, geen sleutel), met stille terugval als de dienst niet antwoordt
- Testsuite naar 77 tests (projectie, treinpositie-interpolatie, kaartopbouw, voorzieningen-samenvatting op vastgelegde API-antwoorden)


### v5.4.0 — Werkzaamheden uit NS-opendata

- Nieuw `werkzaamheden.json`: geplande werkzaamheden uit de NS Reisinformatie API, vier keer per dag automatisch ververst door een GitHub Action (`werkzaamheden.yml`); de sleutel staat als repo-secret `NS_API_KEY`, de app blijft client-side zonder secrets
- Loopt een berekende route door een werkgebied binnen het reisvenster, dan toont de **spot-analyse** een waarschuwingsblok ("grote kans op omleiding — tijden gelden alleen zonder omleiding"), krijgt elke geraakte **radar**-trein een 🚧-regel en opent het **verwachtingsbord** met de werkzaamheden van vandaag
- Voorbeeld: bij de werkzaamheden rond Weesp waarschuwt een Bh → Asd-analyse dat de goederentrein waarschijnlijk niet langs Baarn komt
- `haal_werkzaamheden.py` schrijft alleen bij inhoudelijke wijzigingen (geen lege commits/deploys), heeft een `--zelftest` en filtert op bekende stations en de komende 21 dagen
- Testsuite naar 70 tests

### v5.3.0 — Groepsradar & datagedreven voorspellingen

Gebouwd op een analyse van 14 maanden groepschat (25.000+ berichten, jul 2025 – aug 2026). Kernconclusie: shuttles rijden niet op vaste kloktijden, maar wél op vaste padminuten in het uur — en goederentreinen halen op de Twentelijnen ~50–60 km/u inclusief wachten (rijdend ongeveer 70), geen 80.

**Nieuw: Groepsradar (tabblad Radar)**
- Plak een stuk groepschat; de radar splitst meertrein-berichten (kopregel "Dvge 11:22" + drie treinregels), herkent dat opeenvolgende meldingen bij dezelfde trein horen (locnummer, of vervoerder + lading binnen 90 min — ook als het nummer pas later gemeld wordt) en toont per trein de komende doorkomsten met aftelklok en de afwijking t.o.v. het model
- Volledig client-side; er wordt niets verstuurd of opgeslagen

**Nieuw: "Haal ik hem nog?" + aftelklok**
- Bij een trein die nu onderweg is telt de tijdlijn per station af; één tik op 📍 vergelijkt de reistijd vanaf je eigen locatie (fiets/auto) met de tijd tot doorkomst

**Nieuw: verwachtingsbord**
- Het Patronen-tabblad opent met "Vandaag verwacht": de vaste systemen die vandaag doorgaans rijden, met tijdvenster — kansen, geen dienstregeling

**Voorspellingen datagedreven**
- `goederenpaden.csv` uitgebreid van alleen de Gooilijn naar de hele Bentheimroute (per richting, gemeten padminuten) — de ✓ pad-badge geldt nu vrijwel corridor-breed
- Nieuw `snelheden.json`: rekensnelheid per traject (Bentheimroute 60 km/u) plus 15 min grensoponthoud Bad Bentheim; de dienstregeling toont de werkelijke gemiddelde snelheid
- `treinpatronen.json` herijkt op gemeten dagen en tijdvensters (Lovosice = zondagstrein, Volvo di–vr avond westwaarts, Pon wo/ma-ochtend) en uitgebreid met Lovosice, Praag, graan en UC Onnen
- `heatmap_treinpassages.json` opnieuw opgebouwd uit 23.800 echte spots (20 stations, per dag en uur)
- Nieuwe extrapolatieregels: Praag-shuttle → Waalhaven, UC Onnen → Haren/Onnen
- Coördinatenfix: Stroe lag door een Nominatim-misser in Engeland, waardoor de oost/west-bepaling bij Stroe-spots verkeerd uitpakte

**Parser**
- Locseries 383, 386, 185/187/182/192/194, 159, 248 en de RFO 1600/1800-serie; NVR-prefixen (`6193 190` → `193 190`); `193 xxx` en `193er`; dubbele tractie
- Vervoerders: Metrans, ERS, ELL, Captrain, DPB/duisport, Freightliner, BLS, TXL, Ecco-Rail, RailAdventure; "RTB Cargo" is niet langer station Rotterdam Blaak
- Tijdnotaties `19.33` / `11;45` / `11h23`; richtingswoord `ric`; voluit geschreven richtingen ("ri Hengelo"); `ri NL` vanuit Duitsland; spottersaliassen Amfge, Amfpon, Kfhz, Odzg, Almbp
- Ladingen: graan, gas, kalk, unit cargo (met naam: UC Onnen, UC Buna Werke), militair, zand, hout
- Vrije-veldlocaties tussen twee stations ("Nieuwedijk (Hon - Dvc)", "Bn/Hgl"): de tijdlijn start bij het eerstvolgende station in de rijrichting

**Chatmining als pijplijn**
- Nieuw `chatmining/analyse_chat.py`: van chatexport naar kandidaat-data-updates, herhaalbaar bij elke nieuwe dump; export en output blijven buiten git
- Testsuite uitgebreid naar 65 tests (nieuwe parserformaten + radar op echte groepsberichten)

### v5.2.0 — Dienstregeling als PDF

- Nieuw segment **Dienstregeling** bij elke analyse: een doorkomststaat in klassieke stijl — Courier-lettertype, kader, het SpotConverter-logo erboven en per station de afkorting, de voluit geschreven naam en **V** (vertrek) / **D** (doorkomst) / **A** (aankomst) met tijd. Wachttijd- en kopmaakstations krijgen een aankomst- én vertrekregel
- De kop toont datum, het traject in één regel, het **materieel als tekst** en de **verwachte rijsnelheid**
- **Download als PDF**: de staat wordt volledig in de browser als PDF opgebouwd (`pdfstaat.js`, ~180 regels, geen externe bibliotheken — Courier is een standaard PDF-font en het logo wordt met dezelfde beziercurven getekend als het merk-SVG); lange routes lopen door op vervolgpagina's

### v5.1.2 — Goederenverkeer mijdt diesel-/regionaallijnen

- Nieuw in `overgangen.json`: een `mijden`-lijst met diesel- en regionaallijnen (Zwolle–Almelo via Raalte, Maaslijn, Achterhoek, noordelijke nevenlijnen, …). Doorgaand goederenverkeer krijgt daar een kilometerstraffactor en kiest de echte goederenroute — Hengelo → Zwolle loopt nu via Deventer goederenemplacement in plaats van via Raalte
- Spots óp zo'n lijn blijven gewoon werken, en **museumritten** (herkend materieel zoals Mat '54 of Plan V) mogen wél de kortste route nemen

### v5.1.1 — Rustiger invoerblok

- Het analyse-segment is één kolom geworden: berichtveld over de volle breedte, daaronder één actierij met de knoppen links en het doelstation als afgeronde keuze rechts — de twee verspringende witte vlakken zijn weg

### v5.1.0 — Huisstijl "Perron" & somda-doorkomststaat

**Nieuwe huisstijl**
- Volledig nieuw ontwerp: flessengroen met warm crème, duidelijk gescheiden afgeronde segmenten, pill-knoppen en een zwevende ronde tabbar op mobiel
- Typografie: Bricolage Grotesque (koppen) + Figtree (interface), zelf gehost als variabele fonts (~97 KB, offline in de precache); Inter en de Google Fonts-koppeling zijn vervallen
- Tijdlijn toont standaard de kernmomenten (spot, wachttijden, kopmaken, doelstation, eindpunt); tussenstations klappen uit met één tik

**Somda-integratie (v5.2-idee, eerste stap)**
- Nieuw segment "Rond jouw doorkomst in …": de doorkomststaat van somda.nl rond de verwachte passagetijd op het doelstation, via hun officiële embedbare afbeeldingsfeed (dagnummer 1 = maandag … 7 = zondag, starttijd 10 min vóór de verwachte doorkomst)
- Volledig client-side, geen login of API-sleutel nodig; bij een onbekend station verdwijnt het blok vanzelf

### v5.0.0 — Landelijke dekking & netwerkroutering

**Routering als spoorweggraaf**
- De trajecten vormen nu één netwerk: knopen = stations, kanten = opeenvolgende stations met hun afstand. Elk gedeeld station is automatisch een knooppunt; `knooppunten.json` is vervallen
- Routekeuze per segment: één benoemd traject als dat kan (corridors + goederenpaden blijven leidend), anders twee trajecten met gedeeld overstapstation op kilometers gescoord, anders kortste pad (Dijkstra) over willekeurig veel trajecten
- Nieuw `overgangen.json`: vervallen verbindingsbogen als data — de routering rijdt er niet meer doorheen (bijv. museumlijn Blauwkapel → richting Hollandsche Rading: UTM naar Hilversum gaat via Amersfoort, naar Baarn via de Soestlijn)
- Alle herkende stationscodes in een bericht tellen als via-punt, niet alleen de eerste en laatste; kopmaak-routes volgen automatisch uit de graaf

**Heel Nederland**
- 60 baanvakken toegevoegd: het complete reizigersnet van Roodeschool tot Vlissingen en van Den Helder tot Kerkrade (70 trajecten totaal, ± 380 stations), alle codes gevalideerd tegen stations.csv, coördinaten en afstanden automatisch aangevuld
- Routes als "Lw ri Gvc" of "Zl ri Gn" werken nu gewoon

**Parser schaalbaar**
- Tokenizer + opzoektabel vervangt ~1700 regexes per bericht; codes die ook een Nederlands woord zijn (EN, OP, NA, WAS, ALS, AF, G, O) matchen alleen exact geschreven — nodig nu élk station meetelt als via-punt
- "Oss" wordt herkend (de officiële code is de losse letter O)

**Fundament**
- Testsuite (`npm test`): 27 tests met echte spotberichten voor parser en routering
- CI-workflow draait tests + datavalidatie bij elke push
- Nieuwe datascripts: `valideer_data.py` (samenhang databestanden) en `haal_coords.py` (coördinaten voor nieuwe stations, zonder dependencies)

### v4.2.3 — Spoorwegmuseum-route doorgetrokken naar Amersfoort & Mat '24

- Spoorwegmuseum-route gesplitst in twee doorgetrokken takken: UTM → Amersfoort en UTM → Utrecht Centraal. Daardoor werken ook routes als UTM → Apeldoorn (via knooppunt AMF naar de Bentheimroute) en UTM → Gooilijn; de routering kan per rit maar één knooppunt aan, dus drie-trajectroutes hebben zulke doorgetrokken lijnen nodig totdat het graafmodel er is (zie roadmap fase 2)
- Parser herkent ook **Mat '24** / **Blokkendoos**, met tekening en Arthur-link

### v4.2.2 — Museummaterieel & links naar Arthur's treinenpagina

- Parser herkent treinstel-/museummaterieel: **Plan V**, **Mat '64**, **Mat '54** en **Hondekop** ("Mat '64" wordt niet langer als loc-serie 6400 gelezen); het groepsbericht neemt de materieelnaam mee als tractie
- Eigen tekening voor Plan V en Mat '54 in de materieelvisualisatie (kleine versies, lokaal conform de [gebruiksregels van Arthur's treinenpagina](https://www.arthurstreinenpagina.nl/info/regelsgebruik.html): niet-commercieel, max. 20 tekeningen, geen hotlinks)
- Nieuwe deep-link **"Tekening (Arthur's treinenpagina)"** bij herkend materieel en herkende loc-series (naar de betreffende cataloguspagina — afbeeldingen direct laden staat de site niet toe)
- Service worker: precache omzeilt nu de HTTP-cache van de browser (`cache: 'reload'`) en data wordt bij de server gevalideerd (`no-cache`) — voorkomt dat een release met verouderde bestanden wordt geprecachet

### v4.2.1 — Directe update na release

- Na een release herlaadt de app automatisch éénmalig zodra de nieuwe service worker actief is; bezoekers zitten daardoor direct op de nieuwste versie in plaats van na een tweede handmatige verversing

### v4.2.0 — Knooppunten, Spoorwegmuseum-route & afstanden-generator

**Routering**
- Knooppunten zijn nu data (`knooppunten.json`: AMF, BLOA, DVGE) in plaats van hard-gecodeerd; doorgaande routes werken over elk geconfigureerd knooppunt
- Spoorwegmuseum-route (UTM ↔ BLOA) aangesloten op de corridor Amersfoort ↔ Utrecht: vanaf Blauwkapel beide richtingen
- Bentheimroute opgeschoond: dubbele alias-stops (Salzbergen ×3, Bad Bentheim ×2) verwijderd — reistijden ± 15 min realistischer

**Parser & bericht**
- Spottersaliassen: `rh` → Rheine (RH is officieel Rheden; ligt op geen traject), `Salzbergen`/`HSAL` → SBG, `HBTH` → BH; het groepsbericht toont de spottersafkorting
- Stationscodes worden regex-veilig ge-escaped (codes als `HRIJ (HRY)` braken de matching; toekomstige codes met metatekens crashten de analyse)
- Foute dubbele code verwijderd: `HR` is nu alleen nog Heerenveen

**Data & tooling**
- Nieuw: `afstanden_check/genereer_afstanden.py` — vult `afstanden.csv` automatisch aan uit OSM-coördinaten (13 ontbrekende trajectparen berekend, o.a. UTM–BLOA en BD–SLOE); handmatige waarden blijven staan
- Handmatige coördinatenlijst uitgebreid (UTM, MDK, SLOE, SLOHST, ZST); samengevoegde coördinaten beschikbaar voor de webapp
- `loadMaterieel` gebruikt nu dezelfde BASE_URL als de overige loaders

### v4.1.0 — Groepsbericht-generator, offline support & grote UX/SEO-revisie

**Nieuw: bericht voor de groep**
- Generator die van elke geanalyseerde spot een groepsregel-conform WhatsApp-bericht maakt volgens de Gouden Formule: `[Tijd] [Station] [ri Richting] [Vervoerder] [Tractie] [Lading]`
- Herkent `llt` (losse lok) en `badl`/`ladl` (belading containertreinen); toont "tractie onbekend" als er geen loc herkend is
- Specifieke shuttlenamen (Kąty, Lovosice, …) worden in het bericht gebruikt in plaats van generiek "shuttle"
- Optionele tweede regel met verwachte doorkomst en wachttijd
- Kopieerknop en directe deelknop naar WhatsApp (native share sheet op mobiel)

**Mobiele UX**
- Plak-knop: klembord inlezen met één tik; navigatie onderin (duimbereik); doelstation echt optioneel en onthouden; voorbeeld-knop

**Betrouwbaarheid & data**
- Betrouwbaarheidsbadges: ✓ pad versus ± schatting
- Extrapolatieregels van code naar `extrapolatie.json`
- Parserfix: locnummers als `189 024` volledig herkend

**Techniek, performance & SEO**
- Tailwind CDN vervangen door eigen stylesheet (~10 KB); service worker (offline); heatmap-kleurniveaus; `?q=`-decodefix; meta/OG/JSON-LD; ARIA-tabs; dead code verwijderd

### v4.0.0 — Nieuwe huisstijl & treinposities.nl-integratie

- Nieuw kleurschema (stijl rijdendetreinen.nl); PWA installeerbaar (manifest + Apple meta-tags); `?q=`-parameter + iOS Shortcut-workflow; directe links naar treinposities.nl met vervoerdersmapping

### v3.2.0 — Geavanceerde westwaartse routevoorspelling & fallbacks

- Shuttle-herkenning op naam incl. typo's; route-extrapolatie zonder `e.v.`; veiligheids-fallback; wagon-mapping hersteld

### v3.1.0

- Trajectberekening herschreven; rijrichting uit coördinaten; wachttijden correct doorgevoerd; verbeterde kopieerfunctie

### v2.9.0

- Deploy naar GitHub Pages op `spotconverter.tijmenopstoom.nl`; Station Zoeker; verbeterde ETA-logica
