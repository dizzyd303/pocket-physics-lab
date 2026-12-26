// Headless evolution checks. Run: npm test
// Proves selection actually improves creatures on both tasks, and that
// a seeded run replays identically.

import { Evolution, evaluateGenome, PRESETS, makeRng } from "../src/evolution.js";

let failures = 0;
function check(name, condition, detail) {
  console.log(`${condition ? "PASS" : "FAIL"} ${name} ${detail || ""}`);
  if (!condition) failures++;
}

for (const task of ["walk", "fly"]) {
  const evo = new Evolution({ task, preset: "random", seed: 7 });
  let first;
  let last;
  for (let g = 0; g < 30; g++) {
    const r = evo.runGenerationHeadless();
    if (g === 0) first = r;
    last = r;
  }
  check(
    `${task} evolution improves best fitness`,
    last.best.fitness > first.best.fitness * 1.8,
    `gen0=${first.best.fitness.toFixed(2)} gen29=${last.best.fitness.toFixed(2)} avg=${last.avg.toFixed(2)}`
  );
  check(
    `${task} champion metrics recorded`,
    evo.bestEver && evo.bestEver.metrics.distance > 3,
    JSON.stringify(evo.bestEver.metrics)
  );
}

// Determinism: same seed, same history.
{
  const run = () => {
    const evo = new Evolution({ task: "walk", preset: "quadruped", seed: 42 });
    for (let g = 0; g < 12; g++) evo.runGenerationHeadless();
    return JSON.stringify(evo.history);
  };
  check("seeded evolution replays identically", run() === run());
}

// Every preset evaluates to a finite fitness on both tasks.
for (const [name, make] of Object.entries(PRESETS)) {
  for (const task of ["walk", "fly"]) {
    const m = evaluateGenome(make(makeRng(3)), task);
    check(`preset ${name} finite on ${task}`, Number.isFinite(m.fitness), JSON.stringify(m));
  }
}

if (failures) {
  console.error(`${failures} check(s) failed`);
  process.exit(1);
}
console.log("All evolution checks passed.");
