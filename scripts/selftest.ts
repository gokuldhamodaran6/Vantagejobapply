import { ghostRisk } from "../src/lib/jobs/ghost";
import { questionsBefore, parseLeverApply, parseAshbyForm } from "../src/lib/agent/precheck";
import { sameMeaning } from "../src/lib/agent/fields";
import { runNow, todaysRuns, cleanSchedule } from "../src/lib/agent/schedule";
import { classifyMail, nextStatus } from "../src/lib/mail-classify";
import { extractCode } from "../src/lib/mail-code";
import { verifyLink } from "../src/lib/mail";
import { followUpDraft, followUpDue, parseAppliedJob, placeholderTitle, receiptVerdict, senderLabel } from "../src/lib/mail-apply";
// Quick sanity checks for the eligibility engine. Run: npx tsx scripts/selftest.ts
import { jobTypeOf, matchJob, workModeOf, workModeOk } from "../src/lib/jobs/match";
import { autoSkipReason, interleaveByPriority, shareOfLimit, taskPriority } from "../src/lib/agent/plan";
import { analyzeText } from "../src/lib/jobs/signals";
import { detectCountry } from "../src/lib/jobs/geo";
import { parseResumeText, scoreResume, extractKeywords } from "../src/lib/ats";
import { readFileSync } from "fs";
import { workAuthAnswers } from "../src/lib/answers";
import { roleSimilarity } from "../src/lib/jobs/roles";
import { ruleIntent } from "../src/lib/assistant";
import { bestOption, bestName, qkeyOf, buildFacts, coreLabel, placeFromResume, planFields, lockedKind } from "../src/lib/agent/fields";
import { siteKey } from "../src/lib/agent/sites";
import { isJobMail } from "../src/lib/agent/mailsync";
import { __validate, __line } from "../src/lib/agent/pilot";
import { autoFix, checkResume } from "../src/lib/resume/check";
import { cleanOptions, isCodeQuestion } from "../src/lib/agent/options";
import { testCtx } from "../src/lib/agent/pilot-test";
import { isPrivateIp } from "../src/lib/net";
import { parseEventText, parseIcs } from "../src/lib/mail-event";
import { resumeIssues, tidyResume } from "../src/lib/resume/health";
import { lintLetter } from "../src/lib/tailor";
import { familyOf, tidyCompany, writeLetter } from "../src/lib/resume/letter";
import { looksLikeInterview } from "../src/lib/meeting";
import { quickCheck } from "../src/lib/resume/practice";
import { repairResume, splitItems } from "../src/lib/resume/repair";
import { cleanSkills, deCliche, honestHeadline, orderExperience, projectBudget, tightenSummary } from "../src/lib/resume/polish";
import { guard, unprovenTerms, norm, grounded } from "../src/lib/resume/rules";
import { playbookFor } from "../src/lib/resume/playbooks";
import type { Job, TargetPrefs, TargetRole, WorkAuth } from "../src/lib/types";
import { AI_PRICES, FALLBACK_PRICE, anthropicUsage, costUsd, geminiUsage, priceFor } from "../src/lib/ai-pricing";
import { runWithAi, tagAi } from "../src/lib/ai-context";
import { claude, __usageQueue } from "../src/lib/ai";

let fail = 0;
const ok = (cond: boolean, msg: string) => { console.log(`${cond ? "PASS" : "FAIL"}  ${msg}`); if (!cond) fail++; };

const base: Job = { id: "x", source: "greenhouse", country: "GB", title: "Software Engineer", company: "Acme", location: "London, UK", remote: false, description: "We build things with Python and SQL.", url: "https://x", salary_min: null, salary_max: null, currency: null, category: null, contract_time: null, posted_at: new Date().toISOString(), sponsorship: "silent", sponsor_registered: false, restrictions: [] };
const role: TargetRole = { id: "r1", title: "Software Engineer", levels: ["entry", "mid"], keywords: ["python"], priority: 1, active: true };
const intl: WorkAuth = { country: "GB", status: "none", needs_sponsorship_now: true, needs_sponsorship_future: true, apply_scope: "sponsor_or_silent", details: {} };
const citizen: WorkAuth = { ...intl, status: "citizen", needs_sponsorship_now: false, needs_sponsorship_future: false, apply_scope: "any_legal" };
const ctx = (auth: WorkAuth[], loaded = new Set<string>()) => ({ roles: [role], prefs: null, auth, sponsorsLoaded: loaded });

ok(analyzeText("Engineer", "Unfortunately we are unable to offer visa sponsorship for this role.").sponsorship === "no", "detects 'unable to offer visa sponsorship'");
ok(analyzeText("Engineer", "Visa sponsorship is available for the right candidate.").sponsorship === "offers", "detects sponsorship offered");
ok(analyzeText("Engineer", "Candidates must hold an active security clearance.").restrictions.includes("Security clearance"), "detects clearance");
ok(analyzeText("Senior Data Analyst", "").level === "senior", "detects senior level");

ok(matchJob({ ...base, sponsor_registered: true }, ctx([intl], new Set(["GB"]))).eligible, "UK licensed sponsor is eligible for international candidate");
ok(!matchJob(base, ctx([intl], new Set(["GB"]))).eligible, "UK non-sponsor blocked once register is loaded");
ok(matchJob(base, ctx([citizen], new Set(["GB"]))).eligible, "UK citizen not blocked by sponsor register");
ok(!matchJob({ ...base, title: "HGV Class 1 Driver", sponsor_registered: true }, ctx([intl], new Set(["GB"]))).eligible, "UK HGV driver needing sponsorship is blocked");
ok(!matchJob({ ...base, description: "We cannot sponsor visas.", sponsorship: "no" }, ctx([intl])).eligible, "explicit no-sponsorship blocked");
const opt: WorkAuth = { country: "US", status: "post_study_work", needs_sponsorship_now: false, needs_sponsorship_future: true, apply_scope: "sponsor_or_silent", details: {} };
ok(matchJob({ ...base, country: "US", location: "Austin, TX" }, ctx([opt])).eligible, "US OPT: silent posting is eligible");
ok(!matchJob({ ...base, country: "US", location: "Austin, TX", sponsorship: "no" }, ctx([opt])).eligible, "US OPT: won't-sponsor-later blocked under default scope");
ok(!matchJob({ ...base, country: "US", restrictions: ["Citizens only"] }, ctx([opt])).eligible, "Citizens-only blocked for OPT");

ok(detectCountry("Toronto, ON") === "CA" && detectCountry("Remote - US") === "US" && detectCountry("Manchester, England") === "GB", "country detection");

const cv = parseResumeText(`Jane Doe
jane@example.com | +44 7700 900123
SUMMARY
Data analyst with 3 years in fintech.
SKILLS
Languages: SQL, Python
EXPERIENCE
Data Analyst — Monzo  Jan 2022 – Present
• Built SQL dashboards used by 40 people
• Cut reporting time by 30%
EDUCATION
BSc Mathematics — University of Leeds 2021`);
ok(cv.experience?.length === 1 && cv.experience[0].bullets.length === 2, "parses experience bullets");
ok((cv.skills?.[0]?.items || []).includes("SQL"), "parses skills");
const kw = extractKeywords("We need SQL, Python and Tableau. SQL is key.");
ok(kw[0] === "sql" && kw.includes("tableau"), "extracts keywords ranked by frequency");
ok(scoreResume(cv, kw).matched.includes("sql"), "ATS score finds matched keywords");

// Work authorisation: OPT holders are authorised now, need sponsorship later.
const optAns = workAuthAnswers("US", { country: "US", status: "post_study_work", needs_sponsorship_now: true, needs_sponsorship_future: true, apply_scope: "sponsor_only", details: { opt_end: "2099-01-01" } });
ok(optAns.find((a) => a.key === "work_authorized")?.a === "Yes" && optAns.find((a) => a.key === "sponsorship")?.a === "Yes", "OPT: authorised now = Yes, sponsorship later = Yes");

// Resume parser on PDF-style text.
const pdf = parseResumeText(readFileSync(new URL("./fixtures/resume-pdf.txt", import.meta.url), "utf8"));
ok(pdf.phone === "(312) 555-0142" && pdf.experience?.length === 3, "PDF resume: phone and 3 jobs");
ok(pdf.experience?.[1].company === "Brightline Tech" && pdf.experience?.[1].location === "Chennai, India" && pdf.experience?.[1].start === "Oct 2022", "PDF resume: company, location, dates split correctly");
ok((pdf.skills?.[0].items || []).includes("B2B & B2C Campaign Strategy") && (pdf.skills?.[0].items || []).includes("ROAS & CPL Optimization"), "PDF resume: wrapped skill items re-joined");
ok(pdf.education?.length === 2 && (pdf.certifications || []).includes("HubSpot: Digital Advertising Certified"), "PDF resume: education and wrapped certifications");

// Role matching across title families.
ok(roleSimilarity("Marketing Specialist", "Growth Marketing Manager") >= 0.6, "marketing specialist ≈ growth marketing manager");
ok(roleSimilarity("Product Manager", "Product Designer") < 0.45, "product manager ≠ product designer");
ok(roleSimilarity("Product Manager", "Senior Product Marketing Manager") < 0.45, "product manager ≠ product marketing manager");
ok(roleSimilarity("Product Manager", "Senior Product Manager, Marketplace") >= 0.6, "product manager ≈ senior product manager");

// A "Business Analyst" filter shows business analyst titles and real synonyms — never marketing or sales roles.
for (const t of ["Business Analyst", "Senior Business Analyst", "IT Business Analyst", "Business Systems Analyst", "Business Analyst – Marketing Technology", "Operations Analyst", "Strategy & Operations Manager"]) {
  ok(roleSimilarity("business analyst", t) >= 0.55, `business analyst ≈ ${t}`);
}
for (const t of ["Senior Marketing Operations Analyst", "Marketing Analyst", "Marketing Specialist", "Business Development Manager", "Sales Operations Analyst", "Brand Strategy Manager", "Director, Global Integrated Campaign Strategy & Operations", "Security Operations Analyst", "Financial Operations Analyst"]) {
  ok(roleSimilarity("business analyst", t) < 0.45, `business analyst ≠ ${t}`);
}
ok(roleSimilarity("Marketing Specialist", "Demand Generation Specialist") >= 0.6 && roleSimilarity("Marketing Specialist", "Marketing Operations Analyst") >= 0.6, "marketing targets keep their own family");
ok(roleSimilarity("Product Specialist", "Product Marketing Specialist") < 0.45 && roleSimilarity("Product Manager", "Product Marketing Manager") < 0.45, "product targets don't pull in product marketing");
{
  // Filtering Live jobs by one target scores against that target only (the role filter bug).
  const ba: TargetRole = { id: "ba", title: "business analyst", levels: ["entry", "mid"], keywords: [], priority: 2, active: true };
  const mkt: TargetRole = { id: "mkt", title: "marketing specialist", levels: ["mid", "senior"], keywords: [], priority: 1, active: true };
  const mops = { ...base, country: "US", title: "Senior Marketing Operations Analyst" };
  ok((matchJob(mops, { roles: [ba, mkt], prefs: null, auth: [] }).roleFit ?? 0) >= 0.6, "all targets: marketing ops analyst fits the marketing target");
  ok((matchJob(mops, { roles: [ba], prefs: null, auth: [] }).roleFit ?? 1) < 0.45, "business analyst filter: marketing ops analyst is filtered out");
  ok(matchJob({ ...base, country: "US", title: "Business Analyst II" }, { roles: [ba], prefs: null, auth: [] }).role?.id === "ba", "business analyst filter: Business Analyst II stays");
}

