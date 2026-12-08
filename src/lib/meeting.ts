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
];
export function looksLikeInterview(text: string, context = "") {
  const hits = INTERVIEW.filter((r) => r.test(text)).length + (/\binterview\b/i.test(context) ? 2 : 0);
  return hits >= 2;
}

