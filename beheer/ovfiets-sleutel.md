# OV-fiets-sleutel op de homeserver

Sinds 5.8.1 haalt de app de OV-fietsaantallen van het doelstation op via de
eigen server: de browser vraagt `/ns-ovfiets/locations…` aan de container, en
nginx stuurt dat door naar de NS-API **OV-fiets – Online Service**
(`https://gateway.apiportal.ns.nl/ovfiets/`). Die API vraagt een sleutel. De
sleutel staat **niet** in deze repo en **niet** in het image: hij komt uit één
bestand op de server dat in de container wordt gekoppeld.

Zonder dat bestand start de container gewoon. De route geeft dan 401 en de app
toont "OV-fietsen nu niet op te halen".

## 1. Abonnement

In [apiportal.ns.nl](https://apiportal.ns.nl) moet je abonnement het product
**OV-fiets – Online Service** bevatten. Een aanvraag staat eerst op
"Submitted"; pas na goedkeuring werkt de sleutel voor `/ovfiets/`.

## 2. Sleutelbestand (in `homemachines/spotconverter/`)

Typ de sleutel zonder dat hij in je shellgeschiedenis of op het scherm komt:

```bash
cd ~/homemachines/spotconverter
mkdir -p geheim && chmod 700 geheim
read -rs NS_KEY
printf 'proxy_set_header Ocp-Apim-Subscription-Key "%s";\n' "$NS_KEY" > geheim/ovfiets.conf
unset NS_KEY
chmod 600 geheim/ovfiets.conf
```

Het bestand bevat precies één regel, de nginx-instructie die de sleutel
meestuurt. Nginx leest het als root bij het opstarten; rechten 600 zijn dus
genoeg.

Zet de map buiten git:

```bash
grep -qx 'geheim/' .gitignore 2>/dev/null || echo 'geheim/' >> .gitignore
```

## 3. Koppelen in `docker-compose.yml`

Bij de dienst `site` (container `spotconverter-site`):

```yaml
    volumes:
      - ./geheim/ovfiets.conf:/etc/nginx/geheim/ovfiets.conf:ro
```

`read_only: true` en de tmpfs-mounts blijven zoals ze zijn; de cache van de
OV-fietsroute staat in de bestaande tmpfs `/var/cache/nginx`. De container
moet naar buiten kunnen (`gateway.apiportal.ns.nl`, poort 443) en DNS kunnen
opvragen via Docker (`127.0.0.11`).

Daarna:

```bash
docker compose up -d
```

## 4. Controleren

Vanaf de server, via de container zelf (de sleutel zie je hier niet):

```bash
docker exec spotconverter-site wget -qO- 'http://127.0.0.1/ns-ovfiets/locations?name=Amersfoort' | head -c 400; echo
```

- JSON met locaties: alles werkt.
- `401`: het bestand is niet gekoppeld, of de sleutel klopt niet.
- `403`: de sleutel klopt, maar het abonnement op OV-fiets is (nog) niet goedgekeurd.
- `502`/`504`: de container komt niet bij NS (netwerk of DNS).

En in de browser: kies een doelstation in de app. Onder de tijdlijn hoort het
blok "OV-fiets op ‹station›" met het aantal fietsen te staan.

## Wat de route doet, en wat niet

- Alleen `GET`/`HEAD` op `/ns-ovfiets/locations` en `/ns-ovfiets/locations/{id}`;
  alle andere paden 404, andere methodes 405.
- Maximaal 30 aanvragen per minuut per bezoeker.
- Naar NS gaan alleen `Host`, `Accept`, een vaste `User-Agent` en de sleutel:
  geen cookies, geen IP-adres van de bezoeker, geen verwijzer.
- Antwoorden worden gecachet: de lijst met locaties een dag, de stand per
  locatie twee minuten. Zo blijft het aantal aanvragen bij NS klein.

De configuratie staat in `docker/nginx.conf` en `docker/ns-ovfiets.conf`.

## Sleutel vervangen

Stap 2 opnieuw, daarna `docker compose restart site`.
