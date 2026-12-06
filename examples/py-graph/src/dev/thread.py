"""thread: a chat that keeps its state over turns on one thread: the messages and a turn counter; a 1 h cached system block."""

from __future__ import annotations

from typing import Any, Dict

from langchain_anthropic import ChatAnthropic
from langchain_core.messages import SystemMessage
from langchain_core.runnables import RunnableConfig
from langgraph.graph import MessagesState, StateGraph

from .fixtures import system_block


class ChatState(MessagesState):
    """The thread's channels: the messages, and how many turns the person took."""

    turns: int


async def reply(state: ChatState, config: RunnableConfig) -> Dict[str, Any]:
    """Answer the newest message from the whole thread."""
    model = ChatAnthropic(model="claude-haiku-5-5", max_tokens=256)
    answer = await model.ainvoke([SystemMessage(content=[system_block("1h")]), *state["messages"]], config)
    return {"messages": [answer]}


def count_turn(state: ChatState) -> Dict[str, Any]:
    """Count the turn."""
    return {"turns": state.get("turns", 0) + 1}


graph = (
    StateGraph(ChatState)
    .add_node(reply)
    .add_node(count_turn)
    .add_edge("__start__", "reply")
    .add_edge("reply", "count_turn")
    .compile(name="dev_thread_py")
)
