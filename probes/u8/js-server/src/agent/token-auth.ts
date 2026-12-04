/** U8's server auth: LangGraph custom auth admitting one bearer token (a probe's, not a secret). */
import { Auth, HTTPException } from "@langchain/langgraph-sdk/auth";

const PROBE_TOKEN = "probe-token";

export const auth = new Auth().authenticate(async (request: Request) => {
  if (request.headers.get("authorization") !== `Bearer ${PROBE_TOKEN}`) throw new HTTPException(401, { message: "probe: bearer token required" });
  return "probe-user";
});
