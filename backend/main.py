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
            "type": "noul",
            "instructions": "Empfindet der User selbst Ekel oder Abneigung, basierend auf dem eingebenen Text? Bewerte die erkennbare emotionale Intensität, nicht die objektive Ekelhaftigkeit eines beschriebenen Gegenstands. Fehlende Hinweise auf Ekel bedeuten falsch oder nein."
        },
        "freude": {
            "type": "noul",
            "instructions": "Empfindet der User selbst Freude, Glück oder Hochmut, basierend auf dem eingegebenen Text? Bewerte die erkennbare emotionale Intensität, nicht ob ein beschriebenes Ereignis objektiv erfreulich ist. Fehlende Hinweise auf Freude bedeuten falsch oder nein."
        },
        "angst": {
            "type": "noul",
            "instructions": "Empfindet der User selbst Angst, Furcht oder Besorgnis, basierend auf dem eingegebenen Text? Bewerte die erkennbare emotionale Intensität, nicht die objektive Gefährlichkeit einer Situation. Fehlende Hinweise auf Angst bedeuten falsch oder nein."
        },
        "liebe": {
            "type": "noul",
            "instructions": "Drückt der User selbst Liebe, Zuneigung oder tiefe Verbundenheit aus? Bewerte die im Text erkennbare emotionale Bindung, nicht bloße Höflichkeit oder eine positive Bewertung. Fehlende Hinweise auf Liebe bedeuten falsch oder nein."
        },
        "trauer": {
            "type": "noul",
            "instructions": "Empfindet der User selbst Trauer, Kummer oder Niedergeschlagenheit, basierend auf dem eingegebenen Text? Bewerte die erkennbare emotionale Intensität, nicht wie schlimm ein beschriebenes Ereignis objektiv ist. Fehlende Hinweise auf Trauer bedeuten falsch oder nein."
        },
        "zorn": {
            "type": "noul",
            "instructions": "Empfindet der User selbst Zorn, Wut oder Empörung, basierend auf dem eingegebenen Text? Bewerte die erkennbare emotionale Intensität, nicht ob ein Anlass objektiv ungerecht ist. Fehlende Hinweise auf Zorn bedeuten falsch oder nein."
        },
        "arousal": {
            "type": "noul",
            "instructions": "Ist der User emotional aktiviert, angeregt oder aroused? Bewerte Energie, Erregung, innere Anspannung oder Aktiviertheit unabhängig davon, ob die Emotion positiv oder negativ ist. Fehlende Hinweise auf erhöhte Aktivierung bedeuten falsch oder nein."
        },
        "dominant": {
                    "type": "choice",
                    "instructions": "Welche Emotion ist die dominante Emotion im eingebenen Text? Fehlende Hinweise auf eine Emotion bedeuten eine Wahrscheinlichkeit von 0.",
                    "criteria": {
                        "ekel": "abneigung, verachtung, ekel",
                        "freude": "vergnügen, euphorie, glück",
                        "angst": "panik, schrecken, besorgnis",
                        "liebe": "zuneigung, vertrauen, liebe",
                        "trauer": "melancholie, verzweiflung, einsamkeit",
                        "zorn": "hass, wut, empörung",
                        "neutral": "nichts, keine emotion, unspezifisch"
                    }
        },
    }
    # Vorhersagen vom Laya Modell
    result = router.predict(req.message, questions)
    # print(result["answers"]["ekel"])

    # Alle Werte auf zwei Dezimalstellen runden
    return {
        "ekel": round(result["answers"]["ekel"]["noul"], 2),
        "freude": round(result["answers"]["freude"]["noul"], 2),
        "angst": round(result["answers"]["angst"]["noul"], 2),
        "liebe": round(result["answers"]["liebe"]["noul"], 2),
        "trauer": round(result["answers"]["trauer"]["noul"], 2),
        "zorn": round(result["answers"]["zorn"]["noul"], 2),
        "arousal": round(result["answers"]["arousal"]["noul"], 2),
        "dominant": result["answers"]["dominant"]["choice"]
    }

app.mount("/", StaticFiles(directory="../frontend/dist", html=True), name="frontend")