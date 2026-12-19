// MIDI input adapter — browser Web MIDI API wrapper.
// No chrome.*, no DOM, no game state. Import and call initMidi() from a
// mini-game when it starts; mini-games that don't use MIDI pay no cost.
//
// Usage:
//   import { initMidi, on, off, getDevices, NOTE_ON, NOTE_OFF, CC } from '../midi/midi.js';
//   await initMidi();
//   on(NOTE_ON, ({ note, velocity, channel }) => { ... });

// ── Event type constants ────────────────────────────────────────────────────

export const NOTE_ON      = 'noteon';
export const NOTE_OFF     = 'noteoff';
export const CC           = 'cc';
export const PITCH_BEND   = 'pitchbend';
export const DEVICE_CHANGE = 'devicechange';

// ── Internal state ──────────────────────────────────────────────────────────

const listeners = new Map();
let midiAccess = null;

// ── Helpers ─────────────────────────────────────────────────────────────────

function emit(type, data) {
  const set = listeners.get(type);
  if (set) for (const fn of set) fn(data);
}

function onMessage(event) {
  const [status, data1, data2 = 0] = event.data;
  const type    = status & 0xf0;
  const channel = status & 0x0f;

  switch (type) {
    case 0x90:
      if (data2 > 0) {
        emit(NOTE_ON, { note: data1, velocity: data2, channel });
      } else {
        // velocity-0 note-on is a note-off in the MIDI spec
        emit(NOTE_OFF, { note: data1, velocity: 0, channel });
      }
      break;
    case 0x80:
      emit(NOTE_OFF, { note: data1, velocity: data2, channel });
      break;
    case 0xb0:
      emit(CC, { cc: data1, value: data2, channel });
      break;
    case 0xe0: {
      const bend = ((data2 << 7) | data1) - 8192;  // -8192..8191
      emit(PITCH_BEND, { bend, channel });
      break;
    }
  }
}

function attachPort(port) {
  port.onmidimessage = onMessage;
}

function detachPort(port) {
  port.onmidimessage = null;
}

// ── Public API ───────────────────────────────────────────────────────────────

/**
 * Request Web MIDI access and attach listeners to all current inputs.
 * Idempotent — safe to call multiple times (returns cached access).
 * Throws if the browser doesn't support Web MIDI or the user denies access.
 */
export async function initMidi() {
  if (midiAccess) return getDevices();
  if (!navigator.requestMIDIAccess) throw new Error('Web MIDI API not supported in this browser');
  midiAccess = await navigator.requestMIDIAccess();

  for (const input of midiAccess.inputs.values()) attachPort(input);

  midiAccess.onstatechange = (e) => {
    const port = e.port;
    if (port.type !== 'input') return;
    if (port.state === 'connected') {
      attachPort(port);
    } else {
      detachPort(port);
    }
    emit(DEVICE_CHANGE, { port: { id: port.id, name: port.name, state: port.state } });
  };

  return getDevices();
}

/**
 * Subscribe to a MIDI event type.
 * @param {string} type  One of NOTE_ON, NOTE_OFF, CC, PITCH_BEND, DEVICE_CHANGE.
 * @param {Function} handler
 */
export function on(type, handler) {
  if (!listeners.has(type)) listeners.set(type, new Set());
  listeners.get(type).add(handler);
}

/**
 * Unsubscribe a previously registered handler.
 */
export function off(type, handler) {
  listeners.get(type)?.delete(handler);
}

/**
 * Returns a snapshot of connected MIDI input devices.
 * Returns [] before initMidi() is called.
 */
export function getDevices() {
  if (!midiAccess) return [];
  return [...midiAccess.inputs.values()].map(({ id, name, manufacturer, state }) => ({
    id, name, manufacturer, state,
  }));
}

/** True after a successful initMidi() call. */
export function isReady() {
  return midiAccess !== null;
}

/**
 * Convert a MIDI note number (0–127) to a human-readable name, e.g. "C4".
 * Useful for display or matching in mini-games.
 */
export function noteName(note) {
  const NAMES = ['C','C#','D','D#','E','F','F#','G','G#','A','A#','B'];
  return NAMES[note % 12] + (Math.floor(note / 12) - 1);
}
