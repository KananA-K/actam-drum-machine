//  AUDIO + PAD STORAGE

class AudioEngine {
  constructor(masterVolEl) {
    this.masterVolEl = masterVolEl;
    this.ctx = null;
    this.master = null;

    // mono
    this.activeSrc = null;
    this.activePad = null;
  }

  ensure() {
    if (this.ctx) return;

    this.ctx = new (window.AudioContext || window.webkitAudioContext)();

    this.master = this.ctx.createGain();
    this.master.gain.value = Number(this.masterVolEl.value);
    this.master.connect(this.ctx.destination);
  }

  resume() {
    if (this.ctx && this.ctx.state === "suspended") this.ctx.resume();
  }

  setMaster(v) {
    this.ensure();
    this.master.gain.value = Number(v);
  }

  async decodeFile(file) {
    this.ensure();
    this.resume();
    const arr = await file.arrayBuffer();
    return await this.ctx.decodeAudioData(arr);
  }

  stop() {
    if (!this.activeSrc) return;
    try {
      this.activeSrc.stop();
    } catch {}
    this.activeSrc = null;
    this.activePad = null;
  }

  play(padId, buffer, params) {
    this.ensure();
    this.resume();

    // mono
    if (params["sample.solo"]) {
      this.stop();
    }

    const c = this.ctx;

    const src = c.createBufferSource();
    src.buffer = buffer;

    const g = c.createGain();
    const pan = c.createStereoPanner();

    // --- params ---
    const tuneSt = Number(params["sample.tune"] ?? 0);
    src.playbackRate.value = Math.pow(2, tuneSt / 12);

    pan.pan.value = Number(params["sample.pan"]);

    const VOL = clamp(Number(params["sample.vol"] ?? 1), 0, 1);

    const A = Math.max(0, Number(params["env.attack"] ?? 0));
    const S = Math.max(0, Number(params["env.sustain"] ?? 0));
    const R = Math.max(0, Number(params["env.release"] ?? 0));

    const t0 = c.currentTime;

    // envelope on g.gain
    g.gain.cancelScheduledValues(t0);
    g.gain.setValueAtTime(0, t0);

    if (A > 0) g.gain.linearRampToValueAtTime(VOL, t0 + A);
    else g.gain.setValueAtTime(VOL, t0);

    g.gain.setValueAtTime(VOL, t0 + A + S);

    if (R > 0) g.gain.linearRampToValueAtTime(0, t0 + A + S + R);
    else g.gain.setValueAtTime(0, t0 + A + S);

    // connect
    src.connect(g);
    g.connect(pan);
    pan.connect(this.master);

    src.start(t0);

    const stopAt = t0 + A + S + R;
    try {
      src.stop(stopAt);
    } catch {}

    this.activeSrc = src;
    this.activePad = padId;

    src.onended = () => {
      if (this.activeSrc === src) {
        this.activeSrc = null;
        this.activePad = null;
      }
    };
  }
}

class PadBank {
  constructor(paramMeta) {
    this.paramMeta = paramMeta; // Map(param -> {min,max,def,unit})
    this.samples = new Map(); // padId -> { buffer, filename }
    this.params = new Map(); // padId -> { [param]: value }
  }

  ensureParams(padId) {
    if (this.params.has(padId)) return this.params.get(padId);

    const obj = Object.create(null);
    for (const [param, meta] of this.paramMeta.entries()) {
      obj[param] = meta.def;
    }
    this.params.set(padId, obj);
    return obj;
  }

  getParams(padId) {
    return this.ensureParams(padId);
  }

  setParam(padId, param, value) {
    const p = this.ensureParams(padId);
    p[param] = value;
  }

  getSample(padId) {
    return this.samples.get(padId) || null;
  }

  setSample(padId, buffer, filename) {
    this.samples.set(padId, { buffer, filename });
  }

  deleteSample(padId) {
    this.samples.delete(padId);
  }
}

const padGrid = document.getElementById("padGrid");
const masterVolEl = document.getElementById("masterVol");
const activePadLabelEl = document.getElementById("activeTabLabel");

// knobs
const knobEls = Array.from(document.querySelectorAll(".knob[data-param]"));
const paramMeta = new Map();

//solo
const soloBtn = document.querySelector('.modeBtn[data-param="sample.solo"]');

// value labels (support multiple)
const valSpans = new Map();
document.querySelectorAll("[data-val-for]").forEach((el) => {
  const p = el.dataset.valFor;
  if (!valSpans.has(p)) valSpans.set(p, []);
  valSpans.get(p).push(el);
});

function setValText(param, text) {
  const list = valSpans.get(param);
  if (!list) return;
  list.forEach((el) => (el.textContent = text));
}

