// What each lab flow test stands on (call-labs#D29, §6): sprint 4's gbench session beside the examples served
// against their stand-in, the bench's own client pointed at the stand-in by GBENCH_ANTHROPIC_BASE_URL with the placeholder
// key. Skipped without GBENCH_STUB; refused, never run, when the base URL is not a loopback address, so no key in
// the shell ever reaches the real API.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { gbenchSession } from "../cost-cache-flow/cost-cache-session";

export {
	coldTopicInput,
	FLOW_TEST_LIMIT_MS,
	runAddressOf,
	servedExamples,
	skipReasonOf,
} from "../cost-cache-flow/cost-cache-session";

const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "[::1]", "::1"]);

/** The stand-in's base URL, from GBENCH_STUB; throws when it is not a loopback address (§6). */
function stubBaseUrl(): string {
	const named = process.env.GBENCH_STUB ?? "";
	let host = "";
	try {
		host = new URL(named).hostname;
	} catch {
		throw new Error(
			`GBENCH_STUB is not a URL: refused, the lab flows send only to a loopback stand-in`,
		);
	}
	if (!LOOPBACK_HOSTS.has(host))
		throw new Error(
			`GBENCH_STUB ${named} is not a loopback address: refused, the lab flows send only to a loopback stand-in`,
		);
	return named.replace(/\/+$/, "");
}

/**
 * A gbench session whose `resend`s carry the placeholder key and the stand-in's URL (D10, §6, key-per-send#1251): on
 * the CLI side only, never on the instance. With GBENCH_STUB unset the stories skip; set to anything but a loopback
 * address, the file fails here before any instance starts.
 */
export function labSession() {
	return gbenchSession(
		process.env.GBENCH_STUB
			? {
					GBENCH_ANTHROPIC_BASE_URL: stubBaseUrl(),
					GBENCH_ANTHROPIC_API_KEY: "stub-not-a-key",
				}
			: {},
	);
}

/** A lab's folder, as `gbench lab` prints it. */
export const labFolderOf = (out: string): string =>
	out.match(/^folder: (.+)$/m)?.[1]?.trim() ?? "";

/** The tools the stand-in captured from the newest request that carried some (D28; GBENCH_STUB_CAPTURE, US3). */
export function capturedToolsOf(captureFolder: string): unknown {
	const lines = readFileSync(join(captureFolder, "calls.jsonl"), "utf8")
		.trim()
		.split("\n")
		.map((line) => JSON.parse(line) as { tools: unknown });
	return lines.findLast((line) => Array.isArray(line.tools))?.tools;
}

/**
 * Sets the project's spending cap in the person's words (node-replay#D17), so a lab's changed send goes: a lab is a
 * scratch pad, its paid sends counted on the cap alone, never on an experiment (node-replay#D8).
 */
export async function capSet(
	session: ReturnType<typeof labSession>,
	dollars: number,
): Promise<void> {
	const set = await session.gbench(
		"budget",
		String(dollars),
		"--ok",
		`yes, up to $${dollars} on the stand-in`,
	);
	if (set.code !== 0) throw new Error(`cap not set: ${set.out}`);
}

/** Appends a line to the lab's system file, so its next send is a changed variant. */
export function changeSystemFile(folder: string, line: string): void {
	const systemFile = join(folder, "system[0].system.md");
	writeFileSync(systemFile, `${readFileSync(systemFile, "utf8")}\n${line}`);
}
