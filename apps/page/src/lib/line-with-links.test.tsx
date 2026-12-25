import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { LineWithLinks } from "./line-with-links";

test("V2-29: the index's address in the earlier-records line is a link, its words around it kept", () => {
	const line =
		"earlier records of this repository are in C:/home/shared: open http://localhost:47861/open/ab12cd";
	expect(renderToStaticMarkup(<LineWithLinks line={line} />)).toBe(
		'earlier records of this repository are in C:/home/shared: open <a href="http://localhost:47861/open/ab12cd">http://localhost:47861/open/ab12cd</a>',
	);
});
