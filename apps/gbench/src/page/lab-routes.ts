// The labs, one lab's columns, and a column's copy (call-lab#D4, #D6): read from the records and the labs' files. Its Run is
// the machinery's (`/api/labs/:name/run`).
import { LabReading } from "../lab/reading";
import { RunReading } from "../runs/reading";
import type { PageAnswers } from "./answers";

const columnAsked = (of: string | null): "recorded" | "files" | undefined =>
	of === "recorded" || of === "files" ? of : undefined;

export const labRoutes = ({ records, forPage }: PageAnswers) => ({
	"/api/labs": forPage(() => Response.json(LabReading.list({ records }))),
	"/api/labs/:name": forPage(({ params }: Bun.BunRequest<string>) => {
		const { name = "" } = params;
		const page = LabReading.page({ records }, name, RunReading.withReplay);
		return page
			? Response.json(page)
			: new Response(`no lab ${name}`, { status: 404 });
	}),
	"/api/labs/:name/copy": forPage(({ params, url }: Bun.BunRequest<string>) => {
		const asked = new URL(url).searchParams;
		const of = columnAsked(asked.get("of"));
		if (!of) return new Response("of is recorded or files", { status: 400 });
		const copy = LabReading.columnCopy(
			{ records },
			params.name ?? "",
			of,
			asked.get("block") ?? "",
		);
		return typeof copy === "string"
			? new Response(copy, { status: 404 })
			: Response.json(copy);
	}),
});
