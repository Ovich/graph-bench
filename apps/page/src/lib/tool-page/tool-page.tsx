// The one way to make a list page (redesign#D6): its facts line, the filter and its keys, the list, and the pane
// docked beside or under the list for the row opened. A page says what its rows are and what the pane shows; the keys
// (`/`, arrows, `j` `k`, Enter, Esc, `c`, `y`), the docking and the way back to the row are here.
import type { ReactNode } from "react";
import { type Share, SideBySide } from "../side-by-side";
import { DevRow, DevTool, matchesFilter } from "./dev-tool";
import { InspectorHead } from "./pane";

export { DevRow as ToolRow, matchesFilter };

export function ToolPage<Item>(props: {
	/** `cache`: its parts are named `cache-bar` and `cache-facts`. */
	name: string;
	facts: ReactNode;
	placeholder: string;
	/** Told what is typed, for a page that has it searched elsewhere. */
	onFilter?: (filter: string) => void;
	extra?: ReactNode;
	/** What the filter leaves, in the order shown: the order the arrows step through. */
	items: (filter: string) => Item[];
	keyOf: (item: Item) => string;
	/** The item itself: it stays open when the filter hides its row; the arrows are then off. */
	opened: Item | undefined;
	onOpen: (item: Item | undefined) => void;
	pane: {
		label: string;
		/** Its width until the person chooses one; the narrowest, unless said. */
		start?: Share;
		/** A short list: docked under the rows it leaves them the larger part. */
		short?: boolean;
		title: (item: Item) => ReactNode;
		body: (item: Item, filter: string) => ReactNode;
	};
	children: (shown: Item[], filter: string) => ReactNode;
}) {
	const { opened, onOpen, keyOf, pane } = props;
	return (
		<DevTool
			name={props.name}
			className={`${props.name}-tool fill`}
			testId={`${props.name}-tool`}
			followsKeys={opened !== undefined}
			facts={props.facts}
			placeholder={props.placeholder}
			onFilter={props.onFilter}
			extra={props.extra}
		>
			{(filter) => {
				const shown = props.items(filter);
				const openedKey = opened && keyOf(opened);
				const at = shown.findIndex((item) => keyOf(item) === openedKey);
				const stepTo = (index: number) => {
					const next = at < 0 ? undefined : shown[index];
					return next ? () => onOpen(next) : undefined;
				};
				return (
					<SideBySide
						name={props.name}
						start={pane.start}
						short={pane.short}
						label={pane.label}
						onClose={() => onOpen(undefined)}
						sideKey={openedKey}
						side={
							opened && (
								<>
									<InspectorHead
										title={pane.title(opened)}
										onPrevious={stepTo(at - 1)}
										onNext={stepTo(at + 1)}
										onClose={() => onOpen(undefined)}
									/>
									{pane.body(opened, filter)}
								</>
							)
						}
					>
						{props.children(shown, filter)}
					</SideBySide>
				);
			}}
		</DevTool>
	);
}
