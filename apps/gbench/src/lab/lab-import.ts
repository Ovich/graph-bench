// `gbench lab --from-request <file|folder> …`: several recorded requests brought in at once, each a lab named after its file
// or, where that lab exists, its next variant. All are read before any is written, so a file that is none stops the whole.
import { basename } from "node:path";
import { EXIT, type VerbAnswer } from "@graph-bench/contracts";
import { Experiment, ORIGINAL } from "../experiment";
import { gbenchLine } from "../lib/command-lines";
import { plural } from "../lib/plural";
import { answerOf, refused } from "../lib/verb-answers";
import type { LabContext } from "./lab-context";
import { readFiles, readIndex, writeFiles, writeIndex } from "./lab-folder";
import { nameRefusal, openedLab } from "./lab-opening";
import { requestBodyOf, unsentOriginalOf } from "./lab-reimport";

/** What a lab held before: its index, which says what it sends, and its files. */
interface Held {
	index: ReturnType<typeof readIndex>;
	files: ReturnType<typeof readFiles>["files"];
}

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
	const labNameOf = (own: string) => own.replace(/[^A-Za-z0-9_.]+/g, "_");
	const named = files.map(({ path, text }) => {
		const own = basename(path, ".json");
		// its own name where a lab can bear it, or has it already
		const isFree = labs.get(own) || !nameRefusal(context, own);
		const name = asked.as ?? (isFree ? own : labNameOf(own));
		return { path, text, name };
	});
	const wrong = named.flatMap(({ path, text, name }, at) => {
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
		// its name was made from another file's, or this one's would be
		const isMade =
			basename(path, ".json") !== name ||
			(from &&
				basename(from, ".json") !== name &&
				labNameOf(basename(from, ".json")) === name);
		return asked.as || !isMade || from === basename(path)
			? []
			: [`${path} would be the lab ${name}, which is ${from ?? "another's"}`];
	});
	if (wrong[0]) return refusedWith(wrong.join("\n"));
	const experiment = experiments.current();
	const held =
		asked.from && experiment
			? Experiment.versionTyped(context, experiment, asked.from)
			: undefined;
	// an original brought in and never sent is the original all the same: what is written from it says so
	const parent =
		held ??
		(asked.from === ORIGINAL
			? unsentOriginalOf(
					context,
					named.flatMap(({ name }) => labs.get(name) ?? []),
				)
			: undefined);
	if (asked.from && !parent)
		return refusedWith(
			`--from takes a version of the open experiment, v12 or original, not ${asked.from}`,
		);
	const lines: string[] = [];
	const count = { changed: 0, same: 0 };
	const made: string[] = [];
	/** By what they hold again, the labs an older request came back to. */
	const again = new Map<string, number>();
	const before = new Map<string, Held>(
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
		const was = held && before.get(held.folder);
		if (held && was && start)
			writeIndex(held.folder, { ...was.index, base: start });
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
		if (!held) made.push(name);
		else {
			const { base } = readIndex(held.folder);
			// one that a line brought in and failed was never sent: it is this version's
			const isUnsent =
				base && base !== name && !context.records.tries.lastRoundOf(base);
			if (now.length > known || isUnsent) {
				count.changed++;
				if (asked.why && base) variants.update(base, { why: asked.why });
				return;
			}
			count.same++;
			if (!was || !base || base === was.index.base) return;
			if (start) {
				writeIndex(held.folder, was.index);
				writeFiles(held.folder, was.files);
				return;
			}
			const words =
				(experiment && Experiment.version(context, experiment, base)?.label) ??
				"an earlier request";
			again.set(words, (again.get(words) ?? 0) + 1);
		}
	};
	try {
		for (const each of named) bringIn(each);
	} catch (error) {
		// half a version is none: every lab that was there holds again what it held, one that cannot is named
		const stuck = new Set<string>();
		const each = (write: (folder: string, was: Held) => void) => {
			for (const [folder, was] of before)
				try {
					write(folder, was);
				} catch {
					stuck.add(basename(folder));
				}
		};
		// what a lab sends is its index: all of them first
		each((folder, { index }) => writeIndex(folder, index));
		each((folder, { files }) => writeFiles(folder, files));
		return refused(
			context,
			"lab",
			[
				`a file could not be written (${error instanceof Error ? error.message : String(error)}): the labs hold what they held`,
				...(stuck.size
					? [
							`except ${[...stuck].join(", ")}: look before you send one of them`,
						]
					: []),
				...(made.length ? [`new labs made before it: ${made.join(", ")}`] : []),
			].join("\n"),
			["gbench lab --help"],
		);
	}
	const tag = asked.tags[0];
	const said = [
		made.length ? plural(made.length, "new lab") : "",
		count.changed
			? `${plural(count.changed, "lab")} with a next request${parent ? ` from ${parent.label}` : ""}${asked.why ? `: ${asked.why}` : ""}`
			: "",
		count.same ? `${count.same} unchanged` : "",
		...[...again].map(
			([words, labs]) =>
				`${plural(labs, "lab")} hold ${words} again${asked.why ? ", and it keeps its own why" : ""}`,
		),
		made.length && asked.why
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
			{ files: files.length, made: made.length, ...count },
		),
		acted: true,
	};
}
