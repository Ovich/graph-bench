// `gbench feedback` as typed: its four forms, what it refuses, the log it keeps, with no bench running and none started.
import { Database } from "bun:sqlite";
import { beforeEach, expect, test } from "bun:test";
import {
	appendFileSync,
	existsSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { FeedbackNote } from "@graph-bench/contracts";
import { useScratchBenchHome } from "../lib/bench-home.fixture";
import { linesByKind } from "../lib/cli-output";
import { NO_ENV_FILE } from "../lib/self-command";
import { parseCommand } from "../lib/verb-table";
import { Records } from "../records";
import { setupOf } from "../records/recorded-fixture";
import { feedbackAnswer } from "./feedback-verb";

const home = useScratchBenchHome();
const log = join(home, "feedback.jsonl");
const folder = join(
	mkdtempSync(join(tmpdir(), "gbench-feedback-")),
	"parcel-desk",
);
mkdirSync(folder);
beforeEach(() => rmSync(log, { force: true }));

function typed(...words: string[]) {
	const command = parseCommand(["feedback", ...words]);
	if ("refused" in command) throw new Error(command.refused);
	return feedbackAnswer({
		folder,
		address: "gbench://parcel-desk",
		args: command.args,
		flags: command.flags,
	});
}
const listed = async () =>
	((await typed("list")).data as { notes: FeedbackNote[] }).notes;

test("a note is kept cleaned, its number, its kind and the command it is about said; the log never holds what was left out", async () => {
	const answer = await typed(
		"case refused support/r41 twice: it reads C:\\Users\\ana\\rules.json of parcel-desk",
	);
	expect(answer).toMatchObject({ exit: 0, kind: "feedback" });
	expect(answer.text).toBe(
		[
			"noted, #1, kept on this computer, nothing sent:",
			"  case refused <a run> twice: it reads <a path> of <the project>",
			"left out: 1 run, 1 path, the project",
		].join("\n"),
	);
	expect(readFileSync(log, "utf8")).not.toMatch(/ana|r41|parcel/);
	await typed("gbench show cuts both", "outputs", "--kind", "bug");
	expect(await listed()).toMatchObject([
		{ n: 2, kind: "bug", verb: "show", text: "gbench show cuts both outputs" },
		{ n: 1, kind: "friction", verb: "case", left: { run: 1, path: 1 } },
	]);
	expect((await listed())[0]).not.toHaveProperty("id");
});

test("the names the project's records hold are left out, read from them as they are", async () => {
	const records = Records.open(folder, { clock: () => new Date() });
	records.experiments.add(
		"one",
		setupOf([], {
			file: {
				path: "experiment.yaml",
				read: {
					...setupOf().file.read,
					see: "warmer replies",
					cases: { "late-parcel": { shows: "a parcel late" } },
				},
			},
		}),
	);
	const database = new Database(
		join(records.project.recordsFolder, "records.sqlite"),
	);
	database.run(
		`INSERT INTO tasks (graph_id, run_name, namespace, node, task_id, step, started_at)
		VALUES ('claims', 'r1', '', 'weigh_claim', 't1', 1, ''), ('claims', 'r1', '', '__start__', 't0', 0, '')`,
	);
	database.run(
		"INSERT INTO graphs (graph_id, url, language, state, since) VALUES ('claims', '', 'js', 'up', '')",
	);
	database.close();
	records.close();
	const { text } = await typed(
		"claims stops in weigh_claim on late-parcel, in warmer replies, at the start",
	);
	expect(text).toContain(
		"  <a graph> stops in <a step> on <a case>, in <an experiment>, at the start\n",
	);
});

test("list has every note whole, the open ones first, the closed with why; none says so", async () => {
	expect((await typed("list")).text).toBe("no note on gbench itself yet");
	await typed("list was slow twice");
	await typed("find found nothing twice");
	await typed("close", "2", "fixed,", "see ~/notes/fix.md");
	const { text } = await typed("list");
	expect(text).toStartWith("1 open note on gbench itself, 1 closed\n#1 ");
	expect(text).toContain("  list was slow twice\n#2 friction · gbench find · ");
	expect(text).toEndWith("  closed: fixed, see <a path>");
	expect(readFileSync(log, "utf8")).not.toContain("notes/fix");
});

test("report gives the text and a link to a public issue, rewritten where a text is given, and writes nothing", async () => {
	await typed("try counted the new ones as kept", "--kind", "bug");
	const before = readFileSync(log, "utf8");
	const answer = await typed("report", "1");
	expect(answer.text).toContain(
		"try counted the new ones as kept\ngraph-bench",
	);
	expect(answer.text).toContain("The issue will be public: read it");
	const { ask, fill } = linesByKind(answer, []);
	expect(ask[0]).toStartWith("show the person this text and link");
	expect(fill[0]).toStartWith("gbench feedback close 1 ");
	const link = new URL((answer.data as { link: string }).link);
	expect(link.origin + link.pathname).toBe(
		"https://github.com/Ovich/graph-bench/issues/new",
	);
	expect(link.searchParams.get("title")).toBe(
		"bug: try counted the new ones as kept",
	);
	const again = await typed("report", "#1", "shorter, of parcel-desk");
	expect(again.text).toStartWith("shorter, of <the project>\n");
	expect((again.data as { link: string }).link).toContain("shorter");
	expect(readFileSync(log, "utf8")).toBe(before);
});

test("a longer note comes from a file", async () => {
	const file = join(folder, "note.md");
	writeFileSync(file, "\uFEFFfinish said two things:\n- one\n- two\n");
	await typed("--note-file", file, "--kind", "idea");
	expect(await listed()).toMatchObject([
		{
			kind: "idea",
			verb: "finish",
			text: "finish said two things:\n- one\n- two",
		},
	]);
});

test("what does not hold is refused, and nothing is written", async () => {
	for (const [words, why] of [
		[[], "it is empty"],
		[["lsit"], "a note says what happened"],
		[["it", "broke", "--kind", "rant"], "--kind is one of bug, friction, idea"],
		[["x ".repeat(2_500)], "4000 at most"],
		[["--note-file", "no-such-file"], "cannot read"],
		[["report"], "which note?"],
		[["close", "7", "done"], "no note #7"],
	] as [string[], string][]) {
		const answer = await typed(...words);
		expect(answer.exit).toBe(2);
		expect(answer.text).toContain(why);
	}
	expect(existsSync(log)).toBe(false);
	await typed("try it twice");
	expect((await typed("close", "1")).text).toContain("close says why");
	await typed("close", "1", "done");
	expect((await typed("report", "1")).text).toBe("#1 is closed already: done");
});

test("a line cut short takes no note along and moves no number", async () => {
	await typed("the first one");
	appendFileSync(log, '\n{"id":"x","at":"2027-01-01T0');
	await typed("the second one");
	expect((await listed()).map(({ n, text }) => [n, text])).toEqual([
		[2, "the second one"],
		[1, "the first one"],
	]);
});

test("two agents writing at once lose no note, each told its own number; no bench is started", async () => {
	const each = 4;
	const writer = (name: string) =>
		Bun.spawn(
			[
				"bun",
				NO_ENV_FILE,
				"-e",
				`import { addNote } from ${JSON.stringify(join(import.meta.dir, "notes-log.ts"))};
				for (let i = 0; i < 50; i++) {
					const text = "${name} " + i;
					const note = addNote({ at: new Date().toISOString(), kind: "idea", version: "1", os: "x", text, left: {} });
					if (note.text !== text) throw new Error("another's number");
				}`,
			],
			{ env: { ...process.env, GBENCH_HOME: home }, windowsHide: true },
		);
	const codes = await Promise.all(
		Array.from({ length: each }, (_, at) => writer(`w${at}`).exited),
	);
	expect(codes).toEqual([0, 0, 0, 0]);
	const notes = await listed();
	expect(notes).toHaveLength(each * 50);
	expect(new Set(notes.map(({ text }) => text)).size).toBe(each * 50);
	expect(existsSync(join(home, "instances"))).toBe(false);
}, 30_000);
