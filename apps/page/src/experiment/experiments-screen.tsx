// The Experiments screen while experiments are rebuilt on node replay (node-replay#D8): read-only and empty, the slot the
// rebuilt screen takes.
export function ExperimentsScreen() {
	return (
		<div
			className="empty"
			data-testid="experiments-screen"
			data-component="experiments-screen"
		>
			No experiments yet.
		</div>
	);
}
