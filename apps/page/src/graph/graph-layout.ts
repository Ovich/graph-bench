// The picture laid out by elkjs (PD101): layered, top to bottom, subgraphs as nested boxes.
import ELK, { type ElkNode } from "elkjs/lib/elk.bundled.js";
import type { DrawnNode, GraphPicture } from "./graph-drawing";

const elk = new ELK();
const NODE_HEIGHT = 32;
/** A node that may run gets a second line, its calls and tokens (calls#D36): taller, and wide enough for it. */
const CARD_HEIGHT = 46;
const CARD_MIN_WIDTH = 108;
/** Over a range a step is as high as the lines under its name, and as wide as `136 calls · 2:51 · $0.027`. */
const SUM_HEIGHTS = [NODE_HEIGHT, CARD_HEIGHT, 60];
const SUM_MIN_WIDTH = 188;
const CHAR_WIDTH = 7.5;
const NODE_PADDING_X = 28;
const GROUP_PADDING = "[top=30,left=14,bottom=14,right=14]";

interface PlacedNode extends DrawnNode {
	x: number;
	y: number;
	width: number;
	height: number;
}

interface PlacedEdge {
	source: string;
	target: string;
	conditional: boolean;
	points: Array<{ x: number; y: number }>;
}

export interface GraphLayout {
	nodes: PlacedNode[];
	edges: PlacedEdge[];
	width: number;
	height: number;
}

/** How much larger the drawing must come out sideways to leave the usual top to bottom. */
const SIDEWAYS_GAIN = 1.1;

/** Top to bottom, unless the room is so wide and low that left to right is drawn clearly larger. */
export async function layoutOf(
	picture: GraphPicture,
	room: { width: number; height: number } | null,
	/** Over a range: how many lines a step has under its name. */
	linesOf?: (id: string) => number,
): Promise<GraphLayout> {
	const card = linesOf
		? {
				heightOf: (id: string) => SUM_HEIGHTS[linesOf(id)] ?? CARD_HEIGHT,
				minWidth: SUM_MIN_WIDTH,
				between: 26,
			}
		: {
				heightOf: () => CARD_HEIGHT,
				minWidth: CARD_MIN_WIDTH,
				between: 36,
			};
	const down = await laidOut(picture, "DOWN", card);
	if (!room || room.width <= 0 || room.height <= 0) return down;
	const scaleOf = (layout: GraphLayout) =>
		Math.min(1, room.width / layout.width, room.height / layout.height);
	if (scaleOf(down) >= 1) return down;
	const across = await laidOut(picture, "RIGHT", card);
	return scaleOf(across) > scaleOf(down) * SIDEWAYS_GAIN ? across : down;
}

async function laidOut(
	picture: GraphPicture,
	direction: "DOWN" | "RIGHT",
	card: {
		heightOf: (id: string) => number;
		minWidth: number;
		/** From one row of steps to the next. */
		between: number;
	},
): Promise<GraphLayout> {
	const byId = new Map(picture.nodes.map((node) => [node.id, node]));
	const elkNodeOf = (node: DrawnNode): ElkNode => {
		const children = picture.nodes
			.filter((child) => child.parent === node.id)
			.map(elkNodeOf);
		return children.length > 0 || node.isSubgraph
			? {
					id: node.id,
					children,
					layoutOptions: { "elk.padding": GROUP_PADDING },
					...(children.length === 0
						? {
								width: node.label.length * CHAR_WIDTH + NODE_PADDING_X,
								height: NODE_HEIGHT,
							}
						: {}),
				}
			: {
					id: node.id,
					width: node.isTerminal
						? node.label.length * CHAR_WIDTH + NODE_PADDING_X
						: Math.max(
								node.label.length * CHAR_WIDTH + NODE_PADDING_X,
								card.minWidth,
							),
					height: node.isTerminal ? NODE_HEIGHT : card.heightOf(node.id),
				};
	};
	const topNodes = picture.nodes.filter((node) => !node.parent).map(elkNodeOf);
	// Only what is placed in ELK's tree may be an edge's end: ELK refuses a reference to any other shape (V4-24).
	const known = new Set<string>();
	const collect = (elkNode: ElkNode) => {
		known.add(elkNode.id);
		for (const child of elkNode.children ?? []) collect(child);
	};
	for (const node of topNodes) collect(node);
	const graph: ElkNode = {
		id: "root",
		layoutOptions: {
			"elk.algorithm": "layered",
			"elk.direction": direction,
			"elk.hierarchyHandling": "INCLUDE_CHILDREN",
			// from the start down: of a loop, the edge that goes back to a step before is the one drawn upwards
			"elk.layered.cycleBreaking.strategy": "DEPTH_FIRST",
			"elk.layered.spacing.nodeNodeBetweenLayers":
				direction === "DOWN" ? `${card.between}` : "24",
			"elk.spacing.nodeNode": "24",
		},
		children: topNodes,
		edges: picture.edges
			.filter((edge) => known.has(edge.source) && known.has(edge.target))
			.map((edge, index) => ({
				id: `e${index}`,
				sources: [edge.source],
				targets: [edge.target],
			})),
	};
	const laid = await elk.layout(graph);
	const nodes: PlacedNode[] = [];
	const place = (elkNode: ElkNode, offsetX: number, offsetY: number) => {
		const x = offsetX + (elkNode.x ?? 0);
		const y = offsetY + (elkNode.y ?? 0);
		const drawn = byId.get(elkNode.id);
		if (drawn)
			nodes.push({
				...drawn,
				x,
				y,
				width: elkNode.width ?? 0,
				height: elkNode.height ?? 0,
			});
		for (const child of elkNode.children ?? []) place(child, x, y);
	};
	for (const child of laid.children ?? []) place(child, 0, 0);
	const edges: PlacedEdge[] = (laid.edges ?? []).map((edge, index) => {
		const served = picture.edges.filter(
			(each) => known.has(each.source) && known.has(each.target),
		)[index];
		const section = edge.sections?.[0];
		return {
			source: served?.source ?? "",
			target: served?.target ?? "",
			conditional: served?.conditional ?? false,
			points: section
				? [section.startPoint, ...(section.bendPoints ?? []), section.endPoint]
				: [],
		};
	});
	return { nodes, edges, width: laid.width ?? 0, height: laid.height ?? 0 };
}
