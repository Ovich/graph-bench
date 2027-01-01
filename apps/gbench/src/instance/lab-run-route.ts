// call-lab#D7: the page's Run, a lab's samples sent with the app's own key: the machinery's, as it sends.
import { Lab } from "../lab";
import type { InstanceContext } from "./verb-routes";

/** The most samples one press of the page's Run sends (call-lab#D7). */
const PAGE_RUNS_MOST = 50;

/** `POST /api/labs/:name/run` with `LabRunAsk`: `LabRunAnswer`, 409 with why it cannot go. */
export async function labRunResponse(
	context: InstanceContext,
	name: string,
	request: Request,
): Promise<Response> {
	const asked = (await request.json().catch(() => null)) as {
		of?: unknown;
		n?: unknown;
	} | null;
	const of =
		asked?.of === "recorded" || asked?.of === "files" ? asked.of : undefined;
	const n = Number(asked?.n);
	if (!of || !Number.isInteger(n) || n < 1 || n > PAGE_RUNS_MOST)
		return new Response(
			`a run takes of (recorded or files) and n (1 to ${PAGE_RUNS_MOST})`,
			{ status: 400 },
		);
	const ran = Lab.run(context, name, { of, n });
	if (!ran) return new Response(`no lab ${name}`, { status: 404 });
	return Response.json(ran, { status: "stop" in ran ? 409 : 200 });
}