function knobMeta(knobEl) {
  const min = Number(knobEl.dataset.min ?? "0");
  const max = Number(knobEl.dataset.max ?? "1");
  const def = Number(knobEl.dataset.default ?? (min + max) / 2);
  const unit = knobEl.dataset.unit ?? "";
  return { min, max, def, unit };
}

for (const k of knobEls) {
  const param = k.dataset.param;
  if (!paramMeta.has(param)) paramMeta.set(param, knobMeta(k));
}

// engine + bank
const engine = new AudioEngine(masterVolEl);
const bank = new PadBank(paramMeta);

let currentPad = null;




function ensureSoloDefault(padId) {
  const params = bank.getParams(padId);
  if (typeof params["sample.solo"] !== "boolean") params["sample.solo"] = false;
  return params;
}

function renderSoloBtn() {
  if (!soloBtn) return;
  if (!currentPad) {
    soloBtn.setAttribute("aria-pressed", "false");
    return;
  }
  const params = ensureSoloDefault(currentPad);
  const on = !!params["sample.solo"];
  soloBtn.setAttribute("aria-pressed", on ? "true" : "false");
}

soloBtn.addEventListener("click", (e) => {
  e.preventDefault();

  if (!currentPad) {
    const first = padGrid.querySelector(".pad[data-pad]")?.dataset.pad;
    if (first) setActivePad(first);
    if (!currentPad) return;
  }

  const params = ensureSoloDefault(currentPad);
  params["sample.solo"] = !params["sample.solo"];
  renderSoloBtn();
});


function clamp(x, a, b) {
  return Math.max(a, Math.min(b, x));
}

function formatVal(v, unit) {
  if (unit === "st") return `${v.toFixed(1)} st`;
  if (unit === "s") return `${v.toFixed(2)} s`;
  return v.toFixed(2);
}

function applyKnobVisual(knobEl, val) {
  const meta = paramMeta.get(knobEl.dataset.param) || knobMeta(knobEl);
  const norm = (val - meta.min) / (meta.max - meta.min || 1);
  const ang = -135 + clamp(norm, 0, 1) * 270;
  knobEl.style.setProperty("--knob-ang", `${ang}deg`);
}

function renderKnob(knobEl) {
  if (!currentPad) return;
  const param = knobEl.dataset.param;
  const meta = paramMeta.get(param) || knobMeta(knobEl);

  const params = bank.getParams(currentPad);
  const raw = param in params ? params[param] : meta.def;
  const v = clamp(raw, meta.min, meta.max);

  applyKnobVisual(knobEl, v);
  setValText(param, formatVal(v, meta.unit));
}

function renderAllKnobs() {
  knobEls.forEach(renderKnob);
}
function renderParam(param) {
  knobEls.filter((k) => k.dataset.param === param).forEach(renderKnob);
}

function setActivePad(padId, labelText = "") {
  currentPad = padId;
  bank.ensureParams(padId);

  padGrid.querySelectorAll(".pad").forEach((p) => p.classList.remove("active"));
  const padEl = padGrid.querySelector(`.pad[data-pad="${CSS.escape(padId)}"]`);
  if (padEl) padEl.classList.add("active");

  if (activePadLabelEl) {
    const st = bank.getSample(padId);
    const name = st?.filename ? st.filename : labelText || "Empty";
    activePadLabelEl.textContent = `Pad: ${padId} · ${name}`;
  }

  renderAllKnobs();
}

function flashPad(padEl) {
  padEl.classList.add("hit");
  setTimeout(() => padEl.classList.remove("hit"), 110);
}

function setDeleteEnabled(padId, enabled) {
  const padEl = padGrid.querySelector(`.pad[data-pad="${CSS.escape(padId)}"]`);
  if (!padEl) return;
  const del = padEl.querySelector(".padDelete");
  if (del) del.disabled = !enabled;
}

function playPad(padId, padEl) {
  setActivePad(padId);

  const st = bank.getSample(padId);
  if (!st || !st.buffer) {
    flashPad(padEl);
    return;
  }

  const params = bank.getParams(padId);
  engine.play(padId, st.buffer, params);

  flashPad(padEl);
}

async function handleFileChosen(padId, file, padEl) {
  const buffer = await engine.decodeFile(file);
  bank.setSample(padId, buffer, file.name);

  padEl.classList.add("loaded");

  const nameEl = padEl.querySelector(".padName");
  if (nameEl) {
    const base = file.name.replace(/\.[^/.]+$/, "");
    nameEl.textContent = base || "Sample";
  }

  setDeleteEnabled(padId, true);
  setActivePad(padId, file.name);
}

function deletePadSample(padId) {
  if (engine.activePad === padId) engine.stop();

  bank.deleteSample(padId);

  const padEl = padGrid.querySelector(`.pad[data-pad="${CSS.escape(padId)}"]`);
  if (padEl) {
    padEl.classList.remove("loaded");
    const nameEl = padEl.querySelector(".padName");
    if (nameEl) nameEl.textContent = "Empty";
  }

  setDeleteEnabled(padId, false);

  if (currentPad === padId) setActivePad(padId, "Empty");
}

