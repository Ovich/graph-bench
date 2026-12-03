import { describe, it, expect } from "@jest/globals";
import { route } from "../src/agent/graph.js";
describe("Routers", () => {
  it("ends when the model asked for no tool", async () => {
    const res = route({ messages: [] });
    expect(res).toEqual("__end__");
  }, 100_000);
});
