import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { CheckFigures } from "./marks";

test("with several graders the figure names the one it counts, the others in its title", () => {
	const html = renderToStaticMarkup(
		<CheckFigures
			check="passed"
			count={[1, 1, { by: "judge-a", others: "judge-b 0/1" }]}
			original={[1, 2]}
		/>,
	);
	expect(html).toContain("by judge-a");
	expect(html).toContain("the marks of judge-a; judge-b 0/1");
	expect(html).toContain("from 1/2");
});

test("with one grader the figure names none", () => {
	const html = renderToStaticMarkup(
		<CheckFigures check="passed" count={[1, 1]} original={[1, 2]} />,
	);
	expect(html).not.toContain("by ");
	expect(html).not.toContain("the marks of");
});

test("a mark nobody gave is an empty cell, never words beside the check's name", () => {
	const html = renderToStaticMarkup(<CheckFigures check="passed" line />);
	expect(html.replace(/<[^>]+>/g, "")).toBe("");
});
