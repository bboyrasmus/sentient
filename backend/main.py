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
        "happy": {
            "type": "score",
            "instructions": "Wie glücklich ist der User, der diesen Text eingegeben hat?",
            "criteria": [
                "unglücklich, niedergeschlagen, lustlos, traurig",
                "glücklich, freudig, perfekt, großartig"]
        },
        "confusion": {
            "type": "score",
            "instructions": "Wie verwirrt ist der User, der diesen Text eingegeben hat?",
            "criteria": [
                "fokussiert, klar, anwesend",
                "verwirrt, abwesend, fragend"]
        },
        "tension": {
                    "type": "score",
                    "instructions": "Wie angespannt ist der User, der diesen Text eingegeben hat?",
                    "criteria": [
                        "entspannt, locker, leicht, zuversichtlich",
                        "angespannt, nervös, unsicher, ängstlich"]
        },
    }
    # Vorhersagen vom Laya Modell
    result = router.predict(req.message, questions)

    return {
        "happiness": result["answers"]["happy"]["score"],
        "confusion": result["answers"]["confusion"]["score"],
        "tension": result["answers"]["tension"]["score"]
    }

app.mount("/", StaticFiles(directory="../frontend/dist", html=True), name="frontend")