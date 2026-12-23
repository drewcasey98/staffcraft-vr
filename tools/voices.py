"""
Records everything that is spoken, from src/script.json and the story in
src/story.ts, into src/voice/*.mp3. The voices are made by a computer (Kokoro,
an open speech model, Apache 2.0), and then dressed for the part: a hill does
not speak from a throat.

    python tools/voices.py <folder with kokoro-v1.0.onnx and voices-v1.0.bin> [only these, by prefix...]

Needs: pip install kokoro-onnx, and ffmpeg.
"""
import json, os, re, subprocess, sys
import numpy as np
from kokoro_onnx import Kokoro

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(HERE, 'src', 'voice')
SR = 24000

# who: the voices they are mixed from, how fast they talk, how far down (semitones, body and all), and what is done to them after
CAST = {
    'narrator': dict(mix={'bm_george': 0.6, 'bm_fable': 0.4}, speed=0.93, down=0.6, room=0.10),
    'colossus': dict(mix={'am_onyx': 0.7, 'am_adam': 0.3}, speed=1.12, down=7, room=0.34, under=0.55, grit=0.35, size=2.2),
    'serpent': dict(mix={'af_nicole': 0.7, 'bf_emma': 0.3}, speed=0.98, down=2.5, room=0.36, twin=0.6, size=1.8),
    'dragon': dict(mix={'bm_lewis': 0.5, 'am_fenrir': 0.5}, speed=1.06, down=6, room=0.38, under=0.45, twin=0.3, grit=0.15, size=2.8),
    'cinder': dict(mix={'am_fenrir': 0.6, 'bm_daniel': 0.4}, speed=0.94, down=4, room=0.26, under=0.25, grit=0.6, size=1.5),
    'rival': dict(mix={'am_puck': 0.6, 'am_michael': 0.4}, speed=1.04, down=0, room=0.08),
    'ashka': dict(mix={'af_bella': 0.7, 'af_kore': 0.3}, speed=1.0, down=0.8, room=0.10),
    'maren': dict(mix={'bf_isabella': 0.7, 'bf_emma': 0.3}, speed=0.9, down=0.5, room=0.20, twin=0.15),
    'orrin': dict(mix={'bm_lewis': 0.7, 'bm_george': 0.3}, speed=0.96, down=2.5, room=0.14, under=0.12),
    'sael': dict(mix={'bm_daniel': 0.5, 'am_echo': 0.5}, speed=0.97, down=-0.4, room=0.22, twin=0.22),
    # the people of the town, who only speak in the story
    'tobb': dict(mix={'bm_george': 0.5, 'am_santa': 0.5}, speed=0.98, down=1, room=0.06),
    'hanne': dict(mix={'bf_alice': 1}, speed=1.02, down=0.4, room=0.06),
    'corvin': dict(mix={'am_liam': 0.5, 'bm_fable': 0.5}, speed=1.0, down=1, room=0.06),
    'odile': dict(mix={'bf_lily': 1}, speed=1.0, down=0, room=0.06),
    'ivo': dict(mix={'am_eric': 0.6, 'bm_daniel': 0.4}, speed=1.05, down=0, room=0.06),
    'sorrel': dict(mix={'af_sky': 0.5, 'af_heart': 0.5}, speed=1.1, down=-0.5, room=0.06),
}


def lines():
    """Every line: its file name, who says it, and what they say."""
    for who, keys in json.load(open(os.path.join(HERE, 'src', 'script.json'))).items():
        for key, ways in keys.items():
            for i, text in enumerate(ways):
                yield f'{who}-{key}-{i}', who, text
    story = open(os.path.join(HERE, 'src', 'story.ts')).read()
    found = re.findall(r"brief: '((?:[^'\\]|\\.)*)', done: '((?:[^'\\]|\\.)*)'", story)
    assert len(found) == 15, len(found)
    for i, pair in enumerate(found):
        for what, text in zip(('brief', 'done'), pair):
            said = re.fullmatch(r'(?:Old )?(\w+): "(.*)"', text)
            who, words = (said[1].lower(), said[2]) if said else ('narrator', text)
            yield f'story-{i}-{what}', who, words


