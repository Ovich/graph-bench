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
 * The page's own session on the folder's instance (grounding#D20): the one-time link the bare `gbench` prints,
 * opened once for its cookie; `press` posts the page's Pause or Continue with the page's Host and Origin (D23).
 */
export async function pageSessionOf(session: ReturnType<typeof labSession>) {
	const brief = await session.gbench();
	const link = brief.out.match(/^page (\S+)/m)?.[1];
	if (!link) throw new Error(`no page link in the brief: ${brief.out}`);
	const origin = new URL(link).origin;
	const opened = await fetch(link, {
		redirect: "manual",
		headers: { accept: "text/html" },
	});
	const cookie = opened.headers.get("set-cookie")?.split(";")[0];
	if (!cookie)
		throw new Error(`the page link gave no session (${opened.status})`);
	return {
		press: (control: "pause" | "continue") =>
			fetch(`${origin}/api/experiment/${control}`, {
				method: "POST",
				headers: { cookie, origin },
			}),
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
