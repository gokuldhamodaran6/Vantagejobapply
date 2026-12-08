import type { ResumeContent } from "@/lib/types";

/**
 * Meeting copilot helpers. Reply drafting is for everyday work meetings; when a call looks like a job interview,
 * drafting switches off (feeding a candidate answers misleads the employer). Two signals are needed, so a single
 * mention of "candidate" in a sales call doesn't trip it.
 */
const INTERVIEW = [
  /\btell me about yourself\b/i, /\bwhy (do you want|are you interested in) (this|the) (role|job|position)\b/i, /\bwalk me through your (resume|cv|background)\b/i,
  /\b(your|the) (greatest|biggest) (strength|weakness)\b/i, /\bwhere do you see yourself\b/i, /\bwhy should we hire you\b/i,
  /\b(this|the|our) interview\b/i, /\binterview(ing|er)?\b.*\b(role|position|candidate)\b/i, /\bsalary expectations?\b/i,
  /\btell me about a time (when )?you\b/i, /\b(hiring manager|recruiter|candidate)\b/i, /\bnotice period\b/i, /\bsponsorship\b.*\b(require|need)\b/i,
  /\b(in|for|of) (this|the) (role|position|job)\b/i, /\bwhat does success (look like|mean)\b/i, /\bsuccess in (this|the) (role|position|job)\b/i,
  /\byour (experience|background|resume|cv|previous (role|job)|current (role|job)|career)\b/i, /\b(strengths?|weakness(es)?)\b/i,
  /\bwalk me through (your|how you)\b/i, /\bwhy (do you want to|would you like to|did you apply to) (work|join|apply)\b/i, /\bwhy (are you|did you) (leaving|leave)\b/i, /\bdo you have (any )?questions for (me|us)\b/i,
];
/** Classic interview questions: any one of these on its own means the call is an interview. */
const STRONG = [
  /\btell me (a little |a bit )?about yourself\b/i, /\bwhy should we hire you\b/i, /\bwalk me through your (resume|cv|background|experience)\b/i,
  /\b(your|the) (greatest|biggest) (strength|weakness)\b/i, /\bwhere do you see yourself\b/i, /\bsalary expectations?\b/i,
  /\btell me about a time (when )?you\b/i, /\bwhy (do you want|are you interested in) (this|the) (role|job|position)\b/i, /\bwhat does success in this (role|position|job)\b/i,
];
export function looksLikeInterview(text: string, context = "") {
  if (STRONG.some((r) => r.test(text))) return true;
  const hits = INTERVIEW.filter((r) => r.test(text)).length + (/\binterview\b/i.test(context) ? 2 : 0);
  return hits >= 2;
}


