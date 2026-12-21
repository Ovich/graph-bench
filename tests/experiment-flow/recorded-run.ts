// A run streamed from a served example as the bench records it: its checkpoints and started tasks at every subgraph level.
import type {
	CheckpointStateRecord,
	TaskIoRecord,
} from "../../apps/gbench/src/records";
import { RunStream, type ServerConnection } from "../../packages/langgraph";

type Payload = { [key: string]: unknown };

/** The run's checkpoints and started tasks, each task at the step after its namespace's last checkpoint. */
export async function recordedRun(
	server: ServerConnection,
	threadId: string,
	run: { assistantId: string; input: Payload },
) {
	const checkpoints: CheckpointStateRecord[] = [];
	const tasks: TaskIoRecord[] = [];
	const stepOf = new Map<string, number>();
	const parts = RunStream.start(server, threadId, {
		...run,
		streamMode: ["checkpoints", "tasks"],
		streamSubgraphs: true,
		streamResumable: false,
	});
	for await (const { event, namespace: levels, data } of parts) {
		const namespace = levels.join("|");
		const part = data as Payload;
		if (event === "checkpoints") {
			const step = (part.metadata as { step: number }).step;
			stepOf.set(namespace, step);
			checkpoints.push({
				namespace,
				checkpointId: `${namespace}#${step}`,
				step,
				next: part.next as string[],
				values: part.values,
				createdAt: "",
			});
		} else if (event === "tasks" && !("result" in part))
			tasks.push({
				namespace,
				taskId: String(part.id),
				node: String(part.name),
				step: (stepOf.get(namespace) ?? -1) + 1,
				input: part.input,
			});
	}
	return { checkpoints, tasks };
}