// Auto-apply ordering: every target gets a turn, weighted by priority (Top 3 : High 2 : Normal 1).
{
  const rs = [{ id: "a", priority: 1 }, { id: "b", priority: 2 }, { id: "c", priority: 3 }];
  const cands = [...Array.from({ length: 5 }, (_, i) => ({ roleId: "a", score: 60 + i })), ...Array.from({ length: 5 }, (_, i) => ({ roleId: "b", score: 90 + i })), { roleId: "c", score: 99 }];
  const first6 = interleaveByPriority(cands, rs).slice(0, 6).map((c) => c.roleId).join("");
  ok(first6 === "aaabbc", `priority interleave: top target goes first, lower ones still get turns (${first6})`);
  ok(interleaveByPriority(cands, rs)[0].score === 64, "priority interleave: best match first within a target");
  const share = shareOfLimit([{ id: "a", priority: 1, active: true }, { id: "b", priority: 2, active: true }, { id: "c", priority: 3, active: true }, { id: "d", priority: 1, active: false }], 10);
  ok(share.a + share.b + share.c === 10 && share.a > share.b && share.b > share.c && !share.d, `daily share follows priority (${JSON.stringify(share)})`);
  ok(taskPriority(false, 1) < taskPriority(false, 3) && taskPriority(true, 3) < taskPriority(false, 1), "queue order: important first, then by target priority");
}

// Work arrangements and freshness.
{
  const remoteOnly = { remote_ok: true, work_modes: ["remote"] };
  ok(!workModeOk({ ...base, remote: false }, remoteOnly) && workModeOk({ ...base, remote: true }, remoteOnly), "remote-only preference skips on-site jobs");
  ok(workModeOf({ ...base, location: "Chicago, IL (Hybrid)" }) === "hybrid" && workModeOk({ ...base, location: "Chicago (Hybrid)" }, { remote_ok: false, work_modes: ["onsite"] }), "hybrid detected; fine for an on-site person");
  ok(["Full-Time", "FullTime", "full_time", "permanent_full_time", null].every((c) => jobTypeOf({ title: "Analyst", contract_time: c }) === "full_time")
    && ["Part-Time", "PartTime", "part_time"].every((c) => jobTypeOf({ title: "Analyst", contract_time: c }) === "part_time")
    && jobTypeOf({ title: "Business Analyst Intern", contract_time: null }) === "internship" && jobTypeOf({ title: "Internal Audit Analyst", contract_time: null }) === "full_time"
    && jobTypeOf({ title: "Analyst", contract_time: "Contractor" }) === "contract", "job type read from feed field or title");
  ok(workModeOk({ ...base, remote: true }, { remote_ok: true, work_modes: null }) && !workModeOk({ ...base, remote: true }, { remote_ok: false, work_modes: null }), "older prefs fall back to remote_ok");
  const usJob = { ...base, country: "US", location: "Austin, TX", title: "Software Engineer" };
  const m = matchJob(usJob, { roles: [role], prefs: null, auth: [] });
  const fresh: TargetPrefs = { countries: [], locations: [], remote_ok: true, industries: [], industry_mode: "all", salary_min: null, currency: null, job_types: [], companies: [], blocked_companies: [], max_days_old: 14 };
  ok(autoSkipReason({ ...usJob, posted_at: new Date(Date.now() - 20 * 864e5).toISOString() }, m, fresh, { vetted: true }) === "Older than your freshness setting", "agent skips posts older than the freshness setting");
  ok(autoSkipReason(usJob, m, fresh, { vetted: true }) === null, "agent applies to a fresh, close, verified match");
  ok(autoSkipReason(usJob, m, null, { vetted: false }) === "Careers site not verified yet", "agent only uses verified careers sites");
}
ok(analyzeText("Product Manager", "").level === null && analyzeText("Senior Product Manager", "").level === "senior" && analyzeText("Director of Marketing", "").level === "lead", "seniority detection");

// Form answers.
ok(bestOption(["Select...", "Yes", "No"], "Yes") === "Yes" && bestOption(["Male", "Female", "Decline To Self Identify"], "Decline to self-identify") === "Decline To Self Identify", "picks Yes/No and decline options");
ok(bestOption(["Illinois", "Texas"], "IL") === "Illinois", "maps state codes to names");

ok(bestName("Gokul", "GOKUL DHAMODARAN") === "Gokul Dhamodaran" && bestName("Priya Raman", "P. Raman") === "Priya Raman", "uses the fuller name and fixes ALL CAPS");
ok(placeFromResume("Bloomington, IL").country === "United States" && placeFromResume("Toronto, ON").country === "Canada" && placeFromResume("Remote").country === "", "reads city/state/country from the resume line");
ok(coreLabel("Country* Country") === "Country", "removes duplicated labels");
async function plannerChecks() {
  const facts = buildFacts({ email: "a@b.co", name: "Gokul", applicant: null, resume: { name: "GOKUL DHAMODARAN", location: "Bloomington, IL", experience: [], skills: [] } as never, auth: { country: "US", status: "post_study_work", needs_sponsorship_now: true, needs_sponsorship_future: true, apply_scope: "sponsor_or_silent", details: {} } as never, country: "US" });
  const plan = await planFields([
    { id: "a", label: "Are you legally authorised to work full-time in the country where this job is based?* Are you legally authorised to work full-time in the country where this job is based?", type: "combobox", options: ["Yes", "No"], required: true },
    { id: "b", label: "Country* Country", type: "combobox", options: ["Canada", "United States"], required: true },
    { id: "c", label: "How did you hear about this opportunity?*", type: "select", options: ["LinkedIn", "Datadog Careers Page", "Other"], required: true },
    { id: "d", label: "Last Name*", type: "text", required: true },
  ], { facts, answers: [], job: { title: "PM", company: "Datadog" }, resume: null, coverLetter: null, consent: false });
  const v = Object.fromEntries(plan.fills.map((x) => [x.id, x.value]));
  const ma = plan.missing.find((m) => m.id === "a");
  ok(!v.a && ma?.locked === "work_auth" && ma.suggest === "Yes" && v.b === "United States" && v.c === "Datadog Careers Page" && v.d === "Dhamodaran" && plan.missing.length === 1, "work-authorisation question asked (suggested Yes), other Greenhouse questions answered");
  const phone = await planFields([
    { id: "p1", label: "Phone Device Type*", type: "combobox", options: ["Home", "Home Cellular"], required: true },
    { id: "p2", label: "Phone Device Type", type: "combobox", options: [], required: true },
  ], { facts, answers: [], job: { title: "PM", company: "NVIDIA" }, resume: null, coverLetter: null, consent: false });
  ok(phone.fills.find((x) => x.id === "p1")?.value === "Home Cellular" && phone.fills.find((x) => x.id === "p2")?.value === "Mobile" && !phone.missing.length, "phone device type is answered (mobile/cell), never asked");
  const authQ = "Are you legally authorised to work full-time in the country where this job is based?";
  const confirmed = await planFields([
    { id: "a", label: `${authQ}* ${authQ}`, type: "combobox", options: ["Yes", "No"], required: true },
    { id: "a2", label: "Are you authorized to work in the US without restriction?*", type: "combobox", options: ["Yes", "No"], required: true },
  ], { facts, answers: [{ qkey: qkeyOf(authQ), question: authQ, answer: "Yes" }], job: { title: "PM", company: "Datadog" }, resume: null, coverLetter: null, consent: false });
  ok(confirmed.fills.some((x) => x.id === "a" && x.value === "Yes") && confirmed.missing.some((m) => m.id === "a2") && !confirmed.fills.some((x) => x.id === "a2"), "confirmed answer reused only for the exact same wording");
  const p2 = await planFields([
    { id: "e", label: "Are you legally authorised to work full-time in the country where this job is based?*", type: "combobox", options: ["Yes, no restriction.", "Yes, but I will require sponsorship in the future", "No"], required: true },
    { id: "f", label: "Will you now require immigration sponsorship (e.g., H-1B, STEM OPT, or any immigration work authorization)?*", type: "combobox", options: ["Yes", "No"], required: true },
    { id: "g", label: "Will you in the future require immigration sponsorship (e.g., H-1B, STEM OPT)?*", type: "combobox", options: ["Yes", "No"], required: true },
    { id: "h", label: "Have you ever been previously employed by Datadog?*", type: "checkboxes", options: ["No", "Yes - Intern", "Yes - Full Time Employment"], required: true },
    { id: "i", label: "Passport Country*", type: "text", required: true },
    { id: "j", label: "Have you worked at DoorDash?*", type: "combobox", options: ["I have never worked at DoorDash", "I am a previous employee", "I am a previous DoorDash Dasher"], required: true },
  ], { facts, answers: [], job: { title: "PM", company: "Datadog" }, resume: { name: "x", experience: [{ title: "Analyst", company: "Kaar Tech", start: "2021", end: "2024", bullets: [] }] } as never, coverLetter: null, consent: false });
  const w = Object.fromEntries(p2.fills.map((x) => [x.id, x.value]));
  const sug = Object.fromEntries(p2.missing.map((m) => [m.id, m.suggest]));
  ok(!w.e && !w.f && !w.g && sug.e === "Yes, but I will require sponsorship in the future" && sug.f === "No" && sug.g === "Yes" && w.h === "No" && w.j === "I have never worked at DoorDash" && p2.missing.some((m) => m.id === "i") && !w.i, "OPT: eligibility asked with correct suggestions (never 'no restriction'); passport asked, not guessed");
  const p3 = await planFields([
    { id: "k", label: "Have you ever been convicted of a felony?*", type: "combobox", options: ["Yes", "No"], required: true },
    { id: "l", label: "What is your current salary?", type: "text", required: false },
    { id: "m", label: "Are you at least 18 years of age?*", type: "combobox", options: ["Yes", "No"], required: true },
  ], { facts: { ...facts, adult: "Yes" }, answers: [{ qkey: qkeyOf("Have you ever been convicted of a crime?"), question: "Have you ever been convicted of a crime?", answer: "No" }], job: { title: "PM", company: "Datadog" }, resume: null, coverLetter: null, consent: false });
  const z = Object.fromEntries(p3.fills.map((x) => [x.id, x.value]));
  ok(!z.k && p3.missing.some((m) => m.id === "k" && m.locked === "conviction") && !z.l && !p3.missing.some((m) => m.id === "l") && z.m === "Yes", "conviction never taken from a similar answer; optional salary history left blank; 18+ from confirmation");
}

// Interview times from emails.
{
  const rec = new Date("2026-10-26T15:00:00Z");
  const a = parseEventText("Hi Gokul, can you do a 30-minute call on Tuesday, October 28 at 2:00 PM CT? Join: https://zoom.us/j/123456", rec);
  ok(a?.start === "2026-10-28T19:00:00.000Z" && a.minutes === 30 && a.link === "https://zoom.us/j/123456", "reads '2:00 PM CT' (daylight time) and the Zoom link");
  const b = parseEventText("We'd like to meet 11/4 10am-10:45am ET", rec);
  ok(b?.start === "2026-11-04T15:00:00.000Z" && b.minutes === 45, "reads numeric date, a time range, and standard time after the switch");
  const c = parseEventText("Please pick a time that works: https://calendly.com/acme-recruiting/30min", rec);
  ok(c?.needsScheduling === true && c.start === null, "scheduling links become 'pick a time'");
  const d = parseIcs("BEGIN:VCALENDAR\nBEGIN:VEVENT\nDTSTART:20261029T170000Z\nDTEND:20261029T174500Z\nSUMMARY:Interview with Acme\nLOCATION:https://meet.google.com/abc-defg-hij\nEND:VEVENT\nEND:VCALENDAR");
  ok(d?.start === "2026-10-29T17:00:00.000Z" && d.minutes === 45 && d.link === "https://meet.google.com/abc-defg-hij" && d.title === "Interview with Acme", "reads calendar invites");
  ok(parseEventText("Thanks for applying on 10/26. We will be in touch.", rec) === null, "ignores dates without a time");
}

// Resume quality gate.
{
  const broken = { name: "Gokul", summary: "gokuldhamodaran.com", skills: [{ group: "Paid Media", items: ["Google Ads", "Budget Management", "ROAS"] }, { group: "Skills", items: ["& CPL Optimization", "Funnel Analysis"] }],
    experience: [{ title: "Senior Analyst", company: "Kaar Tech", start: "2023", end: "2024", bullets: ["Owned paid search and paid social strategy on Google Ads and LinkedIn Ads,", "managed A/B", "testing of ad creatives and landing pages", "Executed ABM campaigns using HubSpot and Demandbase across 100+ accounts."] }] } as never;
  const issues = resumeIssues(broken, "Gokul Dhamodaran");
  const t = tidyResume(broken, "GOKUL DHAMODARAN");
  ok(issues.includes("name incomplete") && issues.includes("summary missing") && issues.includes("broken bullet points"), "quality gate catches broken resumes");
  ok(t.name === "Gokul Dhamodaran" && !t.summary && t.skills!.length === 1 && t.skills![0].items.includes("ROAS & CPL Optimization") && t.experience![0].bullets.length === 2, "tidy repairs name, summary, skills and fragmented bullets");
}

