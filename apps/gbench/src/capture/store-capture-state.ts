// Whether the store capture can work here (store-capture §5, CLI decision 13): the hook takes the store through Node's
// `module.registerHooks`, in Node 22.15+ or 23.5+. Read from the `node` the project's processes start with; on an older
// one the store capture is off, and said, while model calls are still captured.
import { spawnSync } from "node:child_process";
import { pythonStoreGapOf } from "@graph-bench/contracts";

/** The Node releases `module.registerHooks` came in, by major: 22.15, 23.5; every later major has it. */
const FIRST_MINOR: Record<number, number> = { 22: 15, 23: 5 };

/** `on`, or `off (why)`, for a `node --version` (`v22.12.0`); none known: off, said. */
export function storeCaptureWordsOf(nodeVersion: string | undefined): string {
	const match = /^v?(\d+)\.(\d+)/.exec(nodeVersion ?? "");
	if (!match) return "off (no node found on PATH: the store hook runs in Node)";
	const [major, minor] = [Number(match[1]), Number(match[2])];
	const least = FIRST_MINOR[major];
	const isNew = major > 23 || (least !== undefined && minor >= least);
	return isNew
		? "on"
		: `off (Node ${major}.${minor} can't load the store hook: needs 22.15+ or 23.5+; model calls are still captured)`;
}

let nodeVersionRead: string | undefined | null = null;

/** The `node` on PATH's version, read once per process. */
export function nodeVersion(): string | undefined {
	if (nodeVersionRead === null) {
		const ran = spawnSync("node", ["--version"], {
			encoding: "utf8",
			timeout: 5_000,
			windowsHide: true,
		});
		nodeVersionRead = ran.status === 0 ? ran.stdout.trim() : undefined;
	}
	return nodeVersionRead;
}

/** `store capture: on`, or `store capture: off (why)`. */
export const storeCaptureLine = (): string =>
	`store capture: ${storeCaptureWordsOf(nodeVersion())}`;

const NO_HOOK_HERE =
	"store capture: off (no server here loads the hook: gbench capture on, or gbench record <your app's command>)";

/** The brief's and doctor's line: `on` only where a server here loads the hook, as each server's own line says (V1-39). */
export const storeCaptureHereOf = (isHooked: boolean): string => {
	const line = storeCaptureLine();
	return isHooked || !line.endsWith(": on") ? line : NO_HOOK_HERE;
};

/**
 * V4-1, V3-6: the store capture line with why a Python graph's store is never captured, where the project declares one:
 * doctor's, bare `gbench`'s header and the page's one wording. With no graph but Python's, or an app of Python alone
 * (F13), no command takes a store here: none is offered.
 */
export function withPythonStoreGap(
	line: string,
	graphs: readonly { id: string; language: string }[],
	isPythonApp = false,
): string {
	const python = graphs
		.filter((graph) => graph.language === "python")
		.map((graph) => graph.id);
	if (isPythonApp) python.push("this app");
	if (!python.length) return line;
	const held =
		line === NO_HOOK_HERE && (isPythonApp || python.length === graphs.length)
			? "store capture: off"
			: line;
	return `${held} · ${pythonStoreGapOf(python)}`;
}
