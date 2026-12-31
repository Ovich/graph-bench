// The experiments: each as its list draws it, and the one opened, whole, at its own address (page-apart#D5). Each is worked
// out again only when what it is read from moved (`experiment/reading/experiments-kept.ts`).
import type {
	ExperimentsOverview,
	OverviewExperiment,
} from "@graph-bench/contracts";
import { ExperimentReading } from "../experiment/reading";
import type { PageAnswers } from "./answers";

export const experimentsRoutes = ({ records, forPage }: PageAnswers) => ({
	"/api/experiments": forPage(() => {
		const setups = ExperimentReading.setups(records);
		return Response.json({
			experiments: ExperimentReading.listed(records),
			...(setups ? { setups } : {}),
		} satisfies ExperimentsOverview);
	}),
	"/api/experiments/:n": forPage(({ params }: Bun.BunRequest<string>) => {
		const shown = ExperimentReading.shown(records, Number(params.n));
		return shown
			? Response.json(shown satisfies OverviewExperiment)
			: new Response(`no experiment ${params.n}`, { status: 404 });
	}),
});
