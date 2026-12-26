// Evolution mode UI: population view, fitness graph, creature editor.
// The solver and breeding live in evolution.js. This file only draws,
// takes input, and reports measured generation facts to the companion.

import {
  Evolution,
  CreatureSim,
  PRESETS,
  cloneGenome,
  makeRng,
  RUN_SECONDS,
  EVO_DT,
} from "./evolution.js";

export function initEvolution({ say, addDiary, setStatus }) {
  const canvas = document.getElementById("evoGame");
  const ctx = canvas.getContext("2d");
  const graph = document.getElementById("evoGraph");
  const gtx = graph.getContext("2d");
  const statsEl = document.getElementById("evoStats");
  const taskSel = document.getElementById("evoTask");
  const presetSel = document.getElementById("evoPreset");
  const speedSel = document.getElementById("evoSpeed");
  const mutationInput = document.getElementById("evoMutation");
  const runBtn = document.getElementById("evoRun");
  const seedBtn = document.getElementById("evoSeed");
  const editBtn = document.getElementById("evoEdit");

  let visible = false;
  let running = false;
  let editing = false;
  let seedCounter = 7;
  let evo = null;
  let sims = [];
  let editorGenome = null;
  let connectFrom = null;
  let dragNode = null;
  let downPos = null;
  let lastDiaryGen = -10;

  function newPopulation(quiet = false) {
    evo = new Evolution({
      task: taskSel.value,
      preset: presetSel.value,
      seed: seedCounter++,
      mutationRate: Number(mutationInput.value) / 100,
    });
    lastDiaryGen = -10;
    startLiveGeneration();
    drawGraph();
    updateStats();
    if (!quiet) say(
      taskSel.value === "fly"
        ? "Forty little guys, dropped in the air. Fitness is distance, height, and airtime. Watch who figures out flapping."
        : "Forty little guys, flat ground, eight seconds each. Fitness is distance traveled. Nobody told them how to walk."
    );
  }

  function startLiveGeneration() {
    sims = evo.population.map((g) => new CreatureSim(g, evo.task));
  }

  function finishLiveGeneration() {
    const scored = sims.map((sim, i) => {
      const metrics = sim.metrics();
      return { genome: evo.population[i], fitness: metrics.fitness, metrics };
    });
    const result = evo.breed(scored);
    reportGeneration(result);
    startLiveGeneration();
    drawGraph();
    updateStats();
  }

  function reportGeneration({ best, avg, isRecord }) {
    const gen = evo.generation - 1;
    const unit = evo.task === "fly" ? "fitness" : "m";
    if (isRecord && gen >= 2 && gen - lastDiaryGen >= 3) {
      lastDiaryGen = gen;
      const text =
        evo.task === "fly"
          ? `Generation ${gen}: new flight record. Best guy traveled ${best.metrics.distance}m, stayed airborne ${best.metrics.airtime}s, peaked at ${best.metrics.maxHeight}m. Population average fitness ${avg.toFixed(1)}.`
          : `Generation ${gen}: new distance record, ${best.metrics.distance}m in ${RUN_SECONDS}s. Population average ${avg.toFixed(1)}m. The shape is learning something.`;
      addDiary(text);
      say(text, "proud");
    } else if (gen > 0 && gen % 10 === 0 && gen - lastDiaryGen >= 10) {
      lastDiaryGen = gen;
      const text = `Generation ${gen} done. Best ${best.fitness.toFixed(1)}${unit}, average ${avg.toFixed(1)}${unit}, all-time best ${evo.bestEver.fitness.toFixed(1)}${unit} from generation ${evo.bestEver.generation}.`;
      addDiary(text);
      say(text, "thinking");
    }
  }

  function updateStats() {
    const last = evo.history[evo.history.length - 1];
    const record = evo.bestEver
      ? ` Record ${evo.bestEver.fitness.toFixed(1)} at generation ${evo.bestEver.generation}.`
      : "";
    statsEl.textContent = last
      ? `Generation ${evo.generation} running. Last generation best ${last.best}, average ${last.avg}.${record}`
      : `Generation 0 running. Best and average fitness per generation.${record}`;
    setStatus(
      `Evolution, ${evo.task}, generation ${evo.generation}${running ? "" : ", paused"}`
    );
  }

  function drawGraph() {
    const w = graph.width;
    const h = graph.height;
    gtx.clearRect(0, 0, w, h);
    const hist = evo.history;
    if (hist.length < 2) {
      gtx.fillStyle = "rgba(232,228,218,0.4)";
      gtx.font = "12px system-ui";
      gtx.fillText("Fitness graph fills in as generations finish.", 8, 20);
      return;
    }
    const maxV = Math.max(...hist.map((x) => x.best), 1);
    const minV = Math.min(...hist.map((x) => x.avg), 0);
    const px = (i) => 6 + (i / (hist.length - 1)) * (w - 12);
    const py = (v) => h - 8 - ((v - minV) / Math.max(1, maxV - minV)) * (h - 18);
    const line = (key, color) => {
      gtx.strokeStyle = color;
      gtx.lineWidth = 2;
      gtx.beginPath();
      hist.forEach((x, i) => {
        if (i === 0) gtx.moveTo(px(i), py(x[key]));
        else gtx.lineTo(px(i), py(x[key]));
      });
      gtx.stroke();
    };
    line("avg", "#5b7a99");
    line("best", "#e0a458");
    gtx.fillStyle = "#e0a458";
    gtx.font = "11px system-ui";
    gtx.fillText(`best ${hist[hist.length - 1].best}`, 8, 14);
    gtx.fillStyle = "#8fb0cc";
    gtx.fillText(`avg ${hist[hist.length - 1].avg}`, 90, 14);
  }

  // ----- rendering -----
  const VIEW_WIDTH_M = 16;
  function viewScale() {
    return canvas.width / VIEW_WIDTH_M;
  }
  function cameraX() {
    if (!sims.length) return 4;
    const centers = sims.map((s) => s.center().x).sort((a, b) => a - b);
    const median = centers[Math.floor(centers.length / 2)];
    return Math.max(4, median + 2);
  }
  function toScreen(x, y, camX) {
    const s = viewScale();
    return {
      x: canvas.width / 2 + (x - camX) * s,
      y: canvas.height - 72 - y * s,
    };
  }

  function drawCreature(sim, camX, style) {
    const s = viewScale();
    sim.genome.links.forEach((l, i) => {
      const a = toScreen(sim.points[l.a].x, sim.points[l.a].y, camX);
      const b = toScreen(sim.points[l.b].x, sim.points[l.b].y, camX);
      ctx.strokeStyle =
        l.kind === "muscle" ? style.muscle : style.bone;
      ctx.lineWidth = l.kind === "muscle" ? style.width + 1 : style.width;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
      void i;
    });
    for (const p of sim.points) {
      const sp = toScreen(p.x, p.y, camX);
      ctx.beginPath();
      ctx.arc(sp.x, sp.y, Math.max(2.5, 0.11 * s), 0, Math.PI * 2);
      ctx.fillStyle = style.node;
      ctx.fill();
    }
  }

  function draw() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (editing) return drawEditor();
    const camX = cameraX();
    const s = viewScale();

    // ground and distance markers
    const groundY = toScreen(0, 0, camX).y;
    ctx.fillStyle = "#39424f";
    ctx.fillRect(0, groundY, canvas.width, canvas.height - groundY);
    ctx.strokeStyle = "rgba(255,255,255,0.16)";
    ctx.fillStyle = "rgba(232,228,218,0.55)";
    ctx.font = "12px system-ui";
    ctx.textAlign = "center";
    const startM = Math.floor(camX - VIEW_WIDTH_M / 2);
    for (let m = startM; m < camX + VIEW_WIDTH_M / 2; m++) {
      if (m < 0) continue;
      const p = toScreen(m, 0, camX);
      ctx.beginPath();
      ctx.moveTo(p.x, groundY);
      ctx.lineTo(p.x, groundY + (m % 5 === 0 ? 14 : 7));
      ctx.stroke();
      if (m % 5 === 0) ctx.fillText(`${m}m`, p.x, groundY + 30);
    }
    // start line
    const start = toScreen(0, 0, camX);
    ctx.strokeStyle = "rgba(224,164,88,0.7)";
    ctx.beginPath();
    ctx.moveTo(start.x, groundY);
    ctx.lineTo(start.x, groundY - 4.4 * s);
    ctx.stroke();

    let leader = null;
    let leaderX = -Infinity;
    for (const sim of sims) {
      const cx = sim.center().x;
      if (cx > leaderX) {
        leaderX = cx;
        leader = sim;
      }
    }
    for (const sim of sims) {
      if (sim === leader) continue;
      drawCreature(sim, camX, {
        muscle: "rgba(224,140,90,0.28)",
        bone: "rgba(160,175,195,0.28)",
        node: "rgba(200,210,225,0.35)",
        width: 2,
      });
    }
    if (leader) {
      drawCreature(leader, camX, {
        muscle: "#e08c5a",
        bone: "#c8d2e1",
        node: "#e0a458",
        width: 3.5,
      });
      const c = leader.center();
      const p = toScreen(c.x, c.y + 0.75, camX);
      ctx.fillStyle = "#e0a458";
      ctx.font = "bold 13px system-ui";
      ctx.fillText(`leader ${c.x.toFixed(1)}m`, p.x, p.y);
    }

    ctx.fillStyle = "rgba(232,228,218,0.75)";
    ctx.font = "13px system-ui";
    ctx.textAlign = "left";
    const t = sims.length ? sims[0].t : 0;
    ctx.fillText(
      `Generation ${evo.generation}, ${evo.task}, t=${t.toFixed(1)}s of ${RUN_SECONDS}s, population ${sims.length}`,
      12,
      22
    );
  }

  // ----- editor -----
  const EDIT_SCALE = 190;
  function editorToScreen(node) {
    return {
      x: canvas.width / 2 + (node.x - 0.8) * EDIT_SCALE,
      y: canvas.height / 2 - (node.y - 0.5) * EDIT_SCALE,
    };
  }
  function screenToEditor(px, py) {
    const rect = canvas.getBoundingClientRect();
    const x = ((px - rect.left) / rect.width) * canvas.width;
    const y = ((py - rect.top) / rect.height) * canvas.height;
    return {
      x: 0.8 + (x - canvas.width / 2) / EDIT_SCALE,
      y: 0.5 - (y - canvas.height / 2) / EDIT_SCALE,
      sx: x,
      sy: y,
    };
  }
  function drawEditor() {
    ctx.fillStyle = "rgba(232,228,218,0.8)";
    ctx.font = "14px system-ui";
    ctx.textAlign = "left";
    ctx.fillText(
      "Drawing your guy. Click empty space: add node. Click two nodes: connect or remove a muscle. Drag: shape him.",
      12,
      24
    );
    for (const l of editorGenome.links) {
      const a = editorToScreen(editorGenome.nodes[l.a]);
      const b = editorToScreen(editorGenome.nodes[l.b]);
      ctx.strokeStyle = l.kind === "muscle" ? "#e08c5a" : "#c8d2e1";
      ctx.lineWidth = l.kind === "muscle" ? 5 : 3;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }
    editorGenome.nodes.forEach((node, i) => {
      const p = editorToScreen(node);
      ctx.beginPath();
      ctx.arc(p.x, p.y, 13, 0, Math.PI * 2);
      ctx.fillStyle = i === connectFrom ? "#7fb069" : "#e0a458";
      ctx.fill();
      ctx.fillStyle = "#1a1409";
      ctx.font = "bold 12px system-ui";
      ctx.textAlign = "center";
      ctx.fillText(String(i), p.x, p.y + 4);
    });
  }

  canvas.addEventListener("pointerdown", (ev) => {
    if (!editing) return;
    const pos = screenToEditor(ev.clientX, ev.clientY);
    downPos = pos;
    const hit = editorGenome.nodes.findIndex((node) => {
      const p = editorToScreen(node);
      return Math.hypot(p.x - pos.sx, p.y - pos.sy) <= 18;
    });
    if (hit >= 0) {
      dragNode = hit;
      canvas.setPointerCapture(ev.pointerId);
    }
  });
  canvas.addEventListener("pointermove", (ev) => {
    if (!editing || dragNode === null) return;
    const pos = screenToEditor(ev.clientX, ev.clientY);
    editorGenome.nodes[dragNode].x = Number(pos.x.toFixed(2));
    editorGenome.nodes[dragNode].y = Number(pos.y.toFixed(2));
  });
  canvas.addEventListener("pointerup", (ev) => {
    if (!editing) return;
    const pos = screenToEditor(ev.clientX, ev.clientY);
    const moved = downPos
      ? Math.hypot(pos.sx - downPos.sx, pos.sy - downPos.sy)
      : 99;
    if (moved < 6) {
      const hit = editorGenome.nodes.findIndex((node) => {
        const p = editorToScreen(node);
        return Math.hypot(p.x - pos.sx, p.y - pos.sy) <= 18;
      });
      if (hit >= 0) {
        if (connectFrom === null) {
          connectFrom = hit;
        } else if (connectFrom !== hit) {
          const existing = editorGenome.links.findIndex(
            (l) =>
              (l.a === connectFrom && l.b === hit) ||
              (l.a === hit && l.b === connectFrom)
          );
          if (existing >= 0) editorGenome.links.splice(existing, 1);
          else {
            editorGenome.links.push({
              a: Math.min(connectFrom, hit),
              b: Math.max(connectFrom, hit),
              kind: "muscle",
              amp: 0.28,
              freq: 1.6,
              phase: Math.random() * Math.PI * 2,
            });
          }
          connectFrom = null;
        }
      } else if (editorGenome.nodes.length < 10) {
        editorGenome.nodes.push({
          x: Number(pos.x.toFixed(2)),
          y: Number(pos.y.toFixed(2)),
        });
      }
    }
    dragNode = null;
    downPos = null;
  });

  // ----- controls -----
  runBtn.addEventListener("click", () => {
    running = !running;
    runBtn.textContent = running ? "Pause" : "Run generations";
    updateStats();
  });
  document.getElementById("evoFast").addEventListener("click", () => {
    const wasRunning = running;
    running = false;
    let last = null;
    for (let i = 0; i < 10; i++) {
      last = evo.runGenerationHeadless();
      reportGeneration(last);
    }
    startLiveGeneration();
    drawGraph();
    updateStats();
    running = wasRunning;
    say(
      `Fast-forwarded to generation ${evo.generation}. Best ${last.best.fitness.toFixed(1)}, average ${last.avg.toFixed(1)}. Record holder is from generation ${evo.bestEver.generation}.`,
      "thinking"
    );
  });
  document.getElementById("evoReset").addEventListener("click", () => newPopulation());
  taskSel.addEventListener("change", () => newPopulation());
  presetSel.addEventListener("change", () => newPopulation());
  mutationInput.addEventListener("input", () => {
    evo.mutationRate = Number(mutationInput.value) / 100;
  });
  editBtn.addEventListener("click", () => {
    editing = !editing;
    editBtn.classList.toggle("active", editing);
    seedBtn.disabled = !editing;
    if (editing) {
      running = false;
      runBtn.textContent = "Run generations";
      editorGenome = evo.bestEver
        ? cloneGenome(evo.bestEver.genome)
        : PRESETS[presetSel.value](makeRng(99));
      connectFrom = null;
      say(
        "That is the current champion's body. Reshape him, add nodes, rewire muscles, then seed a whole population from your design."
      );
    }
  });
  seedBtn.addEventListener("click", () => {
    if (editorGenome.nodes.length < 3 || editorGenome.links.length < 2) {
      say("He needs at least 3 nodes and 2 muscles before he counts as a guy.", "worried");
      return;
    }
    evo.seedFrom(editorGenome);
    lastDiaryGen = -10;
    editing = false;
    editBtn.classList.remove("active");
    seedBtn.disabled = true;
    startLiveGeneration();
    drawGraph();
    updateStats();
    say(
      "Population seeded from your guy: him exact, plus 39 mutated copies. Press Run generations and see if his kids improve on him.",
      "proud"
    );
  });
  document.getElementById("evoExport").addEventListener("click", () => {
    const genome = evo.bestEver ? evo.bestEver.genome : evo.population[0];
    const blob = new Blob([JSON.stringify(genome, null, 2)], {
      type: "application/json",
    });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `pocket-physics-lab-champion-${evo.task}-gen${evo.bestEver ? evo.bestEver.generation : 0}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
    say("Champion genome exported as JSON. Send him to Landon and see if his guys can beat yours.");
  });

  let lastFrameAt = performance.now();
  let stepDebt = 0;
  function frame(now) {
    const elapsed = Math.min(0.25, (now - lastFrameAt) / 1000);
    lastFrameAt = now;
    if (visible) {
      if (running && !editing) {
        stepDebt += (elapsed * Number(speedSel.value)) / EVO_DT;
        const steps = Math.min(96, Math.floor(stepDebt));
        stepDebt -= steps;
        for (let i = 0; i < steps; i++) {
          for (const sim of sims) sim.step();
          if (sims.length && sims[0].t >= RUN_SECONDS) {
            finishLiveGeneration();
            break;
          }
        }
      }
      draw();
    }
    requestAnimationFrame(frame);
  }

  newPopulation(true);
  requestAnimationFrame(frame);

  return {
    show() {
      visible = true;
      updateStats();
    },
    hide() {
      visible = false;
      running = false;
      runBtn.textContent = "Run generations";
    },
  };
}
