// Headless physics checks. Run: npm test
// These prove the simulation loop, joint stress, breaking, and the job
// outcome detection without a browser.

import RAPIER from "@dimforge/rapier2d-compat";
import { Simulation, STEP_DT } from "../src/sim.js";
import { starterBuild } from "../src/parts.js";

await RAPIER.init();

function run(build, { seconds = 20, nudgeEvery = 2.2 } = {}) {
  const sim = new Simulation(RAPIER, build);
  let nextNudge = nudgeEvery > 100 ? Infinity : 0.4;
  const totalSteps = Math.round(seconds / STEP_DT);
  for (let i = 0; i < totalSteps && !sim.outcome; i++) {
    if (sim.time >= nextNudge) {
      sim.nudgeCrate();
      nextNudge += nudgeEvery;
    }
    sim.step();
  }
  if (!sim.outcome) sim.stopByUser();
  return sim;
}

let failures = 0;
function check(name, condition, detail) {
  console.log(`${condition ? "PASS" : "FAIL"} ${name} ${detail || ""}`);
  if (!condition) failures++;
}

// 1. Starter bridge is missing its middle: crate must not reach the goal.
{
  const sim = run(starterBuild());
  const s = sim.summary();
  check("starter bridge does not win", s.outcome !== "goal", JSON.stringify(s));
}

// 2. Completed three-beam bridge: crate crosses to the goal pad.
{
  const build = {
    version: 1,
    parts: [
      { id: "p1", type: "beam", x: -2.6, y: 0.06, angle: 0 },
      { id: "p2", type: "beam", x: 0, y: 0.06, angle: 0 },
      { id: "p3", type: "beam", x: 2.6, y: 0.06, angle: 0 },
    ],
    ropes: [],
  };
  const sim = run(build);
  const s = sim.summary();
  check("full bridge reaches goal", s.outcome === "goal", JSON.stringify(s));
  check("full bridge peak stress sane", s.peakStressPercent > 0 && s.peakStressPercent < 100, `peak=${s.peakStressPercent}%`);
}

// 3. Overloaded cantilever snaps a joint and logs the break.
{
  const build = {
    version: 1,
    parts: [
      { id: "a1", type: "anchor", x: -6, y: 3, angle: 0 },
      { id: "p1", type: "beam", x: -4.9, y: 3, angle: 0 },
      { id: "p2", type: "beam", x: -2.4, y: 3, angle: 0 },
      { id: "w1", type: "weight", x: -1.2, y: 3.6, angle: 0 },
      { id: "w2", type: "weight", x: -1.2, y: 4.3, angle: 0 },
      { id: "w3", type: "weight", x: -1.2, y: 5.0, angle: 0 },
    ],
    ropes: [],
  };
  const sim = run(build, { seconds: 6, nudgeEvery: 999 });
  const s = sim.summary();
  check("overload snaps a joint", s.breaks >= 1, JSON.stringify(s));
}

// 4. Determinism: same build twice, same summary.
{
  const build = starterBuild();
  const a = run(build).summary();
  const b = run(build).summary();
  check(
    "deterministic rerun",
    JSON.stringify(a) === JSON.stringify(b),
    `${JSON.stringify(a)} vs ${JSON.stringify(b)}`
  );
}

if (failures) {
  console.error(`${failures} check(s) failed`);
  process.exit(1);
}
console.log("All simulation checks passed.");
