import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { CheckFigure } from "./marks";

test("with several graders the figure names the one it counts, the others in its title; with one it names none", () => {
	const html = renderToStaticMarkup(
		<CheckFigure count={[1, 1, { by: "judge-a", others: "judge-b 0/1" }]} />,
	);
	expect(html).toContain("by judge-a");
	expect(html).toContain("the marks of judge-a; judge-b 0/1");
	const one = renderToStaticMarkup(<CheckFigure count={[1, 1]} />);
	expect(one).not.toContain("by ");
	expect(one).not.toContain("the marks of");
});

test("a mark nobody gave is an empty cell, never words beside the check's name", () => {
	expect(renderToStaticMarkup(<CheckFigure count={undefined} />)).toBe("");
});
