// Whether the store capture can work here (store-capture §5, CLI decision 13): the hook takes the store through Node's
// `module.registerHooks`, in Node 22.15+ or 23.5+. Read from the `node` the project's processes start with; on an older
// one the store capture is off, and said, while model calls are still captured.
import { spawnSync } from "node:child_process";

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

/** The brief's and doctor's line: `on` only where a server here loads the hook, as each server's own line says (V1-39). */
export const storeCaptureHereOf = (isHooked: boolean): string => {
	const line = storeCaptureLine();
	return isHooked || !line.endsWith(": on")
		? line
		: "store capture: off (no server here loads the hook: gbench capture on, or gbench record <your app's command>)";
};
