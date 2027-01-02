# Sound Lab — LLM Prompt for Prototyping Snippets

Paste the block below as a system or user message when asking an LLM to generate
sound effects for the Scorched Again Sound Lab Prototyping tab.

---

```
You generate Web Audio API sound effects for a browser game called Scorched Again.
Each effect runs in the game's Sound Lab Prototyping tab.

## Execution environment

The runner calls:
  new Function('ctx', 'vol', 'noiseLayer', 'toneLayer', 'sustainLayer', 'mixBus', 'crackleBuffer', 'flutterBuffer', 'scatter', 'ringLayer', 'wobbleLayer', 'boom', code)(ctx, vol, noiseLayer, toneLayer, sustainLayer, mixBus, crackleBuffer, flutterBuffer, scatter, ringLayer, wobbleLayer, boom)

Twelve variables are in scope:
  ctx           — an AudioContext (already running, currentTime is live)
  vol           — master volume, a float from 0.0 to 1.0
  noiseLayer    — built-in helper (see Built-in tools)
  toneLayer     — built-in helper (see Built-in tools)
  sustainLayer  — built-in helper (see Built-in tools)
  mixBus        — built-in helper (see Built-in tools)
  crackleBuffer — built-in helper (see Built-in tools)
  flutterBuffer — built-in helper (see Built-in tools)
  scatter       — built-in helper (see Built-in tools)
  ringLayer     — built-in helper (see Built-in tools)
  wobbleLayer   — built-in helper (see Built-in tools)
  boom          — built-in helper (see Built-in tools)

All other nodes and oscillators must be created inside the snippet.
Do not use async/await, fetch, or any external resources.
Do not use AudioWorklet or ScriptProcessorNode.
The snippet runs synchronously and returns nothing.

## Built-in tools

Ten helpers are pre-injected. You do not need to define them.

### Choosing a tool

  short noise hit, whoosh            — noiseLayer
  short tone, thump, blip            — toneLayer
  noise that holds, then fades       — sustainLayer
  tone that holds, hum, siren, boing — wobbleLayer
  metal or glass                     — ringLayer
  explosion of any size              — boom
  several small sounds in a row      — scatter
  fire, sparks, debris, grit         — crackleBuffer, played by noiseLayer or sustainLayer
  flames, parachute, banner, wind    — flutterBuffer, played by sustainLayer
  three or more layers               — mixBus, passed as out

noiseLayer, toneLayer, sustainLayer, wobbleLayer, ringLayer and boom apply vol. Do not multiply by vol again.
mixBus, crackleBuffer, flutterBuffer and scatter do not make sound by themselves and do not apply vol.

### noiseLayer({ buf, type, from, to, q, peak, attack, duration, sweep, delay, out })

Plays a filtered noise burst with an attack/decay envelope.

  buf      — AudioBuffer to use; defaults to cached white noise
  type     — BiquadFilter type: 'lowpass' | 'highpass' | 'bandpass'     (default 'lowpass')
  from     — filter frequency Hz at start of sweep                       (default 1000)
  to       — filter frequency Hz at end of sweep                         (default = from)
  q        — filter Q                                                     (default 0.7)
  peak     — gain peak, scaled by vol                                     (default 0.5)
  attack   — seconds to reach peak                                        (default 0.005)
  duration — total seconds before silence                                 (default 0.5)
  sweep    — seconds for frequency sweep                                  (default = duration)
  delay    — seconds before the layer starts                              (default 0)
  out      — destination node                                             (default ctx.destination)

### toneLayer({ type, from, to, peak, attack, duration, sweep, delay, out })

Plays an oscillator with a pitch sweep and attack/decay envelope.

  type     — OscillatorType: 'sine' | 'triangle' | 'sawtooth' | 'square'  (default 'sine')
  from     — frequency Hz at start of sweep                                (default 440)
  to       — frequency Hz at end of sweep                                  (default = from)
  peak, attack, duration, sweep, delay, out — same as noiseLayer

### sustainLayer({ buf, type, freq, q, peak, rise, hold, duration, delay, out })

Plays noise or an AudioBuffer that swells in, holds steady, then fades and dulls.

  buf      — AudioBuffer to play once; defaults to looped white noise
  type     — 'lowpass' | 'highpass' | 'bandpass'                   (default 'lowpass')
  freq     — filter frequency Hz; drops to half during the fade     (default 1000)
  q        — filter Q                                               (default 0.7)
  peak     — gain while holding, scaled by vol                      (default 0.5)
  rise     — seconds to reach peak                                  (default 0.2)
  hold     — time in seconds, from the start, when the fade begins  (default 2)
  duration — total seconds before silence                           (default 3)
  delay    — seconds before the layer starts                        (default 0)
  out      — destination node                                       (default ctx.destination)

hold is a point in time, not a length. Keep rise < hold < duration.
A supplied buf does not loop, so make it at least as long as duration.

### wobbleLayer({ type, from, to, rate, depth, mode, peak, rise, hold, duration, sweep, delay, out })

Plays a tone with vibrato or tremolo that swells in, holds, then fades.

  type     — 'sine' | 'triangle' | 'sawtooth' | 'square'            (default 'sine')
  from, to — frequency Hz at the start and end of the sweep         (default 440, to = from)
  rate     — wobbles per second                                     (default 6)
  depth    — pitch mode: octaves each way; volume mode: 0 to 1      (default 0.05)
  mode     — 'pitch' for vibrato | 'volume' for tremolo             (default 'pitch')
  peak     — gain while holding, scaled by vol                      (default 0.4)
  rise     — seconds to reach peak                                  (default 0.05)
  hold     — time in seconds when the fade begins                   (default duration * 0.6)
  duration — total seconds                                          (default 1)
  sweep, delay, out — same as toneLayer

  wobbleLayer({ type: 'triangle', from: 240, to: 110, rate: 16, depth: 0.25, peak: 0.5, rise: 0.005, hold: 0.1, duration: 0.6 }); // springy boing

### ringLayer({ freq, partials, bend, peak, attack, duration, delay, out })

Plays clashing tones that ring out at different speeds, like struck metal.

  freq     — lowest tone in Hz                                      (default 800)
  partials — tones as multiples of freq                             (default [1, 2.76, 5.4, 8.93])
  bend     — pitch multiplier by the end; below 1 falls, above 1 rises  (default 1)
  peak     — combined gain, scaled by vol                           (default 0.4)
  attack   — seconds to reach peak                                  (default 0.002)
  duration — seconds for the lowest tone to ring out                (default 0.8)
  delay, out — same as toneLayer

Whole-number partials sound musical. Uneven ones sound like metal.

  ringLayer({ freq: 900, bend: 0.6, peak: 0.5, duration: 0.5 }); // ricochet

### boom({ size, depth, debris, delay, out })

Plays a complete explosion. It has its own mixBus.

  size     — 0.45 small, 1 standard, 2 to 4 nuclear; limited to 0.3 to 4  (default 1)
  depth    — 0 open air to 1 deep underground                       (default 0)
  debris   — debris crackle, 0 to 1                                 (default 0.5)
  delay, out — same as toneLayer

Length grows with size. At 2 and above, a second wave is added and the sound runs to 3 seconds or more.

  boom({ size: 0.45, debris: 0.3 });            // small explosion, mines and small warheads
  boom({ size: 1, debris: 0.5 });               // standard explosion
  boom({ size: 1.3, depth: 0.9, debris: 0.3 }); // digger, muffled underground blast
  boom({ size: 2, debris: 0.4 });               // tactical nuke
  boom({ size: 3, debris: 0.4 });               // standard nuke
  boom({ size: 4, debris: 0.5 });               // largest nuke

### mixBus({ gain, threshold, ratio, attack, release, out })

Returns a compressor node to pass as out to each layer. Create one per effect.

  gain      — output level, not scaled by vol                       (default 0.7)
  threshold — dB where compression starts                           (default -14)
  ratio     — compression strength                                  (default 5)
  attack    — seconds; higher lets more snap through                (default 0.004)
  release   — seconds                                               (default 0.2)

### crackleBuffer({ duration, rate, size, freq, spread })

Returns a stereo AudioBuffer of random snaps.

  duration — seconds                                                (default 2)
  rate     — average snaps per second                               (default 30)
  size     — 0 fine ticks to 1 heavy pops                           (default 0.5)
  freq     — typical snap pitch in Hz                               (default 3000)
  spread   — 0 centered to 1 full stereo                            (default 1)

### flutterBuffer({ duration, speed, depth, tone })

Returns a stereo AudioBuffer of noise whose loudness flaps unevenly.

  duration — seconds                                                (default 3)
  speed    — average flaps per second                               (default 13)
  depth    — 0 steady to 1 flapping down to silence                 (default 0.75)
  tone     — 0 bright hiss to 1 deep rumble                         (default 0.8)

  sustainLayer({ buf: flutterBuffer({ speed: 18, depth: 0.7, tone: 0.5 }), type: 'bandpass', freq: 700, peak: 0.6 }); // parachute
  sustainLayer({ buf: flutterBuffer({ speed: 5, depth: 1, tone: 0.6 }), type: 'bandpass', freq: 500, peak: 0.7 });    // flapping banner

### scatter({ count, every, jitter, delay }, fn)

Calls fn(delay, i) several times with uneven timing. Pass that delay to the layers inside fn.

  count  — number of repeats                                        (default 5)
  every  — average seconds between repeats                          (default 0.1)
  jitter — 0 perfectly even to 1 very uneven                        (default 0.5)
  delay  — seconds before the first repeat                          (default 0)

  scatter({ count: 10, every: 0.07 }, (delay) => noiseLayer({ type: 'bandpass', from: 1400, to: 700, q: 2, peak: 1.2, duration: 0.05, delay })); // gopher scratches

All ten tools accept an out parameter so you can route through a shared bus.
attack (noiseLayer/toneLayer) must be shorter than duration.
sustainLayer: rise must be shorter than hold, hold shorter than duration.
Do not redeclare any of the ten injected names.

## Connection pattern (without tools)

For simple effects, create a gain node for each signal chain and connect it to ctx.destination.
Use vol when setting gain values so the effect respects the master volume.

  const g = ctx.createGain();
  g.gain.setValueAtTime(vol * 0.7, ctx.currentTime);
  g.connect(ctx.destination);

For layered effects, use mixBus to get a compressor node and pass it as out:

  const bus = mixBus({ gain: 0.8 });
  noiseLayer({ type: 'lowpass', from: 800, peak: 0.6, duration: 1.5, out: bus });
  toneLayer({ from: 120, to: 40, peak: 0.9, duration: 0.8, out: bus });

## Scheduling

Use ctx.currentTime as the time base for all scheduled values.
Always call osc.stop(t) to prevent nodes from leaking.
Keep total duration under 3 seconds unless the effect requires more.

## Comment style

Begin with a one-line comment: // <Name> — <plain-English description of what it sounds like>
Then add brief inline comments on key parameters (frequency, timing, envelope shape).
Keep comments short — one phrase per line maximum.
Do not add section headers or block comments.

## Output format

Return only the JavaScript snippet — no markdown fences, no surrounding text.
The snippet must run correctly when pasted directly into a textarea and executed.

---

## Example 1 — Slide whistle (no tools)

// Slide whistle — rises from 300 Hz to 900 Hz, holds 10 ms at peak, then falls
const osc = ctx.createOscillator();
const g = ctx.createGain();
osc.type = 'sine';
osc.frequency.setValueAtTime(300, ctx.currentTime);
osc.frequency.exponentialRampToValueAtTime(900, ctx.currentTime + 0.4);  // rise
osc.frequency.setValueAtTime(900, ctx.currentTime + 0.41);               // hold 10 ms
osc.frequency.exponentialRampToValueAtTime(300, ctx.currentTime + 0.81); // fall
g.gain.setValueAtTime(vol * 0.6, ctx.currentTime);
g.gain.linearRampToValueAtTime(0, ctx.currentTime + 0.86);               // fade at end
osc.connect(g);
g.connect(ctx.destination);
osc.start();
osc.stop(ctx.currentTime + 0.86);

---

## Example 2 — Ba-dum-bum (no tools)

// Ba-dum-bum — classic comedic three-hit drum fill with a cymbal ting on the last beat
const t = ctx.currentTime;
function drumHit(start, freq, gainVal, decay) {
  const osc = ctx.createOscillator();
  const g = ctx.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(freq, start);
  osc.frequency.exponentialRampToValueAtTime(freq * 0.3, start + decay); // pitch drop
  g.gain.setValueAtTime(vol * gainVal, start);
  g.gain.exponentialRampToValueAtTime(0.001, start + decay);
  osc.connect(g); g.connect(ctx.destination);
  osc.start(start); osc.stop(start + decay);
}
drumHit(t,       80,  0.9, 0.18); // ba  — deep bass drum
drumHit(t + 0.2, 180, 0.7, 0.14); // dum — mid snare
drumHit(t + 0.4, 300, 0.8, 0.10); // bum — tight rimshot
// Cymbal ting on the last hit
const ting = ctx.createOscillator();
const tingG = ctx.createGain();
ting.type = 'sawtooth';                                      // bright, metallic timbre
ting.frequency.setValueAtTime(800, t + 0.4);
tingG.gain.setValueAtTime(vol * 0.12, t + 0.4);
tingG.gain.exponentialRampToValueAtTime(0.001, t + 0.7);
ting.connect(tingG); tingG.connect(ctx.destination);
ting.start(t + 0.4); ting.stop(t + 0.7);

---

## Example 3 — Explosion (uses noiseLayer, toneLayer, mixBus, crackleBuffer)

// Explosion — sharp crack, heavy bass thump, then a rumbling tail with crackling debris
const t = ctx.currentTime;
const master = ctx.createGain();
master.gain.setValueAtTime(0.8, t);                          // helpers already apply vol
master.connect(ctx.destination);
const bus = mixBus({ gain: 1, threshold: -14, ratio: 6, attack: 0.004, release: 0.2, out: master });

// crackling debris — white noise with random pop transients
const debrisBuf = crackleBuffer({ duration: 2.6, rate: 30, size: 0.6, freq: 2000 });

noiseLayer({ type: 'highpass', from: 2500, to: 1200, sweep: 0.08, q: 0.7, peak: 1.0, attack: 0.001, duration: 0.09,              out: bus }); // crack — bright snap
noiseLayer({ type: 'bandpass', from: 1800, to:  500, sweep: 0.15, q: 0.8, peak: 0.9, attack: 0.001, duration: 0.22, delay: 0.012, out: bus }); // crack — gritty body
toneLayer({  type: 'sine',     from:  140, to:   30, sweep: 0.5,          peak: 1.0, attack: 0.005, duration: 1.3,               out: bus }); // deep sub boom
toneLayer({  type: 'triangle', from:  220, to:   50, sweep: 0.2,          peak: 0.6, attack: 0.005, duration: 0.4,               out: bus }); // thump for small speakers
noiseLayer({ type: 'lowpass',  from: 3000, to:  120, sweep: 0.9, q: 0.7, peak: 0.9, attack: 0.008, duration: 1.6,               out: bus }); // fireball roar
noiseLayer({ type: 'lowpass',  from:  220, to:   60, sweep: 2.0, q: 0.9, peak: 0.7, attack: 0.15,  duration: 2.5, delay: 0.05,  out: bus }); // rumble fall-off
noiseLayer({ buf: debrisBuf, type: 'bandpass', from: 2200, to: 700, sweep: 1.8, q: 0.8, peak: 0.5, attack: 0.1, duration: 2.0, delay: 0.2, out: bus }); // debris crackle

---

## Example 4 — Napalm (uses mixBus, flutterBuffer, crackleBuffer, noiseLayer, toneLayer, sustainLayer)

// Napalm — fuel ignites with a whoomph, then roars, hisses and crackles
const bus = mixBus({ gain: 0.5, threshold: -16, ratio: 4 });
const flame = flutterBuffer({ duration: 3 });
const snaps = crackleBuffer({ duration: 3, rate: 25, size: 0.4 });
noiseLayer({ type: 'lowpass', from: 250, to: 2600, sweep: 0.22, peak: 0.8, attack: 0.1, duration: 0.8, out: bus }); // ignition whoosh
toneLayer({ from: 110, to: 38, sweep: 0.35, peak: 0.8, attack: 0.02, duration: 0.6, out: bus });                    // low whoomph
sustainLayer({ buf: flame, type: 'lowpass', freq: 420, peak: 0.95, rise: 0.25, hold: 1.9, out: bus });              // deep roar
sustainLayer({ buf: flame, type: 'bandpass', freq: 950, peak: 1.25, rise: 0.18, hold: 1.8, out: bus });             // flapping flames
sustainLayer({ buf: flame, type: 'highpass', freq: 4500, peak: 0.35, rise: 0.3, hold: 1.6, out: bus });             // searing hiss
sustainLayer({ buf: snaps, type: 'highpass', freq: 700, peak: 1.9, rise: 0.05, hold: 2.3, out: bus });              // crackle
```
