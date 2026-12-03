// U7: run the Python and JS clients against the stub (every variant, plus the SDK alone), then, with
// `--real`, two variants per language through the forwarder to the real API (4 paid calls, Haiku).
// usage: bun probes/u7/run.mjs [--real]     (from the repository root; --real needs ANTHROPIC_API_KEY)
import { join } from "node:path";
import { runStep, withStack } from "../lib/probe-stack.mjs";

const HERE = import.meta.dir;
const real = process.argv.includes("--real");
const label = real ? "real" : "stub";
const variants = real ? "plain,betas" : "plain,stream,betas,thinking,cache,sdk";
await withStack({ captures: join(HERE, "captures", label), forward: real }, async (envFor) => {
  const env = envFor({ PROBE_VARIANTS: variants });
  runStep("uv", ["run", "--quiet", "headers.py"], { cwd: HERE, env });
  runStep("bun", ["headers.mjs"], { cwd: HERE, env });
  await new Promise((done) => setTimeout(done, 1500));
});
