// The capture hooks' sources, copied unchanged into the launcher package so anyone can read, before installing a binary,
// what `gbench capture on` loads into a server (capture-hook#D19). The binary embeds the same bytes.
import { copyFileSync, mkdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

const repoRoot = resolve(import.meta.dir, "../..");

/** Each hook's path under `apps/gbench/`, the same path under the package's `capture/`. */
export const HOOK_SOURCES = [
	"capture/node/capture.mjs",
	"capture/node/store-capture.mjs",
	"capture/node/app-frame.mjs",
	"capture/node/replay-store.mjs",
	"capture/node/kept-values.mjs",
	"capture/node/loop-steps.mjs",
	"capture/python/graph_bench_capture.py",
] as const;

/** The hooks as readable copies under `<packageFolder>/capture/`. */
export function copyHookSources(packageFolder: string): void {
	for (const source of HOOK_SOURCES) {
		const target = join(packageFolder, source);
		mkdirSync(dirname(target), { recursive: true });
		copyFileSync(join(repoRoot, "apps/gbench", source), target);
	}
}

export const HOOK_SOURCE_FOLDER = join(repoRoot, "apps/gbench");
