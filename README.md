# Pad Sampler / Drum Pads (Web Audio API)

This project is a simple **pad-based sampler** in the browser:
- 16 pads (A1…D4)
- each pad can **load its own audio file** and **trigger it**
- **master volume** controls overall output
- per-pad controls (knobs) change how *future hits* are played (tune/pan/envelope/vol, etc.)

## Files

- `index.html` — UI (pads, knobs, master slider)
- `styles.css` — styling
- `app.js` — logic (loading audio, storing per-pad state, playing sounds)

## How to run

Run a local server

## How it works (the parts teachers usually ask about)

### 1) Audio is created 
Browsers often block audio until the user interacts with the page.
So the code creates the `AudioContext` only when it’s needed (first load/play),
and calls `audioCtx.resume()` after a user gesture.

### 2) Loading a sample (file → AudioBuffer)
When you pick a file:
1. `file.arrayBuffer()` reads the file into raw bytes
2. `audioCtx.decodeAudioData(bytes)` decodes it into an **AudioBuffer**
3. the buffer is stored in a Map keyed by pad id (A1, A2, …)

Key idea: **AudioBuffer is decoded audio in memory** (not playing, just stored).

### 3) Playing a pad (AudioBuffer → nodes → speakers)
Each time you hit a pad, Web Audio does **not** “restart the same player”.
Instead, you create a **new** `AudioBufferSourceNode` for that hit.

Typical signal chain:

```
AudioBufferSourceNode  ->  GainNode (envelope + pad volume)
                        ->  StereoPannerNode (pan)
                        ->  Master GainNode (master volume)
                        ->  audioCtx.destination (speakers)
```

#### Tune (pitch)
Pitch is controlled by `playbackRate`:

- semitones → rate formula: `rate = 2^(semitones/12)`

So +12 st = 2x speed (one octave up), -12 st = 0.5x speed (one octave down).

#### Envelope (Attack/Sustain/Release)
The envelope is done by scheduling changes on an **AudioParam** (`gain.gain`)
using the audio clock `audioCtx.currentTime`.

Example shape:
- start at 0
- ramp to VOL over Attack
- hold VOL for Sustain time
- ramp back to 0 over Release

Important: this is sample-accurate timing because Web Audio schedules on the audio thread.

### 4) Why master volume changes immediately, but knobs affect “next hit”
**Master slider** changes a single shared node: `master.gain`.
Every currently-playing sound goes through that node, so changing it updates output instantly.

Per-pad knobs (tune/pan/envelope/vol) are applied when the pad hit creates new nodes:
- a hit gets its own `BufferSource`, `GainNode`, `StereoPannerNode`
- after the hit starts, those values are already scheduled/set
So turning knobs mainly affects **future hits** unless you also keep references to currently playing nodes and update them in real time.

(Your code currently does the simple and common sampler approach: knobs are “per-hit parameters”.)

### 5) “Solo” behavior (if you implement it as a parameter)
A common interpretation:
- **Solo ON**: before playing a new hit, stop currently playing sources (monophonic behavior)
- **Solo OFF**: allow layering (polyphonic behavior)

This is just logic around whether you call `stop()` on existing sources before starting a new one.

## What you can extend next (if needed)
- real polyphony management (voice list, fade-out on stop)
- filter section wiring (BiquadFilterNode for low/high cut)
- saving pad samples + params to localStorage

