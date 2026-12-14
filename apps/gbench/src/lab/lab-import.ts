// `gbench lab --from-request <file|folder> …`: several recorded requests brought in at once, each a lab named after its file
// or, where that lab exists, its next variant. All are read before any is written, so a file that is none stops the whole.
import { basename } from "node:path";
import { EXIT, type VerbAnswer } from "@graph-bench/contracts";
import { Experiment } from "../experiment";
import { gbenchLine } from "../lib/command-lines";
import { plural } from "../lib/plural";
import { answerOf, refused } from "../lib/verb-answers";
import type { LabContext } from "./lab-context";
import { readFiles, readIndex, writeFiles, writeIndex } from "./lab-folder";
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
	if (files.length === 0) return refusedWith("no .json file there");
	const named = files.map(({ path, text }) => {
		const own = basename(path, ".json");
		// its own name where a lab can bear it, or has it already
		const isFree = labs.get(own) || !nameRefusal(context, own);
		const name =
			asked.as ?? (isFree ? own : own.replace(/[^A-Za-z0-9_.]+/g, "_"));
		return { path, text, name, isOwn: name === own || asked.as !== undefined };
	});
	const wrong = named.flatMap(({ path, text, name, isOwn }, at) => {
		const body = requestBodyOf(text, path);
		if (typeof body === "string") return [body];
		const other = named.slice(0, at).find((each) => each.name === name);
		if (other)
			return [`${other.path} and ${path} would both be the lab ${name}`];
		if (path === "stdin" && !asked.as)
			return ["stdin has no name: --as <name>"];
		const held = labs.get(name);
		if (!held) return nameRefusal(context, name) ?? [];
		const { source } = held;
		const from = source.from === "request" ? source.file : undefined;
		return isOwn || from === basename(path)
			? []
			: [`${path} would be the lab ${name}, which is ${from ?? "another's"}`];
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
	const before = new Map(
		named.flatMap(({ name }) => {
			const lab = labs.get(name);
			const index = lab && readIndex(lab.folder);
			return lab && index
				? [[lab.folder, { index, files: readFiles(lab.folder, index).files }]]
				: [];
		}),
	);
	const bringIn = ({ path, text, name }: (typeof named)[number]) => {
		const held = labs.get(name);
		const known = variants.ofLab(name).length;
		const start = parent && Experiment.request(parent, name);
		if (parent && !start) {
			lines.push(
				`${name}: it has no request of ${parent.address}, left as it was`,
			);
			return;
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
			return;
		}
		if (asked.tags.length) labs.addTags(name, asked.tags);
		const now = variants.ofLab(name);
		if (!held) count.made++;
		else if (now.length === known) count.same++;
		else {
			count.changed++;
			const variant = now.at(-1)?.name;
			if (asked.why && variant) variants.update(variant, { why: asked.why });
		}
	};
	try {
		for (const each of named) bringIn(each);
	} catch (error) {
		// half a version is none: every lab that was there holds again what it held
		for (const [folder, { index, files }] of before) {
			writeFiles(folder, files);
			writeIndex(folder, index);
		}
		return refusedWith(
			`a file could not be written (${error instanceof Error ? error.message : String(error)}): the labs hold what they held`,
		);
	}
	const tag = asked.tags[0];
	const said = [
		count.made ? `${plural(count.made, "new lab")}` : "",
		count.changed
			? `${plural(count.changed, "lab")} with a next request${parent ? ` from ${parent.label}` : ""}${asked.why ? `: ${asked.why}` : ""}`
			: "",
		count.same ? `${count.same} unchanged` : "",
		count.made && asked.why
			? "a new lab's first request is the original, --why is none of its"
			: "",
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
						// what has an answer already is not sent again, other labs of the tag included
						gbenchLine(
							"resend",
							"--tag",
							tag,
							...(count.changed && !asked.why
								? ["--why", "<the version, in a line>"]
								: []),
							"--n",
							"1",
							"--missing",
						),
					]
				: [gbenchLine("resend", named[0]?.name ?? "", "--n", "1")],
			lines.length ? EXIT.refused : EXIT.done,
			{ files: files.length, ...count },
		),
		acted: true,
	};
}
