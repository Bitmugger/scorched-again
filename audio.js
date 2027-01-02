// Scorched Again — Web Audio API sound system
// Extracted from game.js as part of #840 modularisation.
//
// All procedural sound generation lives here.
// ensureAudio, playSound, SFX_CATALOGUE, planeMotorStart, planeMotorStop.

import { G } from './state.js';

// ── Audio context ─────────────────────────────────────────────────────────────

function ensureAudio() {
  if (!G.audioCtx) G.audioCtx = new (window.AudioContext || window.webkitAudioContext)();
  if (G.audioCtx.state === 'suspended') G.audioCtx.resume(); // browsers auto-suspend idle contexts
  return G.audioCtx;
}

// ── Sound Lab helpers (also used by playSound) ───────────────────────────────
// One cached white-noise buffer per AudioContext instance.
const _noiseCache = new WeakMap();
function _getNoise(ctx) {
  if (!_noiseCache.has(ctx)) {
    const buf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    _noiseCache.set(ctx, buf);
  }
  return _noiseCache.get(ctx);
}

// Returns all ten audio helpers bound to ctx and vol.
// vol rules: noiseLayer, toneLayer, sustainLayer, ringLayer, wobbleLayer, boom apply vol.
//            mixBus, crackleBuffer, flutterBuffer, scatter do not.
function makeSoundTools(ctx, vol) {
  function envelope(s, peak, attack, duration, out) {
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, s);
    g.gain.exponentialRampToValueAtTime(Math.max(peak * vol, 0.0001), s + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, s + duration);
    g.connect(out);
    return g;
  }

  function noiseLayer({ buf = null, type = 'lowpass', from = 1000, to = from,
                        q = 0.7, peak = 0.5, attack = 0.005, duration = 0.5,
                        sweep = duration, delay = 0, out = ctx.destination } = {}) {
    const s = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    const filt = ctx.createBiquadFilter();
    src.buffer = buf ?? _getNoise(ctx);
    src.loop = true;
    filt.type = type;
    filt.Q.setValueAtTime(q, s);
    filt.frequency.setValueAtTime(from, s);
    filt.frequency.exponentialRampToValueAtTime(to, s + sweep);
    src.connect(filt);
    filt.connect(envelope(s, peak, attack, duration, out));
    src.start(s, Math.random() * 2);
    src.stop(s + duration);
  }

  function toneLayer({ type = 'sine', from = 440, to = from, peak = 0.5,
                       attack = 0.005, duration = 0.5, sweep = duration,
                       delay = 0, out = ctx.destination } = {}) {
    const s = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(from, s);
    osc.frequency.exponentialRampToValueAtTime(to, s + sweep);
    osc.connect(envelope(s, peak, attack, duration, out));
    osc.start(s);
    osc.stop(s + duration);
  }

  // sustainLayer — sustained noise or buffer: swell in, hold, fade out.
  // buf optional: when omitted, loops cached white noise with a random start offset.
  // A supplied buf plays once (no loop) — must be at least as long as duration.
  // hold is a time offset from start (not a length): rise < hold < duration.
  function sustainLayer({ buf, type = 'lowpass', freq = 1000, q = 0.7,
                          peak = 0.5, rise = 0.2, hold = 2, duration = 3,
                          delay = 0, out = ctx.destination } = {}) {
    const s = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    const filt = ctx.createBiquadFilter();
    const g = ctx.createGain();
    src.buffer = buf ?? _getNoise(ctx);
    src.loop = !buf;
    filt.type = type;
    filt.Q.setValueAtTime(q, s);
    filt.frequency.setValueAtTime(freq, s);
    filt.frequency.setValueAtTime(freq, s + hold);
    filt.frequency.exponentialRampToValueAtTime(freq * 0.5, s + duration);
    g.gain.setValueAtTime(0, s);
    g.gain.linearRampToValueAtTime(peak * vol, s + rise);
    g.gain.setValueAtTime(peak * vol, s + hold);
    g.gain.linearRampToValueAtTime(0, s + duration);
    src.connect(filt); filt.connect(g); g.connect(out);
    src.start(s, buf ? 0 : Math.random() * src.buffer.duration);
    src.stop(s + duration);
  }

  // mixBus — compressor + output gain node; returns the node to pass as out.
  // Does not apply vol — layer helpers do that.
  function mixBus({ gain = 0.7, threshold = -14, ratio = 5,
                    attack = 0.004, release = 0.2, out = ctx.destination } = {}) {
    const comp = ctx.createDynamicsCompressor();
    const g = ctx.createGain();
    comp.threshold.value = threshold;
    comp.ratio.value = ratio;
    comp.attack.value = attack;
    comp.release.value = release;
    g.gain.value = gain;
    comp.connect(g); g.connect(out);
    return comp;
  }

  // crackleBuffer — stereo AudioBuffer of random snaps.
  // rate = average snaps/sec; size 0 = fine ticks, 1 = heavy pops; spread = stereo width.
  function crackleBuffer({ duration = 2, rate = 30, size = 0.5,
                           freq = 3000, spread = 1 } = {}) {
    const sr = ctx.sampleRate;
    const len = Math.floor(sr * duration);
    const cbuf = ctx.createBuffer(2, len, sr);
    const left = cbuf.getChannelData(0);
    const right = cbuf.getChannelData(1);
    const gap = () => -Math.log(1 - Math.random()) / rate;
    for (let at = gap(); at < duration; at += gap()) {
      const sn = Math.pow(Math.random(), 4 - size * 3);
      const hz = freq * (0.5 + Math.random()) * (1 - sn * 0.5);
      const decay = 0.0008 + sn * size * 0.012;
      const amp = 0.15 + sn * 0.85;
      const pan = 0.5 + (Math.random() - 0.5) * spread;
      const start = Math.floor(at * sr);
      const n = Math.min(Math.floor(decay * 7 * sr), len - start);
      for (let i = 0; i < n; i++) {
        const x = i / sr;
        const ring = Math.sin(2 * Math.PI * hz * x) * 0.5 + (Math.random() * 2 - 1) * 0.5;
        const v = ring * Math.exp(-x / decay) * amp;
        left[start + i]  += v * Math.sqrt(1 - pan);
        right[start + i] += v * Math.sqrt(pan);
      }
    }
    return cbuf;
  }

  // flutterBuffer — stereo AudioBuffer of noise with unevenly flapping loudness.
  // depth 0 = steady, 1 = flaps to silence; tone 0 = bright hiss, 1 = deep rumble.
  function flutterBuffer({ duration = 3, speed = 13, depth = 0.75, tone = 0.8 } = {}) {
    const sr = ctx.sampleRate;
    const len = Math.floor(sr * duration);
    const fbuf = ctx.createBuffer(2, len, sr);
    const glide = Math.min(1, (speed * 7) / sr);
    for (let c = 0; c < 2; c++) {
      const d = fbuf.getChannelData(c);
      let brown = 0, flap = 1 - depth / 2, target = flap, next = 0;
      for (let i = 0; i < len; i++) {
        if (i >= next) {
          target = 1 - Math.random() * depth;
          next = i + (sr * (0.5 + Math.random())) / speed;
        }
        flap += (target - flap) * glide;
        const w = Math.random() * 2 - 1;
        brown = brown * 0.985 + w * 0.12;
        d[i] = (brown * tone + w * (1 - tone)) * flap;
      }
    }
    return fbuf;
  }

  // scatter — calls fn(delay, i) count times with uneven timing.
  function scatter({ count = 5, every = 0.1, jitter = 0.5, delay = 0 }, fn) {
    for (let i = 0; i < count; i++) {
      fn(delay + (i + Math.random() * jitter) * every, i);
    }
  }

  // ringLayer — struck metal or glass: clashing partials that ring out.
  // High partials die faster. bend < 1 falls (bell), > 1 rises (ricochet).
  function ringLayer({ freq = 800, partials = [1, 2.76, 5.4, 8.93], bend = 1,
                       peak = 0.4, attack = 0.002, duration = 0.8,
                       delay = 0, out = ctx.destination }) {
    const t = ctx.currentTime + delay;
    const total = partials.reduce((sum, _, i) => sum + 1 / (i + 1), 0);
    partials.forEach((p, i) => {
      const hz = freq * p;
      if (Math.max(hz, hz * bend) >= ctx.sampleRate / 2) return;
      const end = t + Math.max(attack * 2, duration / (1 + i * 0.6));
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.frequency.setValueAtTime(hz, t);
      osc.frequency.exponentialRampToValueAtTime(hz * bend, end);
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime((vol * peak) / ((i + 1) * total), t + attack);
      g.gain.setTargetAtTime(0, t + attack, (end - t - attack) / 6);
      osc.connect(g); g.connect(out);
      osc.start(t); osc.stop(end);
    });
  }

  // wobbleLayer — held tone with vibrato (pitch) or tremolo (volume).
  function wobbleLayer({ type = 'sine', from = 440, to = from, rate = 6,
                         depth = 0.05, mode = 'pitch', peak = 0.4, duration = 1,
                         sweep = duration, rise = 0.05, hold = duration * 0.6,
                         delay = 0, out = ctx.destination }) {
    const t = ctx.currentTime + delay;
    const end = t + duration;
    const osc = ctx.createOscillator();
    const lfo = ctx.createOscillator();
    const amount = ctx.createGain();
    const trem = ctx.createGain();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(from, t);
    osc.frequency.exponentialRampToValueAtTime(to, t + sweep);
    lfo.frequency.setValueAtTime(rate, t);
    lfo.connect(amount);
    if (mode === 'volume') {
      trem.gain.setValueAtTime(1 - depth / 2, t);
      amount.gain.setValueAtTime(depth / 2, t);
      amount.connect(trem.gain);
    } else {
      amount.gain.setValueAtTime(depth * 1200, t);
      amount.connect(osc.detune);
    }
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vol * peak, t + rise);
    g.gain.setValueAtTime(vol * peak, t + hold);
    g.gain.linearRampToValueAtTime(0, end);
    osc.connect(trem); trem.connect(g); g.connect(out);
    osc.start(t); lfo.start(t);
    osc.stop(end); lfo.stop(end);
  }

  // boom — complete explosion built from the other helpers.
  // size 0.3–4 (small → nuclear); depth 0 open air → 1 underground; debris crackle 0–1.
  function boom({ size = 1, depth = 0, debris = 0.5,
                  delay = 0, out = ctx.destination } = {}) {
    const sz = Math.min(4, Math.max(0.3, size));
    const open = 1 - Math.min(1, Math.max(0, depth)) * 0.85;
    const len = 0.7 + sz * 0.9;
    const low = 140 / Math.sqrt(sz);
    const bus = mixBus({ gain: 0.78, ratio: 6, out });
    if (open > 0.3) noiseLayer({ type: 'highpass', from: 2500, to: 1200, sweep: 0.08, peak: open, attack: 0.001, duration: 0.09, delay, out: bus });
    noiseLayer({ type: 'bandpass', from: 1800 * open, to: 500 * open, sweep: 0.15, q: 0.8, peak: 0.9, attack: 0.001, duration: 0.22, delay: delay + 0.012, out: bus });
    toneLayer({ type: 'sine', from: low, to: 30, sweep: 0.3 + sz * 0.15, peak: 1.0, attack: 0.005, duration: len * 0.8, delay, out: bus });
    toneLayer({ type: 'triangle', from: low * 1.6, to: 50, sweep: 0.2, peak: 0.6, attack: 0.005, duration: 0.4, delay, out: bus });
    noiseLayer({ type: 'lowpass', from: 3000 * open, to: 120, sweep: len * 0.6, peak: 0.9, attack: 0.008, duration: len, delay, out: bus });
    sustainLayer({ type: 'lowpass', freq: 200 / Math.sqrt(sz), peak: 0.5, rise: 0.05 + sz * 0.06, hold: len * 0.5, duration: len * 1.2, delay, out: bus });
    if (debris > 0) {
      const crackBuf = crackleBuffer({ duration: len, rate: 30, size: 0.5, freq: 2200 * open });
      noiseLayer({ buf: crackBuf, type: 'lowpass', from: 5000 * open, to: 1200 * open, peak: debris, attack: 0.1, duration: len, delay: delay + 0.15, out: bus });
    }
    if (sz >= 2) {
      const wave = delay + 0.3 + sz * 0.15;
      toneLayer({ type: 'sine', from: low * 0.8, to: 26, sweep: 0.8, peak: 0.9, attack: 0.08, duration: len * 0.8, delay: wave, out: bus });
      noiseLayer({ type: 'lowpass', from: 900, to: 90, sweep: len * 0.6, peak: 0.9, attack: 0.25, duration: len, delay: wave, out: bus });
      sustainLayer({ type: 'lowpass', freq: 110, peak: 0.8, rise: 0.5, hold: len * 0.5, duration: len, delay: wave, out: bus });
    }
  }

  return { noiseLayer, toneLayer, sustainLayer, mixBus, crackleBuffer, flutterBuffer, scatter, ringLayer, wobbleLayer, boom };
}