// One-time codes from real emails.
{
  const gh = " Copy and paste this code into the security code field on your application: O2YJR3FJ After you enter the code, resubmit your application. © 2026 Greenhouse 18 West 18th Street, 11th Floor, New York, NY 10011, USA ";
  ok(extractCode(gh) === "O2YJR3FJ", "reads Greenhouse alphanumeric security codes");
  ok(extractCode("Copy and paste this code into the security code field on your application:\n\n\n 4djckW6H \n \n After you enter the code, resubmit your application.") === "4djckW6H", "keeps mixed-case codes exactly as sent");
  ok(extractCode("Copy and paste this code into the field: After that, Resubmit") === null, "never mistakes words for codes");
  ok(extractCode("Your verification code is 482913. It expires in 10 minutes.") === "482913" && extractCode("Use code: 7741 to sign in") === "7741", "reads numeric codes");
  ok(extractCode("2-Step Verification turned on. Your Google Account is now protected") === null, "ignores emails without a code");
}

// Job emails sorted into the right stage.
{
  const k = (subject: string, body: string, from = "no-reply@company.com") => classifyMail(from, subject, body).kind;
  ok(k("Thank you for applying to Robinhood", "Hi Gokul, Thanks for applying to Robinhood! Your application has been received, and our team is in the process of reviewing it. If your profile is a good fit for the role, we'll be in touch shortly with next steps.") === "received", "a 'thanks for applying… next steps' receipt is not an interview");
  ok(k("Thank you for applying to Datadog", "Thank you for your interest in Datadog! We wanted to confirm that we have received your application for the Product Operations Manager job. Our recruiting team manually reviews every single candidate's profile, so it may be a couple of weeks before we can get in touch with you regarding the next steps. We will be in touch soon!") === "received", "Datadog's receipt is a receipt");
  ok(k("Interview invitation – Datadog", "We'd like to schedule a 30-minute call with you. Please pick a time: https://calendly.com/dd/30min") === "interview", "a scheduling invitation is an interview");
  ok(k("Update on your application", "Thank you for your interest in the role and for taking the time to interview with us. Unfortunately, we have decided to move forward with other candidates.") === "rejection", "a rejection that mentions an interview is a rejection");
  ok(k("Next step: HackerRank assessment", "Please complete the coding challenge within 5 days.") === "assessment", "an assessment is its own next round");
  ok(k("Your offer from Stripe", "We are pleased to extend an offer of employment for the role of Product Manager.") === "offer", "offers are recognised");
  ok(k("Security code for your application to Datadog", "Copy and paste this code into the security code field on your application: O2YJR3FJ") === "verification", "security codes are verification mail");
  ok(k("New jobs for you", "10 new product manager jobs near Chicago") === "other", "job alerts are not application mail");
  ok(k("Thank you for your application to Loadsmart", "Hi Gokul, Thank you for your interest in Loadsmart! We wanted to let you know we received your application for Product Marketing Specialist. Our team will review your application and will be in touch if your qualifications match our needs for the role. If you are not selected for this position, keep an eye on our jobs page as we're growing.") === "received", "a receipt that says what happens if you're not selected is not a rejection");
  ok(k("Further Action May Be Required For Your Job Application", "Your application has been received. THANK YOU FOR SUBMITTING YOUR RESUME/CV. IMPORTANT: If you did not proceed to the final step of the application process earlier, please complete this form now to be considered for employment.") === "action", "an 'application not finished' email asks for action");
  ok(k("Your application", "Unfortunately, we will not be moving forward with your application at this time.") === "rejection", "a real rejection is still a rejection");
  ok(nextStatus("applied", "received") === undefined && nextStatus("applied", "in_review") === "in_review" && nextStatus("interview", "received") === undefined && nextStatus("rejected", "received") === undefined && nextStatus("in_review", "assessment") === "assessment" && nextStatus("interview", "rejection") === "rejected" && nextStatus("offer", "rejection") === undefined, "applications only move forward through the pipeline");
}

// Ask your agent: plain requests become the right change.
{
  const roles = [{ id: "1", title: "business analyst" }] as unknown as TargetRole[];
  ok(ruleIntent("apply for jobs for business analyst role", roles).changes.length === 0, "an existing target isn't added again as 'Jobs For Business Analyst'");
  const c = ruleIntent("Also target Product Analyst roles in London", roles).changes;
  ok(c.length >= 1 && c[0].type === "add_role" && (c[0] as { title: string }).title === "Product Analyst", "'also target X roles' adds X (not a job search)");
  ok(ruleIntent("apply now", roles).asksAgent, "'apply now' explains what the agent is doing");
}

// Ghost jobs.
{
  const now = Date.parse("2026-10-26T00:00:00Z");
  const days = (d: number) => new Date(now - d * 864e5).toISOString();
  ok(ghostRisk({ title: "Join our Talent Community", posted_at: days(3) }, { now })?.level === "high", "talent pools are ghost jobs");
  ok(ghostRisk({ title: "Product Manager", posted_at: days(90) }, { now })?.level === "high" && ghostRisk({ title: "Product Manager", posted_at: days(40) }, { now })?.level === "medium", "months-old postings are flagged");
  ok(ghostRisk({ title: "Product Manager", posted_at: days(5) }, { now, replies: { sent: 6, replied: 0, silent: 5 } })?.level === "high", "companies whose applicants never hear back are flagged");
  ok(ghostRisk({ title: "Product Manager", posted_at: days(5) }, { now, replies: { sent: 6, replied: 3, silent: 1 } }) === null, "fresh postings at responsive companies are fine");
}

// Labels with site validation text and hints still map to the right fact.
{
  const lab = "Address line 1 (Street address, P.O. Box, etc...) This field is required";
  ok(coreLabel(lab) === "Address line 1", "strips validation text and hints from labels");
}

// Network guard.
ok(isPrivateIp("10.1.2.3") && isPrivateIp("169.254.169.254") && isPrivateIp("::1") && !isPrivateIp("8.8.8.8"), "blocks private and metadata addresses");

// Cover letter quality checks.
ok(lintLetter("I am writing to express my interest. I am passionate!", "Acme").length >= 3, "letter lint catches clichés and length");
ok(looksLikeInterview("THEM: Thanks for coming in. Tell me about yourself.\nYOU: Sure.\nTHEM: And why should we hire you over other candidates?"), "meeting: drafting switches off when a call looks like a job interview");
{
  const good = quickCheck("At Northwind I led the account-based program for 200 target accounts. I built the audience lists and ran LinkedIn and Google campaigns for each buying role, and I reviewed results with sales every week so we could move budget to what worked. I also rebuilt the landing pages with the product team and tested three versions of the offer over two quarters. Qualified pipeline grew 40 percent in a year and cost per lead fell by a quarter.");
  const weak = quickCheck("Um, I think basically we did some marketing and, you know, it kind of went well.");
  ok(good.score >= 8 && good.hasNumber && good.ownsIt && good.endsOnResult && weak.score <= 4 && weak.fillers >= 3, "practice: quick checks reward ownership, numbers and a result, and catch fillers");
}
ok(looksLikeInterview("THEM: Tell me about yourself.") && looksLikeInterview("YOU: Hi\nTHEM: So, tell me a little about yourself?"), "meeting: tell me about yourself alone pauses live answers");
ok(looksLikeInterview("THEM: What does success in this role mean to you?") && looksLikeInterview("THEM: Walk me through your experience with requirements gathering in your current role."), "meeting: role and experience questions count as an interview");
ok(!looksLikeInterview("THEM: Can you give us the Q1 campaign results?\nTHEM: What budget would you need to scale LinkedIn?") && !looksLikeInterview("THEM: Our candidate list for the vendor shortlist is ready."), "meeting: everyday work meetings keep reply drafts");
{
  // The no-AI letter: specific to the posting, built only from the person's own results.
  const sam = {
    name: "Sam Rivera",
    summary: "Growth marketer with 6+ years in B2B demand generation.",
    education: [{ degree: "MBA, Business Analytics", school: "State University", end: "Expected May 2027" }],
    experience: [
      { title: "Graduate Assistant", company: "State University", start: "Aug 2025", end: "Present", bullets: ["Supported 30+ students in Excel and SQL labs."] },
      { title: "Senior Growth Marketing Manager", company: "Northwind", start: "2021", end: "2025", bullets: ["Grew qualified pipeline 40% across 200+ target accounts with LinkedIn and Google Ads campaigns.", "Cut cost per lead 25% by moving budget to the best-performing audiences."] },
      { title: "Marketing Specialist", company: "Contoso", start: "2019", end: "2021", bullets: ["Increased inbound leads 3x through SEO and paid search."] },
    ],
  } as never;
  const posting = "Our mission is to make payroll simple for small businesses.\nWhat you'll do\n- Own paid acquisition end-to-end: plan, launch and optimize campaigns.\n- Scale LinkedIn and Google Ads programs across the funnel.\n- Run a weekly test-and-learn cadence.";
  const L = writeLetter(sam, { title: "Growth Marketing Manager, SMB", company: "acmehq", description: posting });
  ok(/^Dear Acme Hiring Team,/.test(L) && L.includes("Acme is hiring a Growth Marketing Manager for SMB to own paid acquisition end-to-end"), "letter: opens with what the company is hiring for, in the posting's words");
  ok(L.includes("6+ years") && L.includes("Senior Growth Marketing Manager at Northwind"), "letter: years as the resume states them, anchored on the strongest real job");
  ok(!/30\+ students|Graduate Assistant/.test(L), "letter: never uses a student job as proof for a non-education role");
  ok(L.includes("40%") && L.includes("3x") && !/At Northwind, I[^.]+\. At Northwind/.test(L), "letter: real numbers, no repeated 'At X, I'");
  ok(/an MBA in Business Analytics/.test(L) && /help Acme make payroll simple/.test(L), "letter: correct articles and a mission-specific close");
  ok(lintLetter(L, "Acme").filter((x) => !/too short/.test(x)).length === 0, "letter: passes the cliché and style checks");
  ok(familyOf({ title: "Content Marketing Specialist", description: null }).key === "content" && familyOf({ title: "Business Analyst II", description: null }).key === "analytics", "letter: reads the kind of role from the title");
  // A careers page read badly (a section heading as the title, page headings as duties) never reaches the letter.
  const junk = writeLetter(sam, { title: "Work Summary", company: "Nokia", description: "Work a Flexible Schedule\nWORK AND EDUCATION HISTORY\nApply now\nBenefits and salary" });
  ok(!/Work Summary|Flexible Schedule|Apply now/i.test(junk) && !/WORK AND|wORK/.test(junk) && /^Dear Nokia Hiring Team,\n\nNokia is hiring someone to /.test(junk), "letter: page headings never become the title or the duties");
  ok(tidyCompany("dayforcehcm") === "Dayforce" && tidyCompany("Hex") === "Hex" && tidyCompany("Acme, Inc.") === "Acme", "letter: tidies company names read off careers domains");
}

// Safety: kill-switch keys never cover a whole careers platform.
ok(siteKey("https://boards.greenhouse.io/embed/job_app?for=acme") === "greenhouse.io/acme" && siteKey("https://job-boards.greenhouse.io/acme/jobs/1") === "greenhouse.io/acme", "greenhouse block key is per employer, embed or not");
ok(siteKey("https://apply.workable.com/j/ABC") === "" && siteKey("https://recruiting.paylocity.com/Recruiting/Jobs/Details/1") === "", "unknown employer on a shared host records no block");
ok(siteKey("https://career2.successfactors.com/career?company=Acme") === "successfactors/acme" && siteKey("https://workforcenow.adp.com/x.html?cid=abc") === "adp.com/abc", "query-string tenants");

