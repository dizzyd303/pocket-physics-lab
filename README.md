# Pocket Physics Lab

A build-a-machine physics sandbox with a lab companion. You build
contraptions from beams, wheels, motor wheels, weights, anchors, and
ropes. A deterministic Rapier simulation runs the physics. Your
companion watches the measured facts, writes the lab diary, and
suggests the next experiment.

First job: get the crate across the gap. The starter bridge is missing
its middle on purpose.

Second mode, the Evolution lab: forty little node-and-muscle guys try
to walk, then fly. Nobody programs a gait. Each creature's genome
carries its body shape and the rhythm of every muscle, the ones that
travel farthest breed the next generation, and shapes nobody designed
start crawling, hopping, and flapping their way across the track.

## Run it

```bash
npm install
npm start
```

Then open http://localhost:8080 in a browser. Any static file server
works. There is no build step.

## How to play

- Pick a part from the tray, click the workshop to place it.
- Drag parts to move them. Q and E rotate the selected part. Delete removes it.
- Rope tool: click two parts to tie them together.
- Press Run. Beam ends pin to nearby parts and to platform tops.
  Wheels and motor wheels pin to a beam they overlap.
- Beam color shows joint stress: calm to green to red. Past the snap
  limit, joints break and the companion calls it out.
- Space or the Nudge button shoves the crate. Reverse motors flips
  motor wheel direction mid-run.
- Builds and diary entries save in your browser automatically.

## Evolution lab

- Pick a task, Walk or Fly, and a body plan, or start from random guys.
- Run generations live at 1x, 4x, or 16x, or fast-forward 10
  generations headless. The graph tracks best and average fitness.
- Mutation slider controls how wild the kids get.
- Draw your guy: click empty space to add nodes, click two nodes to
  connect or remove a muscle, drag nodes to shape him, then seed the
  whole population from your design and see if his kids improve on him.
- Export champion downloads the best genome as JSON. Send him to a
  friend and see whose guy wins.
- Walk fitness is distance in 8 seconds. Fly fitness is distance plus
  height and airtime, with a simple aero model: link segments push
  against the air crossing them, so flapping makes lift and gliding
  makes drag. Crude, honest, and selection can work with it.

## The companion and Ollama (optional)

No model is required to play. Diary entries are written from measured
run facts: outcome, time, peak stress, what snapped first, nudges used.

If you run [Ollama](https://ollama.com) locally, the "Ask companion"
button sends those same measured facts to a local model and lets it
write the diary entry in its own words. Default model is `qwen3:1.7b`
at `http://localhost:11434`. Both fields are editable in the sidebar.
The model never calculates physics and never sees anything but the run
summary. If Ollama is not reachable, the game says so plainly and the
measured-facts diary still stands.

If the browser blocks the Ollama call, start Ollama with your page
origin allowed, for example `OLLAMA_ORIGINS=http://localhost:8080 ollama serve`.

## Architecture

Three layers with hard boundaries, built so new physics domains plug
in without a rewrite:

- `src/sim.js` is the deterministic simulation core. Fixed timestep,
  seeded by the build alone, no randomness, no model calls. It owns
  gravity, collisions, joints, stress, breaks, and the event log.
- `src/parts.js` holds part definitions as data and the job scene.
  New parts are new data entries. New domains (electricity, water,
  heat) register their own part types and solvers beside the core,
  writing to the same event log.
- `src/companion.js` turns run summaries into diary entries, by
  template or by local Ollama. It only speaks from measured facts.
- `src/evolution.js` is the creature solver and breeding: seeded
  random, fixed timestep verlet physics, tournament selection,
  crossover, mutation. `src/evolution-ui.js` draws the population,
  the fitness graph, and the creature editor.
- `src/main.js` is rendering and input for Machines mode. Saves carry
  a version number so old builds keep loading as systems are added.

Stress is measured as joint stretch under load, as a percentage of the
snap limit. It is a readable proxy for load, not a full finite-element
model, and the game says so.

## Tests

```bash
npm test
```

Headless checks: the starter bridge fails, a completed bridge reaches
the goal, an overloaded cantilever snaps a joint, the same build
reruns identically, evolution improves best fitness on both walk and
fly over 30 generations, and a seeded evolution replays identically.

## Roadmap

- More jobs and materials (wood, rope, steel limits)
- Gears, springs, pulleys
- Electricity: battery, wire, switch, motor, light
- Water: buoyancy, pumps, pressure
- Free sandbox with shareable build files
- Heat and steam, orbital mode

Built by Daniel Young, D. Young & Co. Small guy building big things
for small devices. This one runs fine on an old laptop with no GPU.
