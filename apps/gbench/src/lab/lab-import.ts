// `gbench lab --from-request <file|folder> …`: several recorded requests brought in at once, each a lab named after its file
// or, where that lab exists, its next variant. All are read before any is written, so a file that is none stops the whole.
import { basename } from "node:path";
import { EXIT, type VerbAnswer } from "@graph-bench/contracts";
import { Experiment } from "../experiment";
import { gbenchLine } from "../lib/command-lines";
import { plural } from "../lib/plural";
import { answerOf, refused } from "../lib/verb-answers";
import type { LabContext } from "./lab-context";
import { readIndex, writeIndex } from "./lab-folder";
import { nameRefusal, openedLab } from "./lab-opening";
import { requestBodyOf } from "./lab-reimport";

export function importedFiles(
	context: LabContext,
	files: { path: string; text: string }[],
	asked: { as?: string; tags: string[]; why?: string; from?: string },
): VerbAnswer {
	const { labs, variants, experiments } = context.records;
	const refusedWith = (why: string) =>
		refused(context, "lab", `${why}; nothing was brought in`, [
			"gbench lab --help",
		]);
	const named = files.map(({ path, text }) => ({
		path,
		text,
		name: asked.as ?? basename(path, ".json").replace(/\W+/g, "_"),
	}));
	if (new Set(named.map(({ name }) => name)).size < named.length)
		return refusedWith(
			asked.as
				? "--as names one lab, and these are several files"
				: "two files have the same name",
		);
	const wrong = named.flatMap(({ path, text, name }) => {
		const body = requestBodyOf(text, path);
		const reason = labs.get(name) ? undefined : nameRefusal(context, name);
		return typeof body === "string" ? [body] : reason ? [reason] : [];
	});
	if (wrong[0]) return refusedWith(wrong.join("\n"));
	const experiment = experiments.current();
	const parent =
		asked.from && experiment
			? Experiment.versionTyped(context, experiment, asked.from)
			: undefined;
	if (asked.from && !parent)
		return refusedWith(
			`--from takes a version of the open experiment, v12 or original, not ${asked.from}`,
		);
	const lines: string[] = [];
	const count = { made: 0, changed: 0, same: 0 };
	for (const { path, text, name } of named) {
		const held = labs.get(name);
		const before = variants.ofLab(name).length;
		const start = parent && Experiment.request(parent, name);
		if (parent && !start) {
			lines.push(
				`${name}: it has no request of ${parent.address}, left as it was`,
			);
			continue;
		}
		const index = held && readIndex(held.folder);
		if (held && index && start)
			writeIndex(held.folder, { ...index, base: start });
		const opened = openedLab(
			context,
			undefined,
			{ "from-request": path, as: name },
			text,
		);
		if (opened.exit !== EXIT.done) {
			lines.push(`${name}: ${opened.text.split("\n")[0]}`);
			continue;
		}
		if (asked.tags.length) labs.addTags(name, asked.tags);
		const now = variants.ofLab(name);
		if (!held) count.made++;
		else if (now.length === before) {
			count.same++;
			// nothing new to send: the lab stays on what it held
			if (index) writeIndex(held.folder, index);
		} else {
			count.changed++;
			const variant = now.at(-1)?.name;
			if (asked.why && variant) variants.update(variant, { why: asked.why });
		}
	}
	const tag = asked.tags[0];
	const said = [
		count.made ? `${plural(count.made, "new lab")}` : "",
		count.changed
			? `${plural(count.changed, "lab")} with a next request${parent ? ` from ${parent.label}` : ""}${asked.why ? `: ${asked.why}` : ""}`
			: "",
		count.same ? `${count.same} unchanged` : "",
	].filter(Boolean);
	return {
		...answerOf(
			context,
			"lab",
			[`${plural(files.length, "file")}: ${said.join(", ")}`, ...lines].join(
				"\n",
			),
			tag
				? [
						gbenchLine(
							"resend",
							"--tag",
							tag,
							...(count.changed && !asked.why
								? ["--why", "<the version, in a line>"]
								: []),
							"--n",
							"1",
						),
					]
				: ["gbench lab --help"],
			lines.length ? EXIT.refused : EXIT.done,
			{ files: files.length, ...count },
		),
		acted: true,
	};
}
