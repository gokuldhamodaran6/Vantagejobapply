// The after-call debrief: questions asked, how they were answered, what to strengthen, and a thank-you email.
// Everything here is kept in this browser only (chrome.storage.local), and can be deleted.
const app = document.getElementById("app");
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const id = location.hash.slice(1);

async function load() {
  const { debriefs = [] } = await chrome.storage.local.get("debriefs");
  const d = debriefs.find((x) => x.id === id) || debriefs[0];
  if (!d) { app.innerHTML = `<h1>No debriefs yet</h1><p class="muted">Start a meeting transcript from the Vantage button, then press End.</p>`; return; }
  const when = new Date(d.at).toLocaleString([], { dateStyle: "medium", timeStyle: "short" });
  const transcript = (d.lines || []).map((l) => `<p class="ln ${l.who}"><b>${l.who === "you" ? "You" : "Them"}</b>${esc(l.text)}</p>`).join("");
  const r = d.result;
  let body = "";
  if (d.status === "working") body = `<div class="card"><p>Writing your debrief… this takes about 15 seconds.</p></div>`;
  else if (!r || r.error) body = `<div class="card"><p>${esc(r?.error || "The debrief couldn't be written.")}</p><button id="retry">Try again</button></div>`;
  else {
    const n = d.notes;
    body = `<div class="card"><p>${esc(r.summary)}</p></div>
      ${r.questions?.length ? `<h2>Questions you were asked</h2>${r.questions.map((q) => `<div class="card"><div class="q">${esc(q.question)}<span class="tag ${q.strength}">${q.strength}</span></div><p class="muted" style="margin:6px 0 0">You said: ${esc(q.answered)}</p><p style="margin:6px 0 0"><b>Next time:</b> ${esc(q.improve)}</p></div>`).join("")}` : ""}
      <div class="grid">
        ${r.wins?.length ? `<div class="card"><b>What went well</b><ul>${r.wins.map((w) => `<li>${esc(w)}</li>`).join("")}</ul></div>` : ""}
        ${r.strengthen?.length ? `<div class="card"><b>To strengthen</b><ul>${r.strengthen.map((w) => `<li>${esc(w)}</li>`).join("")}</ul></div>` : ""}
      </div>
      ${n?.actions?.length ? `<h2>Action items</h2><div class="card"><ul>${n.actions.map((a) => `<li><b>${esc(a.who)}</b> ${esc(a.what)}${a.when ? ` · ${esc(a.when)}` : ""}</li>`).join("")}</ul></div>` : ""}
      ${r.email?.body ? `<h2>Thank-you email</h2><div class="card"><b>${esc(r.email.subject)}</b><pre id="mail">${esc(r.email.body)}</pre><div style="margin-top:10px;display:flex;gap:8px"><button id="copy">Copy email</button></div></div>` : ""}`;
  }
  app.innerHTML = `<div class="top"><span class="logo">V</span><b>Vantage</b></div>
    <h1>Meeting debrief</h1><p class="muted">${esc(d.title || "Meeting")} · ${esc(when)} · about ${Math.max(1, Math.round(d.minutes || 0))} min</p>
    ${body}
    <details><summary>Full transcript</summary><div class="card" style="margin-top:10px">${transcript || '<p class="muted">Nothing was transcribed.</p>'}</div></details>
    <div style="margin-top:18px;display:flex;gap:8px;flex-wrap:wrap"><button class="g" id="dl">Download transcript</button><button class="g" id="del">Delete this debrief</button></div>`;
  document.getElementById("copy")?.addEventListener("click", async (e) => { try { await navigator.clipboard.writeText(`${r.email.subject}\n\n${r.email.body}`); e.target.textContent = "Copied"; } catch { e.target.textContent = "Select and copy the text"; } });
  document.getElementById("retry")?.addEventListener("click", () => chrome.runtime.sendMessage({ type: "debrief_retry", id: d.id }));
  document.getElementById("dl").addEventListener("click", () => {
    const text = (d.lines || []).map((l) => `${l.who === "you" ? "You" : "Them"}: ${l.text}`).join("\n");
    const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(new Blob([text], { type: "text/plain" })), download: `meeting-${d.id}.txt` });
    a.click();
  });
  let sure = false;
  document.getElementById("del").addEventListener("click", async (e) => {
    if (!sure) { sure = true; e.target.textContent = "Delete for good?"; return; }
    const { debriefs: all = [] } = await chrome.storage.local.get("debriefs");
    await chrome.storage.local.set({ debriefs: all.filter((x) => x.id !== d.id) });
    app.innerHTML = `<h1>Deleted</h1><p class="muted">The transcript and debrief were removed from this browser.</p>`;
  });
}
chrome.storage.onChanged.addListener((c) => { if (c.debriefs) load(); });
load();
