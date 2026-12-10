// What each experiment flow test stands on (experiments#D27): the lab flows' session, sending only to a loopback
// stand-in with the placeholder key, skipped without GBENCH_STUB; and the page's session, for the Pause route (D23).
import { afterEach } from "bun:test";
import type { labSession } from "../lab-flow/lab-session";

export {
	changeSystemFile,
	coldTopicInput,
	FLOW_TEST_LIMIT_MS,
	labFolderOf,
	labSession,
	mandateFileOf,
	openAgreedExperiment,
	runAddressOf,
	servedExamples,
	skipReasonOf,
} from "../lab-flow/lab-session";

/** A research run's write call opened as a lab named `name`; returns the lab's folder. */
export async function writeCallLab(
	session: ReturnType<typeof labSession>,
	graph: string,
	input: string,
	name: string,
): Promise<string> {
	const ran = await session.gbench("run", graph, "--input-file", input);
	const run = ran.out.match(/^(\w+\/[\w-]+)\s{2}/m)?.[1];
	const opened = await session.gbench("lab", `${run}/0004`, "--as", name);
	return opened.out.match(/^folder: (.+)$/m)?.[1]?.trim() ?? "";
}

/**
 * The page's Pause and Continue on the folder's instance (experiments#D23): the plain page address the bare `gbench`
 * prints, and a plain POST, as the page itself sends it (index#1242 A).
 */
export async function pageSessionOf(session: ReturnType<typeof labSession>) {
	const brief = await session.gbench();
	const url = brief.out.match(/^page (\S+)/m)?.[1];
	if (!url) throw new Error(`no page address in the brief: ${brief.out}`);
	const origin = new URL(url).origin;
	return {
		press: (control: "pause" | "continue") =>
			fetch(`${origin}/api/experiment/${control}`, { method: "POST" }),
	};
}

/**
 * Ends the open experiment after each story, so a story that failed midway leaves the next one (the other
 * example's, on the same instance) free to open its own: one open experiment per project (experiments#D11).
 */
export function endsExperimentAfterEach(
	session: ReturnType<typeof labSession>,
) {
	afterEach(async () => {
		if (process.env.GBENCH_STUB) await session.gbench("experiment", "--end");
	});
}
