// What the bench did and was asked: its Activity and the commands the agent typed.
import {
	activitySince,
	commandOutput,
	commandsListed,
} from "../instance/reading";
import type { PageAnswers } from "./answers";

export const benchRoutes = ({ records, forPage }: PageAnswers) => ({
	"/api/activity": forPage(({ url }) =>
		Response.json(
			activitySince(
				records,
				Number(new URL(url).searchParams.get("since") ?? 0),
			),
		),
	),
	"/api/commands": forPage(() => Response.json(commandsListed(records))),
	"/api/commands/:id": forPage(({ params }: Bun.BunRequest<string>) => {
		const output = commandOutput(records, params.id ?? "");
		return output
			? Response.json(output)
			: new Response("its answer is kept no more", { status: 404 });
	}),
});
