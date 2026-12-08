import { extJson, extUser } from "@/lib/ext";
import { ask, extractJson } from "@/lib/ai";
import { runWithAi } from "@/lib/ai-context";
import { looksLikeInterview } from "@/lib/meeting";

/**
 * Meeting copilot (extension overlay): live notes for any meeting, and a suggested reply to the last thing said.
 * Drafts come only from the conversation and the meeting notes the person typed in, never from their resume.
 * Job interviews are the exception: if the call looks like one, drafting switches off (notes keep working), because
 * feeding someone answers during an interview misleads the employer.
 */
type Line = { who: "you" | "them"; text: string };

const NOTES = `You take meeting notes. From the transcript, write short, factual notes. Only what was said; never invent.
JSON only: {"points":["key point"],"decisions":["decision"],"actions":[{"who":"","what":"","when":""}],"questions":["open question"]}
At most 6 points, 4 decisions, 6 actions, 4 questions. "who" is "You" for the user's own commitments, else the name if said, else "Them". Empty arrays are fine.`;

const DRAFT = `You help someone reply well in a work meeting (client, team or sales call). Suggest what they could say next, in reply to the most recent thing the other side said.
Rules:
- Use only the conversation and the user's own meeting notes. Never invent facts, numbers, prices, dates or commitments; if a fact is needed and missing, say "[check: …]".
- Sound like a person talking: short sentences, plain words, no fillers, no buzzwords. 2 to 4 sentences.
- Add up to 3 short talking points they might also mention, and one clarifying question if useful.
JSON only: {"reply":"","points":[""],"ask":""}`;

export async function POST(req: Request) {
  const u = await extUser(req);
  if (!u) return extJson({ error: "Connect the extension to your Vantage account." }, 401);
  const body = (await req.json().catch(() => ({}))) as { lines?: Line[]; context?: string; want?: "notes" | "draft" };
  const lines = (Array.isArray(body.lines) ? body.lines : [])
    .filter((l) => l && (l.who === "you" || l.who === "them") && String(l.text || "").trim())
    .map((l) => ({ who: l.who, text: String(l.text).replace(/\s+/g, " ").trim().slice(0, 1500) }))
    .slice(-80);
  if (!lines.length) return extJson({ error: "Nothing transcribed yet." }, 400);
  const context = String(body.context || "").slice(0, 3000);
  const transcript = lines.map((l) => `${l.who === "them" ? "THEM" : "YOU"}: ${l.text}`).join("\n");
  const want = body.want === "draft" ? "draft" : "notes";

  if (want === "draft" && looksLikeInterview(transcript, context)) {
    return extJson({ paused: "interview", message: "This looks like a job interview, so reply drafting is off. Notes and the after-call debrief still work." });
  }

  const system = want === "draft" ? DRAFT : NOTES;
  const content = `${context ? `My notes for this meeting:\n${context}\n\n` : ""}Transcript so far:\n${transcript.slice(-24_000)}`;
  const out = await runWithAi({ feature: `meeting-${want}`, userId: u.user_id }, () =>
    ask(system, [{ role: "user", content }], 900, { model: "fast", feature: `meeting-${want}`, temperature: 0.3 }),
  );
  const clip = (s: unknown, n: number) => String(s ?? "").slice(0, n);
  if (want === "draft") {
    const d = extractJson<{ reply?: string; points?: string[]; ask?: string }>(out);
    if (!d?.reply) return extJson({ error: "No draft right now." }, 503);
    return extJson({ reply: clip(d.reply, 700), points: (d.points || []).slice(0, 3).map((p) => clip(p, 200)), ask: clip(d.ask, 200) });
  }
  const n = extractJson<{ points?: string[]; decisions?: string[]; actions?: { who?: string; what?: string; when?: string }[]; questions?: string[] }>(out);
  if (!n) return extJson({ error: "No notes right now." }, 503);
  return extJson({
    points: (n.points || []).slice(0, 6).map((p) => clip(p, 240)),
    decisions: (n.decisions || []).slice(0, 4).map((p) => clip(p, 240)),
    actions: (n.actions || []).slice(0, 6).map((a) => ({ who: clip(a.who, 40), what: clip(a.what, 200), when: clip(a.when, 60) })),
    questions: (n.questions || []).slice(0, 4).map((p) => clip(p, 240)),
    interview: looksLikeInterview(transcript, context),
  });
}
