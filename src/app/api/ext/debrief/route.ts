import { extJson, extUser } from "@/lib/ext";
import { ask, extractJson } from "@/lib/ai";
import { runWithAi } from "@/lib/ai-context";

/**
 * After a meeting ends, turn its transcript into a debrief: the questions that were asked, how each was answered,
 * what to strengthen next time, and a thank-you email to edit. Runs once the person presses "End" in the extension,
 * never during the call.
 */
type Line = { who: "you" | "them"; text: string };
type Debrief = {
  summary: string;
  questions: { question: string; answered: string; strength: "strong" | "ok" | "weak"; improve: string }[];
  wins: string[];
  strengthen: string[];
  email: { subject: string; body: string };
};

const SYSTEM = `You coach job candidates after interviews. You get the transcript of a call that has ended: lines from "them" (the interviewer side) and "you" (the candidate). Write a debrief the candidate can learn from before their next round.

Rules:
- Only use what is in the transcript. Never invent numbers, names, employers or facts.
- "questions": each real question the interviewer asked, in order (max 12), in the interviewer's words, tidied. "answered": one sentence on what the candidate actually said. "strength": strong, ok or weak, judged like a hiring manager (specific action, a result, clear ownership, concise). "improve": one concrete thing to do better next time (for example: name your own part, add the result you already mentioned elsewhere, cut it to 60 seconds). If the candidate did not answer, say so.
- "wins": up to 3 things that went well. "strengthen": up to 3 patterns to work on, most important first.
- "email": a short, warm thank-you email (90 to 140 words) that refers to one or two specific topics from the call. Plain text, no placeholders except [Name] for the interviewer if unknown.
- "summary": two sentences on how the call went overall.
- Plain, kind, direct language. No clichés.
Reply with JSON only: {"summary":"","questions":[{"question":"","answered":"","strength":"ok","improve":""}],"wins":[],"strengthen":[],"email":{"subject":"","body":""}}`;

export async function POST(req: Request) {
  const u = await extUser(req);
  if (!u) return extJson({ error: "Connect the extension to your Vantage account." }, 401);
  const body = (await req.json().catch(() => ({}))) as { lines?: Line[]; company?: string; role?: string; minutes?: number };
  const lines = (Array.isArray(body.lines) ? body.lines : [])
    .filter((l) => l && (l.who === "you" || l.who === "them") && String(l.text || "").trim())
    .map((l) => ({ who: l.who, text: String(l.text).replace(/\s+/g, " ").trim().slice(0, 2000) }));
  if (lines.length < 2) return extJson({ error: "Not enough was transcribed to write a debrief." }, 400);

  // Keep the most recent ~60k characters if a call ran very long.
  let transcript = lines.map((l) => `${l.who === "them" ? "THEM" : "YOU"}: ${l.text}`).join("\n");
  if (transcript.length > 60_000) transcript = transcript.slice(-60_000);
  const context = [
    u.profile?.full_name ? `Candidate: ${u.profile.full_name}` : "",
    body.role ? `Role: ${String(body.role).slice(0, 120)}` : "",
    body.company ? `Company: ${String(body.company).slice(0, 120)}` : "",
    body.minutes ? `Call length: about ${Math.round(Number(body.minutes))} minutes` : "",
  ].filter(Boolean).join("\n");

  const out = await runWithAi({ feature: "meeting-debrief", userId: u.user_id }, () =>
    ask(SYSTEM, [{ role: "user", content: `${context}\n\nTranscript:\n${transcript}` }], 3000, { model: "writer", feature: "meeting-debrief", temperature: 0.3 }),
  );
  const d = extractJson<Debrief>(out);
  if (!d || !Array.isArray(d.questions)) return extJson({ error: "The debrief couldn't be written right now. Your transcript is saved; try again in a minute." }, 503);
  const clip = (s: unknown, n: number) => String(s ?? "").slice(0, n);
  return extJson({
    summary: clip(d.summary, 600),
    questions: d.questions.slice(0, 12).map((q) => ({
      question: clip(q.question, 400),
      answered: clip(q.answered, 400),
      strength: q.strength === "strong" || q.strength === "weak" ? q.strength : "ok",
      improve: clip(q.improve, 400),
    })),
    wins: (d.wins || []).slice(0, 3).map((w) => clip(w, 300)),
    strengthen: (d.strengthen || []).slice(0, 3).map((w) => clip(w, 300)),
    email: { subject: clip(d.email?.subject, 160), body: clip(d.email?.body, 2000) },
  });
}
