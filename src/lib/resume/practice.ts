/**
 * Interview practice: quick, rule-based checks on a spoken answer. They run live in the browser while the person
 * talks, and are the fallback feedback when the AI isn't available. Practice happens before interviews, in Vantage.
 */
const FILLERS = /\b(um+|uh+|erm+|hmm+|you know|basically|literally|kind of|sort of|i mean|like i said|to be honest)\b/gi;
const HEDGES = /\b(i think|i guess|maybe|probably|i feel like|a big part)\b/gi;

export type QuickCheck = { words: number; seconds: number; fillers: number; hedges: number; hasNumber: boolean; ownsIt: boolean; endsOnResult: boolean; score: number; worked: string[]; missing: string[] };

export function quickCheck(answer: string): QuickCheck {
  const text = answer.replace(/\s+/g, " ").trim();
  const words = text ? text.split(" ").length : 0;
  const seconds = Math.round((words / 150) * 60);
  const fillers = (text.match(FILLERS) || []).length;
  const hedges = (text.match(HEDGES) || []).length;
  const hasNumber = /\d|\b(percent|million|thousand|double|triple|half)\b/i.test(text);
  const ownsIt = (text.match(/\bI (led|built|ran|planned|owned|created|designed|managed|launched|wrote|analy[sz]ed|set up|grew|cut|drove|negotiated|trained)\b/gi) || []).length >= 1;
  const last = text.split(/(?<=[.!?])\s+/).slice(-2).join(" ");
  const endsOnResult = /\d|\b(result|increased|grew|reduced|cut|saved|closed|won|improved|lifted|delivered)\b/i.test(last);
  const worked: string[] = [];
  const missing: string[] = [];
  if (ownsIt) worked.push("You said clearly what you did yourself."); else missing.push("Say what you did yourself: start a sentence with \"I led\", \"I built\" or \"I ran\".");
  if (hasNumber) worked.push("You used a number as proof."); else missing.push("Add one real number from your resume as proof.");
  if (endsOnResult) worked.push("You ended on the result."); else missing.push("End on the result, then stop.");
  if (words < 60) missing.push("Too short: aim for 45 to 60 seconds (about 120 to 160 words).");
  else if (words > 220) missing.push("Too long: cut it to about a minute.");
  else worked.push("Good length.");
  if (fillers > 2) missing.push(`${fillers} filler words. Pause instead.`);
  if (hedges > 1) missing.push("Drop the hedges (\"I think\", \"maybe\"). State it plainly.");
  let score = 4 + (ownsIt ? 1.5 : 0) + (hasNumber ? 1.5 : 0) + (endsOnResult ? 1 : 0) + (words >= 60 && words <= 220 ? 1.5 : 0) - Math.min(1.5, fillers * 0.3) - Math.min(1, hedges * 0.4);
  if (words < 15) score = Math.min(score, 2);
  return { words, seconds, fillers, hedges, hasNumber, ownsIt, endsOnResult, score: Math.max(1, Math.min(10, Math.round(score * 10) / 10)), worked, missing };
}

export type Feedback = { score: number; worked: string[]; missing: string[]; spoken: string; ai: boolean };