// ── Procedural sound effects ──────────────────────────────────────────────────

function playSound(type, scale) {
  if (G.masterVolume === 0) return;
  try {
    const ctx2 = ensureAudio();
    const gain = ctx2.createGain();
    gain.gain.setValueAtTime(G.masterVolume * 0.5, ctx2.currentTime);
    gain.connect(ctx2.destination);

    switch (type) {
      case 'fire': {
        // Cannon crack: bandpass noise burst + low sub-thump
        const dur = 0.22;
        const bufSize = Math.floor(ctx2.sampleRate * dur);
        const buf = ctx2.createBuffer(1, bufSize, ctx2.sampleRate);
        const data = buf.getChannelData(0);
        for (let i = 0; i < bufSize; i++)
          data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / bufSize, 2.5);
        const src = ctx2.createBufferSource();
        src.buffer = buf;
        const bp = ctx2.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.setValueAtTime(1800, ctx2.currentTime);
        bp.frequency.exponentialRampToValueAtTime(300, ctx2.currentTime + dur);
        bp.Q.value = 0.8;
        src.connect(bp);
        bp.connect(gain);
        gain.gain.setValueAtTime(G.masterVolume, ctx2.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx2.currentTime + dur);
        src.start();
        // Low thump underneath
        const thump = ctx2.createOscillator();
        const thumpG = ctx2.createGain();
        thump.type = 'sine';
        thump.frequency.setValueAtTime(90, ctx2.currentTime);
        thump.frequency.exponentialRampToValueAtTime(28, ctx2.currentTime + 0.14);
        thumpG.gain.setValueAtTime(G.masterVolume * 0.65, ctx2.currentTime);
        thumpG.gain.exponentialRampToValueAtTime(0.001, ctx2.currentTime + 0.14);
        thump.connect(thumpG);
        thumpG.connect(ctx2.destination);
        thump.start();
        thump.stop(ctx2.currentTime + 0.14);
        break;
      }
      case 'explosion': {
        // Filtered noise burst + sub-bass thump — scales with explosion radius (px)
        const radiusPx = scale || 50;
        const scaleFactor = Math.max(0.5, Math.min(2.5, radiusPx / 60));
        const dur = Math.min(1.6, 0.5 + scaleFactor * 0.3);
        const startHz = Math.max(300, 900 - scaleFactor * 100);
        const endHz   = Math.max(80,  200 - scaleFactor * 30);
        const subStartHz = Math.max(28, 65 - scaleFactor * 10);
        const bufSize = Math.floor(ctx2.sampleRate * dur);
        const buf = ctx2.createBuffer(1, bufSize, ctx2.sampleRate);
        const data = buf.getChannelData(0);
        for (let i = 0; i < bufSize; i++)
          data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / bufSize, 1.4);
        const src = ctx2.createBufferSource();
        src.buffer = buf;
        const lp = ctx2.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.setValueAtTime(startHz, ctx2.currentTime);
        lp.frequency.exponentialRampToValueAtTime(endHz, ctx2.currentTime + dur);
        src.connect(lp);
        lp.connect(gain);
        gain.gain.setValueAtTime(G.masterVolume * 1.1, ctx2.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx2.currentTime + dur);
        src.start();
        const sub = ctx2.createOscillator();
        const subG = ctx2.createGain();
        sub.type = 'sine';
        sub.frequency.setValueAtTime(subStartHz, ctx2.currentTime);
        sub.frequency.exponentialRampToValueAtTime(14, ctx2.currentTime + dur * 0.5);
        subG.gain.setValueAtTime(G.masterVolume * 0.75, ctx2.currentTime);
        subG.gain.exponentialRampToValueAtTime(0.001, ctx2.currentTime + dur * 0.5);
        sub.connect(subG);
        subG.connect(ctx2.destination);
        sub.start();
        sub.stop(ctx2.currentTime + dur * 0.5);
        break;
      }
      case 'explosion-sm': {
        // Mine / small warhead pop — shorter and higher-pitched than 'explosion'
        const dur = 0.35;
        const bufSize = Math.floor(ctx2.sampleRate * dur);
        const buf = ctx2.createBuffer(1, bufSize, ctx2.sampleRate);
        const data = buf.getChannelData(0);
        for (let i = 0; i < bufSize; i++)
          data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / bufSize, 2.2);
        const src = ctx2.createBufferSource();
        src.buffer = buf;
        const lp = ctx2.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.setValueAtTime(1200, ctx2.currentTime);
        lp.frequency.exponentialRampToValueAtTime(350, ctx2.currentTime + dur);
        src.connect(lp);
        lp.connect(gain);
        gain.gain.setValueAtTime(G.masterVolume * 0.75, ctx2.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx2.currentTime + dur);
        src.start();
        break;
      }
      case 'ricochet': {
        // Metallic twang — two overlapping tones, rapid decay
        [640, 970].forEach(freq => {
          const osc = ctx2.createOscillator();
          const g2  = ctx2.createGain();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(freq, ctx2.currentTime);
          osc.frequency.exponentialRampToValueAtTime(freq * 0.45, ctx2.currentTime + 0.14);
          g2.gain.setValueAtTime(G.masterVolume * 0.38, ctx2.currentTime);
          g2.gain.exponentialRampToValueAtTime(0.001, ctx2.currentTime + 0.14);
          osc.connect(g2);
          g2.connect(ctx2.destination);
          osc.start();
          osc.stop(ctx2.currentTime + 0.14);
        });
        break;
      }
      case 'dirt': {
        // Muffled earth thud — heavy low-pass, quick decay
        const dur = 0.3;
        const bufSize = Math.floor(ctx2.sampleRate * dur);
        const buf = ctx2.createBuffer(1, bufSize, ctx2.sampleRate);
        const data = buf.getChannelData(0);
        for (let i = 0; i < bufSize; i++)
          data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / bufSize, 3);
        const src = ctx2.createBufferSource();
        src.buffer = buf;
        const lp = ctx2.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.value = 220;
        src.connect(lp);
        lp.connect(gain);
        gain.gain.setValueAtTime(G.masterVolume * 0.65, ctx2.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx2.currentTime + dur);
        src.start();
        break;
      }
      case 'dig-pad': {
        // Gritty scraping + low thuds — tank carving a flat pad into the ground (#549).
        // Three overlapping noise bursts with decreasing pitch, like a shovel scraping dirt.
        [0, 0.09, 0.19].forEach((offset, i) => {
          const dur = 0.28 - i * 0.04;
          const bufSize = Math.floor(ctx2.sampleRate * dur);
          const buf2 = ctx2.createBuffer(1, bufSize, ctx2.sampleRate);
          const data2 = buf2.getChannelData(0);
          for (let s = 0; s < bufSize; s++)
            data2[s] = (Math.random() * 2 - 1) * Math.pow(1 - s / bufSize, 1.8);
          const src2 = ctx2.createBufferSource();
          src2.buffer = buf2;
          const bp = ctx2.createBiquadFilter();
          bp.type = 'bandpass';
          bp.frequency.setValueAtTime(320 - i * 60, ctx2.currentTime + offset);
          bp.frequency.exponentialRampToValueAtTime(80 - i * 10, ctx2.currentTime + offset + dur);
          bp.Q.value = 1.4;
          src2.connect(bp);
          const g2 = ctx2.createGain();
          g2.gain.setValueAtTime(G.masterVolume * (0.55 - i * 0.1), ctx2.currentTime + offset);
          g2.gain.exponentialRampToValueAtTime(0.001, ctx2.currentTime + offset + dur);
          bp.connect(g2);
          g2.connect(ctx2.destination);
          src2.start(ctx2.currentTime + offset);
        });
        // Low sub-thump on the initial impact
        const thump = ctx2.createOscillator();
        const thumpG = ctx2.createGain();
        thump.type = 'sine';
        thump.frequency.setValueAtTime(55, ctx2.currentTime);
        thump.frequency.exponentialRampToValueAtTime(22, ctx2.currentTime + 0.18);
        thumpG.gain.setValueAtTime(G.masterVolume * 0.5, ctx2.currentTime);
        thumpG.gain.exponentialRampToValueAtTime(0.001, ctx2.currentTime + 0.18);
        thump.connect(thumpG);
        thumpG.connect(ctx2.destination);
        thump.start();
        thump.stop(ctx2.currentTime + 0.18);
        break;
      }
      case 'sweep': {
        // Rising whoosh: bandpass noise sweeping up then fading
        const dur = 0.9;
        const bufSize = Math.floor(ctx2.sampleRate * dur);
        const buf = ctx2.createBuffer(1, bufSize, ctx2.sampleRate);
        const data = buf.getChannelData(0);
        for (let i = 0; i < bufSize; i++)
          data[i] = (Math.random() * 2 - 1) * Math.sin((i / bufSize) * Math.PI);
        const src = ctx2.createBufferSource();
        src.buffer = buf;
        const bp = ctx2.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.setValueAtTime(300, ctx2.currentTime);
        bp.frequency.exponentialRampToValueAtTime(2800, ctx2.currentTime + dur * 0.55);
        bp.frequency.exponentialRampToValueAtTime(900, ctx2.currentTime + dur);
        bp.Q.value = 1.2;
        src.connect(bp);
        bp.connect(gain);
        gain.gain.setValueAtTime(G.masterVolume * 0.7, ctx2.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx2.currentTime + dur);
        src.start();
        break;
      }
      case 'tank-toss': {
        // Rising launch whoosh — heavier than sweep; tank tossed upward
        // Noise burst through rising bandpass (120 Hz → 900 Hz over 0.3 s)
        // plus a short sub-bass thump at onset for physical impact
        const dur = 0.4;
        const bufSize = Math.floor(ctx2.sampleRate * dur);
        const buf = ctx2.createBuffer(1, bufSize, ctx2.sampleRate);
        const data = buf.getChannelData(0);
        // Fast-attack, medium-decay amplitude shape baked into the buffer
        for (let i = 0; i < bufSize; i++) {
          const t = i / ctx2.sampleRate;
          const env = t < 0.08
            ? t / 0.08                                    // fast attack to peak
            : Math.pow(1 - (t - 0.08) / (dur - 0.08), 1.8); // medium decay
          data[i] = (Math.random() * 2 - 1) * env;
        }
        const src = ctx2.createBufferSource();
        src.buffer = buf;
        const bp = ctx2.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.setValueAtTime(120, ctx2.currentTime);
        bp.frequency.exponentialRampToValueAtTime(900, ctx2.currentTime + 0.3);
        bp.Q.value = 1.4;
        src.connect(bp);
        bp.connect(gain);
        gain.gain.setValueAtTime(G.masterVolume * 0.85, ctx2.currentTime);
        src.start();
        // Sub-bass thump at onset — physical impact of launch
        const thump = ctx2.createOscillator();
        const thumpG = ctx2.createGain();
        thump.type = 'sine';
        thump.frequency.setValueAtTime(55, ctx2.currentTime);
        thump.frequency.exponentialRampToValueAtTime(28, ctx2.currentTime + 0.08);
        thumpG.gain.setValueAtTime(G.masterVolume * 0.7, ctx2.currentTime);
        thumpG.gain.exponentialRampToValueAtTime(0.001, ctx2.currentTime + 0.08);
        thump.connect(thumpG);
        thumpG.connect(ctx2.destination);
        thump.start();
        thump.stop(ctx2.currentTime + 0.08);
        break;
      }
      case 'ui-click': {
        // Soft sine tick
        const osc = ctx2.createOscillator();
        osc.type = 'sine';
        osc.frequency.value = 680;
        gain.gain.setValueAtTime(G.masterVolume * 0.12, ctx2.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx2.currentTime + 0.055);
        osc.connect(gain);
        osc.start();
        osc.stop(ctx2.currentTime + 0.055);
        break;
      }
      case 'balloon': {
        // Pop + air hiss
        const osc = ctx2.createOscillator();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(900, ctx2.currentTime);
        osc.frequency.exponentialRampToValueAtTime(180, ctx2.currentTime + 0.09);
        gain.gain.setValueAtTime(G.masterVolume * 0.55, ctx2.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx2.currentTime + 0.09);
        osc.connect(gain);
        osc.start();
        osc.stop(ctx2.currentTime + 0.09);
        // Hiss tail
        const hDur = 0.38;
        const hBuf = ctx2.createBuffer(1, Math.floor(ctx2.sampleRate * hDur), ctx2.sampleRate);
        const hData = hBuf.getChannelData(0);
        for (let i = 0; i < hData.length; i++) hData[i] = (Math.random() * 2 - 1) * (1 - i / hData.length);
        const hSrc = ctx2.createBufferSource();
        hSrc.buffer = hBuf;
        const hHp = ctx2.createBiquadFilter();
        hHp.type = 'highpass';
        hHp.frequency.value = 2200;
        const hGain = ctx2.createGain();
        hGain.gain.setValueAtTime(G.masterVolume * 0.22, ctx2.currentTime + 0.03);
        hGain.gain.exponentialRampToValueAtTime(0.001, ctx2.currentTime + hDur);
        hSrc.connect(hHp);
        hHp.connect(hGain);
        hGain.connect(ctx2.destination);
        hSrc.start(ctx2.currentTime + 0.03);
        break;
      }
      case 'buy': {
        const osc = ctx2.createOscillator();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(1200, ctx2.currentTime);
        osc.frequency.setValueAtTime(1600, ctx2.currentTime + 0.05);
        gain.gain.setValueAtTime(G.masterVolume * 0.3, ctx2.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx2.currentTime + 0.15);
        osc.connect(gain);
        osc.start();
        osc.stop(ctx2.currentTime + 0.15);
        break;
      }
      case 'tick': {
        // Minimal click for angle/power slider movement
        const osc = ctx2.createOscillator();
        osc.type = 'sine';
        osc.frequency.value = 520;
        gain.gain.setValueAtTime(G.masterVolume * 0.07, ctx2.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx2.currentTime + 0.030);
        osc.connect(gain);
        osc.start();
        osc.stop(ctx2.currentTime + 0.030);
        break;
      }
      case 'boing': {
        // Springy wall bounce — fast sine with pitch sweep up then down
        [340, 510].forEach((freq, i) => {
          const osc = ctx2.createOscillator();
          const g2  = ctx2.createGain();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(freq, ctx2.currentTime + i * 0.012);
          osc.frequency.linearRampToValueAtTime(freq * 1.6, ctx2.currentTime + i * 0.012 + 0.07);
          osc.frequency.exponentialRampToValueAtTime(freq * 0.6, ctx2.currentTime + i * 0.012 + 0.22);
          g2.gain.setValueAtTime(G.masterVolume * 0.45, ctx2.currentTime + i * 0.012);
          g2.gain.exponentialRampToValueAtTime(0.001, ctx2.currentTime + i * 0.012 + 0.22);
          osc.connect(g2);
          g2.connect(ctx2.destination);
          osc.start(ctx2.currentTime + i * 0.012);
          osc.stop(ctx2.currentTime + i * 0.012 + 0.22);
        });
        break;
      }
      case 'dud': {
        // Soft metallic thunk — dud round that didn't explode
        const dur = 0.18;
        const bufSize = Math.floor(ctx2.sampleRate * dur);
        const buf = ctx2.createBuffer(1, bufSize, ctx2.sampleRate);
        const data = buf.getChannelData(0);
        for (let i = 0; i < bufSize; i++)
          data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / bufSize, 3.5);
        const src = ctx2.createBufferSource();
        src.buffer = buf;
        const bp = ctx2.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.value = 420;
        bp.Q.value = 1.5;
        src.connect(bp);
        bp.connect(gain);
        gain.gain.setValueAtTime(G.masterVolume * 0.5, ctx2.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx2.currentTime + dur);
        src.start();
        // Soft thud sub
        const th = ctx2.createOscillator();
        const thG = ctx2.createGain();
        th.type = 'sine';
        th.frequency.setValueAtTime(130, ctx2.currentTime);
        th.frequency.exponentialRampToValueAtTime(60, ctx2.currentTime + 0.12);
        thG.gain.setValueAtTime(G.masterVolume * 0.3, ctx2.currentTime);
        thG.gain.exponentialRampToValueAtTime(0.001, ctx2.currentTime + 0.12);
        th.connect(thG);
        thG.connect(ctx2.destination);
        th.start();
        th.stop(ctx2.currentTime + 0.12);
        break;
      }
      case 'mirv-split': {
        // Sharp pop when MIRV breaks into sub-warheads
        const osc = ctx2.createOscillator();
        const g2  = ctx2.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(1800, ctx2.currentTime);
        osc.frequency.exponentialRampToValueAtTime(400, ctx2.currentTime + 0.065);
        g2.gain.setValueAtTime(G.masterVolume * 0.55, ctx2.currentTime);
        g2.gain.exponentialRampToValueAtTime(0.001, ctx2.currentTime + 0.065);
        osc.connect(g2);
        g2.connect(ctx2.destination);
        osc.start();
        osc.stop(ctx2.currentTime + 0.065);
        // Little noise burst
        const nDur = 0.06;
        const nBuf = ctx2.createBuffer(1, Math.floor(ctx2.sampleRate * nDur), ctx2.sampleRate);
        const nData = nBuf.getChannelData(0);
        for (let i = 0; i < nData.length; i++) nData[i] = (Math.random() * 2 - 1) * (1 - i / nData.length);
        const nSrc = ctx2.createBufferSource();
        nSrc.buffer = nBuf;
        const nHp = ctx2.createBiquadFilter();
        nHp.type = 'highpass';
        nHp.frequency.value = 1800;
        const nG = ctx2.createGain();
        nG.gain.setValueAtTime(G.masterVolume * 0.3, ctx2.currentTime);
        nG.gain.exponentialRampToValueAtTime(0.001, ctx2.currentTime + nDur);
        nSrc.connect(nHp);
        nHp.connect(nG);
        nG.connect(ctx2.destination);
        nSrc.start();
        break;
      }
      case 'pour': {
        // Liquid pouring — bandpass noise with a slight gurgle
        const dur = 1.4;
        const bufSize = Math.floor(ctx2.sampleRate * dur);
        const buf = ctx2.createBuffer(1, bufSize, ctx2.sampleRate);
        const data = buf.getChannelData(0);
        for (let i = 0; i < bufSize; i++) {
          // Modulate amplitude slightly for a "glug" texture
          const glug = 0.75 + 0.25 * Math.sin(i / ctx2.sampleRate * Math.PI * 14);
          data[i] = (Math.random() * 2 - 1) * glug * Math.min(1, (1 - i / bufSize) * 4);
        }
        const src = ctx2.createBufferSource();
        src.buffer = buf;
        const bp = ctx2.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.setValueAtTime(600, ctx2.currentTime);
        bp.frequency.exponentialRampToValueAtTime(300, ctx2.currentTime + dur);
        bp.Q.value = 1.4;
        src.connect(bp);
        bp.connect(gain);
        gain.gain.setValueAtTime(G.masterVolume * 0.55, ctx2.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx2.currentTime + dur);
        src.start();
        break;
      }
      case 'crackle': {
        // Napalm crackling fire — sparse highpass noise pops over 1.8s
        const dur = 1.8;
        const bufSize = Math.floor(ctx2.sampleRate * dur);
        const buf = ctx2.createBuffer(1, bufSize, ctx2.sampleRate);
        const data = buf.getChannelData(0);
        for (let i = 0; i < bufSize; i++) {
          // Sparse crackle: random pops with exponential overall fade
          data[i] = (Math.random() < 0.04 ? (Math.random() * 2 - 1) * 2 : (Math.random() * 2 - 1) * 0.08)
                    * Math.pow(1 - i / bufSize, 0.8);
        }
        const src = ctx2.createBufferSource();
        src.buffer = buf;
        const hp = ctx2.createBiquadFilter();
        hp.type = 'highpass';
        hp.frequency.value = 1200;
        src.connect(hp);
        hp.connect(gain);
        gain.gain.setValueAtTime(G.masterVolume * 0.5, ctx2.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx2.currentTime + dur);
        src.start();
        break;
      }
      case 'digger': {
        // Muffled underground explosion — deeper and more thuddy than 'explosion'
        const dur = 0.9;
        const bufSize = Math.floor(ctx2.sampleRate * dur);
        const buf = ctx2.createBuffer(1, bufSize, ctx2.sampleRate);
        const data = buf.getChannelData(0);
        for (let i = 0; i < bufSize; i++)
          data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / bufSize, 1.2);
        const src = ctx2.createBufferSource();
        src.buffer = buf;
        const lp = ctx2.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.setValueAtTime(280, ctx2.currentTime);
        lp.frequency.exponentialRampToValueAtTime(80, ctx2.currentTime + dur);
        lp.Q.value = 2.5;
        src.connect(lp);
        lp.connect(gain);
        gain.gain.setValueAtTime(G.masterVolume * 1.2, ctx2.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx2.currentTime + dur);
        src.start();
        // Deep sub-thump with distortion-like second harmonic
        [32, 64].forEach((freq, i) => {
          const sub = ctx2.createOscillator();
          const subG2 = ctx2.createGain();
          sub.type = 'sine';
          sub.frequency.setValueAtTime(freq, ctx2.currentTime);
          sub.frequency.exponentialRampToValueAtTime(freq * 0.4, ctx2.currentTime + 0.4);
          subG2.gain.setValueAtTime(G.masterVolume * (i === 0 ? 0.9 : 0.4), ctx2.currentTime);
          subG2.gain.exponentialRampToValueAtTime(0.001, ctx2.currentTime + 0.4);
          sub.connect(subG2);
          subG2.connect(ctx2.destination);
          sub.start();
          sub.stop(ctx2.currentTime + 0.4);
        });
        break;
      }
      case 'plane-motor': {
        // Handled by continuous planeMotorStart/planeMotorStop — no-op here.
        break;
      }
      case 'shield-up': {
        // Powering-up hum — low sine rises in pitch over 0.6s, slight variation per shield id
        // scale is used as a seed for the pitch variation (hash the shield id string)
        let pitchMult = 1.0;
        if (typeof scale === 'string') {
          let h = 0;
          for (let i = 0; i < scale.length; i++) h = (h * 31 + scale.charCodeAt(i)) & 0xffff;
          pitchMult = 0.85 + (h % 100) / 330; // 0.85 – 1.15
        }
        const dur = 0.65;
        const baseFreq = 110 * pitchMult;
        const topFreq  = 480 * pitchMult;
        const osc = ctx2.createOscillator();
        const g2  = ctx2.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(baseFreq, ctx2.currentTime);
        osc.frequency.exponentialRampToValueAtTime(topFreq, ctx2.currentTime + dur);
        g2.gain.setValueAtTime(0.001, ctx2.currentTime);
        g2.gain.linearRampToValueAtTime(G.masterVolume * 0.55, ctx2.currentTime + dur * 0.3);
        g2.gain.exponentialRampToValueAtTime(0.001, ctx2.currentTime + dur);
        osc.connect(g2);
        g2.connect(ctx2.destination);
        osc.start();
        osc.stop(ctx2.currentTime + dur);
        // Shimmer layer
        const osc2 = ctx2.createOscillator();
        const g3   = ctx2.createGain();
        osc2.type = 'triangle';
        osc2.frequency.setValueAtTime(baseFreq * 2.01, ctx2.currentTime);
        osc2.frequency.exponentialRampToValueAtTime(topFreq * 2.01, ctx2.currentTime + dur);
        g3.gain.setValueAtTime(0.001, ctx2.currentTime);
        g3.gain.linearRampToValueAtTime(G.masterVolume * 0.2, ctx2.currentTime + dur * 0.3);
        g3.gain.exponentialRampToValueAtTime(0.001, ctx2.currentTime + dur);
        osc2.connect(g3);
        g3.connect(ctx2.destination);
        osc2.start();
        osc2.stop(ctx2.currentTime + dur);
        break;
      }
      case 'gopher': {
        // Rapid scratching/chewing — gopher burrowing through dirt (#363)
        // A series of short noise bursts with a mid-frequency scratch character
        const gopherDur = 0.9;
        const bufSize = Math.floor(ctx2.sampleRate * gopherDur);
        const buf = ctx2.createBuffer(1, bufSize, ctx2.sampleRate);
        const data = buf.getChannelData(0);
        const sr = ctx2.sampleRate;
        // Rapid scratching: amplitude modulated noise at ~8 Hz chew rate
        const chewRate = 8;
        for (let i = 0; i < bufSize; i++) {
          const env  = Math.pow(1 - i / bufSize, 0.6);
          const chew = 0.4 + 0.6 * Math.abs(Math.sin(Math.PI * chewRate * i / sr));
          data[i]    = (Math.random() * 2 - 1) * env * chew;
        }
        const src = ctx2.createBufferSource();
        src.buffer = buf;
        const bp = ctx2.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.setValueAtTime(1200, ctx2.currentTime);
        bp.frequency.exponentialRampToValueAtTime(600, ctx2.currentTime + gopherDur);
        bp.Q.value = 1.8;
        src.connect(bp);
        bp.connect(gain);
        gain.gain.setValueAtTime(G.masterVolume * 0.75, ctx2.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx2.currentTime + gopherDur);
        src.start();
        // Low earthy thud underneath
        const rumble = ctx2.createOscillator();
        const rumbleG = ctx2.createGain();
        rumble.type = 'sawtooth';
        rumble.frequency.setValueAtTime(80, ctx2.currentTime);
        rumble.frequency.exponentialRampToValueAtTime(40, ctx2.currentTime + gopherDur);
        rumbleG.gain.setValueAtTime(G.masterVolume * 0.2, ctx2.currentTime);
        rumbleG.gain.exponentialRampToValueAtTime(0.001, ctx2.currentTime + gopherDur * 0.7);
        rumble.connect(rumbleG);
        rumbleG.connect(ctx2.destination);
        rumble.start();
        rumble.stop(ctx2.currentTime + gopherDur);
        break;
      }
      case 'nuke-sm': {
        // Compact nuclear blast: flash crack, sub-bass shockwave, 5-second rumble, metallic tank resonance
        const { noiseLayer: nl, toneLayer: tl, sustainLayer: sl, mixBus: mb, crackleBuffer: cb, ringLayer: rl } = makeSoundTools(ctx2, G.masterVolume);
        const bus = mb({ gain: 0.82, threshold: -10, ratio: 8, attack: 0.002, release: 0.5 });
        nl({ type: 'highpass', from: 9000,  to: 2500, sweep: 0.04, q: 1.4, peak: 1.3, attack: 0.001, duration: 0.055, out: bus });
        tl({ type: 'sine',     from: 60,    to: 28,   sweep: 0.7,  peak: 1.5, attack: 0.004, duration: 1.4, out: bus });
        tl({ type: 'triangle', from: 90,    to: 38,   sweep: 0.4,  peak: 0.7, attack: 0.005, duration: 1.0, out: bus });
        nl({ type: 'bandpass', from: 2200,  to: 280,  sweep: 0.22, q: 0.9, peak: 1.1, attack: 0.002, duration: 0.45, out: bus });
        nl({ type: 'lowpass',  from: 3800,  to: 180,  sweep: 1.4,  q: 0.7, peak: 1.0, attack: 0.01,  duration: 2.8,  out: bus });
        sl({ type: 'lowpass', freq: 280, q: 0.8, peak: 0.85, rise: 0.3, hold: 1.0, duration: 5.0, delay: 0.12, out: bus });
        rl({ freq: 130, partials: [1, 2.41, 4.83, 8.12, 14.7], bend: 0.5, peak: 0.55, attack: 0.004, duration: 2.8, delay: 0.04, out: bus });
        const debris = cb({ duration: 5.8, rate: 45, size: 0.7, freq: 1600, spread: 0.95 });
        nl({ buf: debris, type: 'bandpass', from: 2400, to: 550, sweep: 4.5, q: 0.9, peak: 0.6, attack: 0.09, duration: 5.5, delay: 0.22, out: bus });
        break;
      }
      case 'nuke': {
        // Nuclear blast: blinding flash crack, heavy sub-bass shockwave, 7-second rumble, metallic tank resonance
        const { noiseLayer: nl, toneLayer: tl, sustainLayer: sl, mixBus: mb, crackleBuffer: cb, ringLayer: rl } = makeSoundTools(ctx2, G.masterVolume);
        const bus = mb({ gain: 0.85, threshold: -9, ratio: 9, attack: 0.002, release: 0.6 });
        nl({ type: 'highpass', from: 10000, to: 2200, sweep: 0.05, q: 1.5, peak: 1.5, attack: 0.001, duration: 0.07,  out: bus });
        tl({ type: 'sine',     from: 60,    to: 26,   sweep: 1.0,  peak: 1.8, attack: 0.004, duration: 1.8, out: bus });
        tl({ type: 'triangle', from: 95,    to: 40,   sweep: 0.6,  peak: 0.85, attack: 0.005, duration: 1.4, out: bus });
        tl({ type: 'sine',     from: 45,    to: 20,   sweep: 0.8,  peak: 0.9,  attack: 0.020, duration: 1.5, delay: 0.4, out: bus });
        nl({ type: 'bandpass', from: 2500,  to: 250,  sweep: 0.28, q: 0.9, peak: 1.2, attack: 0.002, duration: 0.55, out: bus });
        nl({ type: 'lowpass',  from: 4500,  to: 160,  sweep: 2.0,  q: 0.7, peak: 1.1, attack: 0.01,  duration: 3.5,  out: bus });
        sl({ type: 'lowpass',  freq: 320, q: 0.85, peak: 0.95, rise: 0.4, hold: 1.5, duration: 7.0, delay: 0.12, out: bus });
        sl({ type: 'bandpass', freq: 140, q: 0.60, peak: 0.50, rise: 0.8, hold: 2.5, duration: 7.0, delay: 0.50, out: bus });
        rl({ freq: 120, partials: [1, 2.41, 4.83, 8.12, 14.7, 22.3], bend: 0.45, peak: 0.65, attack: 0.004, duration: 3.5, delay: 0.04, out: bus });
        const debris = cb({ duration: 5.8, rate: 55, size: 0.72, freq: 1500, spread: 1 });
        nl({ buf: debris, type: 'bandpass', from: 2600, to: 500, sweep: 4.5, q: 0.9, peak: 0.65, attack: 0.1, duration: 5.5, delay: 0.25, out: bus });
        break;
      }
      case 'nuke-xl': {
        // Maximum nuclear blast: blinding flash crack, massive sub-bass shockwave, 9-second rumble, heavy metallic tank resonance
        const { noiseLayer: nl, toneLayer: tl, sustainLayer: sl, mixBus: mb, crackleBuffer: cb, ringLayer: rl } = makeSoundTools(ctx2, G.masterVolume);
        const bus = mb({ gain: 0.88, threshold: -8, ratio: 10, attack: 0.002, release: 0.7 });
        nl({ type: 'highpass', from: 12000, to: 2000, sweep: 0.06, q: 1.6, peak: 1.6, attack: 0.001, duration: 0.08,  out: bus });
        tl({ type: 'sine',     from: 60,    to: 24,   sweep: 1.3,  peak: 2.0, attack: 0.004, duration: 2.2, out: bus });
        tl({ type: 'triangle', from: 100,   to: 42,   sweep: 0.8,  peak: 1.0, attack: 0.005, duration: 1.8, out: bus });
        tl({ type: 'sawtooth', from: 55,    to: 22,   sweep: 1.0,  peak: 0.4, attack: 0.010, duration: 1.6, out: bus });
        tl({ type: 'sine',     from: 50,    to: 22,   sweep: 1.0,  peak: 1.1, attack: 0.015, duration: 2.0, delay: 0.6, out: bus });
        tl({ type: 'triangle', from: 80,    to: 35,   sweep: 0.7,  peak: 0.6, attack: 0.020, duration: 1.5, delay: 0.8, out: bus });
        nl({ type: 'bandpass', from: 2800,  to: 220,  sweep: 0.35, q: 1.0, peak: 1.3, attack: 0.002, duration: 0.65, out: bus });
        nl({ type: 'lowpass',  from: 5000,  to: 150,  sweep: 2.5,  q: 0.7, peak: 1.2, attack: 0.01,  duration: 4.5,  out: bus });
        sl({ type: 'lowpass',  freq: 380, q: 0.90, peak: 1.05, rise: 0.5, hold: 2.0, duration: 9.0, delay: 0.10, out: bus });
        sl({ type: 'bandpass', freq: 120, q: 0.60, peak: 0.60, rise: 1.0, hold: 3.5, duration: 9.0, delay: 0.60, out: bus });
        sl({ type: 'bandpass', freq: 600, q: 0.70, peak: 0.40, rise: 0.5, hold: 2.5, duration: 7.0, delay: 1.00, out: bus });
        rl({ freq: 110, partials: [1, 2.41, 4.83, 8.12, 14.7, 22.3, 35.8], bend: 0.4, peak: 0.75, attack: 0.004, duration: 4.5, delay: 0.04, out: bus });
        const debris = cb({ duration: 6.5, rate: 65, size: 0.78, freq: 1400, spread: 1 });
        nl({ buf: debris, type: 'bandpass', from: 2800, to: 450, sweep: 5.0, q: 0.95, peak: 0.70, attack: 0.12, duration: 6.0, delay: 0.28, out: bus });
        const finedebris = cb({ duration: 5.8, rate: 80, size: 0.3, freq: 3500, spread: 0.85 });
        nl({ buf: finedebris, type: 'highpass', from: 3000, to: 1200, sweep: 4.5, q: 0.8, peak: 0.35, attack: 0.05, duration: 5.5, delay: 0.40, out: bus });
        break;
      }
      case 'whump-whump': {
        // Two low thumps — played when repair kit used on a full-health tank (#364)
        [0, 0.22].forEach(offset => {
          const th = ctx2.createOscillator();
          const thG = ctx2.createGain();
          th.type = 'sine';
          th.frequency.setValueAtTime(80, ctx2.currentTime + offset);
          th.frequency.exponentialRampToValueAtTime(28, ctx2.currentTime + offset + 0.18);
          thG.gain.setValueAtTime(G.masterVolume * 0.75, ctx2.currentTime + offset);
          thG.gain.exponentialRampToValueAtTime(0.001, ctx2.currentTime + offset + 0.18);
          th.connect(thG);
          thG.connect(ctx2.destination);
          th.start(ctx2.currentTime + offset);
          th.stop(ctx2.currentTime + offset + 0.18);
        });
        break;
      }
    }
  } catch (e) {}
}