// master
masterVolEl.addEventListener("input", (e) => {
  engine.setMaster(e.target.value);
});

// pad click events (delegation)
padGrid.addEventListener("click", (e) => {
  const delBtn = e.target.closest(".padDelete");
  if (delBtn) {
    e.stopPropagation();
    deletePadSample(delBtn.dataset.delete);
    return;
  }

  const uploadBtn = e.target.closest(".padUpload");
  if (uploadBtn) {
    e.stopPropagation();
    const padId = uploadBtn.dataset.upload;
    const fileInput = padGrid.querySelector(
      `.padFile[data-file="${CSS.escape(padId)}"]`,
    );
    if (fileInput) fileInput.click();
    return;
  }

  const padEl = e.target.closest(".pad");
  if (!padEl) return;
  playPad(padEl.dataset.pad, padEl);
});

// keyboard play (Enter/Space)
padGrid.addEventListener("keydown", (e) => {
  const padEl = e.target.closest(".pad");
  if (!padEl) return;
  if (e.key !== "Enter" && e.key !== " ") return;
  e.preventDefault();
  playPad(padEl.dataset.pad, padEl);
});

// file inputs
padGrid.querySelectorAll(".padFile").forEach((inp) => {
  inp.addEventListener("change", async (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;

    const padId = inp.dataset.file;
    const padEl = padGrid.querySelector(
      `.pad[data-pad="${CSS.escape(padId)}"]`,
    );
    if (!padEl) return;

    try {
      await handleFileChosen(padId, file, padEl);
    } catch (err) {
      console.error(err);
      setActivePad(padId, "Load failed");
      setDeleteEnabled(padId, false);
    } finally {
      inp.value = "";
    }
  });
});

// knobs interaction (per-pad)
function attachKnobInteraction(knobEl) {
  const param = knobEl.dataset.param;
  const meta = paramMeta.get(param) || knobMeta(knobEl);

  function ensureSelectedPad() {
    if (currentPad) return currentPad;
    const first = padGrid.querySelector(".pad[data-pad]")?.dataset.pad;
    if (first) setActivePad(first);
    return currentPad;
  }

  function getNorm() {
    ensureSelectedPad();
    const params = bank.getParams(currentPad);
    const val = param in params ? params[param] : meta.def;
    return (val - meta.min) / (meta.max - meta.min || 1);
  }

  function setFromNorm(norm) {
    ensureSelectedPad();
    const n = clamp(norm, 0, 1);
    const val = meta.min + n * (meta.max - meta.min);
    bank.setParam(currentPad, param, val);
    renderParam(param);
  }

  knobEl.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    knobEl.classList.add("dragging");
    knobEl.setPointerCapture(e.pointerId);

    const startY = e.clientY;
    const startN = getNorm();
    const speed = 0.006;

    function onMove(ev) {
      const dy = startY - ev.clientY;
      const fine = ev.shiftKey ? 0.25 : 1;
      setFromNorm(startN + dy * speed * fine);
    }

    function onUp(ev) {
      knobEl.classList.remove("dragging");
      try {
        knobEl.releasePointerCapture(ev.pointerId);
      } catch {}
      knobEl.removeEventListener("pointermove", onMove);
      knobEl.removeEventListener("pointerup", onUp);
      knobEl.removeEventListener("pointercancel", onUp);
    }

    knobEl.addEventListener("pointermove", onMove);
    knobEl.addEventListener("pointerup", onUp);
    knobEl.addEventListener("pointercancel", onUp);
  });

  knobEl.addEventListener(
    "wheel",
    (e) => {
      e.preventDefault();
      const n = getNorm();
      const step = e.shiftKey ? 0.005 : 0.02;
      const dir = e.deltaY > 0 ? -1 : 1;
      setFromNorm(n + dir * step);
    },
    { passive: false },
  );

  knobEl.addEventListener("dblclick", (e) => {
    e.preventDefault();
    ensureSelectedPad();
    bank.setParam(currentPad, param, meta.def);
    renderParam(param);
  });
}

knobEls.forEach(attachKnobInteraction);

// sequencer mock (unchanged)
const rows = document.querySelectorAll(".seqRow");
rows.forEach((rowEl) => {
  rowEl.innerHTML = "";
  for (let i = 0; i < 64; i++) {
    const step = document.createElement("div");
    step.className = "seqStep";
    if (i % 16 === 0) step.classList.add("bar");
    if (Math.random() < 0.08) step.classList.add("on");
    rowEl.appendChild(step);
  }
});

// init
const firstPad = padGrid.querySelector(".pad[data-pad]")?.dataset.pad;
if (firstPad) setActivePad(firstPad);
renderAllKnobs();
