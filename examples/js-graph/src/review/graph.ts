/**
 * A review flow for graph-bench to run with no model key (graph-bench-see-graph#D29): `draft`
 * (sleeps `delay_s`) → `approve` (asks, through `interrupt()`, whether to publish) → a `publish`
 * subgraph that fans out with `Send` to `post` once per item of `posts` → `done`.
 * The input schema carries defaults, so the Agent Server's `/schemas` can build an example input.
 */
import { END, interrupt, Send, START, StateGraph } from "@langchain/langgraph";
import { registry } from "@langchain/langgraph/zod";
import { z } from "zod";

const ReviewInput = z.object({
  topic: z.string().default("graph-bench").describe("What the draft is about"),
  posts: z.number().int().min(0).default(2).describe("How many posts to publish"),
  delay_s: z.number().min(0).default(0).describe("Seconds the draft takes"),
});

const publishedPosts = z
  .array(z.string())
  .register(registry, { reducer: { fn: (held: string[], added: string[]) => held.concat(added) }, default: () => [] });

const ReviewState = ReviewInput.extend({
  draft_text: z.string().optional(),
  approved: z.boolean().optional(),
  published: publishedPosts,
});

const PublishState = z.object({ topic: z.string(), posts: z.number(), published: publishedPosts });
const PostTask = z.object({ topic: z.string(), item: z.number() });

const publish = new StateGraph(PublishState)
  .addNode("post", (task: z.infer<typeof PostTask>) => ({ published: [`${task.topic} #${task.item + 1}`] }), {
    input: PostTask,
  })
  .addConditionalEdges(START, (state) =>
    Array.from({ length: state.posts }, (_, item) => new Send("post", { topic: state.topic, item })),
  )
  .addEdge("post", END)
  .compile();

export const graph = new StateGraph(ReviewState, { input: ReviewInput })
  .addNode("draft", async (state) => {
    await new Promise((resolve) => setTimeout(resolve, state.delay_s * 1000));
    return { draft_text: `A draft about ${state.topic}` };
  })
  .addNode("approve", () => {
    const answer = interrupt({ question: "Publish this draft?", answer_with: "yes or no" });
    return { approved: String(answer).trim().toLowerCase() === "yes" };
  })
  .addNode("publish", publish)
  .addNode("done", () => ({}))
  .addEdge(START, "draft")
  .addEdge("draft", "approve")
  .addConditionalEdges("approve", (state) => (state.approved ? "publish" : "done"), ["publish", "done"])
  .addEdge("publish", "done")
  .addEdge("done", END)
  .compile();

graph.name = "review_js";
