// The panels of an experiment's screen beside each other, each scrolled on its own, a line the person moves between two.
import { Fragment, type ReactNode, useLayoutEffect, useRef } from "react";
import type { Pane, usePanelShares } from "./panes";

function Panel(props: {
	pane: Pane;
	/** It is kept as it stands while another takes its room. */
	isShown: boolean;
	/** Changes with what is shown: it is then read from its top. */
	of: string;
	children: ReactNode;
}) {
	const { isShown } = props;
	const panel = useRef<HTMLElement>(null);
	const scrolled = useRef(0);
	// biome-ignore lint/correctness/useExhaustiveDependencies: another thing shown starts at its top.
	useLayoutEffect(() => {
		scrolled.current = 0;
		panel.current?.scrollTo({ top: 0 });
	}, [props.of]);
	useLayoutEffect(() => {
		if (isShown) panel.current?.scrollTo({ top: scrolled.current });
	}, [isShown]);
	return (
		<section
			className="xp-panel"
			ref={panel}
			hidden={!isShown}
			onScroll={(event) => {
				if (isShown) scrolled.current = event.currentTarget.scrollTop;
			}}
			data-pane={props.pane}
			data-component="Panel"
			data-testid={`panel-${props.pane}`}
		>
			{props.children}
		</section>
	);
}

/** What each panel holds, and what it is of. */
export type DrawnPanels = Record<Pane, { of: string; draw: () => ReactNode }>;

export const tracksOf = (shares: readonly number[]) =>
	shares.map((share) => `minmax(0, ${share}fr)`).join(" 9px ");

/** The panels open, those in sight beside each other, a line the person moves between two. */
export function Panels(props: {
	open: readonly Pane[];
	/** Those in sight. */
	panes: readonly Pane[];
	shares: ReturnType<typeof usePanelShares>["shares"];
	lineAfter: ReturnType<typeof usePanelShares>["lineAfter"];
	drawn: DrawnPanels;
}) {
	const { panes, shares, drawn } = props;
	return props.open.map((pane) => {
		const at = panes.indexOf(pane);
		return (
			<Fragment key={pane}>
				{at > 0 && (
					// biome-ignore lint/a11y/useSemanticElements: a line the person moves, which no element is.
					<div
						className="xp-grip"
						role="separator"
						tabIndex={0}
						aria-orientation="vertical"
						aria-label={`width of the panel of ${panes[at - 1]}`}
						aria-valuemin={0}
						aria-valuemax={100}
						aria-valuenow={Math.round((shares[at - 1] ?? 0) * 100)}
						title="Drag, or press ← →, to resize. Double-click to reset."
						{...props.lineAfter(at - 1)}
					/>
				)}
				<Panel pane={pane} isShown={at >= 0} of={drawn[pane].of}>
					{drawn[pane].draw()}
				</Panel>
			</Fragment>
		);
	});
}