def echo(x, size, wet, seed=5):
    """The place they are talking in: a burst of noise that dies away, duller as it goes."""
    n = int(SR * 0.55 * size)
    rng = np.random.default_rng(seed)
    t = np.arange(n) / SR
    h = rng.standard_normal(n) * np.exp(-t * 6.5 / size)
    # dull it, more and more
    low, out = 0.0, np.empty(n)
    k = 0.55 * np.exp(-t * 2.0) + 0.06
    for i in range(n):
        low += (h[i] - low) * k[i]
        out[i] = low
    out[: int(SR * 0.012)] = 0
    out /= np.sqrt((out ** 2).sum())
    size_f = 1 << int(np.ceil(np.log2(len(x) + n)))
    y = np.fft.irfft(np.fft.rfft(x, size_f) * np.fft.rfft(out, size_f), size_f)[: len(x) + n]
    dry = np.concatenate([x, np.zeros(n)])
    return dry * (1 - wet * 0.4) + y * wet


def slower(x, k):
    """Played back at another speed: lower, and bigger with it."""
    at = np.arange(0, len(x) - 1, k)
    i = at.astype(int)
    f = at - i
    return x[i] * (1 - f) + x[i + 1] * f


def dress(x, c):
    down = c.get('down', 0)
    y = slower(x, 2 ** (-down / 12)) if down else x
    if c.get('under'):
        # an octave below, from the same throat, under the words
        spec = np.fft.rfft(y)
        f = np.fft.rfftfreq(len(y), 1 / SR)
        band = np.fft.irfft(spec * (f < 700), len(y))
        sign = np.sign(band)
        flips = np.cumsum((sign[1:] > 0) & (sign[:-1] <= 0))
        half = np.concatenate([[1.0], np.where(flips % 2 == 0, 1.0, -1.0)])
        sub = np.fft.irfft(np.fft.rfft(np.abs(band) * half) * (f < 220) , len(y))
        y = y + sub * c['under'] * (np.abs(y).max() / (np.abs(sub).max() + 1e-6))
    if c.get('grit'):
        # stone against stone, only while they are talking
        env = np.convolve(np.abs(y), np.ones(480) / 480, 'same')
        rough = np.tanh(y / (np.abs(y).max() + 1e-6) * (1 + 5 * c['grit'])) * np.abs(y).max()
        noise = np.random.default_rng(2).standard_normal(len(y))
        noise = np.convolve(noise, np.ones(9) / 9, 'same')
        y = y * (1 - 0.4 * c['grit']) + rough * 0.35 * c['grit'] + noise * env * 0.5 * c['grit']
    if c.get('twin'):
        # a second one of them, a hair later and not quite in tune
        pad = np.concatenate([np.zeros(int(SR * 0.028)), slower(y, 1.012)])
        pad = np.resize(pad, len(y)) if len(pad) > len(y) else np.concatenate([pad, np.zeros(len(y) - len(pad))])
        y = y + pad * c['twin']
    return echo(y, c.get('size', 1), c.get('room', 0.1))


def main():
    folder, only = sys.argv[1], sys.argv[2:]
    speaker = Kokoro(os.path.join(folder, 'kokoro-v1.0.onnx'), os.path.join(folder, 'voices-v1.0.bin'))
    os.makedirs(OUT, exist_ok=True)
    total = 0
    for name, who, text in lines():
        if only and not any(name.startswith(o) for o in only):
            continue
        c = CAST[who]
        style = sum(speaker.get_voice_style(v) * w for v, w in c['mix'].items())
        lang = 'en-gb' if max(c['mix'], key=c['mix'].get).startswith('b') else 'en-us'
        x, sr = speaker.create(text, voice=style.astype(np.float32), speed=c['speed'], lang=lang)
        assert sr == SR
        # no silence at either end
        loud = np.flatnonzero(np.abs(x) > 0.012 * np.abs(x).max())
        x = x[max(0, loud[0] - 240): loud[-1] + 1800].astype(np.float64)
        y = dress(x, c)
        fade = int(SR * 0.15)
        y[-fade:] *= np.linspace(1, 0, fade)
        pcm = (np.clip(y / np.abs(y).max() * 0.9, -1, 1) * 32767).astype('<i2').tobytes()
        path = os.path.join(OUT, f'{name}.mp3')
        # a radio engineer's hand on it: rumble out, words forward, evenly loud
        chain = 'highpass=f=60,equalizer=f=2900:t=q:w=1.1:g=3,acompressor=threshold=-20dB:ratio=3:attack=6:release=120:makeup=2,loudnorm=I=-17:TP=-1.5:LRA=7'
        subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 's16le', '-ar', str(SR), '-ac', '1', '-i', '-', '-af', chain, '-ar', str(SR), '-c:a', 'libmp3lame', '-b:a', '48k', path], input=pcm, check=True)
        total += os.path.getsize(path)
        print(f'{name:26} {len(y) / SR:5.1f} s  {text}')
    print(f'{total / 1e6:.2f} MB')


main()
