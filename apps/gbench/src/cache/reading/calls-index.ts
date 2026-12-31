// The project's calls as the cache's tests look them up: by the prefix they carry, by their family, by their run; and,
// of those, the ones around one run. One index of a range's calls serves every run of it.
import type { RunFacts } from "../../records/reader";
import type { ProjectCall } from "./project-calls";

/** The parallel writes of one prefix. */
export interface PrefixGroups {
	/** Its first writer's place among all the calls. */
	first: number;
	/** Its writers, in the groups they overlap in. */
	groups: ProjectCall[][];
}

const NONE: readonly ProjectCall[] = [];

const addTo = <Key>(
	lists: Map<Key, ProjectCall[]>,
	key: Key,
	call: ProjectCall,
) => {
	const held = lists.get(key);
	if (held) held.push(call);
	else lists.set(key, [call]);
};

const runKey = (run: Pick<RunFacts, "graphId" | "name">) =>
	`${run.graphId}/${run.name}`;
const carriedKey = (model: string | undefined, hash: string) =>
	`${model}:${hash}`;

/** Calls in send order, each list of them too. */
export class CallsIndex {
	readonly byPrefix = new Map<string, ProjectCall[]>();
	readonly byFamily = new Map<string, ProjectCall[]>();
	readonly byRun = new Map<string, ProjectCall[]>();
	readonly placeOf = new Map<ProjectCall, number>();
	/** Of a call several runs hold (the run called and the ones above it), the one that stands for it. */
	private readonly standsFor = new Map<ProjectCall, ProjectCall>();

	constructor(calls: readonly ProjectCall[]) {
		const byId = new Map<string, ProjectCall>();
		for (const [place, call] of calls.entries()) {
			const ids = [
				call.capturedId && `hook ${call.capturedId}`,
				call.call.lcRunId && `stream ${call.call.lcRunId}`,
			].filter((id) => id !== undefined);
			const first = ids.map((id) => byId.get(id)).find((held) => held) ?? call;
			for (const id of ids) byId.set(id, first);
			this.standsFor.set(call, first);
			this.placeOf.set(call, place);
			addTo(this.byFamily, call.family, call);
			addTo(this.byRun, runKey(call.run), call);
			for (const hash of new Set(call.prefixes.map((each) => each.hash)))
				addTo(this.byPrefix, carriedKey(call.call.model, hash), call);
		}
	}

	/** The call itself, whichever run's record of it is given. */
	callOf(call: ProjectCall): ProjectCall {
		return this.standsFor.get(call) ?? call;
	}
}

/** The calls one run's cache is read against: every one of the index, or those of the runs `isIn` keeps. */
export class CallsAround {
	/** How many blocks a call read, worked out once here: it is read against these calls. */
	readonly readTo = new Map<ProjectCall, number | undefined>();
	readonly groups = new Map<string, PrefixGroups>();
	readonly sideBySide = new Map<string, boolean>();
	private readonly runsIn = new Map<RunFacts, boolean>();

	constructor(
		private readonly index: CallsIndex,
		private readonly isIn?: (run: RunFacts) => boolean,
	) {}

	/** Those carrying the prefix, on the model. */
	carrying(model: string | undefined, hash: string): readonly ProjectCall[] {
		return this.kept(this.index.byPrefix.get(carriedKey(model, hash)));
	}

	ofFamily(family: string): readonly ProjectCall[] {
		return this.kept(this.index.byFamily.get(family));
	}

	ofRun(run: Pick<RunFacts, "graphId" | "name">): readonly ProjectCall[] {
		return this.index.byRun.get(runKey(run)) ?? NONE;
	}

	/** Whether two runs' records are of one call: it is never read against itself. */
	isSame(one: ProjectCall, other: ProjectCall): boolean {
		return this.index.callOf(one) === this.index.callOf(other);
	}

	/** Each call once, its first record; `own` instead where that is a record of it. */
	once(calls: readonly ProjectCall[], own: readonly ProjectCall[] = []) {
		const records = new Map<ProjectCall, ProjectCall>();
		for (const call of calls) {
			const itself = this.index.callOf(call);
			if (!records.has(itself)) records.set(itself, call);
		}
		for (const call of own) {
			const itself = this.index.callOf(call);
			if (records.has(itself)) records.set(itself, call);
		}
		return [...records.values()];
	}

	/** Its place among all of them, in send order. */
	placeOf(call: ProjectCall): number {
		return this.index.placeOf.get(call) ?? 0;
	}

	private kept(calls: ProjectCall[] | undefined): readonly ProjectCall[] {
		if (!calls) return NONE;
		return this.isIn ? calls.filter((call) => this.holds(call.run)) : calls;
	}

	private holds(run: RunFacts): boolean {
		const known = this.runsIn.get(run);
		if (known !== undefined) return known;
		const holds = this.isIn?.(run) ?? true;
		this.runsIn.set(run, holds);
		return holds;
	}
}

const aroundOfProject = new WeakMap<ProjectCall[], CallsAround>();

/** The project's calls as one read gives them, indexed once per read (P-2), never per answer. */
export function callsAroundIn(project: ProjectCall[]): CallsAround {
	const kept = aroundOfProject.get(project);
	if (kept) return kept;
	const around = new CallsAround(new CallsIndex(project));
	aroundOfProject.set(project, around);
	return around;
}
