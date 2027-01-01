// The experiments: each as its list draws it, and the one opened, whole, at its own address (page-apart#D5). Each is worked
// out again only when what it is read from moved (`experiment/reading/experiments-kept.ts`), a piece at a time; then the
// answer is read in one go from what is kept: it is of one moment, and no other request waits behind it (page-apart#D6).
import type {
	ExperimentsOverview,
	OverviewExperiment,
} from "@graph-bench/contracts";
import { readSpendAhead } from "../cost/reading";
import { ExperimentReading } from "../experiment/reading";
import { workSlices } from "../lib/work-slices";
import type { PageAnswers } from "./answers";

export const experimentsRoutes = ({ records, forPage }: PageAnswers) => ({
	"/api/experiments-listed": forPage(async () => {
		const pause = workSlices();
		// a draft's line says the day's budget left
		await readSpendAhead(records, pause);
		await ExperimentReading.readAhead(records, pause);
		const overview = records.atOneMoment((): ExperimentsOverview => {
			const setups = ExperimentReading.setups(records);
			return {
				experiments: ExperimentReading.listed(records),
				...(setups ? { setups } : {}),
			};
		});
		return Response.json(overview);
	}),
	// The list's address up to 0.4.24, whose page reads each experiment whole there: one still open under this bench would
	// draw the light list as its own and fail. Answered nothing, it keeps what it drew until it is reloaded.
	"/api/experiments": forPage(
		() =>
			new Response("the experiments are listed at /api/experiments-listed", {
				status: 404,
			}),
	),
	"/api/experiments/:n": forPage(async ({ params }: Bun.BunRequest<string>) => {
		const n = Number(params.n);
		await ExperimentReading.readAhead(records, workSlices(), n);
		const shown = records.atOneMoment(() =>
			ExperimentReading.shown(records, n),
		);
		return shown
			? Response.json(shown satisfies OverviewExperiment)
			: new Response(`no experiment ${params.n}`, { status: 404 });
	}),
});
