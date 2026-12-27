import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { CriterionTold } from "./criterion-name";

const asks = "How clear is the reply?";

test("a graded criterion's tip says what each grade means, 1 to 5; the others' have no such list", () => {
	const scale = ["unclear", "vague", "fair", "clear", "clear at once"];
	const graded = renderToStaticMarkup(
		<CriterionTold
			name="how clear"
			asked={{ asks, grader: "single", scale }}
		/>,
	);
	expect(
		[...graded.matchAll(/<li>(.*?)<\/li>/g)].map(([, each]) => each),
	).toEqual(scale);
	expect(graded).toContain("Judges grade 1 to 5");
	expect(
		renderToStaticMarkup(
			<CriterionTold name="how clear" asked={{ asks, grader: "pairwise" }} />,
		),
	).not.toContain("<ol");
});
