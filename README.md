# Nätverkssäkerhet Arcade

Ett pluggspel inför tentan: ett 3D-arkadspel i pixelgrafik där du svarar på frågor vid en arkadmaskin. Två kurser:

- **Nätverkssäkerhet** – den rosa maskinen.
- **Datasäkerhet och kryptering** – den gröna KRYPTO ARCADE-maskinen (hänglås på taket, chifferhjul på sidorna).

Du väljer kurs innan nivåvalet (**STARTA SPELET**) eller byter med **BYT KURS** på titeln. Spelet kommer ihåg senaste kursen. Varje kurs har egna frågor, egen frågestatistik och egen highscore-lista.

**Spela:** https://jorrefog.github.io/natverkssakerhet-arcade/

## Så funkar det

- Varje runda är 50 slumpade flervalsfrågor av kursens 300, och du har 60 minuter.
- Efter varje svar får du direkt rätt svar, en förklaring och vilken kursbild det kommer från.
- Du väljer nivå när rundan startar:

  | Nivå | Mynt till ledtrådar | Utkastad efter |
  |---|---|---|
  | Easy | obegränsat | 30 fel |
  | Medium | 10 | 20 fel |
  | Hard | 5 | 10 fel |
  | Extreme | 1 | 3 fel |

- Mariams dörrvakt blir argare för varje fel och kastar ut dig vid gränsen.
- Rickard säljer ledtrådar för ett mynt. Klicka på honom eller tryck **H**.
- Publiken i hallen hejar när det går bra och skrattar när det går dåligt.
- Efter rundan får du resultat per område och en genomgång av alla fel, och kan spara i highscore och dela på Discord.
- Frågor du missat kommer tillbaka i senare rundor tills du kan dem.

**Styrning:** mus, eller piltangenter + Enter. **1–2** väljer kurs, **1–4** nivå. **1–4** / **A–D** svarar, **H** Rickard, **M** ljudeffekter, **N** musik.

Highscore sparas både i din webbläsare och på en gemensam online-lista med alla spelares resultat, en lista per kurs (och filter per nivå). Frågestatistiken sparas bara i din webbläsare. Hur online-listan fungerar och sätts upp står i [`worker/README.md`](worker/README.md).

## Bygga

Spelet är en enda fristående fil, `index.html`. Källorna ligger i `src/`:

| Fil | Innehåll |
|---|---|
| `kurser/kurser.json` | Kurserna: namn, kategorier, text på maskinen |
| `kurser/natverk/q1.js`–`q4.js` | Frågorna i Nätverkssäkerhet (300) |
| `kurser/krypto/q1.js`–`q5.js` | Frågorna i Datasäkerhet och kryptering (300) |
| `scene3d.js` | 3D-hallen (three.js), med en arkadmaskin per kurs |
| `sprites.js` | Pixelfigurerna |
| `game.js` | Spellogiken |
| `audio.js` | 3D-ljud: musiken från väggarnas högtalare, maskinljud och prat från där de står i hallen |
| `music/*.mp3` | Låtarna i hallen – lägg till eller ta bort filer och bygg om. `NN.chanceX.mp3` är bara med i X % av varven (Daniel Nukem-låten: 5 %, då dansar Opensuse-besökaren) |
| `template.html` | Sidan |

Online-highscore: `highscore/` (kontroll av resultat, används av både worker och GitHub Action), `worker/` (Cloudflare Worker) och `.github/workflows/`.

```sh
cd src
npm install
python3 build.py            # kräver exakt 300 frågor per kurs
ARCADE_DEV=1 python3 build.py   # under utveckling: tillåter färre (kurser under 50 frågor går inte att välja)
node --test ../highscore/   # tester för highscore-kontrollen, add-score och workern
```

Testkrokar i adressen: `#t=course`, `#t=diff`, `#t=machine` (kameran på hela maskinen) och de gamla (`#t=play`, `#t=save` …), plus `&course=krypto` och `&diff=extreme`. Testlägen skickar aldrig till online-listan, utom med `&post` (bara för tester som mockar workern).

Fonter: Press Start 2P och VT323 (SIL Open Font License).