/* ---------- Interview mode: answers about you, from your resume ---------- */
/** Questions about the person themselves: their background, experience, choices and stories. */
const ABOUT_YOU = [
  /\btell (me|us) (a little |a bit |more )?about (yourself|you)\b/i, /\bintroduce yourself\b/i,
  /\bwalk (me|us) through (your|how you)\b/i, /\b(tell|share with) (me|us) about (a time|a situation|a project|your)\b/i,
  /\bdescribe (a|your|the) (time|situation|project|role|experience|biggest|most|day)\b/i, /\bgive (me|us) an example of (a time|when|how) you\b/i,
  /\byour (experience|background|current (role|job|position)|previous (role|job)|last (role|job)|career|resume|cv|strengths?|weakness(es)?|greatest|biggest|proudest|achievements?|accomplishments?|responsibilities|day[- ]to[- ]day|role at)\b/i,
  /\bwhy (did|are|were) you (leave|leaving|looking|move|moving|switch|change)\b/i, /\bwhy (do|would) you want (this|the|to)\b/i, /\bwhy (are you interested|did you apply|this (role|company|position))\b/i,
  /\bwhat (do|did) you (do|work on|handle) (at|in|for)\b/i, /\bwhat (are|were) you (most )?proud\b/i, /\bhow many years\b/i,
  /\bhave you (ever )?(worked|used|led|managed|built|handled|done)\b/i, /\bwhat (have|did) you (built|achieved|learned|led|delivered)\b/i,
  /\bwhy should we hire you\b/i, /\bwhere do you see yourself\b/i, /\bwhat makes you (a good fit|the right|qualified)\b/i, /\bwhat would your (manager|colleagues|team) say\b/i,
];
/** Tests of knowledge or skill on the spot: never answered for the person during an interview. */
const ON_THE_SPOT = [
  /\bhow would you (design|build|implement|solve|approach|architect|calculate|estimate|code|write)\b/i, /\bwhat is (a|an|the) [a-z]/i, /\bwhat('s| is) the difference between\b/i,
  /\b(write|code|implement) (a|an|the|some) (function|query|program|algorithm|class|script)\b/i, /\bexplain (how|what|why) (a|an|the|[a-z]+ )?(works?|is)\b/i,
  /\b(complexity|big[- ]o|time complexity)\b/i, /\bsolve (this|the following)\b/i,
];

/** The last thing the other side said, trimmed to its question (the last two sentences). */
export function lastQuestion(lines: { who: string; text: string }[]) {
  const l = [...lines].reverse().find((x) => x.who === "them");
  if (!l) return "";
  return l.text.split(/(?<=[.?!])\s+/).slice(-2).join(" ").trim().slice(0, 600);
}

/** True when the question is about the person (their resume can answer it) and isn't an on-the-spot test. */
export function aboutYou(question: string) {
  const q = question.trim();
  if (!q || ON_THE_SPOT.some((r) => r.test(q))) return false;
  // Any question put to the person ("what is your professional experience?") is about them.
  return ABOUT_YOU.some((r) => r.test(q)) || /\b(you|your|yourself|you've|you're)\b/i.test(q);
}

/** The resume as plain facts for the answer writer: roles with dates, bullets, skills, education. */
export function resumeFacts(c: ResumeContent) {
  const out: string[] = [];
  if (c.name) out.push(`Name: ${c.name}`);
  if (c.headline) out.push(`Headline: ${c.headline}`);
  if (c.location) out.push(`Location: ${c.location}`);
  if (c.summary) out.push(`Summary: ${c.summary}`);
  for (const e of c.experience || []) {
    out.push(`\n${e.title} at ${e.company}${e.start || e.end ? ` (${[e.start, e.end || "present"].filter(Boolean).join(" to ")})` : ""}`);
    for (const b of e.bullets || []) out.push(`- ${b}`);
  }
  for (const p of c.projects || []) {
    out.push(`\nProject: ${p.name}${p.tech ? ` (${p.tech})` : ""}`);
    for (const b of p.bullets || []) out.push(`- ${b}`);
  }
  if (c.skills?.length) out.push(`\nSkills: ${c.skills.map((g) => `${g.group}: ${g.items.join(", ")}`).join("; ")}`);
  for (const e of c.education || []) out.push(`Education: ${e.degree}, ${e.school}${e.end ? ` (${e.end})` : ""}${e.details ? `. ${e.details}` : ""}`);
  for (const x of [...(c.certifications || []), ...(c.awards || [])]) out.push(`Also: ${x}`);
  return out.join("\n").slice(0, 10_000);
}

const STOP = new Set("a an the and or of to in on for with at by from your you me us about tell what how why when where have has did do does was were is are that this time can could would will my our".split(" "));
const words = (s: string) => s.toLowerCase().match(/[a-z0-9+#.]{3,}/g)?.filter((w) => !STOP.has(w)) || [];
/** "Led the pricing review" -> "I led the pricing review". Lines that don't start with a verb stay as they are. */
const firstPerson = (b: string) => {
  const t = b.trim().replace(/\.$/, "");
  const [w] = t.split(" ");
  return /^[A-Z][a-z]+(ed|t|ew|ought|ilt|an|on|ade)$/.test(w) ? `I ${w.toLowerCase()}${t.slice(w.length)}.` : `${t}.`;
};

/**
 * When the AI is down: the answer is built only from lines on the resume, word for word. "Tell me about yourself"
 * gets the summary, the current role and its two strongest lines; other questions get the lines that match best.
 */
export function resumeFallback(c: ResumeContent, question: string) {
  const roles = (c.experience || []).filter((e) => e.title && e.company);
  type Role = (typeof roles)[number];
  const bullets: { b: string; role: Role | null }[] = roles.flatMap((e) => (e.bullets || []).map((b): { b: string; role: Role | null } => ({ b, role: e }))).concat((c.projects || []).flatMap((p) => (p.bullets || []).map((b) => ({ b, role: null }))));
  const now = roles[0];
  if (/\babout (yourself|you)\b|introduce yourself|walk (me|us) through your|your (background|career|resume|cv)\b/i.test(question)) {
    const top = (now?.bullets || []).slice().sort((a, b) => Number(/\d/.test(b)) - Number(/\d/.test(a))).slice(0, 2);
    const parts = [c.summary || c.headline || "", now ? `Right now I'm ${/^[aeiou]/i.test(now.title) ? "an" : "a"} ${now.title} at ${now.company}.` : "", ...top.map(firstPerson)].filter(Boolean);
    return { answer: parts.join(" "), points: top };
  }
  const q = new Set(words(question));
  const ranked = bullets.map((x) => ({ ...x, s: words(x.b).filter((w) => q.has(w)).length + (/\d/.test(x.b) ? 0.5 : 0) })).sort((a, b) => b.s - a.s);
  const best = ranked.filter((x) => x.s >= 1).slice(0, 2);
  if (!best.length) return { answer: "", points: [] };
  const lead = best[0].role ? `At ${best[0].role.company}, as ${best[0].role.title}: ` : "";
  return { answer: `${lead}${best.map((x) => firstPerson(x.b)).join(" ")}`, points: best.map((x) => x.b) };
}
