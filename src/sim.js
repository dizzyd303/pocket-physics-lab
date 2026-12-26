// Deterministic simulation core. Fixed timestep, no randomness, no model
// calls. The companion only ever reads the event log and run summary
// this module produces. Later domains (electricity, water, heat) plug
// in as extra solvers stepped beside this one, writing to the same
// event log.

import { PART_TYPES, JOB } from "./parts.js";

export const STEP_DT = 1 / 120;
const SPRING_STIFFNESS = 26000;
const SPRING_DAMPING = 260;
const BREAK_STRAIN = 0.28; // meters of joint stretch before it snaps
const JOINT_REACH = 0.68; // build-mode snap distance for auto joints

function rotate(v, angle) {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return { x: v.x * c - v.y * s, y: v.x * s + v.y * c };
}

function localToWorld(part, local) {
  const r = rotate(local, part.angle);
  return { x: part.x + r.x, y: part.y + r.y };
}

function worldToLocal(part, world) {
  return rotate({ x: world.x - part.x, y: world.y - part.y }, -part.angle);
}

// Points on a part that can form a spring joint, in local coordinates.
function jointPoints(part) {
  const def = PART_TYPES[part.type];
  if (def.shape === "ball") return [{ x: 0, y: 0 }];
  const hx = def.width / 2;
  const hy = def.height / 2;
  if (part.type === "beam") {
    return [
      { x: -hx, y: 0 },
      { x: hx, y: 0 },
      { x: 0, y: 0 },
    ];
  }
  return [
    { x: -hx, y: -hy },
    { x: hx, y: -hy },
    { x: -hx, y: hy },
    { x: hx, y: hy },
    { x: 0, y: 0 },
  ];
}

function pointInPart(part, world, pad) {
  const def = PART_TYPES[part.type];
  const local = worldToLocal(part, world);
  if (def.shape === "ball") {
    return Math.hypot(local.x, local.y) <= def.radius + pad;
  }
  return (
    Math.abs(local.x) <= def.width / 2 + pad &&
    Math.abs(local.y) <= def.height / 2 + pad
  );
}

export class Simulation {
  constructor(RAPIER, build) {
    this.RAPIER = RAPIER;
    this.build = build;
    this.world = new RAPIER.World({ x: 0, y: -9.81 });
    this.world.timestep = STEP_DT;
    this.time = 0;
    this.events = [];
    this.joints = []; // {joint, aId, bId, anchorA, anchorB, kind, broken, strain, overTime}
    this.bodies = new Map(); // part id -> rigid body
    this.partStress = new Map(); // part id -> 0..1+
    this.peakStress = 0;
    this.peakStressPart = null;
    this.nudges = 0;
    this.motorDir = 1;
    this.outcome = null;
    this.goalHold = 0;
    this.log("run_start", { parts: build.parts.length, ropes: build.ropes.length });
    this.#buildWorld();
  }

  log(kind, detail) {
    this.events.push({ t: Number(this.time.toFixed(2)), kind, detail });
  }

