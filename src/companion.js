// Companion diary. Template entries always work with no model running.
// The optional Ollama call only rewords measured facts from the run
// summary. It never calculates physics and never invents numbers:
// the prompt hands it the facts and tells it to use only those.

export function templateDiary(summary) {
  const lines = [];
  if (summary.outcome === "goal") {
    lines.push(
      `Crate made it across in ${summary.seconds}s with ${summary.partsUsed} parts and ${summary.nudges} nudge${summary.nudges === 1 ? "" : "s"}.`
    );
  } else if (summary.outcome === "pit") {
    lines.push(
      `Crate ended in the pit after ${summary.seconds}s. It reached x=${summary.crateX} before it went down.`
    );
  } else if (summary.outcome === "timeout") {
    lines.push(
      `Time ran out at ${summary.seconds}s. Crate stopped at x=${summary.crateX}, short of the pad.`
    );
  } else {
    lines.push(
      `Run stopped at ${summary.seconds}s with the crate at x=${summary.crateX}.`
    );
  }

  lines.push(`Peak joint stress hit ${summary.peakStressPercent}% of snap limit.`);
  if (summary.breaks > 0) {
    lines.push(
      `${summary.breaks} joint${summary.breaks === 1 ? "" : "s"} snapped. First to go: ${summary.firstBreak}.`
    );
  } else {
    lines.push("Nothing snapped.");
  }

  lines.push(nextExperiment(summary));
  return lines.join(" ");
}

function nextExperiment(summary) {
  if (summary.outcome === "goal" && summary.peakStressPercent > 75) {
    return "Next test: same crossing, one less part. Find out what was actually carrying the load.";
  }
  if (summary.outcome === "goal") {
    return "Next test: carry a weight across with the crate, or cross with no nudges.";
  }
  if (summary.breaks > 0) {
    return "Next test: brace the joint that snapped first, or spread that load across two beams.";
  }
  if (summary.peakStressPercent < 35) {
    return "Next test: the structure was barely working. The problem is reach or rolling, not strength.";
  }
  return "Next test: change one thing only, then run it again and compare the stress number.";
}

export function moodFor(summary) {
  if (!summary) return "curious";
  if (summary.outcome === "goal") return "proud";
  if (summary.breaks >= 2) return "alarmed";
  if (summary.outcome === "pit") return "worried";
  return "thinking";
}

export async function askOllama({ endpoint, model, summary, companionName }) {
  const prompt = [
    `You are ${companionName}, a small lab companion in a physics building game.`,
    "Write a diary entry of 2 to 3 short sentences about this experiment run.",
    "Use only these measured facts. Do not invent numbers or events.",
    "End with one concrete next experiment to try.",
    "",
    `Facts: ${JSON.stringify(summary)}`,
  ].join("\n");

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 90000);
  try {
    const res = await fetch(`${endpoint.replace(/\/$/, "")}/api/generate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model, prompt, stream: false }),
      signal: controller.signal,
    });
    if (!res.ok) throw new Error(`Ollama answered ${res.status}`);
    const data = await res.json();
    const text = (data.response || "").trim();
    if (!text) throw new Error("Ollama returned an empty reply");
    return text;
  } finally {
    clearTimeout(timer);
  }
}
