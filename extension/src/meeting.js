// Vantage meeting copilot: a translucent card over the meeting tab with a live transcript, live notes, suggested
// replies for work meetings, and a coach for your own delivery. It is always visible (including on screen share)
// and says it is transcribing. Started only from the Vantage popup.
(() => {
  if (window.__vantageMeeting) { window.__vantageMeeting.show(); return; }

  const FILLERS = /\b(um+|uh+|erm+|hmm+|you know|basically|literally|kind of|sort of|i mean)\b/gi;
  const state = { lines: [], interim: "", started: Date.now(), tab: "transcript", opacity: 0.9, min: false, context: "", notes: null, draft: null, ended: false, lastNotesAt: 0, notesCount: 0, myWords: [], fillers: 0, turnStart: 0, lastMine: 0, lastTheirs: 0, nudge: "", held: false, heldAt: 0, pinned: null, size: 15 };

  const host = document.createElement("div");
  host.id = "vantage-meeting";
  host.style.cssText = "position:fixed;top:12px;left:50%;transform:translateX(-50%);z-index:2147483647;width:min(460px,calc(100vw - 24px))";
  const root = host.attachShadow({ mode: "open" });
  root.innerHTML = `<style>
    :host{all:initial}
    .card{--fs:15px;font:var(--fs)/1.55 -apple-system,BlinkMacSystemFont,"Segoe UI",Inter,sans-serif;color:#0b1a3a;background:rgba(255,255,255,.94);border:1px solid rgba(11,26,58,.12);border-radius:16px;box-shadow:0 18px 50px -20px rgba(11,26,58,.55);overflow:hidden;backdrop-filter:blur(10px)}
    .hd{display:flex;align-items:center;gap:8px;padding:9px 12px;cursor:grab;user-select:none;border-bottom:1px solid rgba(11,26,58,.08)}
    .dot{width:8px;height:8px;border-radius:9px;background:#e5484d;animation:p 1.4s infinite;flex:none}@keyframes p{50%{opacity:.3}}
    .hd b{font-size:13px}.time{color:#66708a;font-variant-numeric:tabular-nums}
    .sp{flex:1}
    button{font:inherit;border:0;background:none;cursor:pointer;color:inherit;border-radius:8px;padding:4px 8px}
    button:hover{background:rgba(11,26,58,.06)}
    .end{background:#0b1a3a;color:#fff;font-weight:600}.end:hover{background:#1b2d5c}
    .end.sure{background:#e5484d}
    input[type=range]{width:52px;accent-color:#2f5beb}
    .hd button{padding:4px 6px;white-space:nowrap}.hd .end{padding:4px 10px}
    .consent{padding:8px 12px;background:#fff4e5;color:#8a3c06;font-size:12.5px}
    .coach{display:flex;gap:6px;flex-wrap:wrap;padding:8px 12px;border-bottom:1px solid rgba(11,26,58,.08)}
    .chip{display:inline-flex;gap:4px;align-items:center;padding:3px 9px;border-radius:99px;background:#eef0f5;font-size:12px;white-space:nowrap}
    .chip.n{background:#eaf0ff;color:#2f5beb;font-weight:600}.chip.w{background:#fdecec;color:#b42318;font-weight:600}
    .tabs{display:flex;gap:2px;padding:6px 8px 0}
    .tabs button{padding:6px 10px;border-radius:8px 8px 0 0;color:#66708a;font-weight:600}
    .tabs button[aria-selected=true]{color:#0b1a3a;background:rgba(47,91,235,.08)}
    .body{max-height:min(52vh,420px);overflow:auto;padding:10px 12px}
    .ln{margin:0 0 9px}.ln b{font-size:11.5px;text-transform:uppercase;letter-spacing:.04em;margin-right:6px}
    .them b{color:#66708a}.you b{color:#2f5beb}.int{color:#66708a;font-style:italic}
    h4{margin:8px 0 4px;font-size:12px;color:#66708a}
    ul{margin:0;padding-left:18px}li{margin:2px 0}
    .reply{background:#f2f6ff;border-radius:12px;padding:10px 12px;font-size:14px}
    .sug{position:relative;margin:2px 0 12px 10px;padding:10px 12px;border-left:3px solid #2f5beb;background:#f2f6ff;border-radius:0 10px 10px 0;font-size:var(--fs);line-height:1.55}
    .sug .pinb{position:absolute;top:6px;right:6px;font-size:12px;font-weight:600;color:#2f5beb;padding:2px 8px}
    .pin{display:none;padding:10px 12px 0}.pin.on{display:block}.pin .sug{margin:0;border-left-color:#14975a;background:#eefaf3;max-height:30vh;overflow:auto}.pin .k{color:#14975a!important}
    .held{position:sticky;bottom:0;display:flex;justify-content:space-between;align-items:center;gap:8px;margin-top:6px;padding:6px 10px;border-radius:10px;background:#0b1a3a;color:#fff;font-size:12.5px}
    .held button{color:#fff;font-weight:600;background:rgba(255,255,255,.15)}
    .sug .k{display:block;font-size:11px;font-weight:700;letter-spacing:.04em;text-transform:uppercase;color:#2f5beb;margin-bottom:2px}
    .sug ul{margin:4px 0 0}
    .muted{color:#66708a;font-size:12.5px}
    textarea{width:100%;box-sizing:border-box;min-height:54px;border:1px solid #d5dae6;border-radius:10px;padding:8px;font:inherit;font-size:13px;resize:vertical}
    .act{display:flex;gap:8px;margin-top:8px}
    .pri{background:#2f5beb;color:#fff;font-weight:600;padding:6px 12px}.pri:hover{background:#244bd0}
    .min .coach,.min .tabs,.min .body,.min .consent,.min .pin{display:none}
  </style>
  <div class="card" id="card">
    <div class="hd" id="hd"><span class="dot"></span><b title="Vantage is transcribing this call">Transcribing</b><span class="time" id="time">0:00</span><span class="sp"></span>
      <input type="range" id="op" min="40" max="100" value="90" title="Opacity" aria-label="Opacity">
      <button id="fsm" title="Smaller text" aria-label="Smaller text">A−</button><button id="fsp" title="Larger text" aria-label="Larger text">A+</button><button id="hold" title="Hold the transcript while you read">Hold</button><button id="min" title="Minimise" aria-label="Minimise">–</button><button class="end" id="end">End</button></div>
    <div class="consent" id="consent">Let everyone on the call know you're transcribing. In some places, including Illinois, everyone must agree.</div>
    <div class="coach" id="coach"></div>
    <div class="tabs" role="tablist"><button role="tab" data-t="transcript" aria-selected="true">Transcript</button><button role="tab" data-t="notes" aria-selected="false">Notes</button><button role="tab" data-t="draft" aria-selected="false">Draft reply</button></div>
    <div class="pin" id="pin"></div><div class="body" id="body"></div>
  </div>`;
  (document.body || document.documentElement).appendChild(host);
  const $ = (id) => root.getElementById(id);
  const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

  /* ---------- your voice: live speech recognition ---------- */
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  let rec = null;
  function listen() {
    if (!SR || state.ended) return;
    rec = new SR();
    rec.continuous = true;
    rec.interimResults = true;
    rec.lang = navigator.language || "en-US";
    rec.onresult = (e) => {
      let interim = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        const t = r[0].transcript.trim();
        if (!t) continue;
        if (r.isFinal) addMine(t);
        else interim += ` ${t}`;
      }
      state.interim = interim.trim();
      if (state.interim) markSpeaking();
      render();
    };
    rec.onerror = (e) => { if (e.error === "not-allowed") { state.nudge = "Allow the microphone for your side of the transcript"; render(); } };
    rec.onend = () => { if (!state.ended) setTimeout(listen, 300); };
    try { rec.start(); } catch { /* already running */ }
  }
  function markSpeaking() {
    const now = Date.now();
    if (!state.turnStart || now - state.lastMine > 4000 || state.lastTheirs > state.lastMine) state.turnStart = now;
    state.lastMine = now;
  }
  function addMine(text) {
    markSpeaking();
    const words = text.split(/\s+/).filter(Boolean);
    const now = Date.now();
    words.forEach(() => state.myWords.push(now));
    state.fillers += (text.match(FILLERS) || []).length;
    push("you", text);
  }
  function push(who, text) {
    const last = state.lines[state.lines.length - 1];
    if (last && last.who === who && Date.now() - last.at < 6000) { last.text += ` ${text}`; last.at = Date.now(); }
    else state.lines.push({ who, text, at: Date.now() });
    if (who === "them") {
      state.lastTheirs = Date.now();
      // Real time: a reply starts drafting the moment they ask something, whichever tab is open.
      if (/\?\s*$/.test(text) || /^(can|could|would|will) you\b|^(what|how|why|when|where|which|who)\b|^(tell|walk|explain|share|give)\b/i.test(text.trim().split(/(?<=[.?!])\s+/).pop() || "")) draftSoon();
    }
    render();
  }

  /* ---------- delivery coach (your voice only) ---------- */
  function coach() {
    const now = Date.now();
    const recent = state.myWords.filter((t) => now - t < 30000);
    const span = recent.length ? Math.max(8, (now - recent[0]) / 1000) : 0;
    const wpm = span ? Math.round((recent.length / span) * 60) : 0;
    const talking = state.turnStart && now - state.lastMine < 3500 ? Math.round((now - state.turnStart) / 1000) : 0;
    let nudge = state.nudge;
    if (!nudge || /^(Good|Slow|Wrap|Pause)/.test(nudge)) {
      nudge = talking > 120 ? "Wrap up in one sentence" : wpm > 175 ? "Slow down a little" : state.fillers && recent.length && (state.fillers / Math.max(1, state.myWords.length)) > 0.04 ? "Pause instead of filler words" : talking ? "Good pace" : "";
    }
    const mmss = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
    $("coach").innerHTML = `<span class="chip">Fillers <b>${state.fillers}</b></span><span class="chip">Pace <b>${wpm || "–"}</b> wpm</span><span class="chip">Talking <b>${talking ? mmss(talking) : "–"}</b></span>${nudge ? `<span class="chip ${/Good/.test(nudge) ? "n" : "w"}">${esc(nudge)}</span>` : ""}`;
    $("time").textContent = mmss(Math.round((now - state.started) / 1000));
    if (now - state.started > 25000) $("consent").hidden = true;
  }
  setInterval(() => { if (!state.ended) coach(); }, 1000);

  /* ---------- notes and drafts (via the extension) ---------- */
  const ask = (want) => new Promise((res) => chrome.runtime.sendMessage({ type: "meeting_assist", want, lines: state.lines.slice(-80).map(({ who, text }) => ({ who, text })), context: state.context }, (r) => res(r || { error: "No answer" })));
  async function refreshNotes(force) {
    if (state.lines.length < 2) return;
    if (!force && (state.lines.length === state.notesCount || Date.now() - state.lastNotesAt < 40000)) return;
    state.lastNotesAt = Date.now();
    state.notesCount = state.lines.length;
    const r = await ask("notes");
    if (!r.error) { state.notes = r; render(); }
  }
  setInterval(() => { if (!state.ended) refreshNotes(false); }, 10000);
  let draftTimer = 0;
  function draftSoon() { clearTimeout(draftTimer); draftTimer = setTimeout(draft, 700); }
  async function draft() {
    if (!state.lines.some((l) => l.who === "them")) { state.draft = { error: "Waiting for the other side to speak." }; render(); return; }
    state.draftFor = [...state.lines].reverse().find((l) => l.who === "them") || null;
    state.draft = { working: true }; render();
    state.draft = await ask("draft");
    state.fresh = state.tab === "notes" && Boolean(state.draft?.reply);
    render();
  }

  /* The live answer, shown right under the question it answers. */
  function inline() {
    const d = state.draft;
    if (!d) return "";
    if (d.working) return `<div class="sug muted">Thinking…</div>`;
    if (d.paused) return `<div class="sug muted">${esc(d.message)}</div>`;
    if (!d.reply) return "";
    return `<div class="sug"><button class="pinb" data-pin="1">Pin</button><span class="k">${d.kind === "knowledge" ? "Know this" : "You could say"}</span>${esc(d.reply)}${d.points?.length ? `<ul>${d.points.map((p) => `<li>${esc(p)}</li>`).join("")}</ul>` : ""}</div>`;
  }

  function renderPin() {
    const p = state.pinned;
    $("pin").classList.toggle("on", Boolean(p));
    $("pin").innerHTML = p ? `<div class="sug"><button class="pinb" data-unpin="1">Unpin</button><span class="k">Pinned · ${esc(p.q).slice(0, 70)}</span>${esc(p.reply)}${p.points?.length ? `<ul>${p.points.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>` : ""}</div>` : "";
  }
  let autoScroll = false;
  function hold(on) {
    state.held = on;
    state.heldAt = on ? Date.now() : 0;
    if (!on) { const b = $("body"); render(); b.scrollTop = b.scrollHeight; } else render();
  }

  /* ---------- render ---------- */
  function render() {
    if (state.ended) return;
    root.querySelectorAll(".tabs button").forEach((b) => b.setAttribute("aria-selected", String(b.dataset.t === state.tab)));
    if (state.tab === "draft") state.fresh = false;
    root.querySelector("[data-t=draft]").textContent = state.fresh ? "Draft reply •" : "Draft reply";
    const body = $("body");
    const atBottom = body.scrollTop + body.clientHeight >= body.scrollHeight - 30;
    renderPin();
    if (state.tab === "transcript" && state.held) {
      // Held: the text stays exactly where it is while you read; new lines wait below.
      const waiting = state.lines.filter((l) => l.at > state.heldAt).length;
      const bar = body.querySelector(".held") || Object.assign(document.createElement("div"), { className: "held" });
      bar.innerHTML = `<span>Held while you read${waiting ? ` · ${waiting} new` : ""}</span><button data-resume="1">Resume live</button>`;
      if (!bar.isConnected) body.appendChild(bar);
      $("hold").textContent = "Resume";
      return;
    }
    $("hold").textContent = "Hold";
    if (state.tab === "transcript") {
      const shown = state.lines.slice(-60);
      body.innerHTML = (shown.map((l) => `<p class="ln ${l.who}"><b>${l.who === "you" ? "You" : "Them"}</b>${esc(l.text)}</p>${l === state.draftFor ? inline() : ""}`).join("") || `<p class="muted">Listening. Their words come from the tab's audio, yours from your microphone.</p>`) + (state.interim ? `<p class="ln you int"><b>You</b>${esc(state.interim)}</p>` : "");
      if (atBottom) { autoScroll = true; body.scrollTop = body.scrollHeight; }
    } else if (state.tab === "notes") {
      const n = state.notes;
      const list = (title, xs, f = (x) => esc(x)) => (xs && xs.length ? `<h4>${title}</h4><ul>${xs.map((x) => `<li>${f(x)}</li>`).join("")}</ul>` : "");
      body.innerHTML = n ? list("Key points", n.points) + list("Decisions", n.decisions) + list("Action items", n.actions, (a) => `<b>${esc(a.who || "")}</b> ${esc(a.what)}${a.when ? ` · ${esc(a.when)}` : ""}`) + list("Open questions", n.questions) + `<div class="act"><button class="pri" id="rn">Refresh notes</button></div>` : `<p class="muted">Notes appear after the first minute of conversation and refresh as it goes.</p><div class="act"><button class="pri" id="rn">Take notes now</button></div>`;
      $("rn")?.addEventListener("click", () => refreshNotes(true));
    } else {
      const d = state.draft;
      const ctx = `<h4>Your notes for this meeting (optional)</h4><textarea id="ctx" placeholder="Agenda, facts, prices or goals you want replies to use">${esc(state.context)}</textarea>`;
      let out = `<p class="muted">Suggests what you could say next, from this conversation and your notes. Drafts appear when they ask a question, or press the button.</p>`;
      if (d?.working) out = `<p class="muted">Drafting…</p>`;
      else if (d?.paused) out = `<p class="reply">${esc(d.message)}</p>`;
      else if (d?.error) out = `<p class="muted">${esc(d.error)}</p>`;
      else if (d?.reply) out = `<div class="reply">${esc(d.reply)}</div>${d.points?.length ? `<h4>${d.kind === "knowledge" ? "Key facts" : "You could also mention"}</h4><ul>${d.points.map((p) => `<li>${esc(p)}</li>`).join("")}</ul>` : ""}${d.ask ? `<h4>A question to ask</h4><p>${esc(d.ask)}</p>` : ""}`;
      body.innerHTML = `${out}<div class="act"><button class="pri" id="dr">Draft reply</button></div>${ctx}`;
      $("dr").addEventListener("click", draft);
      $("ctx").addEventListener("input", (e) => { state.context = e.target.value; });
    }
  }

  /* ---------- controls ---------- */
  root.querySelectorAll(".tabs button").forEach((b) => b.addEventListener("click", () => { state.tab = b.dataset.t; state.held = false; render(); if (state.tab === "notes") refreshNotes(false); }));
  $("op").addEventListener("input", (e) => { $("card").style.opacity = String(e.target.value / 100); });
  const setSize = (d) => { state.size = Math.max(13, Math.min(20, state.size + d)); $("card").style.setProperty("--fs", `${state.size}px`); };
  $("fsm").addEventListener("click", () => setSize(-1));
  $("fsp").addEventListener("click", () => setSize(1));
  $("hold").addEventListener("click", () => hold(!state.held));
  // Scrolling up to read holds the transcript; scrolling back to the bottom resumes it.
  $("body").addEventListener("scroll", () => {
    if (autoScroll) { autoScroll = false; return; }
    if (state.tab !== "transcript") return;
    const b = $("body");
    const atEnd = b.scrollTop + b.clientHeight >= b.scrollHeight - 12;
    if (!atEnd && !state.held) { state.held = true; state.heldAt = Date.now(); render(); }
    else if (atEnd && state.held && !b.querySelector(".held")?.matches(":hover")) { /* stay held until Resume */ }
  });
  root.addEventListener("click", (e) => {
    const t = e.target;
    if (!(t instanceof Element)) return;
    if (t.closest("[data-resume]")) hold(false);
    if (t.closest("[data-pin]") && state.draft?.reply) { state.pinned = { ...state.draft, q: state.draftFor?.text || "" }; renderPin(); }
    if (t.closest("[data-unpin]")) { state.pinned = null; renderPin(); }
  });
  $("min").addEventListener("click", () => { state.min = !state.min; $("card").classList.toggle("min", state.min); $("min").textContent = state.min ? "+" : "–"; });
  let sure = 0;
  $("end").addEventListener("click", () => {
    if (!sure) { sure = setTimeout(() => { sure = 0; $("end").textContent = "End"; $("end").classList.remove("sure"); }, 3000); $("end").textContent = "End & debrief?"; $("end").classList.add("sure"); return; }
    end();
  });
  // Drag by the header.
  let drag = null;
  $("hd").addEventListener("pointerdown", (e) => { if (e.target.closest("button,input")) return; const r = host.getBoundingClientRect(); drag = { dx: e.clientX - r.left, dy: e.clientY - r.top }; $("hd").setPointerCapture(e.pointerId); });
  $("hd").addEventListener("pointermove", (e) => { if (!drag) return; host.style.left = `${Math.max(0, Math.min(innerWidth - 120, e.clientX - drag.dx))}px`; host.style.top = `${Math.max(0, Math.min(innerHeight - 40, e.clientY - drag.dy))}px`; host.style.transform = "none"; });
  $("hd").addEventListener("pointerup", () => { drag = null; });

  function end() {
    state.ended = true;
    try { rec?.stop(); } catch { /* ignore */ }
    chrome.runtime.sendMessage({ type: "meeting_end", lines: state.lines.map(({ who, text }) => ({ who, text })), minutes: (Date.now() - state.started) / 60000, notes: state.notes, title: document.title });
    root.getElementById("card").innerHTML = `<div class="hd"><b>Writing your debrief…</b><span class="sp"></span></div><p class="muted" style="padding:10px 12px">It opens in a new tab in a few seconds. The transcript is saved in your browser only.</p>`;
    setTimeout(() => host.remove(), 6000);
  }

  chrome.runtime.onMessage.addListener((msg) => {
    if (msg?.type === "meeting_them" && msg.text && !state.ended) push("them", msg.text);
    if (msg?.type === "meeting_note" && !state.ended) { state.nudge = msg.text || ""; render(); }
    if (msg?.type === "meeting_stop" && !state.ended) end();
  });

  window.__vantageMeeting = { show: () => { host.style.display = ""; } };
  if (!SR) state.nudge = "Your side needs Chrome's speech recognition";
  listen();
  render();
  coach();
})();
