// An app run's steps (store-capture.mjs imports it): LangGraph's own loop, its private `tick` and `putWrites` wrapped, says
// what its `checkpoints` and `tasks` events would, whatever the app streams and with no checkpointer. A state is said as
// what changed since the step before, a grown list by its new items: a whole one at each step would cost megabytes.
import { keptOf } from "./kept-values.mjs";

/** How much of one run's steps is kept: past it none of them, and the run says so. */
const STEPS_CAP_BYTES = 20_000_000;

const isHidden = ({ name, config }) =>
	name === "__start__" || config?.tags?.includes("langsmith:hidden");

/** The loop's state as LangGraph's own events give it: every channel that holds something. */
function stateOf({ channels, streamKeys }) {
	const held = [streamKeys].flat().flatMap((key) => {
		try {
			const value = channels[key].get();
			return value === undefined ? [] : [[key, value]];
		} catch {
			return []; // it throws while the channel is empty
		}
	});
	if (Array.isArray(streamKeys)) return Object.fromEntries(held);
	const [[, whole] = []] = held;
	return whole && typeof whole === "object" && !Array.isArray(whole)
		? whole
		: {};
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

/** The writes of a task by channel, two of one channel as LangGraph says them. */
function resultOf(writes) {
	const byChannel = Map.groupBy(writes, ([channel]) => channel);
	return Object.fromEntries(
		[...byChannel].map(([channel, its]) => [
			channel,
			its.length > 1 ? { $writes: its.map(([, value]) => value) } : its[0][1],
		]),
	);
}

const configOf = (id) => ({ configurable: { checkpoint_id: id } });

/** Follows the loops of one entry, its own first. `write` puts a line of it in the capture file and gives its size. */
export function stepsOf(write, langgraph, failed) {
	/** How deep the entry's own graph is in the run around it: its namespaces start there. */
	let depth;
	let bytes = 0;
	let isOut = false;
	const said = { checkpoints: 0, tasks: 0, custom: 0 };
	const notShown = `LangGraph ${langgraph ?? "(its version not known)"} does not show them to the hook`;
	const leaveOut = (why) => {
		if (!isOut) write({ stepsOut: why });
		isOut = true;
	};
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
	const isFollowable = (loop) =>
		[loop?.tick, loop?.putWrites].every((is) => typeof is === "function") &&
		Number.isInteger(loop.step) &&
		loop.channels &&
		loop.streamKeys;
	const follow = (loop) => {
		if (!isFollowable(loop)) return leaveOut(notShown);
		const { tick, putWrites, stream } = loop;
		const around = loop.checkpointNamespace ?? [];
		const isOwn = depth === undefined;
		depth ??= around.length;
		const namespace = around.slice(depth);
		const seen = new Map();
		const started = new Set();
		let last;
		const tasksNow = () => Object.values(loop.tasks ?? {});
		const start = ({ id, name, ...task }) => {
			if (started.has(id) || isHidden({ name, ...task })) return;
			started.add(id);
			say("tasks", namespace, { id, name: String(name) });
		};
		const ticked = (goesOn) => {
			// a tick puts the last step's writes in the state and moves on to the next
			const step = loop.step - 1;
			if (step !== last?.step) {
				const id = `${loop.checkpoint?.id}#${step}`;
				say("checkpoints", namespace, {
					config: configOf(id),
					...(last ? { parent_config: configOf(last.id) } : {}),
					metadata: { step, source: loop.checkpointMetadata?.source },
					next: tasksNow().map(({ name }) => String(name)),
					...changedSince(seen, stateOf(loop)),
				});
				last = { step, id };
			}
			if (goesOn) tasksNow().forEach(start);
		};
		loop.tick = async function (...given) {
			let goesOn = false;
			try {
				goesOn = await tick.apply(this, given);
				return goesOn;
			} finally {
				safely(() => ticked(goesOn));
			}
		};
		loop.putWrites = function (id, writes, ...given) {
			safely(() => {
				const task = loop.tasks?.[id];
				if (!task || isHidden(task)) return;
				start(task);
				const channels = [loop.streamKeys].flat();
				const [[, error] = []] = writes.filter(([to]) => to === "__error__");
				say("tasks", namespace, {
					id,
					name: String(task.name),
					result: resultOf(writes.filter(([to]) => channels.includes(to))),
					...(error
						? { error: { name: error.name, message: error.message } }
						: {}),
				});
			});
			return putWrites.call(this, id, writes, ...given);
		};
		// a node's custom events come here only when the app asked for them; its inner graphs' pass through its own stream
		if (!isOwn || typeof stream?.push !== "function") return;
		const { push } = stream;
		stream.push = function (chunk) {
			safely(() => {
				if (chunk?.[1] === "custom")
					say("custom", (chunk[0] ?? []).slice(depth), chunk[2]);
			});
			return push.call(this, chunk);
		};
	};
	return {
		follow: (loop) => safely(() => follow(loop)),
		/** The entry's graph returned: with no loop of it seen, it says so. */
		ended() {
			if (depth === undefined) leaveOut(notShown);
		},
	};
}
