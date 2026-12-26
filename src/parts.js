// Part definitions are data, not code paths. Adding a part later means
// adding one entry here plus, only if it needs a new physics behavior,
// one case in sim.js. Domains that arrive later (electricity, water,
// heat) register their own part types the same way.

export const SAVE_VERSION = 1;

export const PART_TYPES = {
  beam: {
    label: "Beam",
    shape: "box",
    width: 2.6,
    height: 0.18,
    density: 1.4,
    friction: 0.9,
    color: "#c98f4e",
    jointKind: "spring",
    hint: "Bridges and levers. Ends pin to nearby parts.",
  },
  wheel: {
    label: "Wheel",
    shape: "ball",
    radius: 0.36,
    density: 1.1,
    friction: 1.2,
    color: "#5b7a99",
    jointKind: "revolute",
    hint: "Pins to a beam it overlaps. Rolls freely.",
  },
  motor: {
    label: "Motor wheel",
    shape: "ball",
    radius: 0.36,
    density: 1.3,
    friction: 1.4,
    color: "#b5524a",
    jointKind: "revolute",
    motorSpeed: -7, // rad/s, negative rolls right in screen space
    hint: "Pins to a beam it overlaps. Drives itself.",
  },
  weight: {
    label: "Weight",
    shape: "box",
    width: 0.62,
    height: 0.62,
    density: 4.5,
    friction: 0.8,
    color: "#6e6e7a",
    jointKind: "spring",
    hint: "Heavy block. Counterweights and wrecking balls.",
  },
  anchor: {
    label: "Anchor",
    shape: "box",
    width: 0.5,
    height: 0.5,
    density: 0,
    friction: 1.0,
    color: "#3f4a3a",
    jointKind: "spring",
    fixed: true,
    hint: "Bolted in place. Pin beams to it.",
  },
};

// The job scene. Later jobs become data entries like this one.
export const JOB = {
  id: "crate-across-the-gap",
  title: "Get the crate across the gap",
  crateStart: { x: -6.2, y: 0.45 },
  crateSize: 0.8,
  goal: { xMin: 5.0, yMin: -0.6, yMax: 2.4 },
  pitY: -4.6,
  timeLimitSec: 45,
  platforms: [
    { x: -8.5, y: -0.5, width: 11, height: 1 }, // left, top at y=0, edge at x=-3
    { x: 8.5, y: -0.5, width: 11, height: 1 }, // right, top at y=0, edge at x=3
    { x: 0, y: -6.4, width: 30, height: 0.8 }, // pit floor, top at y=-6
  ],
};

// Starter build: a bridge with its middle missing, so the first run
// teaches the loop by failing in a readable way.
export function starterBuild() {
  return {
    version: SAVE_VERSION,
    parts: [
      { id: "p1", type: "beam", x: -2.6, y: 0.06, angle: 0.03 },
      { id: "p2", type: "beam", x: 2.6, y: 0.06, angle: -0.03 },
    ],
    ropes: [],
  };
}

export function partMass(type) {
  const def = PART_TYPES[type];
  if (def.fixed) return Infinity;
  const area =
    def.shape === "ball"
      ? Math.PI * def.radius * def.radius
      : def.width * def.height;
  return area * def.density;
}
