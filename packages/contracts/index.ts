/** What the instance serves at `GET /api/state` and the page's frame reads (grounding#D30, #D20). */
export interface InstanceState {
	/** The project folder the instance was started in. */
	project: { folder: string; name: string };
	/** The Agent Servers attached; empty until attach exists (sprint 2). */
	servers: AgentServerState[];
	instance: { port: number; startedAt: string; version: string };
}

export interface AgentServerState {
	url: string;
	language: "js" | "python";
	up: boolean;
	graphs: GraphState[];
}

/** A graph as the Agent Server names it. */
export interface GraphState {
	graph_id: string;
	assistant_id: string;
	name: string;
}
