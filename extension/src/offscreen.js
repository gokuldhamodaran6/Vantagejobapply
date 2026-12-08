// Captures the meeting tab's audio (the other speakers) for the live transcript.
// The tab keeps playing through your speakers; audio is cut into short 16 kHz WAV clips at natural pauses and sent
// to the extension, which asks Vantage to transcribe them. Nothing is saved here.
let ctx = null;
let stream = null;
let node = null;
let tabId = null;
let buf = [];
let samples = 0;
let quietSince = 0;
let voiced = 0;
const RATE = 16000;

chrome.runtime.onMessage.addListener((msg) => {
  if (msg?.target !== "offscreen") return;
  if (msg.type === "start") start(msg.streamId, msg.tabId).catch((e) => chrome.runtime.sendMessage({ type: "meeting_error", tabId: msg.tabId, error: String(e?.message || e) }));
  if (msg.type === "stop") stop();
});

async function start(streamId, id) {
  stop();
  tabId = id;
  stream = await navigator.mediaDevices.getUserMedia({ audio: { mandatory: { chromeMediaSource: "tab", chromeMediaSourceId: streamId } }, video: false });
  ctx = new AudioContext();
  const src = ctx.createMediaStreamSource(stream);
  src.connect(ctx.destination); // keep the meeting audible
  node = ctx.createScriptProcessor(4096, 1, 1);
  src.connect(node);
  node.connect(ctx.destination);
  const ratio = ctx.sampleRate / RATE;
  node.onaudioprocess = (e) => {
    const input = e.inputBuffer.getChannelData(0);
    // Downsample by averaging, and track loudness to find pauses.
    const n = Math.floor(input.length / ratio);
    const out = new Float32Array(n);
    let energy = 0;
    for (let i = 0; i < n; i++) {
      let s = 0, c = 0;
      for (let j = Math.floor(i * ratio); j < Math.floor((i + 1) * ratio) && j < input.length; j++) { s += input[j]; c++; }
      out[i] = c ? s / c : 0;
      energy += out[i] * out[i];
    }
    const rms = Math.sqrt(energy / Math.max(1, n));
    const now = performance.now();
    const loud = rms > 0.012;
    if (loud) { quietSince = 0; voiced += n; } else if (!quietSince) quietSince = now;
    buf.push(out);
    samples += n;
    const secs = samples / RATE;
    const paused = quietSince && now - quietSince > 450;
    // Send at a pause once there's a sentence's worth, or every 9 s regardless; drop clips that are only silence.
    if ((secs >= 2.2 && paused) || secs >= 9) flush();
  };
}

function flush() {
  if (!samples) return;
  const keep = voiced / RATE > 0.35;
  const all = new Float32Array(samples);
  let o = 0;
  for (const b of buf) { all.set(b, o); o += b.length; }
  buf = []; samples = 0; voiced = 0; quietSince = 0;
  if (!keep) return;
  chrome.runtime.sendMessage({ type: "meeting_audio", tabId, audio: toB64(wav(all)) });
}

function wav(f32) {
  const b = new ArrayBuffer(44 + f32.length * 2);
  const v = new DataView(b);
  const w = (o, s) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  w(0, "RIFF"); v.setUint32(4, 36 + f32.length * 2, true); w(8, "WAVE"); w(12, "fmt ");
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, RATE, true);
  v.setUint32(28, RATE * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, "data"); v.setUint32(40, f32.length * 2, true);
  for (let i = 0; i < f32.length; i++) { const s = Math.max(-1, Math.min(1, f32[i])); v.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true); }
  return new Uint8Array(b);
}
function toB64(bytes) {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

function stop() {
  try { flush(); } catch { /* ignore */ }
  node?.disconnect(); node = null;
  stream?.getTracks().forEach((t) => t.stop()); stream = null;
  ctx?.close().catch(() => {}); ctx = null;
  buf = []; samples = 0; voiced = 0;
}
