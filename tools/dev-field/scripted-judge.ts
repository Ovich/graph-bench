// The dev field's judging agent (dev tooling, never shipped): it runs `gbench judge` as the judging agent would and
// answers each file it is handed from the file's own answer line, so an experiment's judgments come in at $0 and the
// same every time. It judges nothing: a pick goes to the output the examples' stand-in gave the higher quality in
// "[vary]" (T136d), the first shown when the two are within NEAR_TIE (a judge's lean to position, so the two orders of a
// pair can disagree), and to the first choice of each `<a|b>` when an output carries no quality.
import { readFileSync, writeFileSync } from "node:fs";

/** Qualities closer than this read as a tie a judge breaks by position. */
const NEAR_TIE = 0.1;
/** How the stand-in's "[vary]" answer says its quality. */
const STAND_IN_QUALITY = /\bquality (\d\.\d\d)\b/;

/** One item of a judge file: its id, and the text under each of its labels (`output A`, `output B`, `output`). */
type JudgedItem = { id: string; shown: Map<string, string> };

/** The items under the file's `## case` headings: an id at the line's start, a label indented 2, its text 4. */
function itemsOf(lines: readonly string[]): JudgedItem[] {
	const items: JudgedItem[] = [];
	let label = "";
	for (const line of lines.slice(
		lines.findIndex((each) => each.startsWith("## ")),
	)) {
		const item = items.at(-1);
		if (line.startsWith("## ") || !line.trim()) continue;
		if (!line.startsWith(" "))
			items.push({ id: line.trim(), shown: new Map() });
		else if (/^ {2}\S.*:$/.test(line)) {
			label = line.trim().slice(0, -1);
			item?.shown.set(label, "");
		} else
			item?.shown.set(label, `${item.shown.get(label) ?? ""}${line.trim()}\n`);
	}
	return items;
}

const qualityOf = (text: string | undefined): number | undefined => {
	const found = STAND_IN_QUALITY.exec(text ?? "");
	return found ? Number(found[1]) : undefined;
};

/** The pick between a pair's two outputs by their stand-in qualities; none when either carries none. */
function standInPick(shownA: string, shownB: string): "A" | "B" | undefined {
	const [a, b] = [qualityOf(shownA), qualityOf(shownB)];
	if (a === undefined || b === undefined) return undefined;
	return Math.abs(a - b) < NEAR_TIE || a > b ? "A" : "B";
}

/** The answer lines of one judge file: one per item, in its order. */
export function scriptedAnswers(file: string): { to: string; lines: string } {
	const text = readFileSync(file, "utf8").split(/\r?\n/);
	const template = text.findIndex((line) => line.startsWith('{"'));
	const to = text[template - 1]?.trim();
	if (template < 0 || !to)
		throw new Error(`${file}: no answer line to fill in`);
	const shape = JSON.parse(text[template] as string) as Record<string, string>;
	const filled = ({ id, shown }: JudgedItem) => {
		const picked = standInPick(
			shown.get("output A") ?? "",
			shown.get("output B") ?? "",
		);
		return Object.fromEntries(
			Object.entries(shape).map(([key, value]) => {
				const choices = /^<([^>]*\|[^>]*)>$/.exec(value)?.[1]?.split("|");
				if (choices)
					return [
						key,
						picked && choices.includes(picked) ? picked : choices[0],
					];
				if (/\bid\b/.test(value)) return [key, id];
				return [key, "scripted by the dev field"];
			}),
		);
	};
	return {
		to,
		lines: `${itemsOf(text)
			.map((item) => JSON.stringify(filled(item)))
			.join("\n")}\n`,
	};
}

/** How long a step's judging may take, and how often a file may come back answered, before the feed calls it stuck. */
export const JUDGING_LIMITS = {
	deadlineMs: 10 * 60_000,
	mostHandOuts: 5,
	/** Between two `gbench judge` that handed out nothing new. */
	waitMs: 1_000,
};

/** `gbench judge` again and again while `until` is pending, each file handed out answered; ends once it settled and the
 * bench hands out nothing more. `judge` runs the verb and gives its `--json` answer's files. Past the deadline, or a file
 * handed out again `mostHandOuts` times (its answers never taken), it ends with an error naming it. */
export async function judgeWhile(
	until: Promise<unknown>,
	judge: () => Promise<string[]>,
	limits: Partial<typeof JUDGING_LIMITS> = {},
): Promise<number> {
	const { deadlineMs, mostHandOuts, waitMs } = { ...JUDGING_LIMITS, ...limits };
	let settled = false;
	void until.finally(() => {
		settled = true;
	});
	const handOutsOf = new Map<string, number>();
	const deadline = Date.now() + deadlineMs;
	let answered = 0;
	for (;;) {
		if (Date.now() > deadline)
			throw new Error(
				`still judging after ${Math.round(deadlineMs / 1000)} s: ${[...handOutsOf.keys()].join(", ") || "no file handed out"}`,
			);
		const files = await judge();
		let isAllNew = true;
		for (const file of files) {
			const handOuts = (handOutsOf.get(file) ?? 0) + 1;
			handOutsOf.set(file, handOuts);
			if (handOuts >= mostHandOuts)
				throw new Error(
					`${file} handed out ${handOuts} times: its answers are never taken`,
				);
			if (handOuts > 1) isAllNew = false;
			const { to, lines } = scriptedAnswers(file);
			writeFileSync(to, lines);
			answered++;
		}
		if (settled && files.length === 0) return answered;
		if (files.length === 0 || !isAllNew) await Bun.sleep(waitMs);
	}
}
