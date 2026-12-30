// The words of `gbench capture`: what the human is told before they say yes (US2), the plan's lines, and the status.
import type { CapturePlan } from "./capture-plan";

/** capture-hook#D4's allowlist, named: every other header is stored as `[redacted]`. */
const HEADERS_KEPT =
	"content-type, content-length, accept, accept-encoding, anthropic-version, anthropic-beta, user-agent, x-stainless-* (and on a response content-encoding, request-id)";

/** What capture is, said before the y/n (US2) and at the top of the README. */
export function whatCaptureDoes(
	captureFolder: string,
	retentionDays: number,
): string[] {
	return [
		"what capture does:",
		"  captures: the full request and response bodies of every model call your server makes (prompts, tool definitions, answers), their timing, and the thread, run, step and task each belongs to",
		`  where: ${captureFolder}, on this machine; the bench reads it from there`,
		`  redacted: every header outside this list has its value replaced by [redacted], so an API key is never written: ${HEADERS_KEPT}`,
		`  retention: ${retentionDays} days; change it in gbench.json: { "capture": { "keep days": <n> } }`,
		`  while no bench runs: the hook keeps on writing, and deletes the files no bench read for ${Math.max(90, retentionDays)} days`,
		"  never leaves this machine: the hook makes no network call and sends no telemetry",
		"  for development servers only: it is off in CI, and never turn it on for a deployed server",
		"  turn it off: gbench capture off",
	];
}

/** Why nothing was written, where nobody said yes. */
export const NOTHING_WRITTEN =
	"nothing written: no yes. say yes on a terminal, or pass --ok '<their words>' once the human has agreed";

/** The person's yes as `--ok '<their words>'` gave it (CLI decision 2); none when not given. */
export const isOkGiven = (flags: Record<string, unknown>): boolean =>
	typeof flags.ok === "string" && flags.ok.trim() !== "";

/** The files a plan writes or changes, each with the lines in it. */
export function planLines(
	plan: CapturePlan,
	verb: "writes" | "removes",
): string[] {
	return [
		...plan.notes,
		...plan.changes.flatMap((change) => [
			`${verb} ${change.path}${change.lines.length > 0 ? ":" : ""}`,
			...change.lines.map((line) => `  ${line}`),
		]),
		...(plan.byHand
			? [
					`writes nothing: ${plan.byHand.why}`,
					...plan.byHand.lines.map((line) => `  ${line}`),
				]
			: []),
	];
}
