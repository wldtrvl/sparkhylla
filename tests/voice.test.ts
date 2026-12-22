import { describe, expect, it } from "vitest";
import { wavToMp3 } from "@/lib/speech/mp3";
import { pickVoice, serverChunks, speechChunks } from "@/lib/voice";

const v = (name: string, lang: string) => ({ name, lang });

describe("browser voice", () => {
  it("skips macOS joke and robotic voices and takes a natural American one", () => {
    const mac = [v("Albert", "en-US"), v("Bad News", "en-US"), v("Daniel", "en-GB"), v("Eddy (English (United States))", "en-US"), v("Samantha", "en-US"), v("Zarvox", "en-US"), v("Nora", "nb-NO")];
    expect(pickVoice(mac, "en")?.name).toBe("Samantha");
    expect(pickVoice(mac, "no")?.name).toBe("Nora");
  });
  it("prefers premium and natural voices", () => {
    expect(pickVoice([v("Samantha", "en-US"), v("Ava (Premium)", "en-US")], "en")?.name).toBe("Ava (Premium)");
    expect(pickVoice([v("Microsoft Zira - English (United States)", "en-US"), v("Microsoft Aria Online (Natural) - English (United States)", "en-US")], "en")?.name).toMatch(/Aria/);
  });
  it("falls back to another English voice rather than a joke one, and to none at all", () => {
    expect(pickVoice([v("Albert", "en-US"), v("Daniel", "en-GB")], "en")?.name).toBe("Daniel");
    expect(pickVoice([v("Albert", "en-US"), v("Zarvox", "en-US")], "en")).toBeNull();
    expect(pickVoice([], "no")).toBeNull();
  });
  it("on Chrome for Windows takes Google US English over the old Microsoft voices", () => {
    const chromeWin = [
      v("Microsoft David - English (United States)", "en-US"),
      v("Microsoft Mark - English (United States)", "en-US"),
      v("Microsoft Zira - English (United States)", "en-US"),
      v("Microsoft Jon - Norwegian (Bokmål)", "nb-NO"),
      v("Google Deutsch", "de-DE"),
      v("Google US English", "en-US"),
      v("Google UK English Female", "en-GB"),
    ];
    expect(pickVoice(chromeWin, "en")?.name).toBe("Google US English");
    expect(pickVoice(chromeWin, "no")?.name).toBe("Microsoft Jon - Norwegian (Bokmål)");
  });
  it("speaks a sentence at a time, cutting long sentences at commas", () => {
    expect(speechChunks("Det var en gang en mann. Han bodde i skogen!")).toEqual(["Det var en gang en mann.", "Han bodde i skogen!"]);
    const long = Array.from({ length: 12 }, (_, i) => `part number ${i} of a very long sentence`).join(", ") + ".";
    const parts = speechChunks(long, 120);
    expect(parts.length).toBeGreaterThan(3);
    expect(parts.every((p) => p.length <= 120)).toBe(true);
    expect(parts.join(" ")).toBe(long);
  });
  it("sends the first sentence alone to the server voice, then groups", () => {
    expect(serverChunks("vold")).toEqual(["vold"]);
    expect(serverChunks("Hei! Så hyggelig å se deg i dag. Jeg elsker dyr, og hjemme har jeg katt. Har du kjæledyr?")).toEqual(["Hei! Så hyggelig å se deg i dag.", "Jeg elsker dyr, og hjemme har jeg katt. Har du kjæledyr?"]);
    const long = Array.from({ length: 30 }, (_, i) => `Dette er setning nummer ${i} i en lang tekst.`).join(" ");
    expect(serverChunks(long).join(" ")).toBe(long);
    expect(serverChunks(long).every((c) => c.length <= 320)).toBe(true);
  });
  it("turns Gemini's WAV into MP3", () => {
    const pcm = Buffer.alloc(24000 * 2);
    for (let i = 0; i < 24000; i++) pcm.writeInt16LE(Math.round(8000 * Math.sin(i / 10)), i * 2);
    const h = Buffer.alloc(44);
    h.write("RIFF", 0); h.writeUInt32LE(36 + pcm.length, 4); h.write("WAVEfmt ", 8); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22);
    h.writeUInt32LE(24000, 24); h.writeUInt32LE(48000, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34); h.write("data", 36); h.writeUInt32LE(pcm.length, 40);
    const mp3 = wavToMp3(Buffer.concat([h, pcm]), "audio/wav");
    expect(mp3[0]).toBe(0xff); // MPEG frame sync
    expect(mp3.length).toBeGreaterThan(4000);
    expect(mp3.length).toBeLessThan(pcm.length / 4);
    expect(wavToMp3(pcm, "audio/L16;rate=24000").length).toBeGreaterThan(4000);
  });
});
