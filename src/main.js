import RAPIER from "rapier";
import { PART_TYPES, JOB, SAVE_VERSION, starterBuild } from "./parts.js";
import { Simulation, STEP_DT } from "./sim.js";
import { templateDiary, moodFor, askOllama } from "./companion.js";
import { initEvolution } from "./evolution-ui.js";

const canvas = document.getElementById("game");
const ctx = canvas.getContext("2d");
const statusEl = document.getElementById("status");
const speechEl = document.getElementById("speech");
const diaryEl = document.getElementById("diary");
const faceEl = document.getElementById("face");
const moodLabel = document.getElementById("moodLabel");
const runBtn = document.getElementById("runBtn");
const nudgeBtn = document.getElementById("nudgeBtn");
const motorBtn = document.getElementById("motorBtn");
const askBtn = document.getElementById("askBtn");
const ropeBtn = document.getElementById("ropeBtn");
const nameInput = document.getElementById("companionName");
const modelInput = document.getElementById("ollamaModel");
const endpointInput = document.getElementById("ollamaEndpoint");

const VIEW = { xMin: -15, xMax: 15, yMin: -7.2, yMax: 7.0 };
const STORE = {
  build: "pocket-physics-lab:build",
  diary: "pocket-physics-lab:diary",
  name: "pocket-physics-lab:name",
  settings: "pocket-physics-lab:settings",
};

let build = loadBuild();
let diary = loadJson(STORE.diary, []);
let mode = "build"; // build | running | done
let sim = null;
let selectedId = null;
let tool = null; // part type to place, or "rope"
let ropeFirstId = null;
let drag = null;
let lastSummary = null;
let seenEvents = 0;
let idCounter = 100;

nameInput.value = localStorage.getItem(STORE.name) || "Pip";
const settings = loadJson(STORE.settings, {});
if (settings.model) modelInput.value = settings.model;
if (settings.endpoint) endpointInput.value = settings.endpoint;