  #staticBox(x, y, width, height) {
    const { RAPIER, world } = this;
    const body = world.createRigidBody(
      RAPIER.RigidBodyDesc.fixed().setTranslation(x, y)
    );
    world.createCollider(
      RAPIER.ColliderDesc.cuboid(width / 2, height / 2).setFriction(1.0),
      body
    );
    return body;
  }

  #buildWorld() {
    const { RAPIER, world, build } = this;

    this.platformBodies = JOB.platforms.map((p) =>
      this.#staticBox(p.x, p.y, p.width, p.height)
    );

    // Crate
    this.crate = world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(JOB.crateStart.x, JOB.crateStart.y)
        .setLinearDamping(0.05)
        .setAngularDamping(0.4)
    );
    world.createCollider(
      RAPIER.ColliderDesc.roundCuboid(JOB.crateSize / 2 - 0.08, JOB.crateSize / 2 - 0.08, 0.08)
        .setDensity(1.1)
        .setFriction(0.85)
        .setRestitution(0.05),
      this.crate
    );

    // Parts
    for (const part of build.parts) {
      const def = PART_TYPES[part.type];
      const desc = def.fixed
        ? RAPIER.RigidBodyDesc.fixed()
        : RAPIER.RigidBodyDesc.dynamic()
            .setLinearDamping(0.02)
            .setAngularDamping(0.08);
      desc.setTranslation(part.x, part.y).setRotation(part.angle);
      const body = world.createRigidBody(desc);
      const collider =
        def.shape === "ball"
          ? RAPIER.ColliderDesc.ball(def.radius)
          : RAPIER.ColliderDesc.roundCuboid(Math.max(0.01, def.width / 2 - 0.04), Math.max(0.01, def.height / 2 - 0.04), 0.04);
      collider.setFriction(def.friction).setRestitution(0.03);
      if (!def.fixed) collider.setDensity(def.density);
      world.createCollider(collider, body);
      this.bodies.set(part.id, body);
      this.partStress.set(part.id, 0);
    }

    this.#autoJoints();
    this.#ropeJoints();
  }

  #addSpring(aId, bodyA, anchorA, bId, bodyB, anchorB, groundTarget = null) {
    const data = this.RAPIER.JointData.spring(
      0,
      SPRING_STIFFNESS,
      SPRING_DAMPING,
      anchorA,
      anchorB
    );
    const joint = this.world.createImpulseJoint(data, bodyA, bodyB, true);
    this.joints.push({
      joint,
      aId,
      bId,
      anchorA,
      anchorB,
      kind: "spring",
      groundTarget,
      broken: false,
      strain: 0,
      overTime: 0,
    });
  }

  #autoJoints() {
    const parts = this.build.parts;

    // Part to part
    for (let i = 0; i < parts.length; i++) {
      for (let j = i + 1; j < parts.length; j++) {
        const a = parts[i];
        const b = parts[j];
        const aWheel = PART_TYPES[a.type].shape === "ball";
        const bWheel = PART_TYPES[b.type].shape === "ball";

        if (aWheel && bWheel) continue;
        if (aWheel || bWheel) {
          const wheel = aWheel ? a : b;
          const host = aWheel ? b : a;
          if (pointInPart(host, wheel, 0.34)) {
            const data = this.RAPIER.JointData.revolute(
              { x: 0, y: 0 },
              worldToLocal(host, wheel)
            );
            const joint = this.world.createImpulseJoint(
              data,
              this.bodies.get(wheel.id),
              this.bodies.get(host.id),
              true
            );
            const def = PART_TYPES[wheel.type];
            if (def.motorSpeed) {
              joint.configureMotorVelocity(def.motorSpeed, 0.9);
            }
            this.joints.push({
              joint,
              aId: wheel.id,
              bId: host.id,
              anchorA: { x: 0, y: 0 },
              anchorB: worldToLocal(host, wheel),
              kind: "revolute",
              broken: false,
              strain: 0,
              overTime: 0,
              motorSpeed: def.motorSpeed || 0,
            });
          }
          continue;
        }

        // Box to box: closest joint points within reach form a spring pin.
        let best = null;
        for (const la of jointPoints(a)) {
          const wa = localToWorld(a, la);
          for (const lb of jointPoints(b)) {
            const wb = localToWorld(b, lb);
            const d = Math.hypot(wa.x - wb.x, wa.y - wb.y);
            if (d <= JOINT_REACH && (!best || d < best.d)) {
              best = { d, la, lb };
            }
          }
        }
        if (best) {
          this.#addSpring(
            a.id,
            this.bodies.get(a.id),
            best.la,
            b.id,
            this.bodies.get(b.id),
            best.lb
          );
        }
      }
    }

    // Beam ends pin to platform tops, so a bridge can anchor to ground.
    for (const part of parts) {
      if (part.type !== "beam") continue;
      for (const local of jointPoints(part).slice(0, 2)) {
        const w = localToWorld(part, local);
        JOB.platforms.forEach((plat, idx) => {
          const top = plat.y + plat.height / 2;
          const withinX =
            w.x >= plat.x - plat.width / 2 && w.x <= plat.x + plat.width / 2;
          if (withinX && Math.abs(w.y - top) <= 0.6) {
            this.#addSpring(
              part.id,
              this.bodies.get(part.id),
              local,
              "ground",
              this.platformBodies[idx],
              { x: w.x - plat.x, y: plat.height / 2 },
              { x: w.x, y: top }
            );
          }
        });
      }
    }
  }

  #ropeJoints() {
    const byId = new Map(this.build.parts.map((p) => [p.id, p]));
    for (const rope of this.build.ropes) {
      const a = byId.get(rope.a);
      const b = byId.get(rope.b);
      if (!a || !b) continue;
      const length = Math.hypot(a.x - b.x, a.y - b.y);
      const data = this.RAPIER.JointData.rope(
        length,
        { x: 0, y: 0 },
        { x: 0, y: 0 }
      );
      const joint = this.world.createImpulseJoint(
        data,
        this.bodies.get(a.id),
        this.bodies.get(b.id),
        true
      );
      this.joints.push({
        joint,
        aId: a.id,
        bId: b.id,
        anchorA: { x: 0, y: 0 },
        anchorB: { x: 0, y: 0 },
        kind: "rope",
        restLength: length,
        broken: false,
        strain: 0,
        overTime: 0,
      });
    }
  }

  #anchorWorld(body, local) {
    const t = body.translation();
    const r = rotate(local, body.rotation());
    return { x: t.x + r.x, y: t.y + r.y };
  }

  nudgeCrate() {
    if (this.outcome) return;
    this.crate.applyImpulse({ x: 3.4, y: 1.05 }, true);
    this.nudges += 1;
    this.log("nudge", { count: this.nudges });
  }

  reverseMotors() {
    this.motorDir *= -1;
    for (const j of this.joints) {
      if (j.kind === "revolute" && j.motorSpeed && !j.broken) {
        j.joint.configureMotorVelocity(j.motorSpeed * this.motorDir, 0.9);
      }
    }
    this.log("motor_reverse", { dir: this.motorDir });
  }

  step() {
    if (this.outcome) return;
    this.world.step();
    this.time += STEP_DT;
    this.#measureStress();
    this.#checkOutcome();
  }

  #measureStress() {
    for (const id of this.partStress.keys()) this.partStress.set(id, 0);
    for (const j of this.joints) {
      if (j.broken || j.kind === "revolute") continue;
      const bodyA = this.bodies.get(j.aId);
      const bodyB = j.bId === "ground" ? null : this.bodies.get(j.bId);
      let strain;
      if (j.bId === "ground") {
        // Ground anchor world point was baked into anchorB relative to its
        // platform; recompute from the joint's stored world target.
        const wa = this.#anchorWorld(bodyA, j.anchorA);
        const target = j.groundTarget || wa;
        strain = Math.hypot(wa.x - target.x, wa.y - target.y);
      } else {
        const wa = this.#anchorWorld(bodyA, j.anchorA);
        const wb = this.#anchorWorld(bodyB, j.anchorB);
        const dist = Math.hypot(wa.x - wb.x, wa.y - wb.y);
        strain = j.kind === "rope" ? Math.max(0, dist - j.restLength) : dist;
      }
      j.strain = strain;
      const ratio = strain / BREAK_STRAIN;
      for (const id of [j.aId, j.bId]) {
        if (this.partStress.has(id)) {
          this.partStress.set(id, Math.max(this.partStress.get(id), ratio));
        }
      }
      if (ratio > this.peakStress) {
        this.peakStress = ratio;
        this.peakStressPart = j.aId;
      }
      if (ratio >= 1) {
        j.overTime += STEP_DT;
        if (j.overTime >= 0.04) this.#breakJoint(j);
      } else {
        j.overTime = 0;
      }
    }
  }

  #breakJoint(j) {
    j.broken = true;
    this.world.removeImpulseJoint(j.joint);
    const label = (id) =>
      id === "ground"
        ? "ground anchor"
        : PART_TYPES[this.build.parts.find((p) => p.id === id)?.type]?.label ||
          id;
    this.log("joint_break", {
      between: [label(j.aId), label(j.bId)],
      strainMeters: Number(j.strain.toFixed(2)),
    });
  }

  #checkOutcome() {
    const c = this.crate.translation();
    const v = this.crate.linvel();
    if (
      c.x >= JOB.goal.xMin &&
      c.y >= JOB.goal.yMin &&
      c.y <= JOB.goal.yMax &&
      Math.hypot(v.x, v.y) < 3.2
    ) {
      this.goalHold += STEP_DT;
      if (this.goalHold >= 0.4) this.#finish("goal");
    } else {
      this.goalHold = 0;
    }
    if (c.y < JOB.pitY) this.#finish("pit");
    if (this.time >= JOB.timeLimitSec) this.#finish("timeout");
  }

  #finish(outcome) {
    if (this.outcome) return;
    this.outcome = outcome;
    this.log("run_end", { outcome, ...this.summary() });
  }

  stopByUser() {
    this.#finish("stopped");
  }

  summary() {
    const breaks = this.events.filter((e) => e.kind === "joint_break");
    const c = this.crate.translation();
    return {
      outcome: this.outcome,
      seconds: Number(this.time.toFixed(1)),
      peakStressPercent: Math.round(this.peakStress * 100),
      breaks: breaks.length,
      firstBreak: breaks[0]
        ? `${breaks[0].detail.between.join(" to ")} at ${breaks[0].t}s`
        : null,
      nudges: this.nudges,
      crateX: Number(c.x.toFixed(1)),
      partsUsed: this.build.parts.length,
    };
  }

  // Snapshot for rendering. Build-mode parts keep their placed transform;
  // running parts report the simulated one.
  partTransforms() {
    return this.build.parts.map((part) => {
      const body = this.bodies.get(part.id);
      const t = body.translation();
      return { ...part, x: t.x, y: t.y, angle: body.rotation() };
    });
  }

  crateTransform() {
    const t = this.crate.translation();
    return { x: t.x, y: t.y, angle: this.crate.rotation() };
  }
}
