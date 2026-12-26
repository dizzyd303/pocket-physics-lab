// Evolution lab core. Creatures are nodes joined by bones and muscles.
// A genome carries body shape plus each muscle's rhythm (amplitude,
// frequency, phase). That rhythm is the creature's whole brain: nobody
// programs a walk or a flap, selection finds rhythms that move.
//
// Physics is a small verlet solver, nodes and distance constraints,
// because a population of 40 creatures has to run at once on a laptop
// with no GPU. Deterministic: seeded random, fixed timestep, same seed
// and same settings replay the same evolution.

export const EVO_DT = 1 / 60;
export const RUN_SECONDS = 8;
const NODE_RADIUS = 0.12;
const GRAVITY = -9.81;

export function makeRng(seed) {
  let a = seed >>> 0 || 1;
  return function rng() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function link(a, b, kind, rng) {
  return {
    a,
    b,
    kind,
    amp: kind === "muscle" ? 0.12 + rng() * 0.33 : 0,
    freq: 0.6 + rng() * 2.2,
    phase: rng() * Math.PI * 2,
  };
}

export function cloneGenome(g) {
  return JSON.parse(JSON.stringify(g));
}

export const PRESETS = {
  worm(rng) {
    const nodes = [];
    for (let i = 0; i < 6; i++) nodes.push({ x: i * 0.42, y: 0.15 });
    const links = [];
    for (let i = 0; i < 5; i++) links.push(link(i, i + 1, "muscle", rng));
    for (let i = 0; i < 4; i++) links.push(link(i, i + 2, "bone", rng));
    return { version: 1, nodes, links };
  },
  tripod(rng) {
    const nodes = [
      { x: 0.8, y: 0.85 },
      { x: 0.2, y: 0.1 },
      { x: 0.8, y: 0.05 },
      { x: 1.4, y: 0.1 },
      { x: 0.5, y: 0.5 },
      { x: 1.1, y: 0.5 },
    ];
    const links = [
      link(0, 4, "bone", rng), link(0, 5, "bone", rng), link(4, 5, "bone", rng),
      link(4, 1, "muscle", rng), link(0, 2, "muscle", rng), link(5, 3, "muscle", rng),
      link(1, 2, "bone", rng), link(2, 3, "bone", rng),
    ];
    return { version: 1, nodes, links };
  },
  quadruped(rng) {
    const nodes = [
      { x: 0.2, y: 0.8 }, { x: 1.3, y: 0.8 },
      { x: 0.2, y: 0.35 }, { x: 1.3, y: 0.35 },
      { x: 0.05, y: 0.05 }, { x: 0.4, y: 0.05 },
      { x: 1.15, y: 0.05 }, { x: 1.5, y: 0.05 },
    ];
    const links = [
      link(0, 1, "bone", rng), link(0, 2, "bone", rng), link(1, 3, "bone", rng),
      link(2, 3, "bone", rng), link(0, 3, "bone", rng),
      link(2, 4, "muscle", rng), link(2, 5, "muscle", rng),
      link(3, 6, "muscle", rng), link(3, 7, "muscle", rng),
    ];
    return { version: 1, nodes, links };
  },
  bird(rng) {
    const nodes = [
      { x: 0.8, y: 0.5 },  // body center
      { x: 1.35, y: 0.62 }, // head
      { x: 0.25, y: 0.42 }, // tail
      { x: 0.75, y: 1.15 }, // wing up
      { x: 0.7, y: -0.05 }, // wing down / leg
      { x: 0.45, y: 0.9 },
      { x: 1.05, y: 0.95 },
    ];
    const links = [
      link(0, 1, "bone", rng), link(0, 2, "bone", rng),
      link(0, 3, "muscle", rng), link(3, 5, "muscle", rng), link(3, 6, "muscle", rng),
      link(5, 0, "bone", rng), link(6, 0, "bone", rng),
      link(0, 4, "muscle", rng), link(4, 2, "bone", rng),
    ];
    return { version: 1, nodes, links };
  },
  random(rng) {
    const count = 6 + Math.floor(rng() * 3);
    const nodes = [];
    for (let i = 0; i < count; i++) {
      nodes.push({ x: rng() * 1.7, y: rng() * 1.1 });
    }
    const links = [];
    const seen = new Set();
    // spanning chain first so the guy holds together
    for (let i = 1; i < count; i++) {
      const a = Math.floor(rng() * i);
      links.push(link(a, i, rng() < 0.65 ? "muscle" : "bone", rng));
      seen.add(`${a}-${i}`);
    }
    for (let i = 0; i < count; i++) {
      for (let j = i + 2; j < count; j++) {
        const d = Math.hypot(nodes[i].x - nodes[j].x, nodes[i].y - nodes[j].y);
        if (d < 0.95 && rng() < 0.55 && !seen.has(`${i}-${j}`)) {
          links.push(link(i, j, rng() < 0.5 ? "muscle" : "bone", rng));
        }
      }
    }
    return { version: 1, nodes, links };
  },
};

export function mutateGenome(genome, rng, rate = 0.18) {
  const g = cloneGenome(genome);
  for (const node of g.nodes) {
    if (rng() < rate) node.x += (rng() - 0.5) * 0.22;
    if (rng() < rate) node.y += (rng() - 0.5) * 0.22;
  }
  for (const l of g.links) {
    if (rng() < rate) l.amp = clamp(l.amp + (rng() - 0.5) * 0.22, 0.02, 0.55);
    if (rng() < rate) l.freq = clamp(l.freq + (rng() - 0.5) * 0.9, 0.25, 3.6);
    if (rng() < rate) l.phase += (rng() - 0.5) * 1.6;
    if (rng() < rate * 0.12) {
      l.kind = l.kind === "muscle" ? "bone" : "muscle";
      if (l.kind === "muscle" && l.amp < 0.05) l.amp = 0.2;
    }
  }
  // occasionally add or drop a link, keeping the body connected enough
  if (rng() < rate * 0.5) {
    const a = Math.floor(rng() * g.nodes.length);
    const b = Math.floor(rng() * g.nodes.length);
    if (a !== b && !g.links.some((l) => (l.a === a && l.b === b) || (l.a === b && l.b === a))) {
      g.links.push(link(Math.min(a, b), Math.max(a, b), rng() < 0.6 ? "muscle" : "bone", rng));
    }
  }
  if (rng() < rate * 0.35 && g.links.length > g.nodes.length) {
    g.links.splice(Math.floor(rng() * g.links.length), 1);
  }
  return g;
}

export function crossover(a, b, rng) {
  if (a.nodes.length !== b.nodes.length) return cloneGenome(a);
  const nodes = a.nodes.map((node, i) =>
    rng() < 0.5 ? { ...node } : { ...b.nodes[i] }
  );
  const byPair = new Map();
  for (const l of a.links) byPair.set(`${l.a}-${l.b}`, l);
  for (const l of b.links) {
    const key = `${l.a}-${l.b}`;
    if (!byPair.has(key) || rng() < 0.5) byPair.set(key, l);
  }
  return {
    version: 1,
    nodes,
    links: [...byPair.values()].map((l) => ({ ...l })),
  };
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

export class CreatureSim {
  constructor(genome, task = "walk") {
    this.genome = genome;
    this.task = task;
    this.t = 0;
    const minY = Math.min(...genome.nodes.map((n) => n.y));
    const minX = Math.min(...genome.nodes.map((n) => n.x));
    const lift = task === "fly" ? 3.1 - minY : NODE_RADIUS + 0.02 - minY;
    this.points = genome.nodes.map((n) => {
      const x = n.x - minX;
      const y = n.y + lift;
      return { x, y, px: x, py: y };
    });
    this.restLengths = genome.links.map((l) => {
      const a = genome.nodes[l.a];
      const b = genome.nodes[l.b];
      return Math.max(0.08, Math.hypot(a.x - b.x, a.y - b.y));
    });
    this.startCx = this.center().x;
    this.maxHeight = 0;
    this.airtime = 0;
    this.heightSum = 0;
    this.steps = 0;
  }

  center() {
    let x = 0;
    let y = 0;
    for (const p of this.points) {
      x += p.x;
      y += p.y;
    }
    return { x: x / this.points.length, y: y / this.points.length };
  }

  step() {
    const dt = EVO_DT;
    this.t += dt;
    const accel = this.points.map(() => ({ x: 0, y: GRAVITY }));

    if (this.task === "fly") {
      // Simple aero: each link segment pushes against the air moving
      // across it. Flapping segments down makes lift, gliding segments
      // make drag. Crude, but selection can work with it.
      this.genome.links.forEach((l, i) => {
        const a = this.points[l.a];
        const b = this.points[l.b];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const len = Math.max(0.05, Math.hypot(dx, dy));
        const nx = -dy / len;
        const ny = dx / len;
        const vx = ((a.x - a.px) + (b.x - b.px)) / 2 / dt;
        const vy = ((a.y - a.py) + (b.y - b.py)) / 2 / dt;
        const vn = vx * nx + vy * ny;
        const force = -1.55 * vn * len;
        accel[l.a].x += (force * nx) / 2;
        accel[l.a].y += (force * ny) / 2;
        accel[l.b].x += (force * nx) / 2;
        accel[l.b].y += (force * ny) / 2;
        void i;
      });
    }

    const damping = this.task === "fly" ? 0.994 : 0.992;
    const maxStep = (this.task === "fly" ? 7.5 : 5.5) * dt;
    this.points.forEach((p, i) => {
      let vx = (p.x - p.px) * damping;
      let vy = (p.y - p.py) * damping;
      const speed = Math.hypot(vx, vy);
      if (speed > maxStep) {
        vx = (vx / speed) * maxStep;
        vy = (vy / speed) * maxStep;
      }
      p.px = p.x;
      p.py = p.y;
      p.x += vx + accel[i].x * dt * dt;
      p.y += vy + accel[i].y * dt * dt;
    });

    for (let iter = 0; iter < 4; iter++) {
      this.genome.links.forEach((l, i) => {
        const a = this.points[l.a];
        const b = this.points[l.b];
        let target = this.restLengths[i];
        if (l.kind === "muscle") {
          target *= 1 + l.amp * Math.sin(2 * Math.PI * l.freq * this.t + l.phase);
        }
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const dist = Math.max(0.0001, Math.hypot(dx, dy));
        const diff = ((dist - target) / dist) * 0.5;
        const stiff = l.kind === "muscle" ? 0.4 : 0.9;
        a.x += dx * diff * stiff;
        a.y += dy * diff * stiff;
        b.x -= dx * diff * stiff;
        b.y -= dy * diff * stiff;
      });
      for (const p of this.points) {
        if (p.y < NODE_RADIUS) {
          p.y = NODE_RADIUS;
          // ground grip: kill most sideways slide so pushes become travel
          p.px = p.x - (p.x - p.px) * 0.45;
        }
      }
    }

    const c = this.center();
    this.maxHeight = Math.max(this.maxHeight, c.y);
    this.heightSum += Math.max(0, c.y - NODE_RADIUS);
    this.steps += 1;
    const lowest = Math.min(...this.points.map((p) => p.y));
    if (lowest > NODE_RADIUS + 0.05) this.airtime += dt;
  }

  fitness() {
    const c = this.center();
    const distance = c.x - this.startCx;
    if (this.task === "fly") {
      const avgHeight = this.steps ? this.heightSum / this.steps : 0;
      return distance + avgHeight * 1.6 + this.airtime * 0.9 + this.maxHeight * 0.4;
    }
    return distance;
  }

  metrics() {
    const c = this.center();
    return {
      fitness: Number(this.fitness().toFixed(2)),
      distance: Number((c.x - this.startCx).toFixed(2)),
      maxHeight: Number(this.maxHeight.toFixed(2)),
      airtime: Number(this.airtime.toFixed(1)),
    };
  }
}

export function evaluateGenome(genome, task) {
  const sim = new CreatureSim(genome, task);
  const steps = Math.round(RUN_SECONDS / EVO_DT);
  for (let i = 0; i < steps; i++) sim.step();
  return sim.metrics();
}

export class Evolution {
  constructor({ task = "walk", populationSize = 40, seed = 1, preset = "random", mutationRate = 0.18 } = {}) {
    this.task = task;
    this.populationSize = populationSize;
    this.mutationRate = mutationRate;
    this.rng = makeRng(seed);
    this.generation = 0;
    this.history = [];
    this.bestEver = null;
    const make = PRESETS[preset] || PRESETS.random;
    this.population = Array.from({ length: populationSize }, () => make(this.rng));
  }

  seedFrom(genome) {
    this.population = Array.from({ length: this.populationSize }, (_, i) =>
      i === 0 ? cloneGenome(genome) : mutateGenome(genome, this.rng, 0.3)
    );
    this.generation = 0;
    this.history = [];
    this.bestEver = null;
  }

  // Breed the next generation from scored genomes: [{genome, fitness}]
  breed(scored) {
    const sorted = [...scored].sort((a, b) => b.fitness - a.fitness);
    const best = sorted[0];
    const avg = sorted.reduce((s, x) => s + x.fitness, 0) / sorted.length;
    this.history.push({
      generation: this.generation,
      best: Number(best.fitness.toFixed(2)),
      avg: Number(avg.toFixed(2)),
    });
    const isRecord = !this.bestEver || best.fitness > this.bestEver.fitness;
    if (isRecord) {
      this.bestEver = {
        fitness: best.fitness,
        genome: cloneGenome(best.genome),
        generation: this.generation,
        metrics: best.metrics,
      };
    }

    const next = [];
    const elites = Math.min(4, sorted.length);
    for (let i = 0; i < elites; i++) next.push(cloneGenome(sorted[i].genome));
    const pickParent = () => {
      let winner = sorted[Math.floor(this.rng() * sorted.length)];
      for (let k = 0; k < 2; k++) {
        const cand = sorted[Math.floor(this.rng() * sorted.length)];
        if (cand.fitness > winner.fitness) winner = cand;
      }
      return winner.genome;
    };
    while (next.length < this.populationSize) {
      const child = crossover(pickParent(), pickParent(), this.rng);
      next.push(mutateGenome(child, this.rng, this.mutationRate));
    }
    this.population = next;
    this.generation += 1;
    return { best, avg, isRecord };
  }

  runGenerationHeadless() {
    const scored = this.population.map((genome) => {
      const metrics = evaluateGenome(genome, this.task);
      return { genome, fitness: metrics.fitness, metrics };
    });
    return this.breed(scored);
  }
}
