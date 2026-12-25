// Two buttons, one pressed: the order a view lists its rows in.
import "./list-order.css";
import type { RunsPlace } from "./runs-place";

/** The order the view shown lists in, and how to ask for another: its address says it, the first of `orders` being said by none. */
export function orderIn<Order extends string>(
	place: Pick<RunsPlace, "order" | "onOrder">,
	orders: { order: Order }[],
): [Order, (order: Order) => void] {
	const first = orders[0]?.order as Order;
	return [
		orders.find(({ order }) => order === place.order)?.order ?? first,
		(order) => place.onOrder(order === first ? undefined : order),
	];
}

export function ListOrder<Order extends string>(props: {
	orders: { order: Order; words: string; title: string }[];
	order: Order;
	onOrder: (order: Order) => void;
}) {
	return (
		// biome-ignore lint/a11y/useSemanticElements: two buttons, one pressed: the list's order
		<span
			className="list-order"
			role="group"
			aria-label="the list's order"
			data-testid="list-order"
		>
			{props.orders.map(({ order, words, title }) => (
				<button
					type="button"
					key={order}
					aria-pressed={props.order === order}
					title={title}
					onClick={() => props.onOrder(order)}
				>
					{words}
				</button>
			))}
		</span>
	);
}
