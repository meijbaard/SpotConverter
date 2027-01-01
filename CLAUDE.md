# Werken aan SpotConverter

Schrijf in het Nederlands: code-uitleg, commits, pull requests en antwoorden.

## Branches

| Branch | Waarvoor | Gaat naar |
|---|---|---|
| `main` | wat live staat | – |
| `beta` | dagelijkse en wekelijkse wijzigingen | `main`, één keer per maand |
| `alpha` | een compleet nieuwe opzet | `beta`, alleen als Mark daarvoor kiest |

- Begin een eigen branch vanaf `beta`, niet vanaf `main`. Haal eerst `main` in `beta` binnen als die achterloopt.
- Een pull request gaat naar `beta`. Let op: GitHub stelt zelf `main` voor.
- Een wijziging op `beta` wordt na de tests het image `:beta`, voor `test.tijmenopstoom.nl`.
- Alles op `main` staat binnen een kwartier live. Alleen de maandelijkse versie en spoedfouten gaan daarheen, en alleen als Mark erom vraagt.
- Voeg `beta` → `main`, `main` → `beta` en `beta` → `alpha` samen met een gewone merge, nooit met squash.
- Een spoedfout gaat naar `main` met een eigen versienummer, en daarna meteen door naar `beta`.

Meer uitleg: README, kopje "Branches" en "Een nieuwe versie uitbrengen".

## Versie en logboek

- Het versienummer staat in `package.json`, `sw.js`, de voettekst van `index.html` en de kop van `README.md`, en is overal gelijk.
- De eerste wijziging na een release verhoogt het nummer op `beta`. Daarna krijgt dezelfde changelogkop (`### vX.Y.Z — Titel`) er regels bij.
- De tekst onder die kop wordt de GitHub-release. Schrijf hem voor gebruikers.

## Controleren

```bash
npm test
```

```bash
python3 afstanden_check/valideer_data.py --strikt
```
