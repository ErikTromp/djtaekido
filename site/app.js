/* ═══════════════════════════════════════════════
   DJ TAEKIDO — site logic
   - Plays the self-hosted MP3s listed in config.js
   - Custom player UI, auto-advance to the next track, shuffle, loop
   - Visuals react to the real music (Web Audio analyser)
   - FL-Studio-style step sequencer ("Beat Lab")
   ═══════════════════════════════════════════════ */
(() => {
  "use strict";

  const CFG = Object.assign(
    { tracks: [], autoplay: true, loop: true, shuffle: false, showIntro: true, contactEmail: "" },
    window.TAEKIDO || {}
  );

  const $ = (s, root = document) => root.querySelector(s);
  const $$ = (s, root = document) => [...root.querySelectorAll(s)];
  const body = document.body;
  const root = document.documentElement;
  const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const audio = $("#audio");

  /* ── Helpers ───────────────────────────────── */
  const fmtTime = (sec) => {
    if (!isFinite(sec) || sec < 0) sec = 0;
    const s = Math.floor(sec);
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
  };
  const fmtCount = (n) => {
    if (!n) return "0";
    if (n >= 1e6) return (n / 1e6).toFixed(n >= 1e7 ? 0 : 1).replace(/\.0$/, "") + "M";
    if (n >= 1e4) return Math.round(n / 1e3) + "K";
    return String(n);
  };
  const initials = (title) => {
    const words = String(title || "TK").replace(/[^\p{L}\p{N} ]/gu, " ").trim().split(/\s+/);
    return (words.length > 1 ? words[0][0] + words[1][0] : (words[0] || "TK").slice(0, 2)).toUpperCase();
  };
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const hue = (i) => (300 + i * 67) % 360;
  const absUrl = (p) => new URL(encodeURI(p), location.href).href;
  // Small seeded PRNG so each track always gets the same waveform shape
  const rng = (seed) => () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const strSeed = (s) => [...String(s)].reduce((a, c) => (Math.imul(a, 31) + c.charCodeAt(0)) | 0, 7);

  /* ── Static bits ───────────────────────────── */
  $("#year").textContent = new Date().getFullYear();
  if (CFG.contactEmail) { $("#mail-link").href = `mailto:${CFG.contactEmail}`; $("#mail-link").hidden = false; }

  /* ═══════════════════════════════════════════
     PLAYER STATE
     ═══════════════════════════════════════════ */
  const state = {
    tracks: (CFG.tracks || []).filter((t) => t && t.file).map((t) => ({ ...t, duration: 0 })),
    order: [],
    current: -1,
    playing: false,
    autoNext: CFG.autoplay !== false,
    shuffle: !!CFG.shuffle,
    errors: 0,
  };

  const el = {
    status: $("#np-status"), title: $("#np-title"), meta: $("#np-meta"),
    art: $("#np-art"), pos: $("#np-pos"), dur: $("#np-dur"), wave: $("#wave"),
    waveBars: $("#wave-bars"), waveFill: $("#wave-fill"),
    tracks: $("#tracks"), mini: $("#mini"), miniTitle: $("#mini-title"),
    miniArt: $("#mini-art"), miniProgress: $("#mini-progress"),
    heroLabel: $("#hero-label"), shuffleBtn: $("#btn-shuffle"), autoBtn: $("#btn-auto"),
  };
  el.shuffleBtn.setAttribute("aria-pressed", String(state.shuffle));
  el.autoBtn.setAttribute("aria-pressed", String(state.autoNext));
  el.art.addEventListener("error", () => el.art.removeAttribute("src"));
  audio.volume = +$("#volume").value / 100;

  /* ── Web Audio (shared by the player analyser and the Beat Lab) ── */
  let actx = null, analyser = null, freq = null;
  function getCtx() {
    if (!actx) actx = new (window.AudioContext || window.webkitAudioContext)();
    if (actx.state === "suspended") actx.resume();
    return actx;
  }
  // Routing the <audio> element through Web Audio (for the live visualizer) can
  // silence it completely, so only do it where it's known to be safe:
  //  - not from file:// (browsers treat local files as cross-origin → silence)
  //  - not on iPhone/iPad unless we can mark the audio as "playback", otherwise
  //    the ringer/silent switch mutes it
  // Everywhere else the plain <audio> element plays and the visuals follow a tempo.
  const isIOS = /iP(hone|ad|od)/.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  if (navigator.audioSession) { try { navigator.audioSession.type = "playback"; } catch (e) {} }
  const canAnalyse = /^https?:$/.test(location.protocol) && (!isIOS || !!navigator.audioSession);

  // Must run inside a tap/click, otherwise the audio context starts muted.
  function hookAnalyser() {
    if (!canAnalyse) return;
    if (analyser) { getCtx(); return; }
    try {
      const c = getCtx();
      const src = c.createMediaElementSource(audio);
      analyser = c.createAnalyser();
      analyser.fftSize = 1024;
      analyser.smoothingTimeConstant = 0.72;
      src.connect(analyser);
      analyser.connect(c.destination);
      freq = new Uint8Array(analyser.frequencyBinCount);
    } catch (e) { analyser = null; }
  }

  /* ── Order / shuffle ───────────────────────── */
  function buildOrder() {
    const idx = state.tracks.map((_, i) => i);
    if (state.shuffle) {
      for (let i = idx.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [idx[i], idx[j]] = [idx[j], idx[i]];
      }
      if (state.current >= 0) { idx.splice(idx.indexOf(state.current), 1); idx.unshift(state.current); }
    }
    state.order = idx;
  }
  function neighbour(step) {
    if (!state.order.length) return -1;
    const pos = state.order.indexOf(state.current);
    let n = pos + step;
    if (n >= state.order.length) { if (!CFG.loop) return -1; n = 0; }
    if (n < 0) n = state.order.length - 1;
    return state.order[n];
  }

  /* ── Playback ──────────────────────────────── */
  function playIndex(i, fromUser = true) {
    if (i < 0 || i >= state.tracks.length) return;
    if (fromUser) { hookAnalyser(); state.errors = 0; }
    else if (actx && actx.state === "suspended") actx.resume();
    stopLab();
    if (i !== state.current) setCurrent(i);
    const p = audio.play();
    if (p && p.catch) p.catch((err) => {
      if (err && err.name === "NotAllowedError") { setPlaying(false); el.status.textContent = "Tap play to start"; }
    });
  }
  function togglePlay() {
    if (!audio.paused) { audio.pause(); return; }
    start();
  }
  function start() {
    if (!state.tracks.length) return;
    playIndex(state.current >= 0 ? state.current : state.order[0]);
  }
  function next(fromUser = true) { const n = neighbour(1); if (n >= 0) playIndex(n, fromUser); }
  function prev() {
    if (audio.currentTime > 3) { audio.currentTime = 0; return; }
    const p = neighbour(-1); if (p >= 0) playIndex(p);
  }

  audio.addEventListener("play", () => {
    // once routed through Web Audio, a suspended context means silence
    if (analyser && actx.state !== "running") actx.resume();
    setPlaying(true);
  });
  audio.addEventListener("pause", () => setPlaying(false));
  audio.addEventListener("loadedmetadata", () => {
    el.dur.textContent = fmtTime(audio.duration);
    const t = state.tracks[state.current];
    if (t && !t.duration) { t.duration = audio.duration; updateCardMeta(state.current); renderStats(); }
  });
  audio.addEventListener("ended", () => {
    setPlaying(false);
    if (state.autoNext) next(false);
  });
  audio.addEventListener("error", () => {
    if (state.current < 0 || !audio.getAttribute("src")) return;
    el.status.textContent = "Couldn't load this track";
    const li = el.tracks.querySelector(`[data-index="${state.current}"]`);
    if (li) li.classList.add("is-broken");
    // skip ahead, but don't loop forever if every file is missing
    if (state.autoNext && ++state.errors < state.tracks.length) setTimeout(() => next(false), 800);
  });

  /* ── UI updates ────────────────────────────── */
  function setCurrent(i) {
    state.current = i;
    const t = state.tracks[i];
    if (!t) return;
    audio.src = encodeURI(t.file);

    el.title.textContent = t.title || `Track ${i + 1}`;
    el.meta.textContent = [t.genre, t.duration ? fmtTime(t.duration) : ""].filter(Boolean).join("  ·  ") || "DJ Taekido";
    el.dur.textContent = fmtTime(t.duration);
    el.pos.textContent = "0:00";
    if (t.cover) { el.art.src = t.cover; el.art.alt = t.title || ""; } else el.art.removeAttribute("src");
    el.miniArt.src = t.cover || "assets/profile.svg";
    el.miniTitle.textContent = t.title || `Track ${i + 1}`;
    if (t.cover) { el.heroLabel.style.backgroundImage = `url("${t.cover}")`; }
    else el.heroLabel.style.removeProperty("background-image");

    buildWave(strSeed(t.file));
    setProgress(0);
    $$(".track", el.tracks).forEach((li) => li.classList.toggle("is-current", +li.dataset.index === i));
    updateMediaSession(t);
    updateMiniVisibility();
  }

  function setPlaying(on) {
    state.playing = on;
    body.classList.toggle("is-playing", on);
    el.status.textContent = on ? "Now playing" : state.current >= 0 ? "Paused" : "Ready when you are";
    const t = state.tracks[state.current];
    document.title = on && t ? `▶ ${t.title} · DJ TAEKIDO` : "DJ TAEKIDO · 10-Year-Old Producer";
    $("#hero-play span").textContent = on ? "Pause" : audio.currentTime > 0 ? "Keep playing" : "Play the music";
    $("#nav-play span").textContent = on ? "Pause" : "Listen";
    if (on) stopLab();
    if ("mediaSession" in navigator) navigator.mediaSession.playbackState = on ? "playing" : "paused";
    updateMiniVisibility();
  }

  let lastSec = -1;
  function setProgress(rel) {
    const pct = Math.max(0, Math.min(1, rel || 0)) * 100;
    el.wave.style.setProperty("--p", pct + "%");
    el.wave.setAttribute("aria-valuenow", Math.round(pct));
    el.miniProgress.style.width = pct + "%";
  }
  function tickProgress() {
    if (state.current < 0 || !isFinite(audio.duration)) return;
    setProgress(audio.currentTime / audio.duration);
    const s = Math.floor(audio.currentTime);
    if (s !== lastSec) { lastSec = s; el.pos.textContent = fmtTime(s); }
  }

  function buildWave(seed) {
    const r = rng(seed);
    const n = window.innerWidth < 560 ? 60 : 110;
    let h = 0.5, html = "";
    for (let k = 0; k < n; k++) {
      h += (r() - 0.5) * 0.45;
      h = Math.max(0.15, Math.min(1, h));
      const env = 0.55 + 0.45 * Math.sin((k / n) * Math.PI);
      html += `<i style="height:${Math.round((0.12 + h * env * 0.88) * 100)}%"></i>`;
    }
    el.waveBars.innerHTML = html;
    el.waveFill.innerHTML = html;
  }
  buildWave(7);

  function cardMeta(t) {
    return [t.duration ? fmtTime(t.duration) : "", t.genre ? esc(t.genre) : ""].filter(Boolean).map((m) => `<span>${m}</span>`).join("");
  }
  function renderTracks() {
    el.tracks.innerHTML = state.tracks.map((t, i) => `
      <li class="track${i === state.current ? " is-current" : ""}" data-index="${i}" style="--i:${i};--h:${hue(i)}">
        <div class="track__art">
          <span class="track__art-fallback">${esc(initials(t.title))}</span>
          ${t.cover ? `<img src="${esc(t.cover)}" alt="" loading="lazy" onerror="this.remove()" />` : ""}
          <span class="track__num">${String(i + 1).padStart(2, "0")}</span>
          <span class="track__eq" aria-hidden="true"><i></i><i></i><i></i></span>
          <button class="track__play" type="button" aria-label="Play ${esc(t.title || `track ${i + 1}`)}">
            <svg viewBox="0 0 24 24" class="i-play" aria-hidden="true"><path class="fill" d="M8 5v14l11-7z"/></svg>
            <svg viewBox="0 0 24 24" class="i-pause" aria-hidden="true"><path class="fill" d="M6 5h4v14H6zM14 5h4v14h-4z"/></svg>
          </button>
        </div>
        <div class="track__info">
          <p class="track__title">${esc(t.title || `Track ${i + 1}`)}</p>
          <div class="track__meta">${cardMeta(t)}</div>
        </div>
      </li>`).join("");
  }
  function updateCardMeta(i) {
    const m = el.tracks.querySelector(`[data-index="${i}"] .track__meta`);
    if (m) m.innerHTML = cardMeta(state.tracks[i]);
    if (i === state.current) {
      const t = state.tracks[i];
      el.meta.textContent = [t.genre, fmtTime(t.duration)].filter(Boolean).join("  ·  ");
    }
  }
  el.tracks.addEventListener("click", (e) => {
    const li = e.target.closest(".track");
    if (!li) return;
    const i = +li.dataset.index;
    if (i === state.current && !audio.paused) audio.pause();
    else playIndex(i);
  });

  // Read each file's length in the background (only the header is downloaded)
  function loadDurations() {
    state.tracks.forEach((t, i) => {
      const probe = new Audio();
      probe.preload = "metadata";
      probe.addEventListener("loadedmetadata", () => {
        if (!t.duration) { t.duration = probe.duration; updateCardMeta(i); renderStats(); }
      }, { once: true });
      probe.src = encodeURI(t.file);
    });
  }

  function renderStats() {
    const mins = Math.max(1, Math.round(state.tracks.reduce((a, t) => a + (t.duration || 0), 0) / 60));
    setStat($("#stat-tracks"), state.tracks.length);
    setStat($("#stat-mins"), mins);
  }
  function setStat(node, value) {
    node.dataset.count = value;
    if (counted.has(node)) node.textContent = fmtCount(value) + (node.dataset.suffix || "");
    else countUpVisible();
  }

  /* ── Media Session (lock screen / headphone buttons) ── */
  function updateMediaSession(t) {
    if (!("mediaSession" in navigator) || !window.MediaMetadata) return;
    navigator.mediaSession.metadata = new MediaMetadata({
      title: t.title || "DJ Taekido", artist: "DJ Taekido", album: "Showcase",
      artwork: [{ src: absUrl(t.cover || "assets/profile.png"), sizes: "1000x1000" }],
    });
  }
  if ("mediaSession" in navigator) {
    const ms = navigator.mediaSession;
    const on = (a, f) => { try { ms.setActionHandler(a, f); } catch (e) {} };
    on("play", () => start());
    on("pause", () => audio.pause());
    on("nexttrack", () => next());
    on("previoustrack", () => prev());
    on("seekto", (d) => { if (d.seekTime != null) audio.currentTime = d.seekTime; });
  }

  /* ── Mini player visibility ────────────────── */
  let playerInView = false;
  new IntersectionObserver(([en]) => { playerInView = en.isIntersecting; updateMiniVisibility(); }, { threshold: 0.25 })
    .observe($("#player"));
  function updateMiniVisibility() {
    el.mini.classList.toggle("is-shown", state.current >= 0 && (state.playing || audio.currentTime > 0) && !playerInView && !gateOpen());
  }

  /* ── Controls ──────────────────────────────── */
  $("#btn-play").addEventListener("click", togglePlay);
  $("#mini-play").addEventListener("click", togglePlay);
  $("#nav-play").addEventListener("click", togglePlay);
  $("#btn-next").addEventListener("click", () => next());
  $("#mini-next").addEventListener("click", () => next());
  $("#btn-prev").addEventListener("click", prev);
  $("#mini-prev").addEventListener("click", prev);
  $("#hero-play").addEventListener("click", () => {
    const wasPlaying = state.playing;
    togglePlay();
    if (!wasPlaying) $("#music").scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth" });
  });
  $("#footer-play").addEventListener("click", () => {
    if (!state.order.length) return;
    const first = state.order[0];
    if (first === state.current) audio.currentTime = 0;
    playIndex(first);
  });
  el.shuffleBtn.addEventListener("click", () => {
    state.shuffle = !state.shuffle;
    el.shuffleBtn.setAttribute("aria-pressed", String(state.shuffle));
    buildOrder();
  });
  el.autoBtn.addEventListener("click", () => {
    state.autoNext = !state.autoNext;
    el.autoBtn.setAttribute("aria-pressed", String(state.autoNext));
  });
  $("#volume").addEventListener("input", (e) => (audio.volume = +e.target.value / 100));

  // Seek by clicking / dragging the waveform
  function seekFromEvent(e) {
    if (state.current < 0) { start(); return; }
    const r = el.wave.getBoundingClientRect();
    const rel = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
    if (isFinite(audio.duration)) { audio.currentTime = rel * audio.duration; setProgress(rel); }
    if (audio.paused) playIndex(state.current);
  }
  el.wave.addEventListener("pointerdown", (e) => {
    seekFromEvent(e);
    el.wave.setPointerCapture(e.pointerId);
    const move = (ev) => seekFromEvent(ev);
    el.wave.addEventListener("pointermove", move);
    el.wave.addEventListener("pointerup", () => el.wave.removeEventListener("pointermove", move), { once: true });
  });
  el.wave.addEventListener("keydown", (e) => {
    if (state.current < 0) return;
    const d = e.key === "ArrowRight" ? 5 : e.key === "ArrowLeft" ? -5 : 0;
    if (d) { e.preventDefault(); audio.currentTime = Math.max(0, audio.currentTime + d); }
  });

  // Keyboard: space = play/pause, shift + ←/→ = prev/next
  document.addEventListener("keydown", (e) => {
    if (e.target.closest("input, textarea, button, [role=slider]") || gateOpen()) return;
    if (e.code === "Space") { e.preventDefault(); togglePlay(); }
    if (e.shiftKey && e.key === "ArrowRight") next();
    if (e.shiftKey && e.key === "ArrowLeft") prev();
  });

  /* ═══════════════════════════════════════════
     INTRO GATE (makes autoplay possible)
     ═══════════════════════════════════════════ */
  const gate = $("#gate");
  const gateOpen = () => gate.isConnected && !gate.classList.contains("is-gone");
  function closeGate(play) {
    gate.classList.add("is-gone");
    body.classList.remove("gated");
    setTimeout(() => gate.remove(), 900);
    revealAll();
    if (play) start();
    updateMiniVisibility();
  }

  /* ═══════════════════════════════════════════
     REVEAL + COUNTERS
     ═══════════════════════════════════════════ */
  const io = new IntersectionObserver((entries) => {
    entries.forEach((en) => { if (en.isIntersecting) { en.target.classList.add("is-in"); io.unobserve(en.target); } });
  }, { threshold: 0.12 });
  function revealAll() { $$(".reveal").forEach((r) => io.observe(r)); }

  const counted = new WeakSet();
  const statIO = new IntersectionObserver((entries) => {
    entries.forEach((en) => { if (en.isIntersecting) countUp(en.target); });
  }, { threshold: 0.5 });
  $$(".stat__num").forEach((n) => statIO.observe(n));
  function countUpVisible() {
    $$(".stat__num").forEach((n) => {
      const r = n.getBoundingClientRect();
      if (r.top < innerHeight && r.bottom > 0) countUp(n);
    });
  }
  function countUp(node) {
    const target = +node.dataset.count;
    const suffix = node.dataset.suffix || "";
    if (!target || counted.has(node)) return;
    counted.add(node);
    if (reduceMotion) { node.textContent = fmtCount(target) + suffix; return; }
    const t0 = performance.now(), dur = 1600;
    const tick = (now) => {
      const k = Math.min(1, (now - t0) / dur);
      const value = +node.dataset.count; // may grow while counting (durations loading)
      node.textContent = fmtCount(Math.round(value * (1 - Math.pow(1 - k, 4)))) + suffix;
      if (k < 1) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  /* ═══════════════════════════════════════════
     VISUALS: background, hero EQ, beat pulse
     ═══════════════════════════════════════════ */
  const eq = $("#hero-eq");
  const EQ_BARS = window.innerWidth < 560 ? 22 : 34;
  eq.innerHTML = "<i></i>".repeat(EQ_BARS);
  const eqBars = $$("i", eq);
  const eqLevels = new Float32Array(EQ_BARS);

  const canvas = $("#bg");
  const ctx = canvas.getContext("2d");
  let W = 0, H = 0, DPR = 1;
  function resize() {
    DPR = Math.min(window.devicePixelRatio || 1, 1.5);
    W = canvas.width = Math.floor(innerWidth * DPR);
    H = canvas.height = Math.floor(innerHeight * DPR);
  }
  resize();
  addEventListener("resize", resize);

  const orbs = [
    { c: "255,43,214", x: 0.15, y: 0.2, r: 0.55, sx: 0.00011, sy: 0.00017 },
    { c: "155,92,255", x: 0.8, y: 0.35, r: 0.6, sx: 0.00013, sy: 0.00009 },
    { c: "34,230,255", x: 0.5, y: 0.9, r: 0.5, sx: 0.00008, sy: 0.00014 },
  ];
  const particles = Array.from({ length: innerWidth < 560 ? 40 : 80 }, () => ({
    x: Math.random(), y: Math.random(), s: Math.random() * 1.6 + 0.4,
    v: Math.random() * 0.00006 + 0.00002, tw: Math.random() * Math.PI * 2,
    c: ["255,43,214", "34,230,255", "198,255,61", "255,255,255"][Math.floor(Math.random() * 4)],
  }));

  let energy = 0, last = performance.now(), labPulse = 0, kickEnv = 0, bassAvg = 0;

  // Spread the EQ bars over the spectrum on a log scale (more bars for bass/mids)
  const binFor = (k) => {
    const n = freq ? freq.length : 512;
    return Math.min(n - 1, Math.floor(Math.pow(n * 0.7, k / EQ_BARS)));
  };

  function frame(now) {
    const dt = Math.min(50, now - last); last = now;
    const live = analyser && state.playing;
    energy += ((state.playing || labOn ? 1 : 0) - energy) * Math.min(1, dt / 400);

    let beat;
    if (live) {
      analyser.getByteFrequencyData(freq);
      let bass = 0;
      for (let b = 1; b <= 6; b++) bass += freq[b];
      bass /= 6 * 255;
      bassAvg += (bass - bassAvg) * 0.04;
      kickEnv = Math.max(kickEnv * 0.86, Math.min(1, Math.max(0, (bass - bassAvg * 0.92) * 6)));
      beat = Math.max(kickEnv, bass * 0.35);
    } else {
      // No live audio data (paused / Beat Lab): follow a steady tempo instead
      const bpm = labOn ? labBpm : 124;
      const phase = ((now / 1000) * bpm / 60) % 1;
      beat = Math.max(Math.exp(-phase * 6) * energy * (labOn ? 0.4 : 1), labPulse);
      kickEnv *= 0.9;
    }
    labPulse *= 0.9;
    root.style.setProperty("--beat", beat.toFixed(3));

    // Background
    ctx.clearRect(0, 0, W, H);
    ctx.globalCompositeOperation = "lighter";
    for (const o of orbs) {
      const x = (o.x + Math.sin(now * o.sx) * 0.12) * W;
      const y = (o.y + Math.cos(now * o.sy) * 0.1) * H;
      const r = o.r * Math.max(W, H) * (1 + beat * 0.08);
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, `rgba(${o.c},${0.16 + beat * 0.1})`);
      g.addColorStop(1, `rgba(${o.c},0)`);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
    }
    for (const p of particles) {
      p.y -= p.v * dt * (1 + energy * 3);
      if (p.y < -0.02) { p.y = 1.02; p.x = Math.random(); }
      const a = 0.25 + 0.35 * Math.sin(now * 0.002 + p.tw) + beat * 0.4;
      ctx.fillStyle = `rgba(${p.c},${Math.max(0, Math.min(1, a))})`;
      ctx.beginPath();
      ctx.arc(p.x * W, p.y * H, p.s * DPR * (1 + beat * 0.6), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalCompositeOperation = "source-over";

    // Hero equalizer
    for (let k = 0; k < EQ_BARS; k++) {
      let level;
      if (live) {
        level = 0.05 + (freq[binFor(k)] / 255) * (0.75 + (k / EQ_BARS) * 0.5);
      } else {
        const f = k / EQ_BARS;
        const wobble = (Math.sin(now * 0.004 * (1 + f * 3) + k * 1.7) * 0.5 + 0.5) * (0.25 + f * 0.35);
        level = 0.06 + energy * (beat * (1 - f) * 0.9 + wobble * 0.8 + Math.random() * 0.25 * energy);
      }
      eqLevels[k] += (level - eqLevels[k]) * 0.35;
      eqBars[k].style.height = Math.min(100, eqLevels[k] * 100) + "%";
    }

    if (state.playing) tickProgress();
    if (!reduceMotion) requestAnimationFrame(frame);
  }

  /* ═══════════════════════════════════════════
     BEAT LAB — a tiny step sequencer (Web Audio)
     ═══════════════════════════════════════════ */
  const STEPS = 16;
  const ROWS = [
    { name: "Kick",   c: "#ff2bd6", pattern: [0, 4, 8, 12] },
    { name: "Clap",   c: "#9b5cff", pattern: [4, 12] },
    { name: "Snare",  c: "#22e6ff", pattern: [15] },
    { name: "Hi-hat", c: "#c6ff3d", pattern: [2, 6, 10, 14] },
    { name: "808",    c: "#ff8a1f", pattern: [0, 3, 7, 10] },
  ];
  const grid = ROWS.map((r) => Array.from({ length: STEPS }, (_, s) => r.pattern.includes(s)));
  const labGrid = $("#lab-grid");
  labGrid.innerHTML = ROWS.map((r, ri) => `
    <div class="lab__row" style="--c:${r.c}">
      <span class="lab__name">${r.name}</span>
      ${Array.from({ length: STEPS }, (_, s) =>
        `<button type="button" class="pad${grid[ri][s] ? " on" : ""}" data-r="${ri}" data-s="${s}" aria-pressed="${grid[ri][s]}" aria-label="${r.name} step ${s + 1}"></button>`
      ).join("")}
    </div>`).join("");
  const pads = ROWS.map((_, ri) => $$(`.pad[data-r="${ri}"]`, labGrid));

  function syncPads() {
    pads.forEach((row, ri) => row.forEach((p, s) => {
      p.classList.toggle("on", grid[ri][s]);
      p.setAttribute("aria-pressed", String(grid[ri][s]));
    }));
  }
  labGrid.addEventListener("click", (e) => {
    const p = e.target.closest(".pad");
    if (!p) return;
    const r = +p.dataset.r, s = +p.dataset.s;
    grid[r][s] = !grid[r][s];
    syncPads();
    if (grid[r][s]) { labInit(); voice(r, actx.currentTime); }
  });

  let labOut = null, noiseBuf = null;
  let labOn = false, labBpm = 124, step = 0, nextTime = 0, timer = 0;
  const queue = [];

  function labInit() {
    const c = getCtx();
    if (labOut) return;
    labOut = c.createDynamicsCompressor();
    labOut.threshold.value = -10; labOut.ratio.value = 4;
    const g = c.createGain(); g.gain.value = 0.8;
    labOut.connect(g).connect(c.destination);
    noiseBuf = c.createBuffer(1, c.sampleRate, c.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  function env(g, t, peak, decay) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + 0.002);
    g.gain.exponentialRampToValueAtTime(0.0001, t + decay);
  }
  function noise(t, type, f0, peak, decay, q = 1) {
    const src = actx.createBufferSource(); src.buffer = noiseBuf;
    const f = actx.createBiquadFilter(); f.type = type; f.frequency.value = f0; f.Q.value = q;
    const g = actx.createGain(); env(g, t, peak, decay);
    src.connect(f).connect(g).connect(labOut);
    src.start(t); src.stop(t + decay + 0.05);
  }
  function tone(t, type, f0, f1, glide, peak, decay) {
    const o = actx.createOscillator(); o.type = type;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(f1, t + glide);
    const g = actx.createGain(); env(g, t, peak, decay);
    o.connect(g).connect(labOut);
    o.start(t); o.stop(t + decay + 0.05);
  }
  function voice(r, t) {
    switch (r) {
      case 0: tone(t, "sine", 160, 42, 0.12, 1, 0.45); break;                                            // kick
      case 1: [0, 0.011, 0.023].forEach((o) => noise(t + o, "bandpass", 1400, 0.7, 0.13, 0.8)); break;    // clap
      case 2: noise(t, "highpass", 1200, 0.6, 0.18); tone(t, "triangle", 220, 160, 0.05, 0.4, 0.1); break; // snare
      case 3: noise(t, "highpass", 7500, 0.28, 0.05); break;                                             // hi-hat
      case 4: tone(t, "sine", 75, 52, 0.08, 0.85, 0.55); tone(t, "triangle", 104, 104, 0.01, 0.12, 0.3); break; // 808
    }
  }
  function scheduler() {
    const spb = 60 / labBpm / 4; // 16th notes
    while (nextTime < actx.currentTime + 0.12) {
      grid.forEach((row, r) => { if (row[step]) voice(r, nextTime); });
      queue.push({ step, time: nextTime });
      nextTime += spb;
      step = (step + 1) % STEPS;
    }
  }
  let lastDrawn = -1;
  function drawPlayhead() {
    if (!labOn) return;
    while (queue.length && queue[0].time <= actx.currentTime) {
      const { step: s } = queue.shift();
      if (lastDrawn >= 0) pads.forEach((row) => row[lastDrawn].classList.remove("now"));
      pads.forEach((row) => row[s].classList.add("now"));
      if (grid[0][s]) labPulse = 1;
      lastDrawn = s;
    }
    requestAnimationFrame(drawPlayhead);
  }
  function startLab() {
    labInit();
    if (!audio.paused) audio.pause();
    labOn = true; step = 0; queue.length = 0;
    nextTime = actx.currentTime + 0.06;
    timer = setInterval(scheduler, 25);
    scheduler();
    $("#lab").classList.add("is-on");
    $("#lab-play span").textContent = "Stop beat";
    requestAnimationFrame(drawPlayhead);
  }
  function stopLab() {
    if (!labOn) return;
    labOn = false;
    clearInterval(timer);
    $$(".pad.now", labGrid).forEach((p) => p.classList.remove("now"));
    lastDrawn = -1;
    $("#lab").classList.remove("is-on");
    $("#lab-play span").textContent = "Play beat";
  }
  $("#lab-play").addEventListener("click", () => (labOn ? stopLab() : startLab()));
  $("#lab-bpm").addEventListener("input", (e) => { labBpm = +e.target.value; $("#lab-bpm-out").textContent = labBpm; });
  $("#lab-clear").addEventListener("click", () => { grid.forEach((row) => row.fill(false)); syncPads(); });
  $("#lab-random").addEventListener("click", () => {
    const chance = [0.3, 0.15, 0.12, 0.55, 0.25];
    grid.forEach((row, r) => row.forEach((_, s) => (row[s] = Math.random() < chance[r])));
    [0, 8].forEach((s) => (grid[0][s] = true)); // kick on 1 and 3
    grid[1][4] = grid[1][12] = true;            // clap on 2 and 4
    syncPads();
  });

  /* ═══════════════════════════════════════════
     GO
     ═══════════════════════════════════════════ */
  if (!state.tracks.length) {
    $("#setup-note").hidden = false;
    el.status.textContent = "No tracks yet";
  } else {
    const want = String(CFG.startTrack || "").trim().toLowerCase();
    const startIdx = want
      ? state.tracks.findIndex((t) => (t.title || "").toLowerCase() === want || t.file.toLowerCase().endsWith(want))
      : -1;
    state.current = startIdx; // lets shuffle keep the start track first
    buildOrder();
    state.current = -1;
    renderTracks();
    setCurrent(startIdx >= 0 ? startIdx : state.order[0]);
    el.status.textContent = "Ready when you are";
    loadDurations();
    renderStats();
  }

  if (CFG.showIntro && CFG.autoplay !== false && state.tracks.length) {
    body.classList.add("gated");
    $("#gate-play").addEventListener("click", () => closeGate(true));
    $("#gate-skip").addEventListener("click", () => closeGate(false));
    $("#gate-play").focus();
  } else {
    gate.remove();
    revealAll();
    if (CFG.autoplay !== false && state.tracks.length) {
      // No intro: try to start right away (most browsers block this), else on the first tap
      playIndex(state.current, false);
      const firstTap = (e) => {
        if (e.target.closest("a, button, input, .track, #wave")) return;
        document.removeEventListener("pointerdown", firstTap);
        if (audio.paused) start();
      };
      document.addEventListener("pointerdown", firstTap);
    }
  }

  requestAnimationFrame(frame);
})();
