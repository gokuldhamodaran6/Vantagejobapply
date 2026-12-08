import { extJson, extUser } from "@/lib/ext";
import { transcribeAudio } from "@/lib/ai";
import { runWithAi } from "@/lib/ai-context";

/**
 * Meeting transcript: the extension sends a few seconds of the meeting tab's audio (16 kHz WAV) and gets back the
 * words spoken. Transcription only: nothing here answers, summarises or suggests what to say. Audio is not stored.
 */
const last = new Map<string, number>();
const MAX_B64 = 1_600_000; // about 25 s of 16 kHz mono WAV

export async function POST(req: Request) {
  const u = await extUser(req);
  if (!u) return extJson({ error: "Connect the extension to your Vantage account." }, 401);
  const now = Date.now();
  if (now - (last.get(u.user_id) || 0) < 1200) return extJson({ error: "Too many requests" }, 429);
  last.set(u.user_id, now);
  const body = (await req.json().catch(() => ({}))) as { audio?: string };
  const audio = String(body.audio || "");
  if (!audio || audio.length > MAX_B64 || !/^[A-Za-z0-9+/=]+$/.test(audio.slice(0, 200))) return extJson({ error: "Send a short WAV clip" }, 400);
  const text = await runWithAi({ feature: "meeting-listen", userId: u.user_id }, () => transcribeAudio(audio, "audio/wav", { feature: "meeting-listen" }));
  if (text === null) return extJson({ error: "Transcription is unavailable right now." }, 503);
  return extJson({ text: text.slice(0, 4000) });
}