function loadJson(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function loadBuild() {
  const saved = loadJson(STORE.build, null);
  if (saved && saved.version === SAVE_VERSION && Array.isArray(saved.parts)) {
    return saved;
  }
  return starterBuild();
}

function saveBuild() {
  localStorage.setItem(STORE.build, JSON.stringify(build));
}

function saveDiary() {
  localStorage.setItem(STORE.diary, JSON.stringify(diary.slice(0, 60)));
}

function companionName() {
  return nameInput.value.trim() || "Pip";
}

function say(text, mood = "curious") {
  speechEl.textContent = text;
  faceEl.dataset.mood = mood;
  moodLabel.textContent = `lab companion, ${mood}`;
}

// ---------- coordinates ----------
function scale() {
  return Math.min(
    canvas.width / (VIEW.xMax - VIEW.xMin),
    canvas.height / (VIEW.yMax - VIEW.yMin)
  );
}
function toScreen(x, y) {
  const s = scale();
  const cx = (VIEW.xMin + VIEW.xMax) / 2;
  const cy = (VIEW.yMin + VIEW.yMax) / 2;
  return {
    x: canvas.width / 2 + (x - cx) * s,
    y: canvas.height / 2 - (y - cy) * s,
  };
}
function toWorld(px, py) {
  const rect = canvas.getBoundingClientRect();
  const x = ((px - rect.left) / rect.width) * canvas.width;
  const y = ((py - rect.top) / rect.height) * canvas.height;
  const s = scale();
  const cx = (VIEW.xMin + VIEW.xMax) / 2;
  const cy = (VIEW.yMin + VIEW.yMax) / 2;
  return {
    x: cx + (x - canvas.width / 2) / s,
    y: cy - (y - canvas.height / 2) / s,
  };
}

// ---------- tray ----------
const tray = document.getElementById("tray");
for (const [type, def] of Object.entries(PART_TYPES)) {
  const btn = document.createElement("button");
  btn.textContent = def.label;
  btn.title = def.hint;
  btn.dataset.type = type;
  btn.addEventListener("click", () => {
    tool = tool === type ? null : type;
    ropeFirstId = null;
    refreshToolButtons();
    if (tool) say(`${def.label}: ${def.hint} Click the workshop to place it.`);
  });
  tray.appendChild(btn);
}
function refreshToolButtons() {
  for (const btn of tray.children) {
    btn.classList.toggle("active", btn.dataset.type === tool);
  }
  ropeBtn.classList.toggle("active", tool === "rope");
}
ropeBtn.addEventListener("click", () => {
  tool = tool === "rope" ? null : "rope";
  ropeFirstId = null;
  refreshToolButtons();
  if (tool) say("Rope: click one part, then another part to tie them together.");
});

// ---------- build editing ----------
function hitPart(w) {
  for (let i = build.parts.length - 1; i >= 0; i--) {
    const part = build.parts[i];
    const def = PART_TYPES[part.type];
    const dx = w.x - part.x;
    const dy = w.y - part.y;
    const c = Math.cos(-part.angle);
    const s = Math.sin(-part.angle);
    const lx = dx * c - dy * s;
    const ly = dx * s + dy * c;
    if (def.shape === "ball") {
      if (Math.hypot(lx, ly) <= def.radius + 0.12) return part;
    } else if (
      Math.abs(lx) <= def.width / 2 + 0.1 &&
      Math.abs(ly) <= def.height / 2 + 0.16
    ) {
      return part;
    }
  }
  return null;
}

canvas.addEventListener("pointerdown", (ev) => {
  if (mode !== "build") return;
  const w = toWorld(ev.clientX, ev.clientY);
  const hit = hitPart(w);

  if (tool === "rope") {
    if (!hit) return;
    if (!ropeFirstId) {
      ropeFirstId = hit.id;
      selectedId = hit.id;
      say("Rope tied to the first part. Click the second part.");
    } else if (hit.id !== ropeFirstId) {
      build.ropes.push({ a: ropeFirstId, b: hit.id });
      ropeFirstId = null;
      saveBuild();
      say("Rope tied. It will hold the distance between those parts, up to its snap limit.");
    }
    return;
  }

  if (hit) {
    selectedId = hit.id;
    drag = { id: hit.id, dx: hit.x - w.x, dy: hit.y - w.y };
    canvas.setPointerCapture(ev.pointerId);
    return;
  }

  if (tool && PART_TYPES[tool]) {
    const part = {
      id: `p${++idCounter}`,
      type: tool,
      x: Number(w.x.toFixed(2)),
      y: Number(w.y.toFixed(2)),
      angle: 0,
    };
    build.parts.push(part);
    selectedId = part.id;
    saveBuild();
  } else {
    selectedId = null;
  }
});

canvas.addEventListener("pointermove", (ev) => {
  if (!drag || mode !== "build") return;
  const w = toWorld(ev.clientX, ev.clientY);
  const part = build.parts.find((p) => p.id === drag.id);
  if (!part) return;
  part.x = Number((w.x + drag.dx).toFixed(2));
  part.y = Number((w.y + drag.dy).toFixed(2));
});

canvas.addEventListener("pointerup", () => {
  if (drag) saveBuild();
  drag = null;
});

function rotateSelected(step) {
  const part = build.parts.find((p) => p.id === selectedId);
  if (!part || mode !== "build") return;
  part.angle = Number((part.angle + step).toFixed(3));
  saveBuild();
}
document.getElementById("rotateBtn").addEventListener("click", () =>
  rotateSelected(Math.PI / 12)
);
document.getElementById("deleteBtn").addEventListener("click", deleteSelected);
function deleteSelected() {
  if (!selectedId || mode !== "build") return;
  build.parts = build.parts.filter((p) => p.id !== selectedId);
  build.ropes = build.ropes.filter(
    (r) => r.a !== selectedId && r.b !== selectedId
  );
  selectedId = null;
  saveBuild();
}
document.getElementById("clearBtn").addEventListener("click", () => {
  if (mode !== "build") return;
  build = { version: SAVE_VERSION, parts: [], ropes: [] };
  selectedId = null;
  saveBuild();
  say("Workshop cleared. Blank bench, same gap. What is the plan?");
});

window.addEventListener("keydown", (ev) => {
  if (ev.target.tagName === "INPUT") return;
  if (ev.code === "Space") {
    ev.preventDefault();
    if (mode === "running" && sim) sim.nudgeCrate();
  } else if (ev.key === "q" || ev.key === "Q") rotateSelected(Math.PI / 12);
  else if (ev.key === "e" || ev.key === "E") rotateSelected(-Math.PI / 12);
  else if (ev.key === "Delete" || ev.key === "Backspace") deleteSelected();
});

// ---------- run control ----------
runBtn.addEventListener("click", () => {
  if (mode === "build") startRun();
  else backToBuild();
});
nudgeBtn.addEventListener("click", () => sim && sim.nudgeCrate());
motorBtn.addEventListener("click", () => sim && sim.reverseMotors());

function startRun() {
  sim = new Simulation(RAPIER, build);
  mode = "running";
  seenEvents = 0;
  lastSummary = null;
  runBtn.textContent = "Stop run";
  nudgeBtn.disabled = false;
  motorBtn.disabled = false;
  askBtn.disabled = true;
  say("Running. Watch the beam color: green is calm, red is close to snapping.", "thinking");
}

function backToBuild() {
  if (mode === "running" && sim && !sim.outcome) {
    sim.stopByUser();
    finishRun();
  }
  mode = "build";
  sim = null;
  runBtn.textContent = "Run";
  nudgeBtn.disabled = true;
  motorBtn.disabled = true;
  statusEl.textContent = "Build mode";
}

function finishRun() {
  lastSummary = sim.summary();
  const entry = {
    at: new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }),
    text: templateDiary(lastSummary),
    summary: lastSummary,
  };
  diary.unshift(entry);
  saveDiary();
  renderDiary();
  say(entry.text, moodFor(lastSummary));
  askBtn.disabled = false;
  nudgeBtn.disabled = true;
  motorBtn.disabled = true;
  runBtn.textContent = "Back to build";
  mode = "done";
}

