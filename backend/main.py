from fastapi import FastAPI
from fastapi.staticfiles import StaticFiles
from contextlib import asynccontextmanager
from laya import Router
from pydantic import BaseModel

class ClassifyRequest(BaseModel):
    message: str

router = Router()

# Modell laden on Startup
@asynccontextmanager
async def lifespan(app: FastAPI):
    router.preload(["english", "multilingual"])
    for name in ("english", "multilingual"):
        router.load(name).warmup()
    yield

app = FastAPI(lifespan=lifespan)

@app.post("/api/classify")
def classify(req: ClassifyRequest):
    questions = {
        "ekel": {
            "type": "score",
            "instructions": "Wie stark empfindet der User selbst Ekel, basierend auf dem eingebenen Text? Bewerte die erkennbare emotionale Intensität, nicht die objektive Ekelhaftigkeit eines beschriebenen Gegenstands. Fehlende Hinweise auf Ekel bedeuten Level 0.",
            "criteria": [
                "Kein erkennbarer Ekel: Der User beschreibt etwas sachlich, neutral oder ohne erkennbare Abneigung.",
                "Leichter Ekel: Der User äußert mildes Unbehagen oder eine leichte Abneigung, etwa 'etwas unangenehm' oder 'ein bisschen eklig'.",
                "Mäßiger Ekel: Der User bezeichnet etwas ausdrücklich als eklig oder widerlich, ohne starke persönliche Reaktion.",
                "Starker Ekel: Der User drückt deutliche Abscheu oder starken Widerwillen aus, etwa 'ich kann das kaum ertragen'.",
                "Sehr starker Ekel: Der User beschreibt extreme Abscheu oder eine intensive körperliche Reaktion, etwa Würgereiz oder drohendes Erbrechen."
                ]
        },
        "freude": {
            "type": "score",
            "instructions": "Wie stark empfindet der User selbst Freude, basierend auf dem eingegebenen Text? Bewerte die erkennbare emotionale Intensität, nicht ob ein beschriebenes Ereignis objektiv erfreulich ist. Fehlende Hinweise auf Freude bedeuten Level 0.",
            "criteria": [
                "Keine erkennbare Freude: Der User beschreibt etwas sachlich oder ohne erkennbare positive Emotion.",
                "Leichte Freude: Der User zeigt Zufriedenheit oder eine kleine positive Reaktion, etwa 'Das freut mich ein wenig'.",
                "Mäßige Freude: Der User drückt deutliches Wohlbefinden oder Freude aus, etwa 'Ich freue mich darüber'.",
                "Starke Freude: Der User zeigt große Begeisterung oder ausgeprägte Freude, etwa 'Ich bin unglaublich glücklich'.",
                "Sehr starke Freude: Der User drückt überwältigende Freude, Euphorie oder ekstatische Begeisterung aus, etwa 'Das ist der schönste Moment meines Lebens!'"
                ]
        },
        "angst": {
            "type": "score",
            "instructions": "Wie stark empfindet der User selbst Angst, Furcht oder Besorgnis, basierend auf dem eingegebenen Text? Bewerte die erkennbare emotionale Intensität, nicht die objektive Gefährlichkeit einer Situation. Fehlende Hinweise auf Angst bedeuten Level 0.",
            "criteria": [
                "Keine erkennbare Angst: Der User beschreibt eine Situation ohne erkennbare Furcht oder Besorgnis.",
                "Leichte Angst: Der User äußert leichte Unsicherheit oder Sorge, etwa 'Ich bin etwas nervös deswegen'.",
                "Mäßige Angst: Der User zeigt deutliche Besorgnis oder Furcht, etwa 'Ich mache mir wirklich Sorgen'.",
                "Starke Angst: Der User beschreibt ausgeprägte Furcht oder starke Angst vor möglichen Folgen, etwa 'Ich habe große Angst davor'.",
                "Sehr starke Angst: Der User drückt panische oder überwältigende Angst aus, etwa 'Ich habe Todesangst' oder 'Ich gerate völlig in Panik'."
                ]
        },
        "liebe": {
            "type": "score",
            "instructions": "Wie stark drückt der User selbst Liebe, Zuneigung oder tiefe Verbundenheit aus? Bewerte die im Text erkennbare emotionale Bindung, nicht bloße Höflichkeit oder eine positive Bewertung. Fehlende Hinweise auf Liebe bedeuten Level 0.",
            "criteria": [
                "Keine erkennbare Liebe: Der User äußert keine erkennbare Zuneigung oder emotionale Bindung.",
                "Leichte Zuneigung: Der User zeigt Sympathie oder eine gewisse Verbundenheit, etwa 'Ich mag dich'.",
                "Mäßige Liebe: Der User drückt deutliche Zuneigung oder Fürsorge aus, etwa 'Du bist mir sehr wichtig'.",
                "Starke Liebe: Der User äußert tiefe Liebe oder starke emotionale Verbundenheit, etwa 'Ich liebe dich von ganzem Herzen'.",
                "Sehr starke Liebe: Der User beschreibt überwältigende, tief empfundene Liebe oder eine außergewöhnlich starke Bindung, etwa 'Du bedeutest mir mehr als alles andere auf der Welt'."
                ]
        },
        "trauer": {
            "type": "score",
            "instructions": "Wie stark empfindet der User selbst Trauer, Kummer oder Niedergeschlagenheit, basierend auf dem eingegebenen Text? Bewerte die erkennbare emotionale Intensität, nicht wie schlimm ein beschriebenes Ereignis objektiv ist. Fehlende Hinweise auf Trauer bedeuten Level 0.",
            "criteria": [
                "Keine erkennbare Trauer: Der User beschreibt etwas sachlich oder ohne erkennbare Niedergeschlagenheit.",
                "Leichte Trauer: Der User zeigt leichte Enttäuschung oder Bedrücktheit, etwa 'Das macht mich etwas traurig'.",
                "Mäßige Trauer: Der User drückt deutlichen Kummer oder Niedergeschlagenheit aus, etwa 'Ich bin wirklich traurig darüber'.",
                "Starke Trauer: Der User beschreibt tiefen Kummer oder starken emotionalen Schmerz, etwa 'Der Verlust nimmt mich völlig mit'.",
                "Sehr starke Trauer: Der User drückt überwältigende Trauer oder Verzweiflung aus, etwa 'Ich weiß vor Schmerz kaum weiter'."
                ]
        },
        "zorn": {
            "type": "score",
            "instructions": "Wie stark empfindet der User selbst Zorn, Wut oder Empörung, basierend auf dem eingegebenen Text? Bewerte die erkennbare emotionale Intensität, nicht ob ein Anlass objektiv ungerecht ist. Fehlende Hinweise auf Zorn bedeuten Level 0.",
            "criteria": [
                "Kein erkennbarer Zorn: Der User beschreibt etwas sachlich oder ohne erkennbare Wut.",
                "Leichter Zorn: Der User zeigt leichte Verärgerung oder Gereiztheit, etwa 'Das nervt mich ein wenig'.",
                "Mäßiger Zorn: Der User drückt deutlichen Ärger oder Unmut aus, etwa 'Das macht mich wirklich wütend'.",
                "Starker Zorn: Der User zeigt intensive Wut oder Empörung, etwa 'Ich bin außer mir vor Wut'.",
                "Sehr starker Zorn: Der User drückt rasende, kaum kontrollierbare Wut aus, etwa 'Ich könnte vor Wut explodieren'."
                ]
        },
        "arousal": {
            "type": "score",
            "instructions": "Wie hoch ist der emotionale Aktivierungsgrad des Users, der im Text erkennbar wird? Bewerte Energie, Erregung, innere Anspannung oder Aktiviertheit unabhängig davon, ob die Emotion positiv oder negativ ist. Fehlende Hinweise auf erhöhte Aktivierung bedeuten Level 0.",
            "criteria": [
                "Sehr niedrige Aktivierung: Der User wirkt ausgesprochen ruhig, entspannt oder schläfrig, etwa 'Ich bin vollkommen ruhig und gelassen'.",
                "Niedrige Aktivierung: Der User wirkt ruhig und wenig angespannt, etwa 'Ich fühle mich entspannt'.",
                "Mittlere Aktivierung: Der User wirkt normal wach und emotional beteiligt, ohne besondere Erregung oder Entspannung.",
                "Hohe Aktivierung: Der User wirkt deutlich aufgewühlt, angespannt oder energiegeladen, etwa 'Ich bin total aufgeregt'.",
                "Sehr hohe Aktivierung: Der User zeigt extreme Erregung, starke innere Anspannung oder überwältigende Aktiviertheit, etwa 'Ich bin völlig außer mir'."
                ]
        },
        "dominant": {
                    "type": "choice",
                    "instructions": "Welche Emotion ist die dominante Emotion im eingebenen Text?",
                    "criteria": {
                        "ekel": "abneigung, verachtung",
                        "freude": "vergnügen, euphorie, glück",
                        "angst": "panik, schrecken, besorgnis",
                        "liebe": "zuneigung, vertrauen",
                        "trauer": "melancholie, verzweiflung, einsamkeit",
                        "zorn": "hass, wut, empörung"
                    }
        },
    }
    # Vorhersagen vom Laya Modell
    result = router.predict(req.message, questions)
    # print(result["answers"]["ekel"])

    # Alle Werte auf zwei Dezimalstellen runden
    return {
        "ekel": round(result["answers"]["ekel"]["score"], 2),
        "freude": round(result["answers"]["freude"]["score"], 2),
        "angst": round(result["answers"]["angst"]["score"], 2),
        "liebe": round(result["answers"]["liebe"]["score"], 2),
        "trauer": round(result["answers"]["trauer"]["score"], 2),
        "zorn": round(result["answers"]["zorn"]["score"], 2),
        "dominant": result["answers"]["dominant"]["choice"]
    }

app.mount("/", StaticFiles(directory="../frontend/dist", html=True), name="frontend")