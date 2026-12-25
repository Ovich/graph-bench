// A run's address in its parts, `intake/r812`, and a call's, `intake/r812/0003`: read from the end, for a graph's id may
// hold a `/` of its own.

export function runOfAddress(address: string): {
	graphId: string;
	name: string;
} {
	const cut = address.lastIndexOf("/");
	return { graphId: address.slice(0, cut), name: address.slice(cut + 1) };
}

export function callOfAddress(address: string): {
	graphId: string;
	run: string;
	call: string;
} {
	const { graphId: ofRun, name: call } = runOfAddress(address);
	const { graphId, name: run } = runOfAddress(ofRun);
	return { graphId, run, call };
}

/** The run of an event of the Client view, `intake/r812/client/out/3`. */
export const runOfEvent = (address: string) =>
	runOfAddress(address.replace(/\/client\/out\/\d+$/, ""));
