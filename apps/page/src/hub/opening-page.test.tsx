// The opening page in each state (prototype index-opening): starting, the seconds after 10 s outside the live line, its
// bench answering, could not start with what to do by why, the index lost; the project named from the first paint.
import { expect, test } from "bun:test";
import type { OpeningProject } from "@graph-bench/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { OpeningShown, type Shown } from "./opening-page";

const textOf = (html: string) =>
	html
		.replace(/<[^>]*>/g, " ")
		.replaceAll(/\s+/g, " ")
		.replaceAll("&#x27;", "'")
		.trim();
const project: OpeningProject = {
	key: "9bb480d9aa00ff11",
	name: "JOBAPP",
	folder: "C:\\JOBAPP",
	since: "2026-12-22T01:00:00.000Z",
	limitMs: 30_000,
};
const at = (seconds: number) => Date.parse(project.since) + seconds * 1000;
const shown = (state: Shown, seconds = 2) =>
	renderToStaticMarkup(
		<OpeningShown project={project} shown={state} now={at(seconds)} />,
	);

test("the first paint: the project's name and folder, its bench starting", () => {
	const html = shown({ starting: true });
	expect(textOf(html)).toBe("JOBAPP starting its bench C:\\JOBAPP");
	expect(html).toContain('class="pulse waits"');
});

test("still starting: the seconds from the index's start, outside the live line", () => {
	expect(textOf(shown({ starting: true }, 9))).not.toContain(" s ");
	const slow = shown({ starting: true }, 14);
	expect(textOf(slow)).toContain("starting its bench · 14 s");
	expect(slow).toContain(
		'<span aria-live="polite">starting its bench</span><span class="secs">',
	);
});

test("its bench answers: the green dot, said", () => {
	const html = shown({ url: "http://localhost:47130/" });
	expect(textOf(html)).toContain("its bench answers: opening it");
	expect(html).toContain('class="dot"');
});

test("could not start: its reason, and what to do when something does", () => {
	const busy = shown({
		failed: "instance busy (pid 4120) on :47130, not answering",
		next: "ask the agent working there to stop its bench, then open it again",
	});
	expect(textOf(busy)).toBe(
		"JOBAPP could not start: instance busy (pid 4120) on :47130, not answering C:\\JOBAPP ask the agent working there to stop its bench, then open it again",
	);
	expect(busy).toContain('class="dot err"');
	expect(busy).toContain('class="line err"');
	const other = shown({ failed: "the instance did not start" });
	expect(other).not.toContain("opening-next");
	const lost = shown({
		failed: "the index stopped answering",
		next: "open it again from the project",
		lost: true,
	});
	expect(textOf(lost)).toBe(
		"JOBAPP the index stopped answering C:\\JOBAPP open it again from the project",
	);
});
