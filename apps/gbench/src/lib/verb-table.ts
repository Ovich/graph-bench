// The 11 verbs of the product design §3.10 (#1109, PD103: no `env`); those not built yet name their sprint (grounding#D21).
export interface VerbEntry {
	verb: string;
	usage: string;
	/** The sprint that builds it; undefined once built. */
	sprint?: number;
}

export const verbTable: VerbEntry[] = [
	{
		verb: "",
		usage:
			"gbench [--stop]            start or join this folder's instance; print a fresh link to the page",
	},
	{
		verb: "attach",
		usage: "gbench attach <url>        attach an Agent Server's graphs",
		sprint: 2,
	},
	{
		verb: "doctor",
		usage:
			"gbench doctor [--url <url|port>]   an Agent Server's state, language and graphs; the instance",
	},
	{
		verb: "run",
		usage: "gbench run <graph_id> --input <json|@file|->   start a run",
		sprint: 2,
	},
	{
		verb: "wait",
		usage: "gbench wait <run> [--for 90]   wait on a run",
		sprint: 2,
	},
	{
		verb: "resume",
		usage:
			"gbench resume <thread> [--value <json|@file|->]   resume an interrupted thread",
		sprint: 2,
	},
	{
		verb: "show",
		usage: "gbench show <address>      read a run, a call, a block or a lens",
		sprint: 2,
	},
	{
		verb: "lab",
		usage: "gbench lab <call> --as <name>   a call lab from a call",
		sprint: 5,
	},
	{
		verb: "resend",
		usage: "gbench resend <lab> [--n 3]   send a lab's variant",
		sprint: 5,
	},
	{
		verb: "experiment",
		usage:
			'gbench experiment "<question>" --mandate <file|->   open an experiment',
		sprint: 6,
	},
	{
		verb: "verdict",
		usage:
			"gbench verdict <variant> keep|drop|next '<what holds>'   record a verdict",
		sprint: 6,
	},
];

export function usageText(): string {
	return [
		"usage:",
		...verbTable.map(
			(entry) =>
				`  ${entry.usage}${entry.sprint ? `   (sprint ${entry.sprint})` : ""}`,
		),
		"  every verb takes --json and --help",
	].join("\n");
}

function editDistance(left: string, right: string): number {
	let previous = Array.from({ length: right.length + 1 }, (_, index) => index);
	for (let row = 1; row <= left.length; row++) {
		const current = [row];
		for (let column = 1; column <= right.length; column++) {
			const substitution =
				(previous[column - 1] ?? 0) +
				(left[row - 1] === right[column - 1] ? 0 : 1);
			current.push(
				Math.min(
					(previous[column] ?? 0) + 1,
					(current[column - 1] ?? 0) + 1,
					substitution,
				),
			);
		}
		previous = current;
	}
	return previous[right.length] ?? 0;
}

/** The closest known name within two edits, for a refusal's did-you-mean (PD42). */
export function closestName(
	typed: string,
	known: string[],
): string | undefined {
	const ranked = known
		.map((name) => ({ name, distance: editDistance(typed, name) }))
		.sort((left, right) => left.distance - right.distance);
	const best = ranked[0];
	return best && best.distance <= 2 ? best.name : undefined;
}
