# Pocket Physics Lab

A build-a-machine physics sandbox with a lab companion. You build
contraptions from beams, wheels, motor wheels, weights, anchors, and
ropes. A deterministic Rapier simulation runs the physics. Your
companion watches the measured facts, writes the lab diary, and
suggests the next experiment.

First job: get the crate across the gap. The starter bridge is missing
its middle on purpose.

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
- `src/main.js` is rendering and input. Saves carry a version number
  so old builds keep loading as systems are added.

Stress is measured as joint stretch under load, as a percentage of the
snap limit. It is a readable proxy for load, not a full finite-element
model, and the game says so.

## Tests

```bash
npm test
```

Headless simulation checks: the starter bridge fails, a completed
bridge reaches the goal, an overloaded cantilever snaps a joint, and
the same build reruns to the identical summary.

## Roadmap

- More jobs and materials (wood, rope, steel limits)
- Gears, springs, pulleys
- Electricity: battery, wire, switch, motor, light
- Water: buoyancy, pumps, pressure
- Free sandbox with shareable build files
- Heat and steam, orbital mode

Built by Daniel Young, D. Young & Co. Small guy building big things
for small devices. This one runs fine on an old laptop with no GPU.
