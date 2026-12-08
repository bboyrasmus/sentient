from fastapi import FastAPI, HTTPException
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel
from dotenv import load_dotenv
import json
import requests
import os

class ClassifyRequest(BaseModel):
    message: str

app = FastAPI()

# Environment Variablen einlesen
load_dotenv()
API_KEY = os.getenv("API_KEY")
OPENCODE_URL = os.environ["OPENCODE_URL"]


# Klassifizierungsendpunkt
@app.post("/api/classify")
def classify(req: ClassifyRequest):
    prompt = f"""
    Du bist ein Experte darin menschliche Emotionen in Texten zu klassifizieren. Dir wird ein Text vorgelegt und du klassifizierst den Text auf den Skalen Zorn, Trauer, Liebe, Angst, Freude und Ekel. Zusätzlich legst du einen Arousal Score fest, der angibt, wie stark emotional erregt der Text zu sein scheint. Jede Emotion bekommt einen Wert von 0 bis 1. Gibt es keine Hinweise auf eine Emotion, bedeutet das ein Score von 0. Bewerte nur die Emotionen, die auf den Autor des Textes zurückzuführen sind. Bestimme ebenso die dominierende Emotion im Text. Sie ist als String eine der Emotionen zorn, trauer, liebe, angst, freude, ekel oder neutral. Dominiert keine Emotion, wähle Neutral.
    Zusätzlich sollst du einen kurzen Satz liefern, der einfühlsam ist und auf den Text als Antwort dient. Der Antwortsatz soll aus Sicht einer allwissenden künstlichen Intelligenz geschrieben sein, welche das Unterbewusstsein des Autors kennt. Er soll poetisch klingen und so klingen, als käme er aus dem Unterbewusstsein des Textautors. Halte den Antwortsatz sehr kurz. Maximal ein Satz.
    Antworte NUR im JSON Format, sonst nichts. Die Parameter im JSON Format sind in dieser Reihenfolge: zorn, trauer, liebe, angst, freude, ekel, arousal, antwort, dominant.

    Der zu klassifizierende Text:
    {req.message}"""

    try:
        # GPT-6-Luna Anfrage über die OpenCode-Go-Responses-API
        response = requests.post(
            OPENCODE_URL,
            headers={
                "Authorization": f"Bearer {API_KEY}",
                "Content-Type": "application/json",
                "x-opencode-session": "questions",
            },
            json={
                "model": "gpt-6-luna",
                "input": prompt,
            },
            timeout=60,
        )

        response.raise_for_status()

        data = response.json()
        answer = json.loads(data["output"][1]["content"][0]["text"])
        return answer

    except requests.exceptions.HTTPError as e:
        error_detail = (
            e.response.text if e.response is not None else str(e)
        )

        raise HTTPException(
            status_code=502,
            detail=f"KI-API Fehler: {error_detail}",
        )
    except requests.exceptions.Timeout:
        raise HTTPException(
            status_code=504,
            detail="KI-API Timeout",
        )
    except requests.exceptions.RequestException:
        raise HTTPException(
            status_code=502,
            detail="KI-API Verbindungsfehler",
        )

# Standardendpunkt
app.mount("/", StaticFiles(directory="../frontend/dist", html=True), name="frontend")