"""Narration with Kokoro-82M (Apache-2.0), run locally: no account, no upload.

usage: .venv/bin/python voice/narrate.py LINES.json OUT_DIR [--voice af_heart] [--speed 1.0]
LINES.json is [{"id": "...", "text": "..."}]. Writes one WAV per line plus timing.json with
each line's duration, so scenes and captions can be timed to the real voice.
"""
import json, sys, argparse, pathlib, subprocess
import numpy as np, soundfile as sf
from kokoro import KPipeline

parser = argparse.ArgumentParser()
parser.add_argument('lines'); parser.add_argument('out')
parser.add_argument('--voice', default='af_heart'); parser.add_argument('--speed', type=float, default=1.0)
args = parser.parse_args()
out = pathlib.Path(args.out); out.mkdir(parents=True, exist_ok=True)
lang = 'b' if args.voice.startswith('b') else 'a'
pipeline = KPipeline(lang_code=lang, repo_id='hexgrad/Kokoro-82M')
timing = []
for line in json.loads(pathlib.Path(args.lines).read_text()):
    # "openBacky" is spoken as "open Backy"; captions keep the brand spelling.
    spoken = line['text'].replace('openBacky', 'open Backy')
    pieces, words, offset = [], [], 0.0
    for chunk in pipeline(spoken, voice=args.voice, speed=args.speed):
        audio = np.asarray(chunk.audio); pieces.append(audio)
        # Word timings from Kokoro's aligner, offset by the chunks before this one.
        for token in (chunk.tokens or []):
            if token.start_ts is not None and token.text.strip():
                words.append({'text': token.text.replace('open', 'open').strip(), 'start': round(offset + token.start_ts, 3), 'end': round(offset + (token.end_ts or token.start_ts), 3)})
        offset += len(audio) / 24000
    audio = np.concatenate(pieces)
    path = out / f"{line['id']}.wav"
    sf.write(path, audio, 24000)
    # Kokoro speaks quietly (about -26 dB mean); bring every line to a narration level of -16 LUFS.
    louder = path.with_suffix('.loud.wav')
    subprocess.run(['ffmpeg', '-loglevel', 'error', '-y', '-i', str(path), '-af', 'loudnorm=I=-16:TP=-1.5:LRA=11', '-ar', '24000', str(louder)], check=True)
    louder.replace(path)
    timing.append({'id': line['id'], 'text': line['text'], 'file': path.name, 'seconds': round(len(audio) / 24000, 3), 'words': words})
    print(f"{line['id']}: {timing[-1]['seconds']}s")
(out / 'timing.json').write_text(json.dumps({'voice': args.voice, 'speed': args.speed, 'lines': timing}, indent=1))
