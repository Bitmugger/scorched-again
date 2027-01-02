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
      case 'nuke':
      case 'nuke-sm':
      case 'nuke-xl': {
        // Deep procedural nuclear boom: filtered noise burst + sub-bass thump
        const duration = type === 'nuke-xl' ? 2.2 : type === 'nuke-sm' ? 1.4 : 1.8;
        const bufSize = Math.floor(ctx2.sampleRate * duration);
        const buf = ctx2.createBuffer(1, bufSize, ctx2.sampleRate);
        const data = buf.getChannelData(0);
        for (let i = 0; i < bufSize; i++) {
          data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / bufSize, 1.6);
        }
        const src = ctx2.createBufferSource();
        src.buffer = buf;
        const lp = ctx2.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.value = type === 'nuke-xl' ? 90 : type === 'nuke-sm' ? 160 : 120;
        lp.Q.value = 2;
        src.connect(lp);
        lp.connect(gain);
        gain.gain.setValueAtTime(G.masterVolume * 1.2, ctx2.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx2.currentTime + duration);
        src.start();
        // Sub-bass sine thump underneath
        const sub = ctx2.createOscillator();
        const subGain = ctx2.createGain();
        sub.type = 'sine';
        const subFreq = type === 'nuke-xl' ? 28 : type === 'nuke-sm' ? 50 : 38;
        sub.frequency.setValueAtTime(subFreq, ctx2.currentTime);
        sub.frequency.exponentialRampToValueAtTime(12, ctx2.currentTime + duration * 0.6);
        subGain.gain.setValueAtTime(G.masterVolume * 0.9, ctx2.currentTime);
        subGain.gain.exponentialRampToValueAtTime(0.001, ctx2.currentTime + duration * 0.5);
        sub.connect(subGain);
        subGain.connect(ctx2.destination);
        sub.start();
        sub.stop(ctx2.currentTime + duration * 0.6);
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
