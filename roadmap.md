# 🗺️ SpotConverter — Ontwikkelroadmap

**Stip op de horizon:** SpotConverter werkt voor **elk station in Nederland**. Een spotter plakt een bericht — waar in het land ook gespot — en krijgt een betrouwbare route, doorkomsttijden en een deelbaar groepsbericht.

Deze roadmap beschrijft hoe we daar in drie fasen komen. Elke fase levert zelfstandig waarde op en bouwt technisch voort op de vorige.

Legenda: ✅ gereed · 🔧 in uitvoering · 📋 gepland · 🧊 bewust geparkeerd

---

## Huidige stand (v5.28.0)

De basis is data-gedreven: trajecten, afstanden, goederenpaden en extrapolatieregels zijn configuratie, geen code. De trajecten samen vormen een **landelijke spoorweggraaf**. Nieuw werk loopt via `beta`, een eventuele nieuwe opzet via `alpha` (zie [README](README.md#branches)).

- ✅ Parser voor de "Gouden Formule", als tokenizer + opzoektabel (schaalbaar tot alle NL-stations)
- ✅ Netwerkroutering: corridors leidend, kortste pad als vangnet, via-punten uit het bericht
- ✅ Landelijke dekking: 70 trajecten, ± 380 stations (Roodeschool ↔ Vlissingen, Den Helder ↔ Kerkrade)
- ✅ Doorkomsttijden op basis van afstanden + vaste goederenpaden (Gooilijn, Venlo → Eindhoven), met betrouwbaarheidsbadges
- ✅ Groepsbericht-generator; museummaterieel met tekeningen en Arthur-links
- ✅ PWA: offline, installeerbaar, iOS Shortcut-integratie (`?q=`), automatische update na release
- ✅ Datapipeline: coördinaten ophalen, afstanden genereren, samenhang valideren — plus testsuite en CI

**Bekende beperkingen:**
- Vaste goederenpaden dekken de Gooilijn en Venlo → Eindhoven; andere corridors tonen "± schatting". Tussen Oldenzaal en Amersfoort schuift de tijd naar het waarschijnlijkste gat tussen de reizigerstreinen
- Dat gat is geleerd uit dienstregeling 2026 en moet voor 2027 opnieuw gemeten worden

---

## Fase 1 — Vertrouwen & bediening (v4.3)

*Doel: de bestaande functionaliteit sneller, duidelijker en robuuster maken. Geen nieuwe architectuur.*

### UX
- ✅ **Groepsbericht prominenter** (v5.10.0): Kopieer en Deel staan in de doelkaart bovenaan het resultaat
- ✅ **Doelstation als zoekveld** (v5.11.0): zoeken op naam of afkorting, met de route van de spot en de laatste keuzes als suggestie
- ✅ **Herkenning zichtbaar maken** (v5.13.0): toon als chips wat de parser herkende (tijd · station · richting · loc · lading). Vergroot vertrouwen én stuurt spotters richting de Gouden Formule
- ✅ **Betere foutmelding** (v5.13.0): bij "geen geldig traject" tonen wélke stations herkend zijn en een suggestie doen ("UTM herkend — bedoelde je ri Ut of ri Amf?")
- ✅ **Tijdlijn-filter** (v5.1.0): technische punten (aansluitingen, overloopwissels) standaard inklappen achter "toon alle punten"
- ✅ **Donkere modus** (v5.15.0; spotters staan er vaak in de schemering)

### Fundament
- ✅ **Testsuite** voor parser en routering (`npm test`, echte spotberichten als fixtures) — gebouwd vóór de router-verbouwing van v5.0.0
- ✅ **CI-datavalidatie** in GitHub Actions (`valideer_data.py` + testsuite bij elke push)

---

## Fase 2 — Netwerkroutering & heel Nederland (v5.0)

*Doel: van lineaire lijsten naar een spoorweggraaf, en die graaf meteen landelijk vullen. De architectuurstap en de dekking horen bij elkaar: zodra de routering een netwerk is, is landelijke dekking een dataprobleem, geen codeprobleem.*

### Routering als graaf
- ✅ **Graafmodel**: adjacency-graaf uit de opeenvolgende paren in `trajecten.json` (knopen = stations, kanten = afstanden uit `afstanden.csv`)
- ✅ **Kortste-padroutering** (Dijkstra), met corridorvoorkeur: één benoemd traject wint, dan twee trajecten met gedeeld overstapstation (km-gescoord), dan kortste pad. `knooppunten.json` is vervallen — elk gedeeld station is automatisch een knooppunt
- ✅ **Tussenstations benutten**: alle herkende codes tellen als via-punt
- ✅ **Kopmaken**: volgt automatisch uit de graaf — een route Dvge → Zp keert vanzelf; de aparte richtingslogica is niet meer nodig

### Landelijke dekking
- ✅ **Landelijk netwerk**: 60 baanvakken van het complete reizigersnet toegevoegd, codes gevalideerd tegen stations.csv, coördinaten (Nominatim) en afstanden automatisch aangevuld. Gekozen voor gevalideerde baanvak-lijsten in `trajecten.json` in plaats van generatie uit ProRail/OSM-brondata: zelfde resultaat, veel beter controleerbaar
- ✅ **Parser schaalbaar**: tokenizer + opzoektabel; woord-codes (EN, OP, NA, G, O, …) matchen alleen exact geschreven

---

## Tussenstap — v5.1 & v5.2

- ✅ **v5.1 — Huisstijl "Perron"**: flessengroen met crème, afgeronde segmenten, pill-knoppen, zwevende tabbar; tijdlijn-filter (tussenstations inklapbaar) meegenomen
- ✅ **v5.25 — Reizigerstreinen rond de doorkomst**: lijst uit de treindienst van het NDOV Loket en een oordeel of de goederentrein ertussen past. Vervolg: zie v5.28
- ✅ **v5.26 — Actuele treintijden**: vertraging en uitval van NS in die lijst en in het oordeel, via een doorgeefluik op de eigen server
- ✅ **v5.2 (eerste stap) — Somda-doorkomststaat**: de officiële embedbare afbeeldingsfeed van somda.nl toont de dienstregeling rond de verwachte doorkomst op het doelstation. Vervolg: zie v5.25.
- ✅ **v5.28 — Doorkomst in het waarschijnlijkste gat** tussen de reizigerstreinen, Oldenzaal–Amersfoort. 📋 Vervolg: opnieuw meten voor dienstregeling 2027
- ✅ **Resterende fase-1-UX-punten**: parser-chips, betere foutmelding met suggestie, donkere modus (v5.13 en v5.15)

---

## Fase 3 — Community & verdieping (v5.x)

*Doel: van persoonlijk gereedschap naar gereedschap van de groep.*

- ✅ Vervolgspots koppelen in de radar (v5.17.1): een tweede melding over dezelfde trein bevestigt/corrigeert de voorspelling
- ✅ Android-deelmenu: tekst uit een andere app direct naar de PWA (v5.22.0)

---

## 💡 Ideeën voor alpha

De huidige versie is af voor wat hij moet doen. Deze wensen passen beter bij een eventuele nieuwe opzet en staan niet ingepland.

- **Onzekerheid in tijd** herkennen ("vertrek niet afgewacht") en tonen in de betrouwbaarheidsindicatie
- **Terugrekenen**: vanaf een spot ook eerdere stations op de route tonen ("waar kwam hij vandaan / waar was hij om 12:40?")
- **Betrouwbaarheidsscore**: bij meerdere plausibele routes de alternatieven tonen in plaats van er stilzwijgend één te kiezen
- Meerdere spottersgroepen/regio's met eigen voorkeuren (doelstations, corridors)
- Optionele live-verrijking via treinposities.nl (link is er al; denk aan actuele positie naast de voorspelling)
- **Stationsdata consolideren**: één bron voor code → naam → coördinaten → type. De spottersaliassen staan sinds v5.20.0 als data in `aliassen.json`

---

## 🧊 Bewust geparkeerd

- **Vaste padprofielen voor de Bentheimroute en Gooilijn**: vervallen (januari 2027). De proef gaf geen winst; sinds v5.28 schuift de tijd naar het gat tussen de reizigerstreinen
- **Goederenpaden.csv uitbreiden** — wacht op verzamelde waarnemingen per corridor; geen aanpassingen aan het bestand tot die er zijn (besluit aug 2026)
- **Spot-geschiedenis op het apparaat**: er wordt bewust niets van je spots bewaard (besluit december 2026)
- **Accounts en opslag op een server** — het rekenwerk blijft in de browser. De server geeft alleen actuele treintijden door; er komt geen database met bezoekers of spots

---

## 📣 Tips voor spotters (de Gouden Formule)

De tool wordt beter naarmate berichten consistenter zijn. De ideale spot:

> **`[Tijd]` `[Station]` `[ri Richting]` `[Vervoerder]` `[Tractie]` `[Lading]` `[Opmerkingen]`**
>
> Voorbeeld: `10:47 Rsn ri Dv DBC 189 024 met staaltrein`

- Gebruik `ri` of `>` voor de richting
- Meld **kopmaken** expliciet (`11:21 Dvge, maakt kop en vertrekt ri Zp`) — cruciaal voor de route
- Markeer opzendlocs met `(opz)`: `RFO 1837 + 1828 (opz)`
- Wees specifiek over lading (`keteltrein`, `Katy shuttle`) — dat voedt de patroonherkenning
- Vervolgspots zijn goud waard: een tweede melding verderop bevestigt de route
