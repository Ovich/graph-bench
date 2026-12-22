"""A model-call client for the Python hook's tests: python python_client.py <url> <mode> <count>

mode: sequential | parallel | tagged | labelled (a langchain_anthropic model, its label in its own tags and metadata) | urllib | dir-removed | next-day (a call, the clock a day on, a call: T59b) | no-graph | invokes (two in-process invokes, no server). Every mode but no-graph calls inside a LangGraph
run's context, as a graph's node does (langgraph.config answers its config); no-graph calls outside any. Prints one JSON
line: the response bytes' lengths, or the failing call.
"""

import asyncio
import base64
import json
import os
import shutil
import sys
import types
import urllib.request

import httpx

base_url, mode, count = sys.argv[1], sys.argv[2], int(sys.argv[3]) if len(sys.argv) > 3 else 1
FAKE_KEY = os.environ["FAKE_KEY"]
CALL_WATCHDOG_SECONDS = 10


def request_body_of(n):
    return json.dumps({"model": "claude-haiku-5-5", "max_tokens": 64, "stream": n % 2 == 0, "messages": [{"role": "user", "content": f"call {n}"}]}).encode()


HEADERS = {"content-type": "application/json", "x-api-key": FAKE_KEY, "authorization": f"Bearer {FAKE_KEY}", "x-stainless-retry-count": "0"}
URL = f"{base_url}/v1/messages?key={FAKE_KEY}"


def fail(n, error):
    print(json.dumps({"failedCall": n, "error": repr(error)}))
    sys.exit(1)


def sequential_calls():
    received = []
    with httpx.Client(timeout=CALL_WATCHDOG_SECONDS) as client:
        for n in range(count):
            try:
                received.append(client.post(URL, headers=HEADERS, content=request_body_of(n)).content)
            except Exception as error:
                fail(n, error)
    return received


async def parallel_calls():
    async with httpx.AsyncClient(timeout=CALL_WATCHDOG_SECONDS) as client:

        async def one(n):
            try:
                return (await client.post(URL, headers=HEADERS, content=request_body_of(n))).content
            except Exception as error:
                fail(n, error)

        return await asyncio.gather(*(one(n) for n in range(count)))


if mode != "no-graph":
    config = {
        "configurable": {"thread_id": "thread-1", "checkpoint_ns": "agent:task-1", "__pregel_task_id": "task-1"},
        "metadata": {"run_id": "run-1", "langgraph_node": "agent", "langgraph_step": 3, "assistant_id": "assistant-1"},
    }
    fake_module = types.ModuleType("langgraph.config")
    fake_module.get_config = lambda: config
    sys.modules["langgraph.config"] = fake_module

received = []
if mode == "invokes":
    # an app's in-process invokes (app-project#1261): no run_id; one runtime control object per invoke, as langgraph 1.2.25 has
    class Control:
        pass

    for graph_id in ("g1", None):
        runtime = types.SimpleNamespace(control=Control())
        for node in ("a", "b"):
            config = {"configurable": {"__pregel_runtime": runtime}, "metadata": {"langgraph_node": node, "graph_id": graph_id}}
            received += sequential_calls()
elif mode == "labelled":
    # FIX10 NEW-13: the model's own tags and metadata reach only LangChain's callbacks; its run is named by its class
    from langchain_anthropic import ChatAnthropic

    model = ChatAnthropic(
        model="claude-haiku-5-5",
        max_tokens=64,
        anthropic_api_url=base_url,
        api_key=FAKE_KEY,
        tags=["seq:step:1", "offer.settle"],
        metadata={"label": "offer.settle"},
        streaming=False,
    )
    model.invoke("call 0")
    received = [b""]
elif mode == "parallel":
    received = asyncio.run(parallel_calls())
elif mode == "urllib":
    urllib.request.urlopen(urllib.request.Request(f"{base_url}/v1/messages", data=request_body_of(1), headers={"content-type": "application/json"})).read()
elif mode == "dir-removed":
    count = 1
    received = sequential_calls()  # the first call starts the capture
    shutil.rmtree(os.environ["GBENCH_CAPTURE_DIR"], ignore_errors=True)
    received += sequential_calls()
elif mode == "next-day":
    import time

    count = 1
    received = sequential_calls()
    now = time.time
    time.time = lambda: now() + 86400
    received += sequential_calls()
else:
    received = sequential_calls()

print(json.dumps({"lengths": [len(b) for b in received], "firstBody": base64.b64encode(received[0]).decode() if received else None}))
