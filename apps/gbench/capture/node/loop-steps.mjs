// An app run's steps (store-capture.mjs imports it): LangGraph's own loop, its private `tick` and `putWrites` wrapped, says
// what its `checkpoints` and `tasks` events would, whatever the app streams and with no checkpointer. A state is said as
// what changed since the step before, a grown list by its new items: a whole one at each step would cost megabytes.
import { keptOf } from "./kept-values.mjs";

/** How much of one run's steps is kept: past it none of them, and the run says so. */
const STEPS_CAP_BYTES = 20_000_000;

const isHidden = ({ name, config }) =>
	name === "__start__" || config?.tags?.includes("langsmith:hidden");

const configOf = (id) => ({ configurable: { checkpoint_id: id } });

/** Every channel that holds something; reading an empty one throws. */
function stateOf({ channels, streamKeys }) {
	const state = {};
	for (const key of streamKeys)
		try {
			const value = channels[key].get();
			if (value !== undefined) state[key] = value;
		} catch {}
	return state;
}

/** What of the state is new since `seen`: whole `values`, but a list's new items where it only grew, `appended` from an index;
 * `gone`, the channels that hold nothing any more. */
function changedSince(seen, state) {
	const values = {};
	const appended = {};
	for (const [key, value] of Object.entries(state)) {
		const before = seen.get(key);
		const list = Array.isArray(value) ? [...value] : undefined;
		seen.set(key, { value, list });
		if (list && before?.list?.every((item, at) => item === list[at])) {
			const from = before.list.length;
			if (list.length === from) continue;
			values[key] = list.slice(from);
			appended[key] = from;
		} else if (list || before?.value !== value) values[key] = value;
	}
	const gone = [...seen.keys()].filter((key) => !(key in state));
	for (const key of gone) seen.delete(key);
	return { values, appended, ...(gone.length ? { gone } : {}) };
}

/** A task's writes by channel, several to one channel as LangGraph says them. */
const resultOf = (writes) =>
	Object.fromEntries(
		[...Map.groupBy(writes, ([to]) => to)].map(([to, its]) => [
			to,
			its.length > 1 ? { $writes: its.map(([, value]) => value) } : its[0][1],
		]),
	);

/** Follows the loops of one entry, its own first. `write` puts a line of it in the capture file and gives its size. */
export function stepsOf(write, langgraph, failed) {
	/** How deep the entry's own graph is in the run around it: its namespaces start there. */
	let depth;
	let bytes = 0;
	let isOut = false;
	const said = { checkpoints: 0, tasks: 0, custom: 0 };
	const leaveOut = (why) => {
		if (!isOut) write({ stepsOut: why });
		isOut = true;
	};
	const notShown = () =>
		leaveOut(`LangGraph ${langgraph} does not show them to the hook`);
	const say = (event, namespace, data) => {
		if (isOut) return;
		const n = ++said[event];
		bytes += write({ event, n, namespace, data: keptOf(data) });
		if (bytes > STEPS_CAP_BYTES)
			leaveOut(`over ${STEPS_CAP_BYTES / 1e6} MB, the most kept of a run's`);
	};
	/** The app's run is never touched by what fails here. */
	const safely = (follow) => {
		try {
			if (!isOut) follow();
		} catch (error) {
			failed(error);
			leaveOut(String(error));
		}
	};
	const follow = (loop) => {
		const { tick, putWrites, stream, streamKeys, checkpointNamespace } = loop;
		// a functional graph a node calls has no channels to tell: its caller's task says what it gave
		if (depth !== undefined && !Array.isArray(streamKeys)) return;
		if (!tick || !putWrites || !loop.channels || !Array.isArray(streamKeys))
			return notShown();
		const around = checkpointNamespace ?? [];
		const isOwn = depth === undefined;
		depth ??= around.length;
		const namespace = around.slice(depth);
		const seen = new Map();
		const started = new Set();
		let last;
		const start = (task) => {
			if (started.has(task.id) || isHidden(task)) return;
			started.add(task.id);
			say("tasks", namespace, { id: task.id, name: task.name });
		};
		loop.tick = async function (...given) {
			let goesOn = false;
			try {
				goesOn = await tick.apply(this, given);
				return goesOn;
			} finally {
				safely(() => {
					// a tick puts the last step's writes in the state and moves on to the next
					const step = loop.step - 1;
					const tasks = Object.values(loop.tasks);
					if (step !== last?.step) {
						const id = `${loop.checkpoint.id}#${step}`;
						say("checkpoints", namespace, {
							config: configOf(id),
							...(last ? { parent_config: configOf(last.id) } : {}),
							metadata: { step, source: loop.checkpointMetadata.source },
							next: tasks.map(({ name }) => name),
							...changedSince(seen, stateOf(loop)),
						});
						last = { step, id };
					}
					if (goesOn) tasks.forEach(start);
				});
			}
		};
		loop.putWrites = function (id, writes, ...given) {
			safely(() => {
				const task = loop.tasks[id];
				if (!task || isHidden(task)) return;
				start(task);
				const error = writes.find(([to]) => to === "__error__")?.[1];
				say("tasks", namespace, {
					id,
					name: task.name,
					result: resultOf(writes.filter(([to]) => streamKeys.includes(to))),
					...(error
						? { error: { name: error.name, message: error.message } }
						: {}),
				});
			});
			return putWrites.call(this, id, writes, ...given);
		};
		// custom events come here only when the app asked for them, its inner graphs' through its own graph's stream
		const { push } = (isOwn && stream) || {};
		if (!push) return;
		stream.push = function (chunk) {
			safely(() => {
				if (chunk[1] === "custom")
					say("custom", (chunk[0] ?? []).slice(depth), chunk[2]);
			});
			return push.call(this, chunk);
		};
	};
	return {
		follow: (loop) => safely(() => follow(loop)),
		/** The entry's graph returned: with no loop of it seen, it says so. */
		ended: () => depth === undefined && notShown(),
	};
}
