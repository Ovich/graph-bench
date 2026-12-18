// Empty and error states (GP1 GUI-18): a failed read says what, why, the next step in words and a retry; a missing thing
// is the screens' own (their tests); neither is bare text nor a command.
import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { isNotThere, ReadProblem } from "./read-problem";

test("a failed read names what failed, why, a next step in words and a retry", () => {
	const html = renderToStaticMarkup(
		<ReadProblem
			testId="x-problem"
			what="The experiments"
			problem="TypeError: Failed to fetch"
			onRetry={() => {}}
		/>,
	);
	expect(html).toContain('role="alert"');
	expect(html).toContain("<b>The experiments could not be read</b>");
	expect(html).toContain("Failed to fetch");
	expect(html).toContain("try again in a moment");
	expect(html).toMatch(/<button[^>]*data-testid="read-retry"[^>]*>try again</);
	expect(html).not.toContain("gbench ");
});

test("a 404 is a thing not there, anything else a failed read", () => {
	expect(isNotThere("404 no experiment 9")).toBe(true);
	expect(isNotThere("500 boom")).toBe(false);
	expect(isNotThere("TypeError: Failed to fetch")).toBe(false);
});