askBtn.addEventListener("click", async () => {
  if (!lastSummary) return;
  askBtn.disabled = true;
  say(`Asking ${modelInput.value} on this machine. Small models think slow, give it a moment.`, "thinking");
  localStorage.setItem(
    STORE.settings,
    JSON.stringify({ model: modelInput.value, endpoint: endpointInput.value })
  );
  try {
    const text = await askOllama({
      endpoint: endpointInput.value,
      model: modelInput.value,
      summary: lastSummary,
      companionName: companionName(),
    });
    say(text, moodFor(lastSummary));
    diary.unshift({
      at: new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }),
      text,
      summary: lastSummary,
      via: modelInput.value,
    });
    saveDiary();
    renderDiary();
  } catch (err) {
    say(
      `Could not reach Ollama at ${endpointInput.value} (${err.message}). The template diary entry still stands. Check Ollama is running, then try again.`,
      "worried"
    );
  } finally {
    askBtn.disabled = false;
  }
});

nameInput.addEventListener("change", () => {
  localStorage.setItem(STORE.name, companionName());
});

function renderDiary() {
  if (!diary.length) {
    diaryEl.innerHTML =
      '<div class="empty">No runs yet. The diary writes itself from measured run facts.</div>';
    return;
  }
  diaryEl.innerHTML = "";
  for (const entry of diary.slice(0, 20)) {
    const div = document.createElement("div");
    div.className = "entry";
    const meta = document.createElement("div");
    meta.className = "meta";
    meta.textContent = `${entry.at}${entry.via ? `, via ${entry.via}` : ", measured facts"}`;
    const body = document.createElement("div");
    body.textContent = entry.text;
    div.append(meta, body);
    diaryEl.appendChild(div);
  }
}