// Safety: experience questions are not age questions.
ok(lockedKind("Are you at least 18 years of age?") === "age" && lockedKind("Are you 18 or older?") === "age", "age questions are locked");
ok(!lockedKind("Have you worked over 18 months in a startup?") && !lockedKind("Can you work at least 16 hours a week?"), "durations aren't age questions");

// Safety: only job mail is kept.
ok(!isJobMail({ kind: "verification", from_addr: "alerts@chase.com", subject: "Your verification code" }, [], ["amazon"]), "bank codes are not kept");
ok(isJobMail({ kind: "verification", from_addr: "no-reply@portal-na.idprism-auth.amazon.dev", subject: "Your verification code" }, [], ["amazon"]), "codes from a site the agent is applying on are kept");
ok(isJobMail({ kind: "other", from_addr: "no-reply@us.greenhouse-mail.io", subject: "Thanks" }, []) && !isJobMail({ kind: "other", from_addr: "news@cleverbridge.com", subject: "Sale" }, []), "careers senders match as whole names");

// Pilot safety: whatever the AI proposes, the rules hold.
{
  const snap = { url: "x", items: [
    { i: 0, kind: "text", label: "Address Line 1*", value: "" }, { i: 1, kind: "text", label: "Phone Extension", value: "" },
    { i: 2, kind: "combobox", label: "Are you legally authorized to work in the country in which you are applying?*", value: "", required: true },
    { i: 3, kind: "combobox", label: "Do you have a criminal conviction?*", value: "", required: true },
    { i: 4, kind: "button", label: "Submit", final: true }, { i: 5, kind: "password", label: "Password" },
  ] };
  const v = __validate({ say: "x", status: "ready", submit: 4, actions: [
    { do: "fill", i: 0, value: "{{address_line_1}}" }, { do: "fill", i: 1, value: "{{phone}}" }, { do: "choose", i: 2, value: "No" },
    { do: "choose", i: 3, value: "No" }, { do: "click", i: 4 }, { do: "fill", i: 5, value: "hunter2" }, { do: "fill", i: 0, value: "{{nope}}" },
  ] }, snap, new Map([[2, { value: "Yes" }]]), testCtx());
  ok(v.actions.some((a) => a.i === 0 && a.value === "1 Main St") && !v.actions.some((a) => a.value === "{{nope}}"), "placeholders filled in (variants too); unknown ones never typed");
  ok(!v.actions.some((a) => a.i === 1) && !v.actions.some((a) => a.i === 5) && !v.actions.some((a) => a.i === 4), "no phone in extension box, no password typing, no final submit click");
  ok(v.actions.find((a) => a.i === 2)?.value === "Yes" && !v.actions.some((a) => a.i === 3), "eligibility answers only from the applicant; unknown locked questions withheld");
  ok(v.status === "ask" && v.ask.some((q) => q.locked === "conviction"), "missing locked answers are asked before anything is ready to submit");
}
// Private answers: EEO and eligibility answers never reach the AI — not the saved answer, not the page's value, not history.
{
  const id = (x: string) => x;
  const g = { i: 7, kind: "combobox", label: "Gender*", value: "", required: true };
  const a1 = __line(g, { value: "Female" }, id), a2 = __line({ ...g, value: "Female" }, undefined, id);
  const a3 = __line({ i: 8, kind: "option", label: "Female", of: 7, selected: true }, undefined, id, true);
  ok(!a1.includes("Female") && !a2.includes("Female") && !a3.includes("selected") && /PRIVATE/.test(a1 + a2), "private: the AI sees neither the saved EEO answer nor the page's selected value");
  const snap = { url: "x", items: [g, { i: 9, kind: "radio", label: "Are you a protected veteran?", value: "", options: ["Yes", "No", "I don't wish to answer"] }, { i: 10, kind: "button", label: "Next" }] };
  const v = __validate({ say: "x", status: "next", actions: [{ do: "choose", i: 7, value: "Male" }, { do: "click", i: 10 }], ask: [{ i: 9, question: "Veteran?" }] }, snap,
    new Map([[7, { value: "Female" }], [9, { value: "I don't wish to answer" }]]), testCtx());
  ok(Boolean(v.actions[0]?.private) && v.actions[0].i === 7 && v.actions[0].value === "Female" && !v.actions.some((a) => a.value === "Male"), "private: Vantage fills EEO itself; the AI's own pick is dropped");
  ok(v.actions.at(-1)?.i === 10 && v.status === "next" && !v.ask.length, "private: Next stays last and Vantage-filled questions aren't asked");
}

// Fix my resume: broken entries are found; safe fixes never invent anything.
{
  const r = {
    name: "PRIYA RAMAN", email: "p@x.co", phone: "312 555 0142", summary: "linkedin.com/in/priya",
    experience: [
      { title: "ANALYST", company: "Acme", start: "01/2019", end: "12/2020", bullets: ["• Built dashboards for", "sales team, cutting reporting time 40%", ""] },
      { title: "Senior Analyst", company: "Globex", start: "Jan 2021", end: "Present", bullets: ["Owned forecasting for a $40M line, improving accuracy by 12 points"] },
      { title: "Senior Analyst", company: "Globex", start: "Jan 2021", end: "Present", bullets: [] },
      { title: "Intern", company: "", start: "Summer", end: "", bullets: ["Helped"] },
    ],
    skills: [{ group: "Tools", items: ["SQL"] }, { group: "Skills", items: ["sql", "Python"] }],
  };
  const p = checkResume(r as never, "Priya Raman");
  const ids = new Set(p.map((x) => x.id.replace(/-\d+-/, "-N-")));
  ok(["name-case", "summary-url", "exp-N-caps", "exp-N-frag", "exp-N-dup", "skills-dup", "dates-style"].every((k) => ids.has(k)), "fix my resume: names, links, capitals, cut lines, duplicates, mixed dates are found");
  ok(p.some((x) => x.id === "exp-3-names" && x.kind === "edit") && p.some((x) => x.id === "exp-3-start-bad" && x.kind === "edit"), "fix my resume: missing company and unreadable dates go to the person");
  const f = autoFix({ ...r, experience: r.experience.slice(0, 3) } as never, "Priya Raman");
  ok(f.name === "Priya Raman" && f.experience!.length === 2 && f.experience![0].company === "Globex" && f.experience![1].bullets[0] === "Built dashboards for sales team, cutting reporting time 40%", "fix my resume: fixed name, one Globex role first, cut line joined");
  ok(f.experience![1].start === "Jan 2019" && f.experience![1].title === "Analyst" && (f.links || []).includes("linkedin.com/in/priya") && f.skills!.flatMap((g) => g.items).length === 2, "fix my resume: one date style, normal capitals, link moved, repeats dropped");
  ok(JSON.stringify(f).length <= JSON.stringify(r).length + 40, "fix my resume: nothing is added");
}

// Questions shown to the person: real choices only; one-time code boxes are never asked.
{
  const q = "Are you eligible to work in the United States without Visa sponsorship, either now or in the future ?";
  const o = cleanOptions(q, ["NO", "YES", "Are you eligible to work in the United States without Visa sponsorship, either now or in the future (eg. F1, H-1B)? NO", "NO", "Select..."]);
  ok(o?.join() === "NO,YES", "options: the widget's own display text, placeholders and repeats are dropped");
  ok(isCodeQuestion("Enter verification code 1") && isCodeQuestion("Security code") && !isCodeQuestion("Zip code") && !isCodeQuestion("Postal code"), "options: one-time code boxes are recognised (zip codes aren't)");
}

// AI usage meter: price table, token mapping, and that a call is recorded with its user and feature.
ok(costUsd("claude-sonnet-5-5", { input: 1_000_000, output: 1_000_000 }) === 18, "cost: Sonnet 1M in + 1M out = $3 + $15");
ok(costUsd("claude-haiku-5-5", { input: 2000, output: 500 }) === 0.0045, "cost: Haiku 2k in + 500 out = $0.0045");
ok(costUsd("claude-sonnet-5-5", { cacheRead: 1_000_000, cacheWrite: 1_000_000 }) === 4.05, "cost: Sonnet cache read $0.30 + cache write $3.75 per 1M");
ok(costUsd("gemini-3.8-flash", { input: 1_000_000, output: 100_000, thinking: 900_000 }) === 3.5, "cost: Gemini thinking tokens are billed as output");
ok(costUsd("gemini-3.5-flash-lite", { input: 1_000_000, output: 1_000_000 }) === 0.5, "cost: Flash-Lite $0.10 + $0.40");
ok(priceFor("claude-haiku-5-5-20261001").price === AI_PRICES["claude-haiku-5-5"], "price: dated snapshot uses its base model's price");
ok(priceFor("claude-sonnet-9").source === "family" && priceFor("some-new-model").price === FALLBACK_PRICE, "price: unknown Sonnet → family price; unknown model → fallback");
ok(costUsd("claude-haiku-5-5", { input: -5, output: Number.NaN }) === 0, "cost: bad token counts never produce a negative or NaN cost");
{
  const a = anthropicUsage({ input_tokens: 100, output_tokens: 20, cache_read_input_tokens: 900, cache_creation_input_tokens: 50 });
  ok(a.input === 100 && a.cacheRead === 900 && a.cacheWrite === 50 && a.output === 20, "usage: Anthropic usage incl. cache tokens");
  const g = geminiUsage({ promptTokenCount: 1000, cachedContentTokenCount: 400, candidatesTokenCount: 30, thoughtsTokenCount: 200 });
  ok(g.input === 600 && g.cacheRead === 400 && g.output === 30 && g.thinking === 200, "usage: Gemini prompt minus cached, thinking separate");
}

