import type { NextRequest } from "next/server";
import { json, loadUserContext } from "@/lib/server-user";
import { runWithAi } from "@/lib/ai-context";
import { ask, extractJson } from "@/lib/ai";
import { resumeText } from "@/lib/ats";
import { quickCheck, type Feedback } from "@/lib/resume/practice";
import { repairResume } from "@/lib/resume/repair";
import type { ResumeContent } from "@/lib/types";

export const maxDuration = 60;

/**
 * Interview practice (before the interview, inside Vantage). Two jobs:
 *  - feedback on an answer the person just practised, with a stronger spoken version;
 *  - a model spoken answer to rehearse, when they haven't answered yet.
 * Stronger versions use only facts on the person's resume or in what they said. Nothing is invented.
 */
const SYSTEM = `You are an interview coach helping a candidate rehearse BEFORE an interview. You get their resume, the role, one interview question and (maybe) the answer they just practised out loud.

Return JSON only: {"score":0,"worked":[""],"missing":[""],"spoken":""}
- "score": 1 to 10, judged like a hiring manager: answers the question, clear ownership ("I did"), a concrete result, concise, confident. If there is no answer, use 0.
- "worked": up to 3 specific things that were good in their answer (empty if no answer).
- "missing": up to 3 specific fixes, most important first (for no answer: what a strong answer must cover).
- "spoken": the strongest version of the answer for them to rehearse, written to be SAID aloud:
  - 110 to 160 words, about a minute. Short sentences. Contractions. First person. Plain words.
  - Shape: the situation in one line, what they did themselves, the result. For "tell me about yourself": present role or focus, two proof points, why this role.
  - One or two real numbers at most. End on the result or the reason, then stop.
  - No fillers, no hedges, no clichés ("passionate", "team player", "results-driven").
  - Use ONLY facts from the resume or from their own answer. Never invent employers, numbers, tools or outcomes. Keep credit honest ("contributed to" stays "contributed to"). If a needed fact is missing, write [add: what is missing].
  - Keep their own phrasing where it was good, so it still sounds like them.`;

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await loadUserContext();
  if (!ctx) return json({ error: "Log in first." }, 401);
  const { id } = await params;
  const { data: r } = await ctx.supabase.from("resumes").select("id,content").eq("id", id).maybeSingle();
  if (!r) return json({ error: "Not found" }, 404);
  const body = (await req.json().catch(() => ({}))) as { question?: string; answer?: string; target?: string; company?: string };
  const question = String(body.question || "").trim().slice(0, 400);
  const answer = String(body.answer || "").replace(/\s+/g, " ").trim().slice(0, 4000);
  if (!question) return json({ error: "Pick a question first." }, 400);
  const resume = resumeText(repairResume(r.content as ResumeContent)).slice(0, 9000);
  const role = [String(body.target || "").slice(0, 120), String(body.company || "").slice(0, 120)].filter(Boolean).join(" at ");

  const out = await runWithAi({ feature: "interview-practice", userId: ctx.user.id }, () =>
    ask(SYSTEM, [{ role: "user", content: `Role: ${role || "not given"}\n\nQuestion: ${question}\n\nTheir practised answer: ${answer || "(none yet — write the model answer to rehearse)"}\n\nResume:\n${resume}` }], 1200, { model: "writer", feature: "interview-practice", temperature: 0.4 }),
  );
  const d = extractJson<{ score?: number; worked?: string[]; missing?: string[]; spoken?: string }>(out);
  const quick = quickCheck(answer);
  if (!d?.spoken) {
    // The AI isn't available: honest rule-based feedback, and no invented model answer.
    const fb: Feedback = { score: answer ? quick.score : 0, worked: answer ? quick.worked : [], missing: answer ? quick.missing : ["The model answer needs the AI writer, which isn't responding right now. Practise your own version and get the quick checks."], spoken: "", ai: false };
    return json(fb);
  }
  const clip = (s: unknown, n: number) => String(s ?? "").slice(0, n);
  const fb: Feedback = {
    score: answer ? Math.max(1, Math.min(10, Math.round(Number(d.score || quick.score) * 10) / 10)) : 0,
    worked: answer ? (d.worked || []).slice(0, 3).map((x) => clip(x, 220)) : [],
    missing: (d.missing || []).slice(0, 3).map((x) => clip(x, 220)),
    spoken: clip(d.spoken, 1400),
    ai: true,
  };
  return json(fb);
}