// ---------- rendering ----------
function stressColor(base, ratio) {
  if (ratio <= 0.02) return base;
  const t = Math.min(1, ratio);
  const r = Math.round(120 + 135 * t);
  const g = Math.round(190 - 120 * t);
  const b = Math.round(90 - 50 * t);
  return `rgb(${r},${g},${b})`;
}

function drawBox(x, y, width, height, angle, fill, stroke) {
  const s = scale();
  const p = toScreen(x, y);
  ctx.save();
  ctx.translate(p.x, p.y);
  ctx.rotate(-angle);
  ctx.fillStyle = fill;
  ctx.strokeStyle = stroke || "rgba(0,0,0,0.45)";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.rect((-width / 2) * s, (-height / 2) * s, width * s, height * s);
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

function draw() {
  const s = scale();
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  // backdrop grid, 1m
  ctx.strokeStyle = "rgba(255,255,255,0.045)";
  ctx.lineWidth = 1;
  for (let x = Math.ceil(VIEW.xMin); x <= VIEW.xMax; x++) {
    const a = toScreen(x, VIEW.yMin);
    const b = toScreen(x, VIEW.yMax);
    ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
  }
  for (let y = Math.ceil(VIEW.yMin); y <= VIEW.yMax; y++) {
    const a = toScreen(VIEW.xMin, y);
    const b = toScreen(VIEW.xMax, y);
    ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
  }

  // platforms and pit
  for (const plat of JOB.platforms) {
    drawBox(plat.x, plat.y, plat.width, plat.height, 0, "#39424f", "#4a5568");
  }
  const pitLabel = toScreen(0, -5.4);
  ctx.fillStyle = "rgba(232,228,218,0.35)";
  ctx.font = "13px system-ui";
  ctx.textAlign = "center";
  ctx.fillText("the pit", pitLabel.x, pitLabel.y);

  // goal pad
  const goal = toScreen(6.4, 0.06);
  ctx.fillStyle = "rgba(127,176,105,0.85)";
  ctx.fillRect(goal.x - 1.1 * s, goal.y - 3, 2.2 * s, 5);
  ctx.fillStyle = "#a9cf9b";
  ctx.fillText("goal pad", goal.x, goal.y - 10);

  const parts = sim ? sim.partTransforms() : build.parts;
  const byId = new Map(parts.map((p) => [p.id, p]));

  // ropes
  ctx.strokeStyle = "#d8cfb8";
  ctx.lineWidth = 2;
  ctx.setLineDash([5, 4]);
  for (const rope of build.ropes) {
    const a = byId.get(rope.a);
    const b = byId.get(rope.b);
    if (!a || !b) continue;
    const pa = toScreen(a.x, a.y);
    const pb = toScreen(b.x, b.y);
    ctx.beginPath(); ctx.moveTo(pa.x, pa.y); ctx.lineTo(pb.x, pb.y); ctx.stroke();
  }
  ctx.setLineDash([]);

  // parts
  for (const part of parts) {
    const def = PART_TYPES[part.type];
    const ratio = sim ? sim.partStress.get(part.id) || 0 : 0;
    const fill = stressColor(def.color, ratio);
    if (def.shape === "ball") {
      const p = toScreen(part.x, part.y);
      ctx.beginPath();
      ctx.arc(p.x, p.y, def.radius * s, 0, Math.PI * 2);
      ctx.fillStyle = fill;
      ctx.fill();
      ctx.strokeStyle = "rgba(0,0,0,0.5)";
      ctx.stroke();
      // spoke so rotation reads
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(
        p.x + Math.cos(-part.angle) * def.radius * s,
        p.y + Math.sin(-part.angle) * def.radius * s
      );
      ctx.strokeStyle = "rgba(0,0,0,0.65)";
      ctx.lineWidth = 3;
      ctx.stroke();
      ctx.lineWidth = 1.5;
    } else {
      drawBox(part.x, part.y, def.width, def.height, part.angle, fill);
    }
    if (mode === "build" && part.id === selectedId) {
      const p = toScreen(part.x, part.y);
      ctx.strokeStyle = "#e0a458";
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.arc(p.x, p.y, 0.75 * s, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }

  // crate
  const crate = sim
    ? sim.crateTransform()
    : { x: JOB.crateStart.x, y: JOB.crateStart.y, angle: 0 };
  drawBox(crate.x, crate.y, JOB.crateSize, JOB.crateSize, crate.angle, "#a9743f", "#6e4a26");
  const cp = toScreen(crate.x, crate.y);
  ctx.strokeStyle = "rgba(60,38,18,0.8)";
  ctx.beginPath();
  ctx.moveTo(cp.x - 0.4 * s, cp.y - 0.4 * s);
  ctx.lineTo(cp.x + 0.4 * s, cp.y + 0.4 * s);
  ctx.moveTo(cp.x + 0.4 * s, cp.y - 0.4 * s);
  ctx.lineTo(cp.x - 0.4 * s, cp.y + 0.4 * s);
  ctx.stroke();
}

// ---------- main loop ----------
let lastFrame = performance.now();
let accumulator = 0;
function frame(now) {
  const elapsed = Math.min(0.1, (now - lastFrame) / 1000);
  lastFrame = now;
  if (mode === "running" && sim) {
    accumulator += elapsed;
    let steps = 0;
    while (accumulator >= STEP_DT && steps < 10) {
      sim.step();
      accumulator -= STEP_DT;
      steps++;
      if (sim.outcome) break;
    }
    // live companion reactions from the event log
    for (; seenEvents < sim.events.length; seenEvents++) {
      const ev = sim.events[seenEvents];
      if (ev.kind === "joint_break") {
        say(
          `Snap. The ${ev.detail.between.join(" to ")} joint just let go at ${ev.t}s.`,
          "alarmed"
        );
      }
    }
    const summary = sim.summary();
    statusEl.textContent = `t=${summary.seconds}s, peak stress ${summary.peakStressPercent}%, crate x=${summary.crateX}`;
    if (sim.outcome) finishRun();
  }
  draw();
  requestAnimationFrame(frame);
}

function addDiaryEntry(text, via = null) {
  diary.unshift({
    at: new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }),
    text,
    via,
  });
  saveDiary();
  renderDiary();
}

// ----- mode tabs -----
const evolution = initEvolution({
  say,
  addDiary: (text) => addDiaryEntry(text),
  setStatus: (text) => {
    statusEl.textContent = text;
  },
});
const tabMachines = document.getElementById("tabMachines");
const tabEvolution = document.getElementById("tabEvolution");
const machineStage = document.getElementById("machineStage");
const evoStage = document.getElementById("evoStage");
const jobLabel = document.getElementById("jobLabel");
tabMachines.addEventListener("click", () => {
  tabMachines.classList.add("active");
  tabEvolution.classList.remove("active");
  machineStage.hidden = false;
  evoStage.hidden = true;
  jobLabel.textContent = "Job: get the crate across the gap";
  evolution.hide();
  statusEl.textContent = mode === "build" ? "Build mode" : "Machine run";
});
tabEvolution.addEventListener("click", () => {
  tabEvolution.classList.add("active");
  tabMachines.classList.remove("active");
  machineStage.hidden = true;
  evoStage.hidden = false;
  jobLabel.textContent = "Evolution lab: breed little guys that walk, then fly";
  evolution.show();
  say(
    "Evolution lab. Forty little guys, muscles on rhythms, selection does the teaching. Pick Walk or Fly, press Run generations, or draw your own guy first."
  );
});

renderDiary();
RAPIER.init().then(() => {
  statusEl.textContent = "Build mode";
  requestAnimationFrame(frame);
});