// ── Sound catalogue — used by Sound Browser in Dev Mode ───────────────────────

const SFX_CATALOGUE = [
  { id: 'fire',        desc: 'Cannon crack — played when a tank fires' },
  { id: 'explosion',   desc: 'Standard explosion — scales with weapon blast radius' },
  { id: 'explosion-sm',desc: 'Small explosion — mines and small warheads' },
  { id: 'ricochet',    desc: 'Metallic twang — projectile bounces off a surface' },
  { id: 'dirt',        desc: 'Muffled earth thud — terrain impact (non-explosive)' },
  { id: 'dig-pad',     desc: 'Gritty scraping + low thud — tank carves flat pad on landing' },
  { id: 'sweep',       desc: 'Rising whoosh — played when teleporter activates' },
  { id: 'tank-toss',   desc: 'Rising launch whoosh — tank is tossed into the air' },
  { id: 'ui-click',    desc: 'Soft click — menu and dialog button presses' },
  { id: 'balloon',     desc: 'Pop + air hiss — balloon or aircraft shot down' },
  { id: 'buy',         desc: 'Rising tone — weapon purchased in Armoury' },
  { id: 'tick',        desc: 'Minimal click — angle/power slider movement' },
  { id: 'boing',       desc: 'Springy bounce — projectile bounces off a wall (shot wrap)' },
  { id: 'dud',         desc: 'Soft metallic thunk — dud round that failed to explode' },
  { id: 'mirv-split',  desc: 'Sharp pop — MIRV warhead breaks into sub-warheads' },
  { id: 'pour',        desc: 'Liquid gurgle — Dirty Dan terrain deposit' },
  { id: 'crackle',     desc: 'Fire crackling — napalm burning on terrain' },
  { id: 'digger',      desc: 'Deep underground explosion — Gopher Hole burrowing' },
  { id: 'gopher',      desc: 'Rapid scratching — Gopher chewing through dirt' },
  { id: 'shield-up',   desc: 'Rising hum — shield activated (pitch varies by shield type)' },
  { id: 'nuke-sm',     desc: 'Small nuclear boom — tactical nuke variant' },
  { id: 'nuke',        desc: 'Standard nuclear boom' },
  { id: 'nuke-xl',     desc: 'Massive nuclear boom — largest nuke variant' },
  { id: 'whump-whump', desc: 'Two low thumps — repair kit used on a full-health tank' },
  { id: 'plane-motor', desc: 'Continuous tone — managed by motor start/stop; not previewable', continuous: true },
];

