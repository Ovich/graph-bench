/**
 * A store-using workflow, `intake_js`, after JOBAPP's intake (store-capture §12): it searches the shared `documents`
 * namespace for the user's, reads their soft skills, runs `profile_reading_js` inside a node (a nested served graph
 * making one model call and one write), then writes and deletes profile items. Served by langgraph.json, on the
 * server's store; run in-process by `scripts/intake-app.ts`, on the app's. With `lookup` (a URL) or `database`
 * (`host:port`) in its input, it also reads outside the store, as an app's API call or database driver would.
 */
import type { RunnableConfig } from "@langchain/core/runnables";
import { type BaseStore, END, START, StateGraph } from "@langchain/langgraph";
import { connect } from "node:net";
import { graph as profileReading } from "./profile-reading.ts";
import { IntakeState, type IntakeRun, storeOf } from "./state.ts";

/** Opens a connection and closes it, as a database driver does on its first query. */
const databaseTouched = (address: string) =>
  new Promise<void>((resolve) => {
    const [host, port] = address.split(":");
    const socket = connect({ host, port: Number(port) }, () => socket.end(resolve));
    socket.on("error", () => resolve());
  });

/** The workflow, on a store of the app's own or, with none, on the server's; `name` as it is compiled. */
export function intakeWith({ store, name = "intake_js" }: { store?: BaseStore; name?: string } = {}) {
  return new StateGraph(IntakeState)
    .addNode("document_read", async (state: IntakeRun, config: RunnableConfig) => {
      const store = storeOf();
      const cvs = await store.search(["documents"], { filter: { owner: state.userId, kind: "cv" }, offset: 0, limit: 5 });
      const skills = await store.get(["soft_skills", state.userId], "list");
      if (state.lookup) await fetch(state.lookup).then((response) => response.text()).catch(() => "");
      if (state.database) await databaseTouched(state.database);
      const offer = state.threadOffer
        ? `, offer ${(await store.get(["profile", "thread", config.configurable?.thread_id], "offer")) ? "found" : "nothing"}`
        : "";
      return { notes: [`${cvs.length} cv, skills ${skills ? "found" : "nothing"}${offer}`] };
    })
    .addNode("profile_read", async (state: IntakeRun, config: RunnableConfig) => {
      // the node's own config passed on: the nested invoke inherits this run's metadata, graph_id included
      const read = await profileReading.invoke({ userId: state.userId, noteRereads: state.noteRereads }, config);
      return { notes: read.notes };
    })
    .addNode("profile_written", async (state: IntakeRun) => {
      const store = storeOf();
      await store.put(["profile_writes", state.userId], "w-2", { field: "result", text: "Cut picking errors" });
      await store.delete(["profile_writes", state.userId], "w-0");
      return { notes: ["profile written"] };
    })
    .addEdge(START, "document_read")
    .addEdge("document_read", "profile_read")
    .addEdge("profile_read", "profile_written")
    .addEdge("profile_written", END)
    .compile({ name, store });
}

export const graph = intakeWith();
