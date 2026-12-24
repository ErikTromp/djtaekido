/* ═══════════════════════════════════════════════
   BEAT LAB: a mini FL-Studio-style step sequencer
   4 instruments (drums, bass, piano, guitar), each with selectable sounds.
   Everything is synthesised live with the Web Audio API (no sample files):
   - drums & bass: oscillators + filtered noise
   - piano: additive / FM synthesis
   - guitar: Karplus-Strong plucked-string synthesis
   Notes always come from the chosen key + mood, so nothing sounds wrong.
   ═══════════════════════════════════════════════ */
(() => {
  "use strict";
  const root = document.getElementById("lab");
  if (!root) return;

  const STEPS = 16;
  const MEL_ROWS = 8;
  const NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
  const SCALES = {
    happy: { name: "Happy", steps: [0, 2, 4, 7, 9] },        // major pentatonic
    moody: { name: "Moody", steps: [0, 3, 5, 7, 10] },       // minor pentatonic
    major: { name: "Bright", steps: [0, 2, 4, 5, 7, 9, 11] }, // major
    minor: { name: "Dark", steps: [0, 2, 3, 5, 7, 8, 10] },   // natural minor
  };
  const INSTS = [
    { id: "drums", name: "Drums", c: "#ff2bd6",
      rows: ["Kick", "Snare", "Clap", "Hi-hat", "Open hat", "Perc"],
      rowColors: ["#ff2bd6", "#22e6ff", "#9b5cff", "#c6ff3d", "#7dffb0", "#ff8a1f"],
      tones: [["808", "808"], ["house", "House"], ["lofi", "Lo-fi"]] },
    { id: "bass", name: "Bass", c: "#ff8a1f", base: 36, hue: 28,
      tones: [["sub", "808 Sub"], ["reese", "Reese"], ["pluck", "Pluck"]] },
    { id: "piano", name: "Piano", c: "#22e6ff", base: 60, hue: 190,
      tones: [["grand", "Grand"], ["electric", "Electric"], ["marimba", "Marimba"], ["organ", "Organ"]] },
    { id: "guitar", name: "Guitar", c: "#c6ff3d", base: 48, hue: 80,
      tones: [["acoustic", "Acoustic"], ["clean", "Clean electric"], ["rock", "Rock"], ["funk", "Funky"]] },
  ];
  const BY_ID = Object.fromEntries(INSTS.map((i) => [i.id, i]));
  const rowsOf = (inst) => (inst.rows ? inst.rows.length : MEL_ROWS);
  // Sounds where neighbouring steps on the same row are joined into one long note
  const TIE = { bass: ["reese"], piano: ["organ"] };

  /* ── State ─────────────────────────────────── */
  const emptyGrid = (rows) => Array.from({ length: rows }, () => Array(STEPS).fill(false));
  const blank = () => ({
    bpm: 112, swing: 0.12, space: 0.25, key: 0, scale: "happy",
    inst: Object.fromEntries(INSTS.map((i) => [i.id, { tone: i.tones[0][0], vol: 0.8, mute: false, grid: emptyGrid(rowsOf(i)) }])),
  });
  let S = blank();
  let tab = "drums";

  /* ── Presets ───────────────────────────────── */
  const chord = (s, rows) => rows.map((r) => [s, r]);
  const range = (a, b) => Array.from({ length: b - a }, (_, i) => a + i);
  const PRESETS = {
    tropical: {
      name: "Tropical", bpm: 112, swing: 12, space: 30, key: 0, scale: "happy",
      tones: { drums: "house", bass: "pluck", piano: "marimba", guitar: "acoustic" },
      drums: ["x...x...x...x...", "................", "....x.......x...", "..x...x...x...x.", "................", "x..x..x...x..x.."],
      bass: [[0, 0], [3, 0], [6, 2], [8, 3], [11, 3], [14, 2]],
      piano: [[0, 4], [2, 5], [3, 7], [6, 5], [8, 4], [10, 6], [11, 5], [14, 4]],
      guitar: [...chord(2, [0, 2, 4]), ...chord(6, [0, 2, 4]), ...chord(10, [1, 3, 5]), ...chord(14, [1, 3, 5])],
    },
    house: {
      name: "House", bpm: 124, swing: 8, space: 25, key: 9, scale: "moody",
      tones: { drums: "house", bass: "reese", piano: "electric", guitar: "funk" },
      drums: ["x...x...x...x...", "................", "....x.......x...", ".x.x.x.x.x.x.x.x", "..x...x...x...x.", "......x.......x."],
      bass: [[2, 0], [6, 0], [10, 3], [14, 2]],
      piano: [...chord(3, [1, 3, 5]), ...chord(11, [2, 4, 6])],
      guitar: [[0, 5], [4, 5], [7, 4], [12, 5], [15, 6]],
    },
    trap: {
      name: "Trap", bpm: 140, swing: 0, space: 20, key: 5, scale: "minor",
      tones: { drums: "808", bass: "sub", piano: "grand", guitar: "clean" },
      drums: ["x......x..x.....", "........x.......", "........x.......", "x.x.x.x.x.xxx.x.", "..............x.", "...............x"],
      bass: [[0, 0], [7, 0], [10, 4]],
      piano: [[0, 7], [3, 6], [6, 7], [8, 4], [11, 5], [14, 4]],
      guitar: [],
    },
    lofi: {
      name: "Lo-fi", bpm: 82, swing: 45, space: 45, key: 2, scale: "major",
      tones: { drums: "lofi", bass: "sub", piano: "electric", guitar: "clean" },
      drums: ["x......x.x......", "....x.......x...", "................", "x.x.x.x.x.x.x.x.", "................", "...........x...."],
      bass: [[0, 0], [7, 0], [9, 4], [12, 3]],
      piano: [...chord(0, [0, 2, 4]), ...chord(8, [3, 5, 7])],
      guitar: [[4, 4], [6, 5], [12, 6], [14, 4]],
    },
    rock: {
      name: "Rock", bpm: 118, swing: 0, space: 20, key: 4, scale: "moody",
      tones: { drums: "house", bass: "pluck", piano: "organ", guitar: "rock" },
      drums: ["x.....x.x.......", "....x.......x...", "................", "x.x.x.x.x.x.x.x.", "...............x", "................"],
      bass: [[0, 0], [2, 0], [4, 0], [6, 0], [8, 2], [10, 2], [12, 3], [14, 3]],
      piano: [...range(0, 8).flatMap((s) => chord(s, [0, 2, 4])), ...range(8, 16).flatMap((s) => chord(s, [1, 3, 5]))],
      guitar: [[0, 0], [2, 0], [3, 0], [6, 2], [8, 3], [10, 3], [11, 3], [14, 2]],
      vols: { piano: 0.45 },
    },
    empty: { name: "Empty", bpm: 112, swing: 0, space: 25, key: 0, scale: "happy" },
  };

  function applyPreset(id) {
    const P = PRESETS[id];
    if (!P) return;
    const n = blank();
    Object.assign(n, { bpm: P.bpm, swing: P.swing / 100, space: P.space / 100, key: P.key, scale: P.scale });
    INSTS.forEach((i) => {
      const st = n.inst[i.id];
      if (P.tones && P.tones[i.id]) st.tone = P.tones[i.id];
      if (P.vols && P.vols[i.id] != null) st.vol = P.vols[i.id];
    });
    (P.drums || []).forEach((str, r) => [...str].forEach((ch, s) => (n.inst.drums.grid[r][s] = ch === "x")));
    ["bass", "piano", "guitar"].forEach((id) =>
      (P[id] || []).forEach(([s, r]) => { if (r < MEL_ROWS && s < STEPS) n.inst[id].grid[r][s] = true; }));
    S = n;
    refreshAll();
    applyMix();
    save();
  }

  /* ── Music theory ──────────────────────────── */
  function midiOf(inst, r) {
    const sc = SCALES[S.scale].steps;
    const key = S.key > 6 ? S.key - 12 : S.key; // keep every key in a comfortable range
    return inst.base + key + sc[r % sc.length] + 12 * Math.floor(r / sc.length);
  }
  const freqOf = (inst, r) => 440 * Math.pow(2, (midiOf(inst, r) - 69) / 12);
  const noteName = (m) => NOTE_NAMES[((m % 12) + 12) % 12] + (Math.floor(m / 12) - 1);
  const rowLabel = (inst, r) => (inst.rows ? inst.rows[r] : noteName(midiOf(inst, r)));

  /* ═══════════════════════════════════════════
     AUDIO ENGINE
     ═══════════════════════════════════════════ */
  let ctx = null, mix, comp, master, revSend, buses = {}, kitFilter, bassShaper, gtrIn, gtrClean, gtrRock, noiseBuf, pianoWave, recDest;
  let ownCtx = null;
  const getCtx = () => {
    if (window.TK) return window.TK.getCtx();
    if (!ownCtx) ownCtx = new (window.AudioContext || window.webkitAudioContext)();
    if (ownCtx.state === "suspended") ownCtx.resume();
    return ownCtx;
  };
  const softClip = (k) => {
    const n = 2048, c = new Float32Array(n);
    for (let i = 0; i < n; i++) { const x = (i / (n - 1)) * 2 - 1; c[i] = ((1 + k) * x) / (1 + k * Math.abs(x)); }
    return c;
  };
  function impulse(sec) {
    const sr = ctx.sampleRate, len = Math.floor(sr * sec), buf = ctx.createBuffer(2, len, sr);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3);
    }
    return buf;
  }

  function initAudio() {
    ctx = getCtx();
    if (mix) return;
    mix = ctx.createGain();
    comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14; comp.knee.value = 10; comp.ratio.value = 4; comp.attack.value = 0.003; comp.release.value = 0.2;
    master = ctx.createGain(); master.gain.value = 0.85;
    mix.connect(comp); comp.connect(master); master.connect(ctx.destination);

    const conv = ctx.createConvolver(); conv.buffer = impulse(2.4);
    revSend = ctx.createGain();
    mix.connect(revSend); revSend.connect(conv); conv.connect(comp);

    noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const nd = noiseBuf.getChannelData(0);
    for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
    pianoWave = ctx.createPeriodicWave(new Float32Array(9), Float32Array.from([0, 1, 0.5, 0.28, 0.14, 0.09, 0.05, 0.03, 0.02]));

    INSTS.forEach((i) => { const g = ctx.createGain(); g.connect(mix); buses[i.id] = g; });
    kitFilter = ctx.createBiquadFilter(); kitFilter.type = "lowpass"; kitFilter.connect(buses.drums);
    bassShaper = ctx.createWaveShaper(); bassShaper.curve = softClip(2.5); bassShaper.connect(buses.bass);

    // Guitar: a clean path and a "rock" path (distortion + speaker-cabinet filter)
    gtrIn = ctx.createGain();
    gtrClean = ctx.createGain(); gtrIn.connect(gtrClean); gtrClean.connect(buses.guitar);
    const drive = ctx.createWaveShaper(); drive.curve = softClip(30); drive.oversample = "4x";
    const cab = ctx.createBiquadFilter(); cab.type = "lowpass"; cab.frequency.value = 3400; cab.Q.value = 0.8;
    gtrRock = ctx.createGain();
    gtrIn.connect(drive); drive.connect(cab); cab.connect(gtrRock); gtrRock.connect(buses.guitar);
    applyMix();
  }

  function applyMix() {
    if (!mix) return;
    const now = ctx.currentTime;
    INSTS.forEach((i) => { const st = S.inst[i.id]; buses[i.id].gain.setTargetAtTime(st.mute ? 0 : st.vol, now, 0.02); });
    revSend.gain.setTargetAtTime(S.space * 0.7, now, 0.05);
    kitFilter.frequency.setValueAtTime(S.inst.drums.tone === "lofi" ? 3200 : 20000, now);
    const rock = S.inst.guitar.tone === "rock";
    gtrClean.gain.setValueAtTime(rock ? 0 : 1, now);
    gtrRock.gain.setValueAtTime(rock ? 0.3 : 0, now);
  }

  /* ── Building blocks ───────────────────────── */
  function env(g, t, peak, attack, decay) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
  }
  function osc(type, f, t, end, dest, wave) {
    const o = ctx.createOscillator();
    if (wave) o.setPeriodicWave(wave); else o.type = type;
    o.frequency.setValueAtTime(f, t);
    o.connect(dest); o.start(t); o.stop(end);
    return o;
  }
  function gainNode(dest) { const g = ctx.createGain(); g.connect(dest); return g; }
  function noiseHit(t, type, freq, peak, decay, dest, q = 1, attack = 0.002) {
    const src = ctx.createBufferSource(); src.buffer = noiseBuf;
    const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = ctx.createGain(); env(g, t, peak, attack, decay);
    src.connect(f).connect(g).connect(dest);
    src.start(t, Math.random() * 0.5); src.stop(t + attack + decay + 0.05);
  }
  function sweep(type, f0, f1, glide, t, peak, decay, dest) {
    const g = gainNode(dest); env(g, t, peak, 0.002, decay);
    const o = osc(type, f0, t, t + decay + 0.05, g);
    o.frequency.exponentialRampToValueAtTime(f1, t + glide);
  }

  /* ── Drums ─────────────────────────────────── */
  const KITS = {
    "808": { kick: [150, 38, 0.16, 0.75, 0], snare: [185, 1400, 0.22, 0.55], clap: [1300, 0.16], hat: [8000, 0.05, 0.25], ohat: [7000, 0.38, 0.22], perc: "cowbell" },
    house: { kick: [190, 50, 0.07, 0.34, 0.6], snare: [210, 1800, 0.16, 0.5], clap: [1500, 0.14], hat: [9500, 0.04, 0.3], ohat: [8500, 0.28, 0.24], perc: "rim" },
    lofi: { kick: [120, 45, 0.1, 0.45, 0.2], snare: [170, 900, 0.26, 0.45], clap: [1100, 0.2], hat: [6000, 0.05, 0.18], ohat: [5500, 0.3, 0.15], perc: "shaker" },
  };
  function drum(row, t, kitId) {
    const k = KITS[kitId] || KITS["808"], out = kitFilter;
    switch (row) {
      case 0: {
        const [f0, f1, glide, decay, click] = k.kick;
        sweep("sine", f0, f1, glide, t, 1, decay, out);
        if (click) noiseHit(t, "highpass", 3000, click * 0.5, 0.012, out);
        break;
      }
      case 1: {
        const [tone, hp, decay, amt] = k.snare;
        noiseHit(t, "highpass", hp, amt, decay, out);
        sweep("triangle", tone, tone * 0.75, 0.05, t, 0.45, 0.1, out);
        break;
      }
      case 2: [0, 0.011, 0.023].forEach((d) => noiseHit(t + d, "bandpass", k.clap[0], 0.7, k.clap[1], out, 0.8)); break;
      case 3: noiseHit(t, "highpass", k.hat[0], k.hat[2], k.hat[1], out); break;
      case 4: noiseHit(t, "highpass", k.ohat[0], k.ohat[2], k.ohat[1], out); break;
      case 5:
        if (k.perc === "cowbell") {
          const bp = ctx.createBiquadFilter(); bp.type = "bandpass"; bp.frequency.value = 800; bp.Q.value = 2;
          const g = gainNode(out); env(g, t, 0.35, 0.002, 0.3); bp.connect(g);
          osc("square", 540, t, t + 0.35, bp); osc("square", 800, t, t + 0.35, bp);
        } else if (k.perc === "rim") {
          sweep("triangle", 1700, 1600, 0.01, t, 0.4, 0.03, out);
          noiseHit(t, "highpass", 2000, 0.2, 0.02, out);
        } else {
          noiseHit(t, "bandpass", 6500, 0.3, 0.07, out, 1, 0.01);
        }
        break;
    }
  }

  /* ── Bass ──────────────────────────────────── */
  function bass(tone, f, t, dur) {
    const out = bassShaper;
    if (tone === "sub") {
      const decay = Math.max(0.5, dur * 3);
      const g = gainNode(out); env(g, t, 0.35, 0.004, decay);
      const o = osc("sine", f * 1.08, t, t + decay + 0.05, g);
      o.frequency.exponentialRampToValueAtTime(f, t + 0.06);
      const g2 = gainNode(out); env(g2, t, 0.05, 0.004, decay * 0.7);
      osc("triangle", f * 2, t, t + decay + 0.05, g2); // helps small phone speakers hear the bass
    } else if (tone === "reese") {
      const lp = ctx.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 650; lp.Q.value = 3;
      const g = gainNode(out); lp.connect(g);
      const end = t + dur * 0.92;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.2, t + 0.01);
      g.gain.setValueAtTime(0.2, end);
      g.gain.exponentialRampToValueAtTime(0.0001, end + 0.12);
      osc("sawtooth", f * 0.993, t, end + 0.15, lp); osc("sawtooth", f * 1.007, t, end + 0.15, lp);
    } else {
      const lp = ctx.createBiquadFilter(); lp.type = "lowpass"; lp.Q.value = 6;
      lp.frequency.setValueAtTime(2800, t); lp.frequency.exponentialRampToValueAtTime(250, t + 0.22);
      const g = gainNode(out); env(g, t, 0.22, 0.003, 0.32); lp.connect(g);
      osc("square", f, t, t + 0.4, lp);
    }
  }

  /* ── Piano ─────────────────────────────────── */
  function piano(tone, f, t, dur) {
    const out = buses.piano;
    if (tone === "grand") {
      const decay = f > 500 ? 1.2 : 1.8;
      const lp = ctx.createBiquadFilter(); lp.type = "lowpass";
      lp.frequency.setValueAtTime(Math.min(9000, f * 12), t); lp.frequency.exponentialRampToValueAtTime(f * 3, t + 1.2);
      const g = gainNode(out); env(g, t, 0.28, 0.003, decay); lp.connect(g);
      const a = osc(null, f, t, t + decay + 0.05, lp, pianoWave); a.detune.value = -4;
      const b = osc(null, f, t, t + decay + 0.05, lp, pianoWave); b.detune.value = 4;
    } else if (tone === "electric") {
      const g = gainNode(out); env(g, t, 0.3, 0.004, 1.5);
      const car = osc("sine", f, t, t + 1.6, g);
      const mg = ctx.createGain();
      mg.gain.setValueAtTime(f * 2.5, t); mg.gain.exponentialRampToValueAtTime(f * 0.15, t + 0.8);
      mg.connect(car.frequency);
      osc("sine", f, t, t + 1.6, mg);
      const tg = gainNode(out); env(tg, t, 0.06, 0.001, 0.08);
      osc("sine", f * 14, t, t + 0.12, tg); // the bell-like "tine"
    } else if (tone === "marimba") {
      [[1, 0.4, 0.45], [4, 0.1, 0.08], [10, 0.035, 0.03]].forEach(([ratio, peak, decay]) => {
        const g = gainNode(out); env(g, t, peak, 0.002, decay);
        osc("sine", f * ratio, t, t + decay + 0.05, g);
      });
    } else { // organ
      const end = t + dur * 0.94;
      const g = gainNode(out);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(1, t + 0.012);
      g.gain.setValueAtTime(1, end);
      g.gain.linearRampToValueAtTime(0.0001, end + 0.06);
      const lfo = osc("sine", 5.5, t, end + 0.1, ctx.createGain());
      const vib = ctx.createGain(); vib.gain.value = f * 0.004; lfo.disconnect(); lfo.connect(vib);
      [[1, 0.16], [2, 0.11], [3, 0.07], [4, 0.045], [6, 0.03]].forEach(([ratio, amp]) => {
        const pg = gainNode(g); pg.gain.value = amp;
        const o = osc("sine", f * ratio, t, end + 0.1, pg);
        vib.connect(o.frequency);
      });
    }
  }

  /* ── Guitar (Karplus-Strong) ───────────────── */
  const KS = {
    acoustic: { T: 2.2, s: 0.5, warm: 0.5 },
    clean: { T: 3.0, s: 0.3, warm: 0.2 },
    rock: { T: 3.5, s: 0.35, warm: 0.1 },
    funk: { T: 0.22, s: 0.5, warm: 0.6 },
  };
  const ksCache = new Map();
  function ksBuffer(f, tone) {
    const key = tone + ":" + f.toFixed(2);
    if (ksCache.has(key)) return ksCache.get(key);
    if (ksCache.size > 160) ksCache.clear();
    const P = KS[tone] || KS.acoustic;
    const sr = ctx.sampleRate;
    const len = Math.floor(sr * Math.min(P.T + 0.3, 3.5));
    const N = Math.max(2, Math.round(sr / f - P.s)); // the averaging filter adds ~s samples of delay
    const buf = ctx.createBuffer(1, len, sr), d = buf.getChannelData(0);
    const ring = new Float32Array(N);
    let lp = 0;
    for (let i = 0; i < N; i++) { lp += (1 - P.warm) * ((Math.random() * 2 - 1) - lp); ring[i] = lp; }
    const loss = Math.pow(0.001, 1 / (f * P.T));
    for (let i = 0, idx = 0; i < len; i++) {
      const a = ring[idx], b = ring[(idx + 1) % N];
      d[i] = a;
      ring[idx] = loss * ((1 - P.s) * a + P.s * b);
      idx = (idx + 1) % N;
    }
    for (let i = 0; i < 256; i++) d[len - 1 - i] *= i / 256; // fade the tail to avoid a click
    ksCache.set(key, buf);
    return buf;
  }
  function guitar(tone, f, t) {
    const play = (freq, amp) => {
      const src = ctx.createBufferSource(); src.buffer = ksBuffer(freq, tone);
      const g = ctx.createGain(); g.gain.value = amp;
      src.connect(g).connect(gtrIn); src.start(t);
    };
    play(f, 0.55);
    if (tone === "rock") play(f * 1.5, 0.4); // power chord: add the fifth
  }

  function melodic(id, tone, f, t, dur, idx) {
    if (id === "bass") bass(tone, f, t, dur);
    else if (id === "piano") piano(tone, f, t, dur);
    else guitar(tone, f, t + idx * 0.014); // tiny offset per note = a strum
  }

  /* ═══════════════════════════════════════════
     SEQUENCER
     ═══════════════════════════════════════════ */
  let playing = false, step = 0, nextTime = 0, timer = 0, raf = 0, lastDrawn = -1;
  const queue = [];

  function scheduleStep(s, t) {
    const spb = 60 / S.bpm / 4;
    const hits = [];
    INSTS.forEach((inst) => {
      const st = S.inst[inst.id];
      if (st.mute) return;
      let any = false;
      if (inst.id === "drums") {
        st.grid.forEach((row, r) => { if (row[s]) { drum(r, t, st.tone); any = true; } });
      } else {
        const tie = (TIE[inst.id] || []).includes(st.tone);
        let n = 0;
        for (let r = 0; r < MEL_ROWS; r++) {
          if (!st.grid[r][s]) continue;
          any = true;
          if (tie && s > 0 && st.grid[r][s - 1]) continue; // still holding the previous note
          let len = 1;
          if (tie) while (s + len < STEPS && st.grid[r][s + len]) len++;
          melodic(inst.id, st.tone, freqOf(inst, r), t, len * spb, n++);
        }
      }
      if (any) hits.push(inst.id);
    });
    return hits;
  }
  function scheduler() {
    const spb = 60 / S.bpm / 4;
    while (nextTime < ctx.currentTime + 0.12) {
      const t = nextTime + (step % 2 ? spb * S.swing * 0.66 : 0);
      const hits = scheduleStep(step, t);
      queue.push({ step, time: t, hits, kick: !S.inst.drums.mute && S.inst.drums.grid[0][step] });
      nextTime += spb;
      step = (step + 1) % STEPS;
    }
  }
  function draw() {
    if (!playing) return;
    while (queue.length && queue[0].time <= ctx.currentTime) {
      const q = queue.shift();
      highlight(q.step);
      q.hits.forEach(flashTab);
      if (window.TK) window.TK.pulse(q.kick ? 1 : q.hits.length ? 0.3 : 0);
    }
    raf = requestAnimationFrame(draw);
  }
  function start() {
    initAudio();
    if (window.TK) window.TK.pauseMusic();
    playing = true; step = 0; queue.length = 0;
    nextTime = ctx.currentTime + 0.06;
    clearInterval(timer);
    timer = setInterval(scheduler, 25);
    scheduler();
    root.classList.add("is-on");
    $(".lab__play span").textContent = "Stop beat";
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(draw);
  }
  function stop() {
    if (!playing) return;
    playing = false;
    clearInterval(timer);
    cancelAnimationFrame(raf);
    highlight(-1);
    root.classList.remove("is-on");
    $(".lab__play span").textContent = "Play beat";
    if (recorder) recorder.stop();
  }
  function preview(instId, r) {
    initAudio();
    const inst = BY_ID[instId], st = S.inst[instId], t = ctx.currentTime + 0.01;
    if (instId === "drums") drum(r, t, st.tone);
    else melodic(instId, st.tone, freqOf(inst, r), t, (60 / S.bpm / 4) * 2, 0);
  }

  /* ═══════════════════════════════════════════
     UI
     ═══════════════════════════════════════════ */
  const $ = (s) => root.querySelector(s);
  const $$ = (s) => [...root.querySelectorAll(s)];
  const ICONS = `<svg viewBox="0 0 24 24" class="i-play" aria-hidden="true"><path d="M8 5v14l11-7z"/></svg><svg viewBox="0 0 24 24" class="i-pause" aria-hidden="true"><path d="M6 5h4v14H6zM14 5h4v14h-4z"/></svg>`;
  const canRecord = !!(window.MediaRecorder && window.AudioContext && AudioContext.prototype.createMediaStreamDestination);

  root.innerHTML = `
    <div class="lab__transport">
      <button class="btn btn--primary btn--small lab__play" type="button" data-act="play">${ICONS}<span>Play beat</span></button>
      <label class="knob">BPM <input type="range" min="70" max="170" data-k="bpm" /><output data-o="bpm"></output></label>
      <label class="knob">Swing <input type="range" min="0" max="60" data-k="swing" /><output data-o="swing"></output></label>
      <label class="knob">Space <input type="range" min="0" max="100" data-k="space" /><output data-o="space"></output></label>
      <label class="sel">Key <select data-k="key">${NOTE_NAMES.map((n, i) => `<option value="${i}">${n}</option>`).join("")}</select></label>
      <label class="sel">Mood <select data-k="scale">${Object.entries(SCALES).map(([id, s]) => `<option value="${id}">${s.name}</option>`).join("")}</select></label>
      <label class="sel">Style <select data-k="preset"><option value="">Pick a style…</option>${Object.entries(PRESETS).map(([id, p]) => `<option value="${id}">${p.name}</option>`).join("")}</select></label>
      <div class="lab__actions">
        <button class="btn btn--ghost" type="button" data-act="surprise">Surprise me</button>
        <button class="btn btn--ghost" type="button" data-act="share">Share</button>
        ${canRecord ? `<button class="btn btn--ghost" type="button" data-act="record">Record</button>` : ""}
        <button class="btn btn--ghost" type="button" data-act="clear">Clear all</button>
      </div>
    </div>
    <div class="lab__tabs" role="tablist" aria-label="Instruments">
      ${INSTS.map((i) => `<button class="lab__tab" type="button" role="tab" data-tab="${i.id}" style="--c:${i.c}"><span class="dot"></span>${i.name}<span class="count"></span></button>`).join("")}
    </div>
    <div class="lab__panel" role="tabpanel">
      <div class="lab__inst">
        <span class="lab__inst-label">Sound</span>
        <div class="chips" role="radiogroup" aria-label="Sound"></div>
        <div class="lab__inst-tools">
          <label class="knob">Vol <input type="range" min="0" max="100" data-k="vol" /></label>
          <button class="tool" type="button" data-act="mute" aria-pressed="false">Mute</button>
          <button class="tool" type="button" data-act="rand-inst">Randomize</button>
          <button class="tool" type="button" data-act="clear-inst">Clear</button>
        </div>
      </div>
      <div class="lab__grid"></div>
    </div>
    <div class="lab__foot">
      <span class="lab__msg" aria-live="polite"></span>
      <span>Tip: tap a row name to hear it.</span>
    </div>`;

  let cols = [];
  function renderTransport() {
    $('[data-k="bpm"]').value = S.bpm; $('[data-o="bpm"]').textContent = S.bpm;
    $('[data-k="swing"]').value = Math.round(S.swing * 100); $('[data-o="swing"]').textContent = Math.round(S.swing * 100) + "%";
    $('[data-k="space"]').value = Math.round(S.space * 100); $('[data-o="space"]').textContent = Math.round(S.space * 100) + "%";
    $('[data-k="key"]').value = S.key;
    $('[data-k="scale"]').value = S.scale;
  }
  function renderTabs() {
    $$(".lab__tab").forEach((b) => {
      const id = b.dataset.tab, st = S.inst[id];
      b.setAttribute("aria-selected", String(id === tab));
      b.classList.toggle("is-muted", st.mute);
      const n = st.grid.reduce((a, row) => a + row.filter(Boolean).length, 0);
      b.querySelector(".count").textContent = n ? n : "";
    });
  }
  function renderInst() {
    const inst = BY_ID[tab], st = S.inst[tab];
    const chips = $(".chips");
    chips.style.setProperty("--c", inst.c);
    chips.innerHTML = inst.tones.map(([id, name]) =>
      `<button class="chip" type="button" role="radio" data-tone="${id}" aria-checked="${st.tone === id}">${name}</button>`).join("");
    $('[data-k="vol"]').value = Math.round(st.vol * 100);
    $('[data-act="mute"]').setAttribute("aria-pressed", String(st.mute));
    renderGrid();
  }
  function renderGrid() {
    const inst = BY_ID[tab], st = S.inst[tab], rows = rowsOf(inst);
    const order = inst.rows ? range(0, rows) : range(0, rows).reverse(); // melodic: highest note on top
    const scLen = SCALES[S.scale].steps.length;
    $(".lab__grid").innerHTML = order.map((r) => {
      const label = rowLabel(inst, r);
      const color = inst.rows ? inst.rowColors[r] : `hsl(${inst.hue} 95% ${44 + r * 4}%)`;
      const isRoot = !inst.rows && r % scLen === 0;
      return `<div class="lab__row${isRoot ? " is-root" : ""}" style="--c:${color}">
        <button class="lab__name" type="button" data-row="${r}" aria-label="Hear ${label}">${label}</button>
        ${range(0, STEPS).map((s) => `<button class="pad${s % 4 === 0 ? " q" : ""}${st.grid[r][s] ? " on" : ""}" type="button" data-row="${r}" data-s="${s}" aria-pressed="${st.grid[r][s]}" aria-label="${label}, step ${s + 1}"></button>`).join("")}
      </div>`;
    }).join("");
    cols = range(0, STEPS).map((s) => $$(`.pad[data-s="${s}"]`));
    lastDrawn = -1;
  }
  function refreshAll() { renderTransport(); renderTabs(); renderInst(); }

  function highlight(s) {
    if (lastDrawn >= 0 && cols[lastDrawn]) cols[lastDrawn].forEach((p) => p.classList.remove("now"));
    if (s >= 0 && cols[s]) cols[s].forEach((p) => p.classList.add("now"));
    lastDrawn = s;
  }
  function flashTab(id) {
    const dot = root.querySelector(`.lab__tab[data-tab="${id}"] .dot`);
    if (dot && dot.animate) dot.animate([{ transform: "scale(1.9)", opacity: 1 }, { transform: "scale(1)", opacity: 0.65 }], { duration: 220, easing: "ease-out" });
  }
  let msgTimer = 0;
  function msg(text, ms = 3500) {
    const m = $(".lab__msg"); m.textContent = text;
    clearTimeout(msgTimer); if (ms) msgTimer = setTimeout(() => (m.textContent = ""), ms);
  }

  /* ── Randomizers ───────────────────────────── */
  const pick = (a) => a[Math.floor(Math.random() * a.length)];
  const chance = (p) => Math.random() < p;
  function randomize(id) {
    const g = emptyGrid(rowsOf(BY_ID[id]));
    if (id === "drums") {
      const P = [0.22, 0.1, 0.1, 0.45, 0.1, 0.18];
      g.forEach((row, r) => row.forEach((_, s) => (row[s] = chance(P[r]))));
      g[0][0] = g[0][8] = true;
      if (chance(0.6)) g[0][4] = g[0][12] = true;
      const back = chance(0.5) ? 1 : 2;
      g[back][4] = g[back][12] = true;
      if (chance(0.5)) [2, 6, 10, 14].forEach((s) => (g[3][s] = true));
      g[4].forEach((on, s) => { if (on) g[3][s] = false; });
    } else if (id === "bass") {
      pick([[0, 3, 6, 8, 11, 14], [0, 7, 10], [0, 4, 8, 12], [2, 6, 10, 14], [0, 3, 8, 11]])
        .forEach((s) => (g[pick([0, 0, 0, 1, 2, 3, 4])][s] = true));
    } else if (id === "piano") {
      if (chance(0.5)) {
        pick([[0, 8], [0, 6, 12], [3, 11], [0, 3, 8, 11], [2, 6, 10, 14]]).forEach((s) => {
          const r0 = pick([0, 1, 2, 3]);
          [0, 2, 4].forEach((o) => { if (r0 + o < MEL_ROWS) g[r0 + o][s] = true; });
        });
      } else {
        let r = pick([2, 3, 4, 5]);
        for (let s = 0; s < STEPS; s++) {
          if (chance(s % 2 === 0 ? 0.55 : 0.2)) { r = Math.max(0, Math.min(7, r + pick([-2, -1, -1, 0, 1, 1, 2]))); g[r][s] = true; }
        }
      }
    } else {
      if (chance(0.4)) {
        [2, 6, 10, 14].forEach((s) => {
          const r0 = pick([0, 1, 2, 3]);
          [0, 2, 4].forEach((o) => { if (r0 + o < MEL_ROWS) g[r0 + o][s] = true; });
        });
      } else {
        const shape = pick([[0, 2, 4, 7, 4, 2], [0, 4, 2, 5, 3, 6], [7, 5, 4, 2, 4, 5], [0, 2, 4, 6]]);
        for (let s = 0, k = 0; s < STEPS; s += 2, k++) if (chance(0.85)) g[shape[k % shape.length]][s] = true;
      }
    }
    S.inst[id].grid = g;
  }

  /* ── Save / share ──────────────────────────── */
  const STORE = "taekido-beatlab-v1";
  const num = (x, lo, hi, d) => { x = +x; return isFinite(x) ? Math.min(hi, Math.max(lo, x)) : d; };
  const gridToHex = (g) => g.map((row) => row.reduce((n, on, i) => n | (on ? 1 << i : 0), 0).toString(16).padStart(4, "0")).join("");
  const hexToGrid = (h, rows) => Array.from({ length: rows }, (_, r) => {
    const n = parseInt(h.substr(r * 4, 4), 16) || 0;
    return Array.from({ length: STEPS }, (_, i) => !!(n & (1 << i)));
  });
  function serialize() {
    return {
      v: 1, b: S.bpm, w: Math.round(S.swing * 100), s: Math.round(S.space * 100), k: S.key, m: S.scale,
      i: Object.fromEntries(INSTS.map((i) => {
        const st = S.inst[i.id];
        return [i.id, { t: st.tone, v: Math.round(st.vol * 100), u: st.mute ? 1 : 0, g: gridToHex(st.grid) }];
      })),
    };
  }
  function deserialize(o) {
    if (!o || o.v !== 1) throw new Error("bad beat");
    const n = blank();
    n.bpm = Math.round(num(o.b, 70, 170, 112));
    n.swing = num(o.w, 0, 60, 0) / 100;
    n.space = num(o.s, 0, 100, 25) / 100;
    n.key = Math.round(num(o.k, 0, 11, 0));
    n.scale = SCALES[o.m] ? o.m : "happy";
    INSTS.forEach((i) => {
      const src = o.i && o.i[i.id], st = n.inst[i.id];
      if (!src) return;
      if (i.tones.some(([id]) => id === src.t)) st.tone = src.t;
      st.vol = num(src.v, 0, 100, 80) / 100;
      st.mute = !!src.u;
      if (typeof src.g === "string" && /^[0-9a-f]*$/i.test(src.g)) st.grid = hexToGrid(src.g, rowsOf(i));
    });
    return n;
  }
  let saveTimer = 0;
  function save() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => { try { localStorage.setItem(STORE, JSON.stringify(serialize())); } catch (e) {} }, 300);
  }
  const toB64 = (s) => btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  const fromB64 = (s) => atob(s.replace(/-/g, "+").replace(/_/g, "/"));
  function share() {
    const url = `${location.origin}${location.pathname}#beat=${toB64(JSON.stringify(serialize()))}`;
    const touch = matchMedia("(pointer: coarse)").matches;
    if (touch && navigator.share) {
      navigator.share({ title: "My beat on DJ Taekido's Beat Lab", url }).catch(() => {});
    } else if (navigator.clipboard && window.isSecureContext) {
      navigator.clipboard.writeText(url).then(() => msg("Link copied! Send it to a friend."), () => window.prompt("Copy this link:", url));
    } else {
      window.prompt("Copy this link:", url);
    }
  }

  /* ── Record to a file ──────────────────────── */
  let recorder = null;
  function toggleRecord() {
    if (recorder) { recorder.stop(); return; }
    initAudio();
    if (!recDest) { recDest = ctx.createMediaStreamDestination(); master.connect(recDest); }
    const type = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg"].find((t) => MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(t)) || "";
    try { recorder = new MediaRecorder(recDest.stream, type ? { mimeType: type } : undefined); }
    catch (e) { recorder = null; msg("Recording doesn't work in this browser, sorry!"); return; }
    const chunks = [];
    recorder.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
    recorder.onstop = () => {
      const blob = new Blob(chunks, { type: (recorder && recorder.mimeType) || type || "audio/webm" });
      const ext = /mp4/.test(blob.type) ? "m4a" : /ogg/.test(blob.type) ? "ogg" : "webm";
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `my-beat-${S.bpm}bpm.${ext}`;
      document.body.appendChild(a); a.click();
      setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 4000);
      recorder = null;
      updateRecBtn();
      msg("Saved! Check your downloads.");
    };
    recorder.start();
    if (!playing) start();
    updateRecBtn();
    msg("Recording… press Stop recording when you're done.", 0);
  }
  function updateRecBtn() {
    const b = $('[data-act="record"]');
    if (!b) return;
    b.classList.toggle("is-rec", !!recorder);
    b.textContent = recorder ? "Stop recording" : "Record";
  }

  /* ── Events ────────────────────────────────── */
  root.addEventListener("click", (e) => {
    const t = e.target.closest("button");
    if (!t || !root.contains(t)) return;

    if (t.classList.contains("pad")) {
      const r = +t.dataset.row, s = +t.dataset.s, st = S.inst[tab];
      st.grid[r][s] = !st.grid[r][s];
      t.classList.toggle("on", st.grid[r][s]);
      t.setAttribute("aria-pressed", String(st.grid[r][s]));
      if (st.grid[r][s] && !playing) preview(tab, r);
      renderTabs(); save();
      return;
    }
    if (t.classList.contains("lab__name")) { preview(tab, +t.dataset.row); return; }
    if (t.dataset.tab) { tab = t.dataset.tab; renderTabs(); renderInst(); return; }
    if (t.dataset.tone) {
      S.inst[tab].tone = t.dataset.tone;
      $$(".chip").forEach((c) => c.setAttribute("aria-checked", String(c === t)));
      applyMix(); save();
      // let them hear the new sound: a kick, or a little two-note lick
      preview(tab, 0);
      if (tab !== "drums") setTimeout(() => preview(tab, 2), 160);
      return;
    }
    switch (t.dataset.act) {
      case "play": playing ? stop() : start(); break;
      case "surprise": INSTS.forEach((i) => randomize(i.id)); refreshAll(); save(); msg("Fresh beat! Press play."); if (!playing) start(); break;
      case "clear": INSTS.forEach((i) => (S.inst[i.id].grid = emptyGrid(rowsOf(i)))); renderTabs(); renderGrid(); save(); break;
      case "share": share(); break;
      case "record": toggleRecord(); break;
      case "mute": S.inst[tab].mute = !S.inst[tab].mute; t.setAttribute("aria-pressed", String(S.inst[tab].mute)); applyMix(); renderTabs(); save(); break;
      case "rand-inst": randomize(tab); renderTabs(); renderGrid(); save(); break;
      case "clear-inst": S.inst[tab].grid = emptyGrid(rowsOf(BY_ID[tab])); renderTabs(); renderGrid(); save(); break;
    }
  });
  root.addEventListener("input", (e) => {
    const k = e.target.dataset.k, v = +e.target.value;
    if (k === "bpm") { S.bpm = v; $('[data-o="bpm"]').textContent = v; }
    else if (k === "swing") { S.swing = v / 100; $('[data-o="swing"]').textContent = v + "%"; }
    else if (k === "space") { S.space = v / 100; $('[data-o="space"]').textContent = v + "%"; applyMix(); }
    else if (k === "vol") { S.inst[tab].vol = v / 100; applyMix(); }
    else return;
    save();
  });
  root.addEventListener("change", (e) => {
    const k = e.target.dataset.k;
    if (k === "key") { S.key = +e.target.value; renderGrid(); save(); }
    else if (k === "scale") { S.scale = e.target.value; renderGrid(); save(); }
    else if (k === "preset" && e.target.value) { applyPreset(e.target.value); msg(`${PRESETS[e.target.value].name} loaded. Press play!`); }
  });

  /* ── Start-up: shared link → saved beat → Tropical preset ── */
  let hasShared = false;
  const m = location.hash.match(/^#beat=([A-Za-z0-9_-]+)$/);
  let loaded = false;
  if (m) {
    try {
      S = deserialize(JSON.parse(fromB64(m[1])));
      hasShared = loaded = true;
      history.replaceState(null, "", location.pathname + location.search);
      save();
    } catch (e) { /* ignore broken links */ }
  }
  if (!loaded) {
    try {
      const saved = localStorage.getItem(STORE);
      if (saved) { S = deserialize(JSON.parse(saved)); loaded = true; }
    } catch (e) {}
  }
  if (!loaded) applyPreset("tropical");
  refreshAll();
  if (hasShared) setTimeout(() => msg("Someone shared a beat with you. Press play!", 8000), 50);

  window.BeatLab = {
    isOn: () => playing,
    bpm: () => S.bpm,
    start, stop,
    get hasShared() { return hasShared; },
  };
})();
