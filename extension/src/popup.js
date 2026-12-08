const APP = "https://vantagejobapply.onrender.com";
const el = document.getElementById("app");
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

chrome.runtime.sendMessage({ type: "status" }, async (s) => {
  if (!s?.connected) {
    el.innerHTML = `<p><b>Connect your Vantage account</b></p>
      <p class="muted">Vantage fills job applications with your profile, saved answers and a resume tailored to each job. You check every page, then press Submit — or ask Vantage to press it for you.</p>
      <a class="btn" id="c" href="${APP}/app/extension?connect=1" target="_blank">Connect to Vantage</a>`;
    return;
  }
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const onPage = /^https:\/\//.test(tab?.url || "");
  el.innerHTML = `<p class="muted">Signed in as <b>${esc(s.me.name || s.me.email)}</b></p>
    ${onPage ? `<button class="btn" id="fill">Apply with Vantage on this page</button><p class="muted" style="margin:6px 0 0">Writes a resume and cover letter for this job and fills every page. You press Submit.</p>` : `<p class="muted">Open a job application page, then click here — or press Tailor &amp; apply on any job in Vantage.</p>`}
    <ol class="muted"><li>Vantage writes a resume and cover letter for this job, in the right format for its country.</li><li>It fills every page in seconds; you answer anything new once.</li><li>You check it and press Submit. It's added to your Applications, and replies from the company are tracked from your inbox.</li></ol>
    <div class="mt"><b>Meeting copilot</b>
      ${onPage ? `<p class="muted" style="margin:4px 0 0">Live transcript, notes and reply drafts over this tab, plus a debrief when you end. Visible on screen share.</p>
      <label class="muted" style="display:flex;gap:6px;margin-top:8px"><input type="checkbox" id="ok"> I'll tell everyone on the call that I'm transcribing.</label>
      <button class="btn" id="meet" disabled>Start on this tab</button>` : `<p class="muted" style="margin:4px 0 0">Open your meeting (Google Meet, Zoom or Teams in Chrome), then start it here.</p>`}
      <a class="btn g" href="${chrome.runtime.getURL("debrief.html")}" target="_blank">Past debriefs</a>
    </div>
    <a class="btn g" href="${APP}/app/applications" target="_blank">Open my applications</a>
    <p class="muted" style="margin-top:12px"><a href="#" id="out">Disconnect</a></p>`;
  const ok = document.getElementById("ok");
  const meet = document.getElementById("meet");
  ok?.addEventListener("change", () => { meet.disabled = !ok.checked; });
  meet?.addEventListener("click", () => {
    // Tab audio can only be captured from a click on the extension, so the stream starts here.
    chrome.tabCapture.getMediaStreamId({ targetTabId: tab.id }, (streamId) => {
      if (!streamId) { meet.textContent = "Couldn't capture this tab"; return; }
      chrome.runtime.sendMessage({ type: "meeting_start", tabId: tab.id, streamId }, () => window.close());
    });
  });
  document.getElementById("fill")?.addEventListener("click", () => {
    chrome.runtime.sendMessage({ type: "fill", tabId: tab.id });
    window.close();
  });
  document.getElementById("out").addEventListener("click", (e) => {
    e.preventDefault();
    chrome.runtime.sendMessage({ type: "disconnect" }, () => location.reload());
  });
});
