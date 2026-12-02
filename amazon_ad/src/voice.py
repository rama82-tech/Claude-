"""Voice-over with Kokoro TTS (af_heart). Each line rendered separately, then placed at its start time."""
import json, sys, numpy as np, soundfile as sf
from pathlib import Path
from kokoro_onnx import Kokoro
ROOT = Path(__file__).resolve().parents[1]
LINES = [  # (start seconds, text)
    (0.50, "Anything you can think of..."),
    (2.67, "is one search away."),
    (5.40, "One tap..."),
    (6.60, "and it's already on its way."),
    (11.20, "Right to your door."),
    (13.50, "Everything you love..."),
    (15.10, "from A to Z."),
    (17.50, "Amazon."),
]
SR = 24000
DUR = 21.2
def main():
    k = Kokoro(str(ROOT/"assets/tts/kokoro-v1.0.onnx"), str(ROOT/"assets/tts/voices-v1.0.bin"))
    track = np.zeros(int(DUR*48000)+48000, np.float32)
    info = []
    for t0, text in LINES:
        audio, sr = k.create(text, voice="af_heart", speed=1.0, lang="en-us")
        audio = audio.astype(np.float32)
        # trim silence
        nz = np.where(np.abs(audio) > 0.01)[0]
        audio = audio[max(nz[0]-200,0):nz[-1]+1200]
        # resample 24k -> 48k
        x = np.interp(np.arange(len(audio)*2)/2, np.arange(len(audio)), audio).astype(np.float32)
        s = int(t0*48000); track[s:s+len(x)] += x
        info.append(dict(t=t0, text=text, dur=round(len(x)/48000,3)))
        print(f"{t0:6.2f}s  {len(x)/48000:5.2f}s  {text}")
    track = track[:int(DUR*48000)]
    sf.write(ROOT/"build/voice.wav", track, 48000)
    json.dump(info, open(ROOT/"build/voice.json","w"), indent=1)
if __name__ == "__main__": main()
