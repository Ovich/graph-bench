import { expect, test } from "bun:test";
import { sourceParts } from "./case-sources";

test("each `# name` opens a part; JSON is laid out, text stays text", () => {
	const parts = sourceParts(
		'# requirements\n[{"id":"q1"}]\n# profile\n{"title":"A"}\n# notes\nplain words',
	);
	expect(parts.map((part) => part.title)).toEqual([
		"requirements",
		"profile",
		"notes",
	]);
	expect(parts[0]?.json).toBe('[\n  {\n    "id": "q1"\n  }\n]');
	expect(parts[2]).toEqual({ title: "notes", text: "plain words" });
});

test("a broken JSON reads as text", () => {
	expect(sourceParts("# x\n{not json")[0]).toEqual({
		title: "x",
		text: "{not json",
	});
});
