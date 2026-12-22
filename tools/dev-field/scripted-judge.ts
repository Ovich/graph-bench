// The dev field's judging agent (dev tooling, never shipped): it runs `gbench judge` as the judging agent would and
// answers each file it is handed from the file's own answer line, the first choice of each `<a|b>` and the output's id,
// so an experiment's judgments come in at $0 and the same every time. It judges nothing: the verdicts are placeholders.
import { readFileSync, writeFileSync } from "node:fs";

/** The answer lines of one judge file: one per output, its id taken from the line under each `## ` heading. */
export function scriptedAnswers(file: string): { to: string; lines: string } {
	const text = readFileSync(file, "utf8").split(/\r?\n/);
	const template = text.findIndex((line) => line.startsWith('{"'));
	const to = text[template - 1]?.trim();
	if (template < 0 || !to)
		throw new Error(`${file}: no answer line to fill in`);
	const ids = text.flatMap((line, at) =>
		line.startsWith("## ") ? [text[at + 1]?.trim() ?? ""] : [],
	);
	const shape = JSON.parse(text[template] as string) as Record<string, string>;
	const filled = (id: string) =>
		Object.fromEntries(
			Object.entries(shape).map(([key, value]) => {
				const choices = /^<([^>]*\|[^>]*)>$/.exec(value);
				if (choices) return [key, choices[1]?.split("|")[0]];
				if (/\bid\b/.test(value)) return [key, id];
				return [key, "scripted by the dev field"];
			}),
		);
	return {
		to,
		lines: `${ids.map((id) => JSON.stringify(filled(id))).join("\n")}\n`,
	};
}

/** `gbench judge` again and again while `until` is pending, each file handed out answered; ends once it settled and the
 * bench hands out nothing more. `judge` runs the verb and gives its `--json` answer's files. */
export async function judgeWhile(
	until: Promise<unknown>,
	judge: () => Promise<string[]>,
): Promise<number> {
	let settled = false;
	void until.finally(() => {
		settled = true;
	});
	let answered = 0;
	for (;;) {
		const files = await judge();
		for (const file of files) {
			const { to, lines } = scriptedAnswers(file);
			writeFileSync(to, lines);
			answered++;
		}
		if (settled && files.length === 0) return answered;
		if (files.length === 0) await Bun.sleep(1_000);
	}
}
