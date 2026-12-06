// One call's request as a bar (cost-cache#D20): its blocks in API order, each as wide as its characters scaled to the
// call's reported input, read, written and plain shaded from the usage over the blocks in order, each marker a 1 px tick.
// The widths are drawing only: a block's tooltip says its characters, never tokens (D34).
import type { CacheBlock, CacheCall } from "@graph-bench/contracts";
import { CACHE_BLOCK_MIN_SHARE } from "./consts";

type Shade = "read" | "written" | "plain";

interface DrawnBlock {
	block: CacheBlock;
	/** The block's part of the bar, 0 to 1. */
	width: number;
	shade: Shade;
	marked: boolean;
}

/** The call's blocks as drawn: the input spread over them by characters, read first, then written, then plain. */
function drawnBlocksOf(call: CacheCall): DrawnBlock[] {
	const chars = call.blocks.reduce((sum, block) => sum + block.chars, 0) || 1;
	const input = (call.read ?? 0) + (call.written ?? 0) + (call.plain ?? 0);
	const marked = new Set(call.markers.map((marker) => marker.block));
	let before = 0;
	return call.blocks.map((block, at) => {
		const share = block.chars / chars;
		const shade: Shade =
			before < (call.read ?? 0)
				? "read"
				: before < (call.read ?? 0) + (call.written ?? 0)
					? "written"
					: "plain";
		before += share * input;
		return {
			block,
			width: Math.max(share, CACHE_BLOCK_MIN_SHARE),
			shade,
			marked: marked.has(at),
		};
	});
}

/** `widest` is the largest input among the calls shown: the bar's length is its input against it. */
export function RequestBar(props: { call: CacheCall; widest: number }) {
	const { call } = props;
	const input = (call.read ?? 0) + (call.written ?? 0) + (call.plain ?? 0);
	const length =
		props.widest > 0 ? Math.max(4, (input / props.widest) * 100) : 4;
	return (
		<div
			className="req"
			style={{ width: `${length}%` }}
			data-testid="request-bar"
			data-component="cache-request-bar"
		>
			{drawnBlocksOf(call).map((drawn) => (
				<i
					key={drawn.block.address}
					className={`fill-${drawn.shade}${drawn.marked ? " mark" : ""}`}
					style={{ flexGrow: drawn.width }}
					data-testid={drawn.marked ? "cache-marker" : undefined}
					title={`${drawn.block.address} · ${drawn.block.type} · ${drawn.block.chars.toLocaleString("en-US")} characters · ${drawn.shade}${drawn.marked ? " · cache marker" : ""}`}
				/>
			))}
		</div>
	);
}
