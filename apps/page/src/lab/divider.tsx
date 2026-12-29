/** How far an arrow key moves it. */
const STEP_PX = 40;

/** The line between the context and the answers: dragged, or moved with the arrows; pressed twice, back to where it stood. */
export function Divider(props: {
	/** The context's share of the height, in percent. */
	share: number;
	onMove: (y: number) => void;
	onReset: () => void;
}) {
	return (
		// biome-ignore lint/a11y/useSemanticElements: a line the person moves, which no element is.
		<div
			className="clab-divide"
			role="separator"
			aria-orientation="horizontal"
			aria-valuemin={0}
			aria-valuemax={100}
			aria-valuenow={props.share}
			aria-label="between the context and the answers"
			tabIndex={0}
			title="Drag to resize; double-click to reset"
			data-component="Divider"
			onPointerDown={(event) => {
				event.preventDefault();
				event.currentTarget.setPointerCapture(event.pointerId);
			}}
			onPointerMove={(event) => {
				if (event.currentTarget.hasPointerCapture(event.pointerId))
					props.onMove(event.clientY);
			}}
			onKeyDown={(event) => {
				const by =
					event.key === "ArrowUp"
						? -STEP_PX
						: event.key === "ArrowDown"
							? STEP_PX
							: 0;
				if (!by) return;
				event.preventDefault();
				const box = event.currentTarget.getBoundingClientRect();
				props.onMove(box.top + box.height / 2 + by);
			}}
			onDoubleClick={props.onReset}
		/>
	);
}
