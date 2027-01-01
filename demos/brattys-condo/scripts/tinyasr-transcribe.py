#!/usr/bin/env python3
"""Read a short English WAV and print a single JSON transcript."""

import json
from pathlib import Path
import subprocess
import sys
import wave


SAMPLE_RATE = 16_000
MAX_FRAMES = 15 * SAMPLE_RATE


def transcribe(wav_path):
    with wave.open(str(wav_path), "rb") as waveform:
        if waveform.getparams()[:3] != (1, 2, SAMPLE_RATE) or waveform.getcomptype() != "NONE":
            raise ValueError("Expected 16 kHz mono 16-bit PCM WAV.")
        frames = waveform.getnframes()
        if not 0 < frames <= MAX_FRAMES:
            raise ValueError("Recording must contain audio and be at most 15 seconds.")
        pcm = waveform.readframes(frames)
        if len(pcm) != frames * 2:
            raise ValueError("Recording is truncated.")

    base = Path(__file__).resolve().parent
    result = subprocess.run(
        [base / "tinyasr-decode", base / "en-ru-uk.tzf", base / "silero_vad.onnx"],
        input=pcm,
        capture_output=True,
        check=True,
        timeout=12,
    )
    parts = []
    for row in result.stdout.splitlines():
        for word in json.loads(row):
            if parts and not word.get("join", False):
                parts.append(" ")
            parts.append(word["text"])
    return "".join(parts)


def main():
    if len(sys.argv) != 2:
        print("Usage: tinyasr-transcribe FILE.wav", file=sys.stderr)
        return 2
    try:
        text = transcribe(sys.argv[1])
    except (wave.Error, EOFError, ValueError) as error:
        print(f"Invalid WAV or decoder response: {error}", file=sys.stderr)
        return 2
    except (OSError, subprocess.SubprocessError):
        print("TinyASR could not transcribe the recording.", file=sys.stderr)
        return 1
    print(json.dumps({"text": text}, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    sys.exit(main())
