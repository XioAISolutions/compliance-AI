import { execFile } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

const SAMPLE_RATE = 16_000;
const MAX_BYTES = 12 * SAMPLE_RATE * 2;
export const SPEECH_BODY_LIMIT = Math.ceil(MAX_BYTES / 3) * 4 + 100;
const run = promisify(execFile);

export function decodeSpeech(audio) {
  if (typeof audio !== "string" || audio.length > SPEECH_BODY_LIMIT - 100
    || audio.length % 4 || !/^[a-z0-9+/]+={0,2}$/i.test(audio)) {
    throw Object.assign(new Error("Record up to 12 seconds of speech."), { status: 400 });
  }
  const pcm = Buffer.from(audio, "base64");
  if (pcm.length < SAMPLE_RATE / 2 || pcm.length > MAX_BYTES || pcm.length % 2) {
    throw Object.assign(new Error("Record between a quarter second and 12 seconds of speech."), { status: 400 });
  }
  return pcm;
}

function wavHeader(length) {
  const header = Buffer.alloc(44);
  header.write("RIFF", 0);
  header.writeUInt32LE(36 + length, 4);
  header.write("WAVEfmt ", 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20); // PCM
  header.writeUInt16LE(1, 22); // Mono
  header.writeUInt32LE(SAMPLE_RATE, 24);
  header.writeUInt32LE(SAMPLE_RATE * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36);
  header.writeUInt32LE(length, 40);
  return header;
}

export async function transcribeSpeech(pcm, executable) {
  const dir = await mkdtemp(join(tmpdir(), "grace-speech-"));
  try {
    const path = join(dir, "clip.wav");
    await writeFile(path, Buffer.concat([wavHeader(pcm.length), pcm]), { mode: 0o600 });
    const { stdout } = await run(executable, [path], { timeout: 15_000, maxBuffer: 16_000 });
    const result = JSON.parse(stdout);
    if (typeof result?.text !== "string") throw new Error("Missing transcript");
    return result.text.trim().slice(0, 1200);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
