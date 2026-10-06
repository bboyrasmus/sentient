from laya import Router

router = Router()  # downloads a checkpoint on first use; Router(preload=True) loads all three up front

state = "Ich hatte keinen entspannten Morgen. Ich war irgendwie so niedergeschlagen. Aber jetzt ist es schon besser."
questions = {
    "happy": {
        "type": "noul",
        "instructions": "Ist der User glücklich?",
        "criteria": {
            "false": "der user ist unglücklich",
            "true": "der user ist glücklich",
        },
    },
    "sad": {
        "type": "noul",
        "instructions": "Ist der User traurig?",
        "criteria": {
            "false": "der user ist nicht traurig",
            "true": "der user ist traurig",
        },
    },
}

result = router.predict(state, questions)
print(f"Sadness: {result["answers"]["sad"]["noul"]}")  
print(f"Happyness: {result["answers"]["happy"]["noul"]}")
print(result["routing"]["model"])
