# sentient

Interaktiver, audiovisueller Erfahrungsraum aus dem Modul **Creative
Technologies**: Nutzer:innen schreiben einen freien Gedanken in ein Eingabefeld
(„Was ist da in dir?"). Ein Sprachmodell klassifiziert den Text auf sechs
Emotionsskalen plus Erregung (_Arousal_), und das Frontend übersetzt das
Ergebnis in einen WebGL-Shader, generative Musik und einen einsätzigen,
poetischen Antworttext der KI.

> [!WARNING]
> Die Erfahrung enthält flackernde Lichter und sensible Inhalte (u. a. Krieg).
> Am besten funktioniert sie auf einem großen Bildschirm mit Kopfhörern.
> **Datenschutz:** Eingaben werden zur Verarbeitung an ein externes
> KI-Modell gesendet – bitte keine personenbezogenen Daten
> eintippen.

## Ablauf

1. **Warnhinweis** – kurzer Hinweis zu Inhalten und Datenverarbeitung.
2. **Intro-Video** – das fertig gerenderte Video (`frontend/public/intro.mp4`)
   läuft ab (Skip-Button möglich), danach erscheint das Eingabefeld.
3. **Eingabe** – freier Text, Absenden mit Button oder Enter.
4. **Klassifikation** – Ladeanimation (mindestens ~3 s), danach zeigt eine
   Narration erst den Antwortsatz der KI und dann „Lass mich dir was
   zeigen …".
5. **Shader-Ansicht** – der Shader wächst aus der Bildmitte heraus, dazu
   laufen die Emotionsmusik und die Ergebniswerte (alle Skalen + dominante
   Emotion). Mit **Enter** geht es zurück zur leeren Eingabe.

## Emotionen: von der Skala zu Bild und Klang

Klassifiziert werden **Zorn, Trauer, Liebe, Angst, Freude, Ekel** (je 0–1),
zusätzlich ein **Arousal**-Wert (0–1, Stärke der Erregung) und die
**dominante Emotion**. Jede Skala steuert fest verdrahtete Shader-Parameter
(`frontend/src/presets.js`), unabhängig von der dominanten Emotion:

| Skala   | Shader-Parameter                                           |
| ------- | ---------------------------------------------------------- |
| Zorn    | `wobble`                                                   |
| Trauer  | `saturation` (invertiert: mehr Trauer = weniger Sättigung) |
| Freude  | `chromaSplit`                                              |
| Angst   | `secondaryMotion`, `grainDrift`                            |
| Ekel    | `grainAmount`, `grainDistortion`                           |
| Liebe   | `softness`                                                 |
| Arousal | `speed` (keine Emotion, wirkt wie eine 7. Skala)           |

Die **Farbpalette** wird aus allen Skalen gemischt (gewichtetes Mittel der
Emotions-Presets nach Score², von neutral aus um die Intensität –
max. Score^0,45 – verschoben); die übrigen Parameter (z. B. `glow`) kommen
aus dem Preset der dominanten Emotion. Die **Musik** läuft passend zur
dominanten Emotion (`frontend/src/audio.js`, Tone.js-Pads mit Chorus und
Hall über einem leisen Grundrauschen): Akkordfolge und Klang-Signatur je
Emotion, das Preset-Tempo wird durch Arousal um ±10 BPM verschoben.

## Features

- **Emotionsklassifikation per LLM** – das Backend sendet Systemanweisung und
  bereinigten Usertext getrennt an die KI-API und fordert strikt JSON mit
  Scores, dominanter Emotion und Antwortsatz zurück.
- **WebGL2-Shader** („Prism Flow") – Raymarched Wellenfläche mit Grain, Lens
  und Masken; wird erst beim ersten Absenden erzeugt (kein GPU-/Kontext-
  Overhead vorher).
- **Generative Musik** – je Emotion eigenes Tempo (durch Arousal um ±10 BPM
  verschoben), eigene Akkordfolgen und Klang-Signatur; ein
  Lautstärke-Regler steuert Musik, Button-Sounds und Video gemeinsam
  (Einstellung wird im `localStorage` gespeichert).
- **VHS-Effekt** – die gesamte UI läuft durch einen VHS-Look (Korn,
  Scanlines, Jitter; bei Tastendruck ein kurzer „Punch"). Braucht das
  experimentelle _HTML-in-Canvas_ (in Chrome per `chrome://flags`
  aktivierbar); ohne Unterstützung rendert die Seite normal, nur ohne Effekt.
- **Intro-Sequenz** – Warnung → Video (überspringbar) → Eingabe, mit
  GSAP-Übergängen.
- **Debug-Modus** – `?debug` bzw. `?debug=zorn` startet direkt mit der
  Shader-Ansicht und einer Leiste zum Durchschalten aller Emotionen (siehe
  unten).

## Tech-Stack

| Bereich  | Technik                                                                                                                                            |
| -------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| Frontend | Vanilla JS (ES-Module, kein Framework) + Vite 8, GSAP (Animationen), Tone.js (Musik), Howler + `button-sounds` (Button-Sounds)                     |
| Shader   | WebGL2-Engine „Wayglim Prism Flow" (inkl. Paper-Shaders-GLSL), VHS-Effekt via HTML-in-Canvas                                                       |
| Backend  | Python ≥ 3.14, FastAPI[standard] (via `uv`), `python-dotenv`, `requests` (Dependencies: `backend/pyproject.toml`) – eine Datei (`backend/main.py`) |
| KI-API   | Externe Responses-API über die Umgebungsvariable `OPENCODE_URL`; Modell (`gpt-6-luna`) und Session-Header sind im Backend hartcodiert              |
| Bericht  | Typst (lokaler Arbeitsordner `typst/`, nicht Teil des Repos – Details dort in `typst/README.md`)                                                   |

## Voraussetzungen

- **Node** 20.19+ oder 22.12+ (wird von Vite 8 / Rolldown vorausgesetzt) inkl. npm
- **Python ≥ 3.14** und [**uv**](https://docs.astral.sh/uv/)
- Zugang zur externen KI-API (API-Key + Endpunkt-URL), siehe `.env` unten

## Schnellstart

### 1. Umgebung einrichten (Backend)

Das Backend liest seine Konfiguration aus `backend/.env` (wird per
`python-dotenv` geladen und ist per `.gitignore` vom Repo ausgeschlossen –
**nicht committen**). Ohne `OPENCODE_URL` startet das Backend gar nicht erst
(`KeyError` beim Import in `backend/main.py`):

```ini
# backend/.env
API_KEY=<dein-api-key>
OPENCODE_URL=<responses-api-endpunkt>
```

### 2. Entwicklung (zwei Terminals)

Backend – Terminal 1:

```sh
cd backend
uv sync
uv run fastapi dev main.py
```

(`fastapi dev` ist der Dev-Wrapper der FastAPI-CLI um Uvicorn: gleicher
Server auf `127.0.0.1:8000`, mit Auto-Reload bei Code-Änderungen – äquivalent
zu `uv run uvicorn main:app --reload --port 8000`, nur ohne dass man
Import-String, Host, Port und Reload selbst angeben muss.)

Frontend – Terminal 2:

```sh
cd frontend
npm install
npm run dev
```

Danach die App unter **http://localhost:5173** öffnen. Vite proxied
`/api/*` auf `http://127.0.0.1:8000` (siehe `frontend/vite.config.js`).

### 3. Produktionsstart (ein Server)

Das Backend serviert den gebauten Frontend-Ordner (`frontend/dist`) direkt
mit aus – ein Server genügt:

```sh
cd frontend
npm install
npm run build
cd ../backend
uv sync
uv run uvicorn main:app --port 8000
```

Danach die App unter **http://127.0.0.1:8000** öffnen. Wichtig: Das Backend
aus dem Ordner `backend/` starten, weil der StaticFiles-Pfad relativ
(`../frontend/dist`) angegeben ist. Nach jeder Änderung am Frontend erneut
`npm run build` ausführen.

## API

| Methode | Pfad            | Beschreibung                                                       |
| ------- | --------------- | ------------------------------------------------------------------ |
| `POST`  | `/api/classify` | Klassifiziert einen Text und liefert Emotions-Scores + Antwortsatz |

**Request:**

```json
{
  "message": "Ich bin heute Morgen aufgewacht und wusste nicht, was der Tag bringen wird."
}
```

**Response** (Beispielwerte):

```json
{
  "zorn": 0.1,
  "trauer": 0.6,
  "liebe": 0.2,
  "angst": 0.5,
  "freude": 0.0,
  "ekel": 0.0,
  "arousal": 0.4,
  "antwort": "Ein Tag, der noch keine Gestalt hat, kann dich auch nicht formen.",
  "dominant": "trauer"
}
```

- `message`: 1–2000 Zeichen; Steuerzeichen (außer `\n`/`\t`) werden entfernt
  und Leerraum getrimmt – nur Leerzeichen → `422`.
- Alle Scores (`zorn`, `trauer`, `liebe`, `angst`, `freude`, `ekel`,
  `arousal`) sind Zahlen zwischen 0 und 1.
- `dominant` ist eine der Emotionen oder `neutral`, wenn keine dominiert.
- `antwort` ist ein einzelner, poetischer Satz aus Sicht der KI (wird als
  Narration gezeigt; in der reinen Ergebnis-Anzeige stehen nur Scores und
  `dominant`).

**Fehler:**

| Code  | Bedeutung                                                      |
| ----- | -------------------------------------------------------------- |
| `502` | KI-API-Fehler oder Verbindungsfehler (Detail im Feld `detail`) |
| `504` | KI-API-Timeout (Backend wartet max. 60 s auf die Antwort)      |

## Projektstruktur

```
.
├── frontend/            # Vite-App (Vanilla JS, ES-Module)
│   ├── index.html       # Markup: Warnung, Video, Eingabe, Canvas-Ebenen
│   ├── vite.config.js   # Dev-Server + Proxy /api -> 127.0.0.1:8000
│   ├── public/          # intro.mp4, Logo, Favicons, Cursor-Grafiken
│   └── src/
│       ├── main.js              # Verdrahtung aller Module
│       ├── flow.js              # Ablauf: Eingabe -> Shader-Ansicht -> zurück
│       ├── classification.js    # /api/classify-Anfrage + Ergebnis-Anzeige
│       ├── presets.js           # Emotions-Presets + Skala->Parameter-Mapping
│       ├── shader.js            # WebGL2-Shader-Engine (Wayglim-Export)
│       ├── shader-controller.js # Shader-Lebenszyklus (faul beim 1. Abschicken)
│       ├── audio.js             # Tone.js-Graph, Emotionsmusik (Signaturen, Arousal→BPM), Grundrauschen
│       ├── intro.js             # Warnung -> Video -> Eingabe
│       ├── vhs-effect.js / vhs.ts # VHS-Look über HTML-in-Canvas
│       ├── animation.js         # Narration, Formular-Exit, Ladeanimation (GSAP)
│       ├── volume.js            # Lautstärke-Regler (Master für alles)
│       ├── debug.js             # ?debug-Ansicht mit Emotions-Leiste
│       ├── dom.js / constants.js# DOM-Referenzen, Timing-Konstanten
│       └── styles/main.css
├── backend/
│   ├── main.py          # FastAPI: POST /api/classify + StaticFiles (frontend/dist)
│   ├── pyproject.toml   # Abhängigkeiten (uv), Python ≥ 3.14
│   └── .env             # lokal, gitignored: API_KEY, OPENCODE_URL
├── intro/               # lokaler Arbeitsordner (gitignored): Rohmaterial & Kdenlive-Projekte zum Intro-Video
└── typst/               # lokaler Arbeitsordner (gitignored): Projektbericht (Typst)
```

`intro/` und `typst/` sind **nicht** Teil des Repos und werden zum Ausführen
der App nicht gebraucht – das fertige Intro-Video liegt in
`frontend/public/intro.mp4`, der Bericht hat seine eigene Anleitung in
`typst/README.md`.

## Debug-Modus

Zum Durchprobieren von Shader-Presets und Musik ohne Wartezeit:

- `http://localhost:5173/?debug` – startet direkt in der Shader-Ansicht
  (Standard: `neutral`)
- `http://localhost:5173/?debug=zorn` – startet mit der angegebenen Emotion
  (gültig: `trauer`, `zorn`, `ekel`, `freude`, `angst`, `liebe`, `neutral`)

Eine Leiste am unteren Rand schaltet Shader und Musik per Klick auf eine
Emotion um; in der Konsole ist die Shader-Instanz als `window.shader`
verfügbar (z. B. `shader.setParams({ glow: 70 })`).

## Hinweise

- **Audio** startet erst nach der ersten Interaktion (Browser-Autoplay-Regel);
  der Audio-Graph wird aber schon beim Laden aufgebaut. Empfehlung:
  Kopfhörer, großer Bildschirm.
- **VHS-Effekt** braucht HTML-in-Canvas (`drawElementImage`); fehlt die
  Unterstützung, läuft die Seite unverfiltert (mit Konsolen-Warnung).
- Es gibt **keine Tests** und keine CI im Repo; geprüft wird per Build
  (`npm run build`) und manuellem Durchklicken bzw. Debug-Modus.

## Credits & Lizenzen

- Der Shader in `frontend/src/shader.js` ist ein Export der Wayglim-
  „Prism Flow"-Engine und enthält GLSL der
  [Paper Shaders](https://shaders.paper.design) (Apache License 2.0 –
  Lizenzhinweis bleibt in der Datei stehen).
- Button-Sounds stammen von https://buttons.joshwcomeau.com/
  (Paket `button-sounds`)
- Schrift ist JetBrains Mono (Google Fonts)
