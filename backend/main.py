from fastapi import FastAPI
from fastapi.staticfiles import StaticFiles
from laya import Router
from pydantic import BaseModel

class ClassifyRequest(BaseModel):
    message: str

app = FastAPI()
router = Router()  # downloads a checkpoint on first use

@app.post("/api/classify")
def classify(req: ClassifyRequest):
    return {"message": req.message, "happiness": 0.05, "sadness": 0.43}

app.mount("/", StaticFiles(directory="../frontend/dist", html=True), name="frontend")