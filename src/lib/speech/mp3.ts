import { Mp3Encoder } from "@breezystack/lamejs";

/** 16-bit mono PCM (a WAV file, or raw samples as «audio/L16;rate=24000») → MP3 at 64 kbit/s: about 6× smaller. */
export function wavToMp3(audio: Buffer, mimeType: string): Buffer {
  let rate = Number(mimeType.match(/rate=(\d+)/)?.[1] ?? 24000);
  let pcm = audio;
  if (audio.toString("latin1", 0, 4) === "RIFF") {
    // walk the chunks: «data» is not always right after the header
    for (let at = 12; at + 8 <= audio.length; ) {
      const id = audio.toString("latin1", at, at + 4);
      const size = audio.readUInt32LE(at + 4);
      if (id === "fmt ") rate = audio.readUInt32LE(at + 12);
      if (id === "data") {
        pcm = audio.subarray(at + 8, Math.min(audio.length, at + 8 + size));
        break;
      }
      at += 8 + size + (size % 2);
    }
  }
  const samples = new Int16Array(pcm.length >> 1);
  for (let i = 0; i < samples.length; i++) samples[i] = pcm.readInt16LE(i * 2);
  const enc = new Mp3Encoder(1, rate, 64);
  const out: Buffer[] = [];
  for (let i = 0; i < samples.length; i += 1152) out.push(Buffer.from(enc.encodeBuffer(samples.subarray(i, i + 1152))));
  out.push(Buffer.from(enc.flush()));
  return Buffer.concat(out);
}
