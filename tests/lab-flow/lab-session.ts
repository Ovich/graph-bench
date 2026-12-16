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

/** The mandate a flow agrees (experiments#D10): the write call's reply read, every 2 rounds by default. */
interface FlowMandate {
	budget: number;
	involve?: string;
	peers?: Array<{ name: string; looks_for: string }>;
}

/** Writes the mandate's JSON file into the session's folder and returns its path (experiments#D10). */
export function mandateFileOf(
	session: ReturnType<typeof labSession>,
	name: string,
	mandate: FlowMandate,
): Promise<string> {
	return session.inputFile(`${name}.mandate.json`, {
		good: "every fact of the report kept, in fewer words",
		read: ["response.content[0].text"],
		baseline: "w",
		cases: 1,
		self_check: false,
		...mandate,
	});
}

/**
 * Opens an experiment on `question` and records the human's agreement, so a changed send goes (experiments#D12);
 * the experiment stays open until the caller ends it with `gbench experiment --end`.
 */
export async function openAgreedExperiment(
	session: ReturnType<typeof labSession>,
	question: string,
	mandate: FlowMandate,
): Promise<void> {
	const file = await mandateFileOf(
		session,
		`agreed-${crypto.randomUUID()}`,
		mandate,
	);
	const opened = await session.gbench(
		"experiment",
		question,
		"--mandate",
		file,
	);
	if (opened.code !== 0)
		throw new Error(`experiment not opened: ${opened.out}`);
	const agreed = await session.gbench(
		"experiment",
		"--agreed",
		"yes, go ahead",
	);
	if (agreed.code !== 0)
		throw new Error(`experiment not agreed: ${agreed.out}`);
}

/** Appends a line to the lab's system file, so its next send is a changed variant. */
export function changeSystemFile(folder: string, line: string): void {
	const systemFile = join(folder, "system[0].system.md");
	writeFileSync(systemFile, `${readFileSync(systemFile, "utf8")}\n${line}`);
}
