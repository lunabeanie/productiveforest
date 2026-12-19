// Polyphonic retro synthesizer — four 8-bit/chiptune instrument voices.
// All voices are raw and dry: no reverb, no delay, no arpeggiator.
// Each voice differs only in oscillator waveshape and ADSR envelope.
//
// INSTRUMENTS:
//   woodwind  — square wave, 30 ms soft attack, gentle decay (flute-ish lead)
//   strings   — sawtooth wave, 20 ms attack, medium sustain (buzzy chiptune)
//   bass      — triangle wave, 8 ms attack, high sustain (smooth retro bass)
//   lead      — square wave, instant attack (1 ms), full sustain (arcade synth)

export const INSTRUMENTS = ['woodwind', 'strings', 'bass', 'lead'];

// Per-instrument voice definitions.
// osc: Web Audio oscillator type
// attack: ramp-to-peak time (seconds)
// decay: time from peak to sustain level (seconds)
// sustain: fraction of peak held while key is down
// release: fade-to-silence time after noteOff (seconds)
// sub: whether to add a triangle sub-oscillator one octave below
// subGain: mix level of the sub oscillator (0–1)
// filterHz: low-pass cutoff, null = no filter
const VOICE_DEF = {
  woodwind: {
    osc: 'square',
    attack: 0.030,
    decay: 0.14,
    sustain: 0.60,
    release: 0.28,
    sub: false,
    filterHz: 2200,
    filterQ: 0.8,
  },
  strings: {
    osc: 'sawtooth',
    attack: 0.020,
    decay: 0.10,
    sustain: 0.70,
    release: 0.22,
    sub: false,
    filterHz: 3000,
    filterQ: 0.6,
  },
  bass: {
    osc: 'triangle',
    attack: 0.008,
    decay: 0.18,
    sustain: 0.80,
    release: 0.35,
    sub: true,
    subGain: 0.45,
    filterHz: 1200,
    filterQ: 1.2,
  },
  lead: {
    osc: 'square',
    attack: 0.001,
    decay: 0.06,
    sustain: 0.90,
    release: 0.14,
    sub: false,
    filterHz: null,
  },
};

export function createSynth() {
  let ctx = null;
  let bus = null;
  let masterGain = null;
  let volume = 0.7;
  const voices = new Map(); // MIDI note number → { osc1, osc2|null, env, def }

  function noteHz(note) {
    return 440 * Math.pow(2, (note - 69) / 12);
  }

  // Minimal signal chain — no reverb or delay:
  //   [voices] → bus → masterGain → destination
  function setup() {
    ctx = new AudioContext();

    masterGain = ctx.createGain();
    masterGain.gain.value = volume;
    masterGain.connect(ctx.destination);

    bus = ctx.createGain();
    bus.gain.value = 1;
    bus.connect(masterGain);
  }

  function ensureReady() {
    if (!ctx) setup();
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
  }

  // instrument: one of INSTRUMENTS (defaults to 'lead' if unknown)
  function noteOn(note, velocity = 100, instrument = 'lead') {
    noteOff(note); // retrigger: clean up any existing voice first

    const ac = ensureReady();
    const def = VOICE_DEF[instrument] ?? VOICE_DEF.lead;
    const freq = noteHz(note);
    const peak = (velocity / 127) * 0.30; // scale peak by velocity
    const t = ac.currentTime;

    // Primary oscillator
    const osc1 = ac.createOscillator();
    osc1.type = def.osc;
    osc1.frequency.value = freq;

    // Optional sub-octave oscillator (triangle, one octave down)
    let osc2 = null;
    let g2 = null;
    if (def.sub) {
      osc2 = ac.createOscillator();
      osc2.type = 'triangle';
      osc2.frequency.value = freq / 2;
      g2 = ac.createGain();
      g2.gain.value = def.subGain ?? 0.40;
    }

    // ADSR envelope gain node
    const env = ac.createGain();
    env.gain.setValueAtTime(0.0001, t);
    env.gain.linearRampToValueAtTime(peak, t + def.attack);
    env.gain.exponentialRampToValueAtTime(peak * def.sustain, t + def.attack + def.decay);

    // Optional per-voice low-pass filter
    let endpoint = bus;
    if (def.filterHz) {
      const filter = ac.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = def.filterHz;
      filter.Q.value = def.filterQ ?? 1.0;
      env.connect(filter);
      filter.connect(bus);
      endpoint = null; // already connected via filter
    } else {
      env.connect(bus);
    }

    osc1.connect(env);
    if (osc2 && g2) {
      osc2.connect(g2);
      g2.connect(env);
    }

    osc1.start(t);
    if (osc2) osc2.start(t);

    voices.set(note, { osc1, osc2, env, def });
  }

  function noteOff(note) {
    const v = voices.get(note);
    if (!v) return;
    voices.delete(note);

    const t = ctx.currentTime;
    const rel = v.def.release;
    // cancelAndHoldAtTime freezes gain at its current value so the release
    // ramp starts from where the sustain settled rather than jumping.
    v.env.gain.cancelAndHoldAtTime(t);
    v.env.gain.exponentialRampToValueAtTime(0.0001, t + rel);
    v.osc1.stop(t + rel + 0.05);
    if (v.osc2) v.osc2.stop(t + rel + 0.05);
  }

  function allNotesOff() {
    for (const note of [...voices.keys()]) noteOff(note);
  }

  function setVolume(vol) {
    volume = Math.max(0, Math.min(1, vol));
    if (masterGain) masterGain.gain.value = volume;
  }

  function resume() {
    return ctx?.resume();
  }

  function prewarm() {
    ensureReady(); // Initialize context and resume if suspended
  }

  return { noteOn, noteOff, allNotesOff, setVolume, resume, prewarm };
}
