"use client";
import Link from "next/link";
import { use, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { ArrowLeft, Check, Loader2, Mic, RotateCcw, Sparkles, Square, Volume2 } from "lucide-react";
import type { InterviewKit } from "@/lib/resume/interview";
import { quickCheck, type Feedback } from "@/lib/resume/practice";

/**
 * Practice out loud, before the interview. Pick a question, answer it into the microphone (or type), and get
 * feedback plus a stronger spoken version built only from your resume. Rehearse until it's yours.
 * Best answers and scores are kept in this browser.
 */
type Saved = Record<string, { best: number; tries: number; spoken: string }>;
type Rec = { start: () => void; stop: () => void; continuous: boolean; interimResults: boolean; lang: string; onresult: ((e: { resultIndex: number; results: { isFinal: boolean; 0: { transcript: string } }[] & { length: number } }) => void) | null; onend: (() => void) | null; onerror: ((e: { error: string }) => void) | null };

const OPENERS = [
  { group: "opener", q: "Tell me about yourself.", tip: "Present focus, two proof points, why this role. About a minute." },
  { group: "opener", q: "Why do you want this role?", tip: "What the job needs, matched to what you've done." },
];
const GROUP_NAME: Record<string, string> = { opener: "Openers", resume: "From your resume", posting: "For this role", company: "What this employer screens for", behavioral: "Behavioral" };

export default function PracticePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const sp = useSearchParams();
  const q = sp.get("job") ? `job=${sp.get("job")}` : sp.get("role") ? `role=${sp.get("role")}` : "";
  const storeKey = `vantage:practice:${id}:${q}`;
  const [kit, setKit] = useState<InterviewKit | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [cur, setCur] = useState(0);
  const [answer, setAnswer] = useState("");
  const [interim, setInterim] = useState("");
  const [recording, setRecording] = useState(false);
  const [secs, setSecs] = useState(0);
  const [busy, setBusy] = useState<"" | "feedback" | "model">("");
  const [fb, setFb] = useState<Feedback | null>(null);
  const [saved, setSaved] = useState<Saved>({});
  const [micNote, setMicNote] = useState("");
  const rec = useRef<Rec | null>(null);
  const wantRec = useRef(false);

  useEffect(() => {
    fetch(`/api/resume/${id}/interview?${q}`).then(async (r) => {
      const d = await r.json().catch(() => ({}));
      if (!r.ok) setErr(d.error || "Couldn't load your questions.");
      else setKit(d.kit);
    }).catch(() => setErr("Couldn't load your questions."));
    try { setSaved(JSON.parse(localStorage.getItem(storeKey) || "{}")); } catch { /* fresh start */ }
  }, [id, q, storeKey]);
  useEffect(() => {
    if (!recording) return;
    const t = setInterval(() => setSecs((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [recording]);

  const questions = useMemo(() => [...OPENERS, ...(kit?.questions || []).map((x) => ({ group: x.group as string, q: x.q, tip: x.tip }))], [kit]);
  const item = questions[cur];
  const live = quickCheck(`${answer} ${interim}`);
  const practised = questions.filter((x) => saved[x.q]).length;
  const ready = questions.filter((x) => (saved[x.q]?.best || 0) >= 7).length;

  function pick(i: number) {
    stop();
    setCur(i);
    setAnswer("");
    setInterim("");
    setSecs(0);
    setFb(null);
  }
  function start() {
    const SR = (window as unknown as { SpeechRecognition?: new () => Rec; webkitSpeechRecognition?: new () => Rec }).SpeechRecognition || (window as unknown as { webkitSpeechRecognition?: new () => Rec }).webkitSpeechRecognition;
    if (!SR) return setMicNote("This browser can't transcribe speech. Use Chrome, or type your answer below.");
    setMicNote("");
    setFb(null);
    const r = new SR();
    r.continuous = true;
    r.interimResults = true;
    r.lang = navigator.language || "en-US";
    r.onresult = (e) => {
      let tmp = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const t = e.results[i][0].transcript.trim();
        if (e.results[i].isFinal) setAnswer((a) => `${a} ${t}`.trim());
        else tmp += ` ${t}`;
      }
      setInterim(tmp.trim());
    };
    r.onerror = (e) => { if (e.error === "not-allowed") { setMicNote("Allow the microphone for this site, then press Start again."); wantRec.current = false; setRecording(false); } };
    r.onend = () => { if (wantRec.current) try { r.start(); } catch { /* already running */ } };
    rec.current = r;
    wantRec.current = true;
    setRecording(true);
    try { r.start(); } catch { /* already running */ }
  }
  function stop() {
    wantRec.current = false;
    try { rec.current?.stop(); } catch { /* not running */ }
    setRecording(false);
    setInterim("");
  }
  async function ask(mode: "feedback" | "model") {
    if (!item) return;
    stop();
    setBusy(mode);
    const r = await fetch(`/api/resume/${id}/interview/practice`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ question: item.q, answer: mode === "feedback" ? answer : "", target: kit?.target, company: kit?.company }) }).catch(() => null);
    const d = (r ? await r.json().catch(() => null) : null) as (Feedback & { error?: string }) | null;
    setBusy("");
    if (!r?.ok || !d) return setMicNote(d?.error || "Couldn't get feedback. Try again.");
    setFb(d);
    if (mode === "feedback" || d.spoken) {
      const old = saved[item.q];
      const next = { ...saved, [item.q]: { best: Math.max(old?.best || 0, mode === "feedback" ? d.score : 0), tries: (old?.tries || 0) + (mode === "feedback" ? 1 : 0), spoken: d.spoken || old?.spoken || "" } };
      setSaved(next);
      try { localStorage.setItem(storeKey, JSON.stringify(next)); } catch { /* storage full or blocked */ }
    }
  }
  function listen(text: string) {
    try {
      speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text.replace(/\[[^\]]*\]/g, ""));
      u.rate = 0.98;
      speechSynthesis.speak(u);
    } catch { /* no speech synthesis */ }
  }

  if (err) return <div className="card p-6"><p className="font-semibold">{err}</p><Link href={`/app/resumes/${id}/interview?${q}`} className="mt-3 inline-block font-semibold text-brand-ink">← Interview kit</Link></div>;
  const mmss = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
  const script = fb?.spoken || (item && saved[item.q]?.spoken) || "";

  return (
    <div className="mx-auto max-w-[1240px]">
      <div className="mb-5 flex flex-wrap items-end gap-4">
        <div className="min-w-0 flex-1">
          <Link href={`/app/resumes/${id}/interview?${q}`} className="inline-flex items-center gap-1 text-[13px] font-semibold text-brand-ink"><ArrowLeft size={14} /> Interview kit</Link>
          <h1 className="mt-1.5 text-2xl font-bold">Practice out loud{kit ? ` · ${kit.target}${kit.company ? `, ${kit.company}` : ""}` : ""}</h1>
          <p className="mt-1 max-w-3xl text-sm text-muted">Answer each question the way you would in the room. You get feedback and a stronger spoken version built only from your resume. Rehearse it until the words are yours, so on the day you need nothing on screen.</p>
        </div>
        {kit && (
          <div className="card min-w-[220px] p-4">
            <p className="text-[13px] font-semibold text-muted">Readiness</p>
            <p className="mt-0.5 text-2xl font-bold">{questions.length ? Math.round((ready / questions.length) * 100) : 0}%</p>
            <div className="mt-2 h-2 overflow-hidden rounded-full bg-line-2"><div className="h-full rounded-full bg-brand" style={{ width: `${questions.length ? (ready / questions.length) * 100 : 0}%` }} /></div>
            <p className="mt-1.5 text-[12.5px] text-muted">{ready} of {questions.length} answers at 7+ · {practised} practised</p>
          </div>
        )}
      </div>

      {!kit ? (
        <div className="grid gap-5 lg:grid-cols-[320px_1fr]"><div className="skeleton h-[520px]" /><div className="skeleton h-[520px]" /></div>
      ) : (
        <div className="grid gap-5 lg:grid-cols-[minmax(0,320px)_minmax(0,1fr)]">
          <nav aria-label="Questions" className="card max-h-[70vh] overflow-auto p-2 lg:sticky lg:top-4 lg:self-start">
            {questions.map((x, i) => {
              const s = saved[x.q];
              const head = i === 0 || questions[i - 1].group !== x.group;
              return (
                <div key={`${x.group}-${x.q}`}>
                  {head && <p className="px-3 pb-1 pt-3 text-[12px] font-semibold uppercase tracking-wide text-muted">{GROUP_NAME[x.group] || x.group}</p>}
                  <button type="button" onClick={() => pick(i)} aria-current={i === cur ? "true" : undefined} className={`flex w-full items-start gap-2 rounded-xl px-3 py-2.5 text-left text-[14px] ${i === cur ? "bg-brand-tint font-semibold" : "hover:bg-canvas"}`}>
                    <span className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-bold ${s?.best >= 7 ? "bg-green text-white" : s ? "bg-[#fff0d9] text-[#8a4b00]" : "bg-line-2 text-ink-2"}`}>{s?.best >= 7 ? <Check size={12} /> : s?.tries ? Math.round(s.best) : ""}</span>
                    <span className="min-w-0 flex-1">{x.q}</span>
                  </button>
                </div>
              );
            })}
          </nav>

          <div className="min-w-0 space-y-5">
            <section className="card p-6">
              <p className="text-[13px] font-semibold text-muted">Question {cur + 1} of {questions.length}</p>
              <h2 className="mt-1 text-xl font-bold">{item?.q}</h2>
              {item?.tip && <p className="mt-1.5 text-sm text-muted">{item.tip}</p>}

              <div className="mt-5 flex flex-wrap items-center gap-3">
                {recording ? (
                  <button type="button" className="btn-primary min-h-11" onClick={stop}><Square size={15} /> Stop · {mmss(secs)}</button>
                ) : (
                  <button type="button" className="btn-primary min-h-11" onClick={start}><Mic size={16} /> {answer ? "Keep answering" : "Start answering"}</button>
                )}
                <button type="button" className="btn-secondary min-h-11" onClick={() => ask("feedback")} disabled={!!busy || live.words < 8}>{busy === "feedback" ? <Loader2 size={15} className="animate-spin" /> : <Sparkles size={15} />} Get feedback</button>
                {answer && <button type="button" className="btn-ghost min-h-11" onClick={() => pick(cur)}><RotateCcw size={15} /> Start over</button>}
                {!answer && !script && <button type="button" className="btn-ghost min-h-11" onClick={() => ask("model")} disabled={!!busy}>{busy === "model" ? <Loader2 size={15} className="animate-spin" /> : null} Show me a strong answer first</button>}
              </div>
              {micNote && <p className="mt-3 text-sm text-[#b42318]" role="status">{micNote}</p>}

              <label htmlFor="ans" className="mt-5 block text-[13px] font-semibold">Your answer {recording && <span className="font-normal text-muted">· listening…</span>}</label>
              <textarea id="ans" value={interim ? `${answer} ${interim}`.trim() : answer} onChange={(e) => { setAnswer(e.target.value); setInterim(""); }} readOnly={recording} rows={6} placeholder="Press Start answering and speak, or type here." className="mt-1.5 w-full rounded-xl border border-line bg-white p-3 text-[15px] leading-relaxed" />
              <div className="mt-2 flex flex-wrap gap-2 text-[12.5px]">
                <span className="rounded-full bg-canvas px-2.5 py-1">{live.words} words · about {mmss(live.seconds)}</span>
                <span className={`rounded-full px-2.5 py-1 ${live.fillers > 2 ? "bg-[#fdecec] text-[#b42318]" : "bg-canvas"}`}>Fillers {live.fillers}</span>
                <span className={`rounded-full px-2.5 py-1 ${live.hasNumber ? "bg-[#e7f6ee] text-[#14975a]" : "bg-canvas"}`}>{live.hasNumber ? "Has a number" : "No number yet"}</span>
                <span className={`rounded-full px-2.5 py-1 ${live.ownsIt ? "bg-[#e7f6ee] text-[#14975a]" : "bg-canvas"}`}>{live.ownsIt ? "Clear on your part" : "Say what you did"}</span>
              </div>
            </section>

            {fb && fb.score > 0 && (
              <section className="card p-6" aria-live="polite">
                <div className="flex flex-wrap items-baseline gap-3">
                  <p className="text-3xl font-bold">{fb.score}<span className="text-base font-semibold text-muted"> / 10</span></p>
                  {item && saved[item.q]?.tries > 1 && <p className="text-sm text-muted">Best so far {saved[item.q].best} · try {saved[item.q].tries}</p>}
                  {!fb.ai && <p className="text-sm text-muted">Quick checks only: the AI coach isn&apos;t responding right now.</p>}
                </div>
                <div className="mt-4 grid gap-5 sm:grid-cols-2">
                  <div><p className="text-[13px] font-semibold text-[#14975a]">What worked</p><ul className="mt-1.5 space-y-1.5 text-[14.5px]">{(fb.worked.length ? fb.worked : ["Keep going: answer in full first."]).map((x) => <li key={x} className="flex gap-2"><Check size={15} className="mt-0.5 shrink-0 text-[#14975a]" />{x}</li>)}</ul></div>
                  <div><p className="text-[13px] font-semibold text-[#b4520a]">Fix next</p><ul className="mt-1.5 space-y-1.5 text-[14.5px]">{fb.missing.map((x) => <li key={x} className="flex gap-2"><span className="mt-0.5 shrink-0 font-bold text-[#b4520a]">→</span>{x}</li>)}</ul></div>
                </div>
              </section>
            )}

            {script && (
              <section className="card border-brand/30 p-6">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div><p className="font-semibold">Say it like this</p><p className="text-[13px] text-muted">About {mmss(quickCheck(script).seconds)} · from your resume only · fill any [add: …] yourself</p></div>
                  <button type="button" className="btn-ghost min-h-10 text-[13px]" onClick={() => listen(script)}><Volume2 size={15} /> Hear it</button>
                </div>
                <p className="mt-3 whitespace-pre-wrap rounded-xl bg-brand-tint p-4 text-[16px] leading-[1.7]">{script}</p>
                <p className="mt-3 text-sm text-muted">Read it aloud twice, then press Start over and say it without looking. Repeat until you score 7 or more.</p>
              </section>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