// ── Continuous plane motor ────────────────────────────────────────────────────
// Start once when a plane enters float, stop when it leaves.
// Using persistent oscillator + looping noise so there are no gaps or buzzer artefacts.

function planeMotorStart(b) {
  if (!G.audioCtx || !G.masterVolume) return;
  if (b._motorNodes) return; // already running
  try {
    const ctx = G.audioCtx;

    // Sawtooth engine drone at 40 Hz — warm, distant prop sound
    const engine = ctx.createOscillator();
    engine.type = 'sawtooth';
    engine.frequency.value = 40;

    // Looping white-noise prop wash (2 s buffer)
    const bufSize = ctx.sampleRate * 2;
    const noiseBuf = ctx.createBuffer(1, bufSize, ctx.sampleRate);
    const nd = noiseBuf.getChannelData(0);
    for (let i = 0; i < bufSize; i++) nd[i] = Math.random() * 2 - 1;
    const noise = ctx.createBufferSource();
    noise.buffer = noiseBuf;
    noise.loop = true;

    // 150 Hz lowpass — muffles the harsh synth content, makes it sound distant
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 150;

    // Very slow LFO (0.15 Hz) wobbles engine pitch by ±0.75 Hz — slight air-pocket feel
    const lfo = ctx.createOscillator();
    const lfoDepth = ctx.createGain();
    lfo.frequency.value = 0.15;
    lfoDepth.gain.value = 0.75;
    lfo.connect(lfoDepth);
    lfoDepth.connect(engine.frequency);

    // Balance noise against engine
    const noiseGain = ctx.createGain();
    noiseGain.gain.value = 0.35;

    // Master — very quiet background ambience
    const master = ctx.createGain();
    master.gain.value = G.masterVolume * 0.022;

    engine.connect(filter);
    noise.connect(noiseGain);
    noiseGain.connect(filter);
    filter.connect(master);
    master.connect(ctx.destination);

    engine.start();
    noise.start();
    lfo.start();

    b._motorNodes = { engine, noise, lfo };
  } catch (_) {}
}

function planeMotorStop(b) {
  if (!b._motorNodes) return;
  try {
    b._motorNodes.engine.stop();
    b._motorNodes.noise.stop();
    b._motorNodes.lfo.stop();
  } catch (_) {}
  b._motorNodes = null;
}

export { ensureAudio, playSound, SFX_CATALOGUE, planeMotorStart, planeMotorStop };
