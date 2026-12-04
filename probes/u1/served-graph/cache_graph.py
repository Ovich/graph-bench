"""U1's graphs: one Haiku call whose system prompt writes the cache, a 1 h block then a 5 min block.

``streamed`` builds the model with ``streaming=True``, ``unstreamed`` without; the question is whether
the trace of each carries the 5 min / 1 h split of the cache write. The model is built inside the node
(graph-bench-grounding#D25). The text is synthetic and long enough to pass Haiku's cache minimum.
"""

from __future__ import annotations

from typing import Any, Dict

from langchain_anthropic import ChatAnthropic
from langchain_core.messages import SystemMessage
from langchain_core.runnables import RunnableConfig
from langgraph.graph import MessagesState, StateGraph

HAIKU_MODEL = "claude-haiku-5-5"
HOUR_BLOCK = " ".join(f"Rule {n}: the keeper of lighthouse {n} logs the weather at dawn and at dusk." for n in range(1, 400))
FIVE_MINUTE_BLOCK = " ".join(f"Note {n}: lamp {n} was cleaned." for n in range(1, 120))


def _system(graph_name: str) -> SystemMessage:
    """The system prompt, its first words the graph's name so each graph writes a cache of its own."""
    return SystemMessage(
        content=[
            {"type": "text", "text": f"{graph_name}, read from the stream. {HOUR_BLOCK}", "cache_control": {"type": "ephemeral", "ttl": "1h"}},
            {"type": "text", "text": FIVE_MINUTE_BLOCK, "cache_control": {"type": "ephemeral", "ttl": "5m"}},
        ]
    )


def _node(streaming: bool, graph_name: str):
    async def call_model(state: MessagesState, config: RunnableConfig) -> Dict[str, Any]:
        """Ask the model with the cached system prompt."""
        model = ChatAnthropic(model=HAIKU_MODEL, max_tokens=64, streaming=streaming)
        reply = await model.ainvoke([_system(graph_name), *state["messages"]], config)
        return {"messages": [reply]}

    return call_model


def _graph(streaming: bool, name: str):
    return StateGraph(MessagesState).add_node("call_model", _node(streaming, name)).add_edge("__start__", "call_model").compile(name=name)


streamed = _graph(True, "streamed")
unstreamed = _graph(False, "unstreamed")