async function aiMeterChecks() {
  const env = { a: process.env.ANTHROPIC_API_KEY, g: process.env.GEMINI_API_KEY, gg: process.env.GOOGLE_API_KEY, s: process.env.INGEST_SECRET };
  const realFetch = globalThis.fetch;
  process.env.ANTHROPIC_API_KEY = "test";
  delete process.env.GEMINI_API_KEY;
  delete process.env.GOOGLE_API_KEY;
  process.env.INGEST_SECRET = "test";
  globalThis.fetch = (async () => new Response(JSON.stringify({ model: "claude-haiku-5-5", content: [{ type: "text", text: "hi" }], usage: { input_tokens: 2000, output_tokens: 500 } }), { status: 200 })) as typeof fetch;
  try {
    __usageQueue.length = 0;
    const uid = "11111111-2222-4333-8444-555555555555";
    const out = await runWithAi({ userId: uid, feature: "route" }, async () => {
      tagAi({ taskId: "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee" });
      return claude("sys", [{ role: "user", content: "x" }], 50, { feature: "selftest" });
    });
    const row = __usageQueue[0];
    ok(out === "hi" && __usageQueue.length === 1, "meter: one row queued per AI request, reply unchanged");
    ok(row?.user_id === uid && row?.task_id === "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee" && row?.feature === "selftest" && row?.provider === "anthropic", "meter: user + task from runWithAi, explicit feature wins");
    ok(row?.cost === 0.0045 && row?.input === 2000 && row?.output === 500 && row?.ok === true, "meter: tokens and cost recorded");
    __usageQueue.length = 0;
    await runWithAi({ feature: "pilot" }, () => claude("sys", [{ role: "user", content: "x" }], 50));
    ok(__usageQueue[0]?.feature === "pilot" && __usageQueue[0]?.user_id === null, "meter: route feature used when the caller names none");
    __usageQueue.length = 0;
    globalThis.fetch = (async () => new Response("bad request", { status: 400 })) as typeof fetch;
    await claude("sys", [{ role: "user", content: "x" }], 50, { model: "tailor" });
    ok(__usageQueue[0]?.ok === false && __usageQueue[0]?.status === 400 && __usageQueue[0]?.feature === "tailor", "meter: failures recorded (feature from model kind outside any run)");
  } finally {
    __usageQueue.length = 0;
    globalThis.fetch = realFetch;
    for (const [k, v] of [["ANTHROPIC_API_KEY", env.a], ["GEMINI_API_KEY", env.g], ["GOOGLE_API_KEY", env.gg], ["INGEST_SECRET", env.s]] as const) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
}

// Auto-apply schedule: set times in the person's own time zone, quiet hours, spreading the daily limit.
{
  const at = (iso: string) => Date.parse(iso);
  const sc = { tz: "America/Chicago", times: ["08:30", "12:30", "18:30"], quiet: { from: 22, to: 7 } };
  ok(runNow(null, at("2026-10-27T03:00:00Z")).run, "schedule: none = runs every time");
  ok(runNow(sc, at("2026-10-27T13:33:00Z")).run && runNow(sc, at("2026-10-27T13:33:00Z")).runsLeft === 3, "schedule: 8:33 AM Chicago is the 8:30 run, 3 runs left");
  ok(!runNow(sc, at("2026-10-27T13:45:00Z")).run, "schedule: 8:45 AM is not a run time");
  ok(runNow(sc, at("2026-10-27T17:31:00Z")).runsLeft === 2, "schedule: at 12:31 PM two runs are left");
  ok(!runNow({ tz: "America/Chicago", quiet: { from: 22, to: 7 } }, at("2026-10-28T04:00:00Z")).run, "schedule: 11 PM is quiet hours");
  ok(runNow({ tz: "America/Chicago", quiet: { from: 22, to: 7 } }, at("2026-10-27T15:00:00Z")).run, "schedule: 10 AM outside quiet hours runs");
  ok(todaysRuns(sc, at("2026-10-27T15:00:00Z")).map((r) => r.state).join(",") === "done,next,later", "schedule: today's runs show done / next / later");
  ok(cleanSchedule({ tz: "UTC", times: ["25:00", "09:00", "09:00"] })?.times?.join() === "09:00", "schedule: bad and repeated times are dropped");
}

// Answer memory by meaning: the same question in other words is recognised; different ones are not.
{
  ok(sameMeaning("How did you hear about this position?", "How did you learn about this opportunity?"), "meaning: hear about position = learn about opportunity");
  ok(sameMeaning("Are you willing to relocate?", "Are you open to relocation?"), "meaning: willing to relocate = open to relocation");
  ok(sameMeaning("When can you start?", "What is your earliest start date?"), "meaning: when can you start = earliest start date");
  ok(!sameMeaning("Are you willing to relocate?", "Are you not willing to relocate?"), "meaning: a negation is a different question");
  ok(!sameMeaning("Are you willing to travel?", "Are you willing to relocate?"), "meaning: travel is not relocate");
  ok(!sameMeaning("Why do you want to work here?", "What are your salary expectations?"), "meaning: unrelated questions don't match");
}

async function precheckChecks() {
  // A Greenhouse form, read before the agent opens it: only questions the person must answer are asked up front.
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async () => new Response(JSON.stringify({ questions: [
    { label: "First Name", required: true, fields: [{ name: "first_name", type: "input_text" }] },
    { label: "Email", required: true, fields: [{ name: "email", type: "input_text" }] },
    { label: "Resume/CV", required: true, fields: [{ name: "resume", type: "input_file" }] },
    { label: "Why do you want to work at Acme?", required: true, fields: [{ name: "q1", type: "textarea" }] },
    { label: "What are your salary expectations?", required: true, fields: [{ name: "q2", type: "input_text" }] },
    { label: "Have you ever been convicted of a felony?", required: true, fields: [{ name: "q3", type: "multi_value_single_select", values: [{ label: "Yes", value: 1 }, { label: "No", value: 0 }] }] },
    { label: "LinkedIn Profile", required: false, fields: [{ name: "q4", type: "input_text" }] },
  ] }), { status: 200 })) as typeof fetch;
  try {
    const facts = buildFacts({ email: "a@b.co", name: "Gokul Dhamodaran", applicant: null, resume: { name: "GOKUL DHAMODARAN", experience: [], skills: [] } as never, auth: undefined, country: "US" });
    const ask = await questionsBefore({ jobId: "gh:acme:123", facts, answers: [], job: { title: "Analyst", company: "Acme" }, resume: null, consent: true });
    const labels = (ask || []).map((m) => m.label);
    ok(labels.some((l) => /felony/i.test(l)) && labels.some((l) => /salary/i.test(l)), "precheck: legal and pay questions are asked before applying");
    ok(!labels.some((l) => /why do you want|first name|email|resume/i.test(l)), "precheck: name, email, resume and why-us are not asked");
    const later = await questionsBefore({ jobId: "gh:acme:123", facts, answers: [{ qkey: "what are your salary expectations", question: "What are your salary expectations?", answer: "$120,000" }, { qkey: "have you ever been convicted of a felony", question: "Have you ever been convicted of a felony?", answer: "No" }], job: { title: "Analyst", company: "Acme" }, resume: null, consent: true });
    ok((later || []).length === 0, "precheck: once answered, nothing is asked");
    ok((await questionsBefore({ jobId: "wd:acme:1", facts, answers: [], job: { title: "A", company: "B" }, resume: null, consent: true })) === null, "precheck: other sites are read live, not ahead");
  } finally {
    globalThis.fetch = realFetch;
  }
  // Lever: custom question cards from the apply page.
  const card = JSON.stringify({ text: "Questions", fields: [
    { type: "multiple-choice", text: "Will you require visa sponsorship?", required: true, options: [{ text: "Yes" }, { text: "No" }] },
    { type: "textarea", text: "Why Initrode?", required: true },
    { type: "text", text: "Desired salary", required: false },
  ] }).replace(/"/g, "&quot;");
  const lv = parseLeverApply(`<form class="application-form"><input type="hidden" name="cards[1b2c][baseTemplate]" value="${card}"></form>`);
  ok(lv.length === 3 && lv[0].type === "select" && lv[0].options?.join() === "Yes,No" && Boolean(lv[0].required) && lv[1].type === "textarea", "precheck: Lever question cards are read with types, options and required");
  // Ashby: the form from its job-posting query.
  const ab = parseAshbyForm({ data: { jobPosting: { applicationForm: { sections: [{ fieldEntries: [
    { isRequired: true, field: { title: "Name", type: "String" } },
    { isRequired: true, field: { title: "Are you authorized to work in the US?", type: "Boolean" } },
    { isRequired: false, field: { title: "Pronouns", type: "ValueSelect", selectableValues: [{ label: "she/her" }, { label: "he/him" }] } },
    { isRequired: true, field: { title: "Resume", type: "File" } },
  ] }] } } } });
  ok(ab.length === 4 && ab[1].options?.join() === "Yes,No" && ab[2].options?.length === 2 && ab[3].type === "file", "precheck: Ashby form fields are read with types and options");
}

// Verification links: the real activation link wins over click-trackers and policy links (Vanguard's Workday email).
{
  const wd = "https://vanguard.wd5.myworkdayjobs.com/vanguard_external/activate/r604jj/?redirect=%2Fen-US%2Fvanguard_external%2Fjob%2Fapply";
  const html = `<a href="https://click.vanguardhr.com/ls/click?upn=abc">Click here</a> <a href="https://investor.vanguard.com/privacy">Privacy Policy</a>`;
  ok(verifyLink(html, `Click this link to confirm your email address ${wd}`) === wd, "mail: Workday activation link found in the text part even when HTML links are tracked");
  ok(verifyLink(`<a href="https://acme.wd1.myworkdayjobs.com/ext/activate/tok123">Verify</a>`, "") === "https://acme.wd1.myworkdayjobs.com/ext/activate/tok123", "mail: Workday activation link found in HTML");
  ok(verifyLink(`<a href="https://x.com/privacy">p</a>`, "Your code is 123456") === null, "mail: no link when there is only a privacy link");
}

// Resume engine: country formats (resume vs CV, paper, personal statement) and Harvard's bullet rules.
import { formatFor, pagesFor, sectionOrderFor, COUNTRY_FORMATS, DEFAULT_FORMAT } from "../src/lib/resume/country";
import { lintBullets, harvardScore, isActionVerb, HARVARD_PROMPT } from "../src/lib/resume/harvard";
import { formatPrompt, matchFrom } from "../src/lib/tailor";
import type { ResumeContent } from "../src/lib/types";
{
  const gb = formatFor("GB"), us = formatFor("us"), de = formatFor("DE"), inn = formatFor("IN");
  ok(gb.docName === "CV" && gb.paper === "a4" && gb.personalStatement && gb.spelling === "uk" && gb.maxPages === 2, "format: UK = CV, A4, personal statement, UK spelling, up to 2 pages");
  ok(us.docName === "Resume" && us.paper === "letter" && us.spelling === "us" && us.photo === "never" && !us.personalStatement, "format: US = resume, Letter, US spelling, no photo");
  ok(formatFor("CA").paper === "letter" && formatFor("CA").photo === "never", "format: Canada = Letter, no photo");
  ok(de.photo === "optional" && de.personalDetails === "optional" && de.dateFormat === "MM/YYYY", "format: Germany allows photo/personal details only as optional");
  ok(inn.photo === "never" && formatFor("UK").code === "GB" && formatFor("ZZ") === DEFAULT_FORMAT && formatFor(null) === DEFAULT_FORMAT, "format: India no photo; UK alias; unknown = default");
  ok([...Object.values(COUNTRY_FORMATS), DEFAULT_FORMAT].every((f) => f.references === false && ["never", "optional"].includes(f.photo) && ["never", "optional"].includes(f.personalDetails) && f.note.length > 20), "format: never a references line, photo/details never on by default, every country has a note");
  ok(Boolean(formatFor("AU").referencesNote) && formatFor("AU").docName === "Resume", "format: Australia = resume, referees noted but left off");
  const now = new Date("2026-10-28T00:00:00Z");
  const grad = { experience: [{ title: "Intern", company: "Acme", start: "Jun 2026", end: "Aug 2026", bullets: [] }], education: [{ degree: "BSc", school: "Leeds", end: "2026" }] };
  const senior = { experience: [{ title: "Lead", company: "Acme", start: "Jan 2015", end: "Present", bullets: [] }], education: [{ degree: "BSc", school: "Leeds", end: "2014" }] };
  const undated = { experience: [{ title: "Analyst", company: "Acme", bullets: [] }], education: [{ degree: "BSc", school: "Leeds", end: "2014" }] };
  ok(sectionOrderFor(grad, now) === "education-first" && sectionOrderFor(senior, now) === "experience-first" && sectionOrderFor(undated, now) === "experience-first", "format: education first only for new grads / under 2 years");
  ok(pagesFor(gb, grad, now) === 1 && pagesFor(gb, senior, now) === 2 && pagesFor(us, { ...senior, experience: [{ ...senior.experience[0], start: "Jan 2021" }] }, now) === 1 && pagesFor(us, senior, now) === 2, "format: 1 page early career; US 1 page under 10 years");
  const gp = formatPrompt(gb, senior as never);
  ok(/UK\/Commonwealth spelling/.test(gp) && /personal statement/.test(gp) && /Never add a photo, date of birth/.test(gp) && /A4/.test(gp), "format: UK writing rules ask for UK spelling, a personal statement, A4 and no photo/DOB");
  ok(/US spelling/.test(formatPrompt(us)) && !/personal statement/.test(formatPrompt(us)), "format: US writing rules = US spelling, no personal statement");
  ok(/Never invent/.test(HARVARD_PROMPT) && /action verb/.test(HARVARD_PROMPT), "harvard: writer prompt says action verb first, never invent");

  ok(isActionVerb("Led") && isActionVerb("Built") && isActionVerb("Leads") && isActionVerb("Containerized") && isActionVerb("Identify") && !isActionVerb("The") && !isActionVerb("Team"), "harvard: action verbs in any tense");
  const cv: ResumeContent = { name: "A", experience: [{ title: "Analyst", company: "Monzo", start: "Jan 2022", end: "Present", bullets: [
    "Responsible for managing the weekly reports",
    "I led a team of 4 analysts",
    "Built SQL dashboards used by 40 people",
    "Built a churn model that cut losses by 12%",
    "The dashboard was used by the US sales team every week for 3 years",
    "Analyzed customer data across 6 markets, and the results were presented to leadership, which led to a new pricing plan that the company adopted across every region and product line in 2023",
    "Ran Phase I trial reporting for US clients",
    "Presented findings to leadership",
  ] }] };
  const li = lintBullets(cv);
  const kinds = (n: number) => li.filter((x) => x.bullet === n).map((x) => x.kind);
  ok(kinds(0).includes("weak") && kinds(0).includes("metric"), "harvard: 'Responsible for' is a weak opener (and gets a quantify tip)");
  ok(kinds(1).includes("pronoun") && !kinds(1).includes("metric"), "harvard: 'I led…' uses a pronoun");
  ok(kinds(2).length === 0, "harvard: a clean bullet passes");
  ok(kinds(3).includes("repeat"), "harvard: the same opening verb twice in one role is flagged");
  ok(kinds(4).includes("verb") && !kinds(4).includes("pronoun"), "harvard: no action verb flagged; 'US' is not a pronoun");
  ok(kinds(5).includes("long"), "harvard: over 30 words is too long");
  ok(kinds(6).join() === "metric", "harvard: 'Phase I' and 'US clients' are not pronouns");
  ok(kinds(7).join() === "metric" && li.find((x) => x.bullet === 7)!.soft, "harvard: no number is only a soft tip");
  ok(li[0].kind === "weak" && li.every((x) => x.where.startsWith("Analyst · Monzo, bullet ")), "harvard: hard issues first, each says where");
  const hs = harvardScore(cv);
  ok(hs.total === 8 && hs.ok === 3 && hs.quantified === 5, "harvard: score counts passing bullets (soft tips don't fail a bullet)");
  ok(harvardScore({ name: "A" }).total === 0 && lintBullets(null).length === 0, "harvard: empty resume has nothing to check");

  const own: ResumeContent = { name: "A", skills: [{ group: "Tools", items: ["SQL", "Tableau"] }], experience: [{ title: "Analyst", company: "Monzo", bullets: ["Built SQL dashboards used by 40 people"] }] };
  const m = matchFrom([
    { requirement: "SQL", evidence: "Built SQL dashboards used by 40 people" },
    { requirement: "Budget ownership", evidence: "Managed a $5M marketing budget" },
    { requirement: "Python", evidence: null },
  ], [], own);
  ok(m.total === 3 && m.covered === 1 && m.skills[0].evidence !== null && m.skills[1].evidence === null && m.skills[2].evidence === null, "match: AI evidence kept only when it's really in the resume");
  const mk = matchFrom([], ["sql", "tableau", "python"], own);
  ok(mk.total === 3 && mk.covered === 2 && /SQL/.test(mk.skills[0].evidence || "") && mk.skills[2].evidence === null, "match: without AI, keywords are checked against the person's own resume");
  ok(matchFrom([], [], own).covered === 0 && matchFrom([], [], own).total === 0, "match: nothing to match = 0 of 0, never 100%");
}

import { addDays as calAddDays, gridDays, groupByDay, isAllDay as calIsAllDay, layoutDay, monthGrid, nowOffset, rangeFor, rangeTitle, roundTone, shiftAnchor, slotAt, startOfWeek } from "../src/lib/calendar-grid";
import { computeStreak, localDayKey, streakNudge, weekdayLetter } from "../src/lib/streak";
import { ROUNDS as CAL_ROUNDS } from "../src/lib/calendar";

// Interviews calendar (Google-style): weeks start Sunday, titles, navigation, and where events sit in the time grid.
{
  const wed = new Date(2026, 9, 28, 15, 20); // Wed Oct 28 2026, local time
  ok(startOfWeek(wed).getDay() === 0 && startOfWeek(wed).getDate() === 25, "calendar: the week of Wed Oct 28 starts Sunday Oct 25");
  const grid = monthGrid(new Date(2026, 9, 5));
  ok(grid.length === 42 && grid[0].getDay() === 0 && grid[0].getMonth() === 8 && grid[0].getDate() === 27, "calendar: October 2026 month grid is 6 weeks from Sun Sep 27");
  ok(gridDays("week", wed).length === 7 && gridDays("day", wed).length === 1 && gridDays("day", wed)[0].getHours() === 0, "calendar: week shows 7 days, day shows 1 from midnight");
  ok(rangeTitle("month", wed) === "October 2026", "calendar: month title");
  ok(rangeTitle("week", wed) === "Oct 25 – 31, 2026", "calendar: week title in one month");
  ok(rangeTitle("week", new Date(2026, 10, 30)) === "Nov 29 – Dec 5, 2026", "calendar: week title across months");
  ok(rangeTitle("week", new Date(2026, 11, 30)) === "Dec 27, 2026 – Jan 2, 2027", "calendar: week title across years");
  ok(rangeTitle("day", wed) === "Wednesday, October 28, 2026", "calendar: day title");
  ok(shiftAnchor("month", new Date(2026, 0, 31), 1).getMonth() === 1 && shiftAnchor("month", new Date(2026, 0, 31), 1).getDate() === 28, "calendar: next month from Jan 31 lands on Feb 28");
  ok(shiftAnchor("week", wed, -1).getDate() === 21 && shiftAnchor("day", wed, 1).getDate() === 29, "calendar: previous week / next day");
  const r = rangeFor("agenda", wed);
  ok(r.start.getHours() === 0 && Math.round((r.end.getTime() - r.start.getTime()) / 864e5) === 30, "calendar: agenda shows 30 days from the day picked");

  const day = new Date(2026, 9, 28);
  const at = (h: number, m: number, d = 28) => new Date(2026, 9, d, h, m);
  const p1 = layoutDay([
    { id: "A", start: at(10, 0), end: at(11, 0) },
    { id: "B", start: at(10, 30), end: at(11, 30) },
    { id: "C", start: at(11, 30), end: at(12, 0) },
    { id: "D", start: at(13, 0), end: at(13, 10) },
  ], day);
  const pos = (id: string, list = p1) => list.find((x) => x.id === id)!;
  ok(pos("A").top === 600 && pos("A").height === 60 && pos("A").col === 0 && pos("A").cols === 2, "calendar: 10–11 AM sits at 600 min, 60 tall, left of two");
  ok(pos("B").col === 1 && pos("B").cols === 2, "calendar: an overlapping event goes side by side");
  ok(pos("C").col === 0 && pos("C").cols === 1, "calendar: an event starting when the others end is full width");
  ok(pos("D").height === 20, "calendar: a 10-minute event is drawn at least 20 minutes tall");
  const p2 = layoutDay([
    { id: "A", start: at(9, 0), end: at(10, 0) },
    { id: "B", start: at(9, 30), end: at(11, 0) },
    { id: "C", start: at(10, 0), end: at(10, 30) },
  ], day);
  ok(pos("C", p2).col === 0 && pos("C", p2).cols === 2 && pos("B", p2).col === 1, "calendar: a freed column is reused within the same overlap group");
  const three = layoutDay([0, 1, 2].map((i) => ({ id: `x${i}`, start: at(14, 0), end: at(15, 0) })), day);
  ok(three.every((x) => x.cols === 3) && new Set(three.map((x) => x.col)).size === 3, "calendar: three at the same time are three columns");
  const late = { id: "L", start: at(23, 0), end: at(1, 0, 29) };
  ok(pos("L", layoutDay([late], day)).top === 1380 && pos("L", layoutDay([late], day)).height === 60, "calendar: 11 PM–1 AM shows its first hour on day one");
  ok(pos("L", layoutDay([late], calAddDays(day, 1))).top === 0 && pos("L", layoutDay([late], calAddDays(day, 1))).height === 60, "calendar: …and its second hour on the next day");
  ok(layoutDay([late], calAddDays(day, 2)).length === 0, "calendar: nothing on the day after");

  const slot = slotAt(day, 10.5 * 44 + 7, 44);
  ok(slot.getHours() === 10 && slot.getMinutes() === 30, "calendar: clicking just below 10:30 makes a 10:30 slot");
  ok(slotAt(day, 99999, 44).getHours() === 23, "calendar: clicking below the grid stays in the day");
  ok(nowOffset(at(9, 15), day) === 555 && nowOffset(at(9, 15, 27), day) === null, "calendar: the now line is only on today");
  const g = groupByDay([{ id: "1", start: at(9, 0, 30), end: at(10, 0, 30) }, { id: "2", start: at(8, 0, 28), end: at(9, 0, 28) }, { id: "3", start: at(8, 0, 30), end: at(9, 0, 30) }], day, calAddDays(day, 7));
  ok(g.length === 2 && g[0].day.getDate() === 28 && g[1].items.map((x) => x.id).join() === "3,1", "calendar: agenda groups by day in time order");
  ok(calIsAllDay(1440) && !calIsAllDay(45), "calendar: 24 hours or more is all-day");
  const tones = CAL_ROUNDS.map(roundTone);
  ok(new Set(tones).size === CAL_ROUNDS.length && !tones.includes("gray"), "calendar: every round has its own color");
}

// Daily streak: a day counts with one application; today not done yet doesn't break it until the day ends.
{
  const tz = "America/Chicago";
  const today = new Date("2026-10-28T15:00:00Z"); // 10 AM in Chicago
  const days = ["2026-10-25T18:00:00Z", "2026-10-26T18:00:00Z", "2026-10-27T18:00:00Z"];
  const s1 = computeStreak(days, today, tz);
  ok(s1.current === 3 && !s1.todayDone && s1.atRisk, "streak: three days in a row, today not done yet = 3 and at risk");
  ok(streakNudge(s1) === "Apply today to keep your 3-day streak.", "streak: nudge asks to apply today");
  const s2 = computeStreak([...days, "2026-10-28T14:00:00Z", "2026-10-28T14:30:00Z"], today, tz);
  ok(s2.current === 4 && s2.todayDone && !s2.atRisk && s2.best === 4, "streak: applying today makes it 4 (two the same day count once)");
  ok(s2.last7.length === 7 && s2.last7[6] && s2.last7Days[6] === "2026-10-28" && s2.last7.filter(Boolean).length === 4, "streak: last 7 days end today");
  ok(computeStreak(["2026-10-26T18:00:00Z"], today, tz).current === 0, "streak: missing yesterday breaks it");
  ok(computeStreak(["2026-10-28T04:30:00Z"], today, tz).current === 1 && !computeStreak(["2026-10-28T04:30:00Z"], today, tz).todayDone, "streak: 11:30 PM local counts for that local day, not the UTC one");
  ok(localDayKey(new Date("2026-10-28T04:30:00Z"), tz) === "2026-10-27" && localDayKey(new Date("2026-10-28T04:30:00Z"), "UTC") === "2026-10-28", "streak: local day follows the time zone");
  const gap = computeStreak(["2026-10-20T15:00:00Z", "2026-10-21T15:00:00Z", "2026-10-22T15:00:00Z", "2026-10-27T15:00:00Z"], today, tz);
  ok(gap.current === 1 && gap.best === 3, "streak: best run is kept after a break");
  ok(streakNudge(computeStreak([], today, tz)) === "Apply to one job today to start a streak.", "streak: empty history nudges to start");
  ok(/best is 3 days/.test(streakNudge(computeStreak(["2026-10-20T15:00:00Z", "2026-10-21T15:00:00Z", "2026-10-22T15:00:00Z"], today, tz))), "streak: broken streak mentions the best");
  const dst = computeStreak(["2026-10-31T17:00:00Z", "2026-11-01T17:00:00Z", "2026-11-02T17:00:00Z"], new Date("2026-11-02T20:00:00Z"), tz);
  ok(dst.current === 3 && dst.todayDone, "streak: the daylight-saving change (Nov 1) doesn't skip a day");
  ok(computeStreak([new Date("2026-10-28T14:00:00Z"), "not a date", null, "2026-10-29T18:00:00Z"], today, tz).current === 1, "streak: Dates and strings mix; bad and future values are ignored");
  ok(weekdayLetter("2026-10-28") === "W" && weekdayLetter("2026-10-25") === "S", "streak: weekday letters");
}

// Applications from any site's confirmation email: receipt vs job alert, and company + role read from the mail.
{
  type S = { from: string; name: string; subject: string; body: string };
  const read = (x: S) => {
    const c = classifyMail(x.from, x.subject, x.body);
    const m = { from_addr: x.from, from_name: x.name, subject: x.subject, body: x.body };
    return { c, receipt: receiptVerdict(m, c.kind, c.sure).receipt, job: parseAppliedJob(m) };
  };
  const receipts: [string, S, string, string | null, string | null][] = [
    ["LinkedIn Easy Apply", { from: "jobs-noreply@linkedin.com", name: "LinkedIn", subject: "Gokul, your application was sent to Stripe", body: "Your application was sent to Stripe\n\nStripe\nSoftware Engineer, Payments\nStripe · San Francisco, CA (Hybrid)\n\nApplied on October 27, 2026\nView job: https://www.linkedin.com/comm/jobs/view/4012345678/?trackingId=abc\n\nTop jobs for you\nSenior Engineer at Foo\nApply now to similar jobs" }, "Stripe", "Software Engineer, Payments", "https://www.linkedin.com/jobs/view/4012345678/"],
    ["Indeed", { from: "indeedapply@indeed.com", name: "Indeed Apply", subject: "Indeed Application: Data Analyst", body: "Application submitted\nData Analyst\nAcme Analytics - Austin, TX\n\nThe following items were sent to Acme Analytics. Good luck!\n• Application\n• Resume\nhttps://www.indeed.com/viewjob?jk=0a1b2c3d4e5f6a7b&from=ia" }, "Acme Analytics", "Data Analyst", "https://www.indeed.com/viewjob?jk=0a1b2c3d4e5f6a7b"],
    ["Workday", { from: "vanguard@myworkday.com", name: "Vanguard", subject: "Thank You For Applying!", body: "Dear Gokul,\n\nThank you for applying for the Senior Data Analyst (R123456) position at Vanguard. We have received your application and our recruiting team will review your qualifications.\nIf your skills match our needs, we will contact you about next steps." }, "Vanguard", "Senior Data Analyst", null],
    ["Greenhouse", { from: "no-reply@us.greenhouse-mail.io", name: "Datadog Hiring Team", subject: "Thank you for applying to Datadog", body: "Hi Gokul,\n\nThanks for applying to Datadog. We received your application for our Product Manager - Observability position and our team will review it shortly.\n\nIf there is a fit, we will reach out." }, "Datadog", "Product Manager - Observability", null],
    ["Lever", { from: "no-reply@hire.lever.co", name: "Plaid", subject: "Thank you for your application to Plaid", body: "Hi Gokul,\n\nThank you for your interest in Plaid! We've received your application for Product Designer and will be reviewing it soon." }, "Plaid", "Product Designer", null],
    ["Ashby", { from: "no-reply@ashbyhq.com", name: "Ramp Recruiting", subject: "Thanks for applying to Ramp", body: "Hi Gokul,\n\nThank you for applying for the Founding Engineer role at Ramp. We've received your application and will be in touch if there's a match." }, "Ramp", "Founding Engineer", null],
    ["iCIMS", { from: "careers-acme@talent.icims.com", name: "Acme Careers", subject: "Thank you for applying – Acme Health", body: "Thank you for your interest in the Business Analyst II (Job ID 2026-12345) position at Acme Health. We have received your application." }, "Acme Health", "Business Analyst II", null],
    ["SmartRecruiters", { from: "noreply@smartrecruiters.com", name: "Bosch", subject: "Your application for Marketing Manager", body: "Dear Gokul, thank you for your application for Marketing Manager at Bosch. We will review it carefully." }, "Bosch", "Marketing Manager", null],
    ["Taleo", { from: "donotreply@taleo.net", name: "Oracle Talent", subject: "Kroger - Application received: Financial Analyst (Job Number 2601234)", body: "Thank you for applying. We have received your application." }, "Kroger", "Financial Analyst", null],
    ["careers site, no title", { from: "talent@notion.so", name: "Notion", subject: "Thank you for applying!", body: "Hi Gokul, thanks for applying to Notion! We've received your application and our team will be reviewing it." }, "Notion", null, null],
  ];
  for (const [label, x, company, title, url] of receipts) {
    const r = read(x);
    ok(r.receipt, `receipt: ${label} confirmation is an application receipt`);
    ok(r.job.company === company && r.job.title === title, `receipt: ${label} reads ${company} / ${title ?? "(no title)"} (got ${r.job.company} / ${r.job.title})`);
    if (url) ok(r.job.url === url, `receipt: ${label} keeps a clean job link`);
  }
  ok(placeholderTitle("Notion") === "Role at Notion", "receipt: an unreadable title becomes 'Role at <Company>' (never invented)");
  ok(senderLabel({ from_addr: "vanguard@myworkday.com" }, "Vanguard") === "Vanguard via Workday" && senderLabel({ from_addr: "jobs-noreply@linkedin.com" }, "Stripe") === "LinkedIn", "receipt: sender shown as 'Vanguard via Workday' / 'LinkedIn'");
  // Mentions a possible later assessment: still a receipt when the classifier wasn't sure.
  const wdTest = read({ from: "acme@myworkday.com", name: "Acme", subject: "Thank You For Applying!", body: "Thank you for applying for the Analyst position at Acme. As part of our process you may be asked to complete an assessment." });
  ok(wdTest.c.kind === "assessment" && !wdTest.c.sure && wdTest.receipt && wdTest.job.title === "Analyst", "receipt: a receipt that mentions a possible assessment still creates the application");

  const negatives: [string, S][] = [
    ["LinkedIn job alert", { from: "jobalerts-noreply@linkedin.com", name: "LinkedIn Job Alerts", subject: "“data analyst”: 30+ new jobs in Austin, TX", body: "Your job alert for data analyst in Austin. Acme is hiring. Data Analyst at Acme. Apply now. Thanks for applying to more jobs on LinkedIn." }],
    ["'Jobs you may be interested in'", { from: "jobs-listings@linkedin.com", name: "LinkedIn", subject: "Jobs you may be interested in", body: "Thank you for your interest in LinkedIn jobs. Recommended for you: Software Engineer at Foo." }],
    ["Glassdoor 'new jobs for you'", { from: "noreply@glassdoor.com", name: "Glassdoor Jobs", subject: "New jobs for you: Data Analyst", body: "We found 25 new jobs matching your search. Thanks for applying!" }],
    ["newsletter", { from: "newsletter@indeed.com", name: "Indeed Career Guide", subject: "5 tips for your job search this week", body: "Our weekly newsletter. Thank you for your application tips." }],
    ["rejection", { from: "no-reply@us.greenhouse-mail.io", name: "Datadog Hiring Team", subject: "Thank you for your interest in Datadog", body: "Hi Gokul, thank you for applying. Unfortunately, we have decided to move forward with other candidates." }],
    ["recruiter outreach", { from: "jane@talentco.com", name: "Jane Smith", subject: "Exciting opportunity: Senior Data Analyst", body: "Hi Gokul, I came across your profile and thought you would be a great fit. Would you be interested in a quick chat about a role at my client? Thanks for your interest." }],
    ["interview invite", { from: "recruiting@acme.com", name: "Acme Recruiting", subject: "Interview invitation – Acme", body: "Thanks for applying! We'd like to invite you to an interview. Please pick a time: https://calendly.com/acme/30min" }],
  ];
  for (const [label, x] of negatives) ok(!read(x).receipt, `receipt: ${label} never creates an application`);

  // Stage moves from email (never backwards).
  const k = (subject: string, body: string) => classifyMail("x@acme.com", subject, body);
  ok(k("Update on your application", "Great news, you've been shortlisted for the Data Analyst role.").kind === "in_review", "stage: shortlisted → under review");
  ok(JSON.stringify(k("Acme application", "Hi Gokul, we'd like to move forward with your application and will be in touch about next steps.")) === JSON.stringify({ kind: "in_review", sure: true }), "stage: 'we'd like to move forward with your application' → under review (sure)");
  ok(k("Thank you for applying", "We received your application. If we'd like to move forward with your candidacy, we will contact you.").kind === "received", "stage: 'if we'd like to move forward' in a receipt stays a receipt");
  ok(JSON.stringify(k("Next steps", "Thanks for your time. I'd love to discuss next steps with you this week.")) === JSON.stringify({ kind: "in_review", sure: false }), "stage: 'next steps' alone is under review, confirmed before moving");
  ok(k("Acme | Online assessment", "Please complete the CodeSignal General Coding Assessment within 7 days.").kind === "assessment" && k("Your coding challenge", "You have been invited to a HackerRank test.").kind === "assessment", "stage: CodeSignal / HackerRank → assessment");
  ok(k("Take-home exercise", "Please complete the take-home exercise by Friday and send it back to us.").kind === "assessment", "stage: take-home → assessment");
  ok(k("Interview invitation – Acme", "We'd like to invite you to an interview. Please pick a time: https://calendly.com/acme/30min").kind === "interview", "stage: interview invite with a scheduling link → interview");
  ok(k("Offer of employment", "We are pleased to extend an offer for the Data Analyst position.").kind === "offer", "stage: offer → offer");
  ok(k("Your application to Acme", "Unfortunately, we have decided to move forward with other candidates.").kind === "rejection", "stage: rejection → not selected");
  ok(nextStatus("interview", "in_review") === undefined && nextStatus("applied", "in_review") === "in_review" && nextStatus("assessment", "interview") === "interview", "stage: shortlist mail never moves an interview back");

  // Follow-up nudges.
  const day = 864e5, now = Date.parse("2026-10-28T12:00:00Z");
  const app = (o: object) => ({ status: "applied", applied_at: new Date(now - 12 * day).toISOString(), created_at: new Date(now - 12 * day).toISOString(), events: [] as { at: string; type: string }[], ...o });
  ok(followUpDue(app({}), now) === 12, "follow-up: applied 12 days ago with no reply → nudge (12 days)");
  ok(followUpDue(app({ applied_at: new Date(now - 4 * day).toISOString() }), now) === null, "follow-up: 4 days is too soon");
  ok(followUpDue(app({ status: "interview" }), now) === null, "follow-up: not once the company replied");
  ok(followUpDue(app({ events: [{ at: new Date(now - 3 * day).toISOString(), type: "follow_up" }] }), now) === null, "follow-up: quiet for 10 days after the person followed up");
  const d = followUpDraft({ company: "Stripe", title: "Software Engineer", appliedAt: "2026-10-15T15:00:00Z", name: "Gokul" });
  ok(d.subject.includes("Software Engineer") && d.body.includes("Stripe") && d.body.includes("the Software Engineer role") && d.body.includes("October 15") && d.body.trim().endsWith("Gokul"), "follow-up: draft names the company, role and date");
  ok(!followUpDraft({ company: "Notion", title: "Role at Notion", titleGuess: true }).body.includes("Role at Notion"), "follow-up: an unconfirmed title is not used in the draft");
}


function studioChecks() {
  // Parser: the real upload that used to come out broken.
  const p = parseResumeText(readFileSync("scripts/fixtures/messy-resume.txt", "utf8"), "Sam Rivera");
  const ex = p.experience || [];
  ok(!!(p.headline?.startsWith("Business Analyst")), "parse: headline line kept");
  ok(ex[0]?.title === "Founder & Product Lead (Independent Project)" && ex[0]?.company === "Northwind Labs" && ex[0]?.url === "nw360-analytics-web.onrender.com" && ex[0]?.location === "Springfield, IL", "parse: title | company, city | site → clean fields + url");
  ok(ex[2]?.title === "Academic Aide, Data Analytics" && ex[2]?.company === "Prairie State University" && ex[2]?.location === "Peoria, IL", "parse: 'Aide' title not swapped into location");
  const brief = ex.filter((e) => e.brief);
  ok(brief.length === 3 && brief[1].title === "Digital Marketing & Business Development Intern" && brief[1].company === "AirFresh" && brief[2].start === "Nov 2018" && brief[2].end === "Dec 2019", "parse: 'Earlier experience' line → 3 brief roles with dates");
  ok(p.education?.[0]?.end === "Expected Dec 2026" && p.education?.[0]?.location === "Peoria, IL", "parse: 'Expected' belongs to the date");
  const p2 = parseResumeText("Jane Doe\nEXPERIENCE\nData Analyst | Booking.com, Amsterdam, Netherlands    Jan 2022 – Present\n• Built dashboards for 40 markets used by pricing teams every week.\n", "Jane Doe");
  ok(p2.experience?.[0]?.company === "Booking.com" && !p2.experience?.[0]?.url, "parse: a company named like a site stays the company");

  // Repair: the stored broken version of the same resume.
  const stored = JSON.parse(readFileSync("scripts/fixtures/messy-stored.json", "utf8"));
  const r = repairResume(stored);
  const rx = r.experience || [];
  ok(!!(rx[0].company === "Northwind Labs" && rx[0].url?.includes("onrender.com") && rx[0].title.endsWith("(Independent Project)")), "repair: site out of the company, qualifier back in brackets");
  ok(rx[2].title === "Academic Aide, Data Analytics" && rx[2].location === "Peoria, IL", "repair: title moved back out of location");
  ok(rx.filter((e) => e.brief).map((e) => e.company).join(",") === "Bento Box Co,AirFresh,Trailspeed International", "repair: garbled earlier roles rebuilt");
  ok(r.education?.[0].end === "Expected Dec 2026" && r.education?.[0].location === "Peoria, IL", "repair: Expected moved to the date");
  ok(r.skills?.[1].items[0] === "SQL (PostgreSQL, DuckDB)", "repair: skill cut inside brackets rejoined");
  ok(JSON.stringify(repairResume(r)) === JSON.stringify(r), "repair: idempotent");
  ok(splitItems("SQL (PostgreSQL, DuckDB), Python (pandas), Excel").length === 3, "editor: comma split keeps brackets together");

  // Polish
  ok(deCliche("Spearheaded campaigns utilizing SQL, driving a 140% surge") === "Led campaigns using SQL, driving a 140% increase", "polish: clichés → plain verbs, tense kept");
  ok(honestHeadline("Account Executive | B2B Pipeline Growth", "Account Executive", r, "Growth & Revenue Analyst") === "Growth & Revenue Analyst | B2B Pipeline Growth", "polish: never relabel the person as the target job");
  ok(!!(honestHeadline("Digital Marketing Specialist | SEO", "Marketing Specialist", r, "X")?.startsWith("Digital Marketing Specialist")), "polish: a title they held is allowed");
  const sk = cleanSkills([{ group: "Sales", items: ["A/B Testing"] }, { group: "CRM", items: ["Salesforce", "HubSpot", "HubSpot CRM & Marketing Automation", "Demandbase"] }, { group: "BI", items: ["Power BI", "Tableau", "SQL", "Salesforce"] }], ["HubSpot CRM & Marketing Automation"]);
  ok(sk.length === 2 && !sk.some((g) => g.items.includes("HubSpot CRM & Marketing Automation")) && sk.flatMap((g) => g.items).filter((i) => i === "Salesforce").length === 1, "polish: skills de-duplicated, cert removed, 1-item group folded");
  ok(tightenSummary("Analyst with 5+ years. Built a platform I designed end to end. Based in Springfield, IL.") === "Analyst with 5+ years. Built a platform designed end to end.", "polish: filler sentence and pronoun removed");
  ok(orderExperience([...rx].reverse())[0].title.startsWith("Founder") && orderExperience([...rx].reverse()).slice(-3).every((e) => e.brief), "polish: current role first, brief roles last");

  // Truth guard
  ok(unprovenTerms("Built Snowflake and dbt models in Looker Studio", norm("SQL Looker Studio Power BI"), "Snowflake dbt Looker experience").includes("Snowflake"), "guard: a posting tool the person never used is caught");
  const g = guard(r, { ...r, headline: "Business & Data Analyst | Kubernetes | SQL", experience: rx.map((e, i) => (i === 3 ? { ...e, title: "Account Executive", bullets: ["Owned Snowflake pipelines for 500 accounts.", ...e.bullets] } : e)) }, "Account Executive Snowflake Kubernetes pipelines");
  ok(g.experience?.[3].title === "Senior Analyst, Growth Marketing" && !g.experience?.[3].bullets.some((b) => b.includes("Snowflake")), "guard: titles restored, invented bullet dropped");
  ok(!!(!g.headline?.includes("Kubernetes") && g.headline?.includes("SQL")), "guard: headline can't claim a posting skill the person lacks");
  ok(!!(g.experience?.[0].url?.includes("onrender") && g.experience?.filter((e) => e.brief).length === 3), "guard: links and brief roles kept");

  const inflated = guard(r, { ...r, experience: rx.map((e, i) => (i === 3 ? { ...e, bullets: ["Accelerated qualified pipeline growth by 35% across 100+ enterprise accounts using HubSpot.", e.bullets[0]] } : e)) }, "");
  ok(/contribut/i.test(inflated.experience?.[3].bullets[0] || ""), "guard: shared credit (contributing to 35%) can't become 'Accelerated 35%'");
  const sk2 = guard(r, { ...r, skills: [{ group: "Data", items: ["SQL (window functions)", "Python (pandas, FastAPI)", "Tableau"] }] }, "SQL Python Excel Tableau");
  const items2 = sk2.skills?.flatMap((g) => g.items) || [];
  ok(items2.includes("SQL") && items2.some((i) => i.startsWith("Python (pandas")) && items2.includes("Advanced Excel"), "guard: proven skills kept from bracketed forms; dropped posting skill restored");

  const src3 = ["Directed brand and creative for the A91 funding round and the Dunn Solutions acquisition.", "Ran A/B tests on creatives and audiences across Google Ads, LinkedIn and Meta."];
  const g3 = grounded(["Directed brand and creative initiatives supporting the corporate A91 funding round and the Dunn Solutions acquisition, collaborating with executive stakeholders across multiple functions.", "Ran A/B tests on creatives and audiences across Google Ads, LinkedIn, and Meta."], src3);
  ok(g3[0] === src3[0] && g3[1].startsWith("Ran A/B tests"), "guard: padded bullet replaced by the person's own; grounded rewrite kept");

  const five = ["A", "B", "C", "D", "E"].map((n) => ({ name: n, bullets: ["one.", "two.", "three."] }));
  const pb = projectBudget(five, 14);
  ok(pb.length === 4 && pb.map((p) => p.bullets.length).join(",") === "2,2,1,1", "projects: at most 4, 2 lines for the top two, 1 for the rest");
  const pb2 = projectBudget(five, 5);
  ok(pb2.reduce((n, p) => n + p.bullets.length, 0) < 5 && pb2.length >= 2, "projects: never more project lines than experience lines");

  // Playbooks
  ok(playbookFor("Google LLC").key === "google" && playbookFor("Meta Platforms").key === "meta" && playbookFor("Amazon Web Services (AWS)").key === "amazon", "playbook: big tech by name");
  ok(playbookFor("Deloitte Consulting").kind === "consulting" && playbookFor("JPMorgan Chase & Co.").kind === "finance" && playbookFor("Caterpillar Inc.").kind === "enterprise", "playbook: firm kinds");
}

studioChecks();

/** A resume Vantage renders must read back exactly: from its embedded copy, and from the visible text alone. */
async function roundTripChecks() {
  const { resumePdf, embeddedResume } = await import("../src/lib/resume/pdf");
  const { fileToText } = await import("../src/lib/resume/extract");
  const { parseResumeText: parseText, parseQuality } = await import("../src/lib/resume/parse");
  const src = JSON.parse(readFileSync("scripts/fixtures/roundtrip.json", "utf8"));
  const pdf = await resumePdf(src);
  const emb = await embeddedResume(pdf);
  ok(!!emb && JSON.stringify(emb.experience) === JSON.stringify(src.experience) && JSON.stringify(emb.projects) === JSON.stringify(src.projects), "round trip: a Vantage PDF carries its exact structured copy");
  const text = await fileToText("r.pdf", "application/pdf", pdf.buffer.slice(pdf.byteOffset, pdf.byteOffset + pdf.byteLength) as ArrayBuffer);
  const p = parseText(text, src.name);
  const pick = (r: typeof src) => ({
    summary: r.summary,
    exp: r.experience.map((e: { title: string; company: string; location?: string; start?: string; end?: string; bullets: string[] }) => [e.title, e.company, e.location || "", e.start, e.end, e.bullets.join(" | ")]),
    proj: (r.projects || []).map((x: { name: string; tech?: string; bullets: string[] }) => [x.name, x.tech || "", x.bullets.join(" | ")]),
    certs: r.certifications,
    edu: (r.education || []).map((e: { degree: string; school: string; location?: string; end?: string }) => [e.degree, e.school, e.location || "", e.end]),
    skills: (r.skills || []).map((g: { group: string; items: string[] }) => [g.group, g.items.join(", ")]),
  });
  const a = pick(src), b = pick(p);
  for (const k of Object.keys(a) as (keyof typeof a)[]) ok(JSON.stringify(a[k]) === JSON.stringify(b[k]), `round trip (text only): ${k} reads back exactly`);
  ok(p.headline === src.headline && !(p.summary || "").includes("|"), "round trip: headline stays out of the summary");
  ok(parseQuality(p) === 0, "round trip: clean reading scores as clean");
  for (const style of ["modern", "compact", "executive"] as const) {
    const pd = await resumePdf(src, { style });
    const t2 = await fileToText("r.pdf", "application/pdf", pd.buffer.slice(pd.byteOffset, pd.byteOffset + pd.byteLength) as ArrayBuffer);
    const q = pick(parseText(t2, src.name));
    ok(JSON.stringify(q.exp) === JSON.stringify(a.exp) && JSON.stringify(q.proj) === JSON.stringify(a.proj), `round trip: ${style} template reads back exactly`);
  }
  const garbled = { ...p, projects: [{ name: "Project", bullets: ["Fable Analytics — AI analytics platform (live, x.onrender.com)"] }, { name: "Python/FastAPI, React/TypeScript, PostgreSQL", bullets: ["Built it."] }] };
  ok(parseQuality(garbled) < parseQuality(p), "round trip: a garbled reading scores worse than a clean one");
}

/** Recruiter check: counts, never a made-up score. */
async function recruiterChecks() {
  const { skillDemand, skillProof, gradeLines, parseReadout, titleFound } = await import("../src/lib/resume/recruiter");
  const src = JSON.parse(readFileSync("scripts/fixtures/roundtrip.json", "utf8"));
  const posts = [
    "We need SQL and Tableau. Requirements gathering with stakeholders. Visio a plus.",
    "Strong SQL, Excel and process improvement. Gather requirements.",
    "Python, SQL, Agile/Scrum. Write user stories. Process improvement mindset.",
    "Requirements, UAT, Jira.",
  ];
  const d = skillDemand(posts, 12);
  ok(d[0].skill === "sql" && d[0].share === 75 && d.some((x) => x.skill === "process improvement" && x.share === 50), "recruiter: skill demand is the share of postings naming each skill");
  const pr = skillProof(src, d);
  ok(pr.find((x) => x.skill === "sql")?.status === "proven" && pr.find((x) => x.skill === "process improvement")?.status === "missing" && pr.find((x) => x.skill === "jira")?.status === "listed", "recruiter: proven in a bullet vs listed only vs missing");
  ok(pr.find((x) => x.skill === "sql")!.where.includes("Northwind Tech"), "recruiter: proof names where it is shown");
  const g = gradeLines(src);
  const line = (start: string) => g.find((x) => x.text.startsWith(start));
  ok(line("Analyzed account")?.grade === "strong" && line("Manage the department")?.grade === "fix" && line("Led a team of 4")?.grade === "strong", "recruiter: a result or a led-team scope is strong; a duty is not");
  ok(!line("Directed brand")?.tags.some((t) => t.t === "Has a number"), "recruiter: a digit inside a name (Seed round) is not a quantity");
  const rows = parseReadout(src, src);
  ok(rows.every((r) => r.ok), "recruiter: identical reading passes every field");
  const broken = parseReadout(src, { ...src, experience: src.experience.map((e: { title: string }, i: number) => (i === 1 ? { ...e, title: "Academic Aide" } : e)) });
  ok(broken.find((r) => r.field === "Job titles")?.ok === false, "recruiter: a misread title is caught");
  ok(titleFound(src, "Business Analyst").found && !titleFound(src, "Nurse Practitioner").found, "recruiter: title search uses held titles, headline and summary");
}

roundTripChecks().then(recruiterChecks).then(() => plannerChecks()).then(precheckChecks).then(aiMeterChecks).then(() => {
  console.log(fail ? `\n${fail} failed` : "\nAll checks passed");
  process.exit(fail ? 1 : 0);
});
