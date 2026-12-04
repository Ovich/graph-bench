"""The graphs U6, U11, U13 and U19 read from the server's stream and state.

`calls` makes one model call of the kind its input's `variant` names: `streamed`, `unstreamed` (streaming disabled),
`thinking_streamed`, `thinking_unstreamed`, `sdk` (Anthropic's SDK called directly, outside LangChain), `openai`
(ChatOpenAI, a provider other than Anthropic). `parallel` makes two calls at once sharing one cached prefix.
Thinking is adaptive: claude-haiku-5-5 refuses "enabled" (thinking-check.mjs).
Every model is built inside its node (D25); endpoints from ANTHROPIC_BASE_URL and OPENAI_BASE_URL.
"""

from __future__ import annotations

from typing import Annotated

import anthropic
from langchain_anthropic import ChatAnthropic
from langchain_core.messages import AIMessage, HumanMessage, SystemMessage
from langchain_openai import ChatOpenAI
from langgraph.graph import END, START, StateGraph
from langgraph.graph.message import add_messages
from typing_extensions import TypedDict

MODEL = "claude-haiku-5-5"
OPENAI_MODEL = "gpt-5-mini"
QUESTION = "Name one colour, in one word."
SHARED_PREFIX = "You are a lighthouse keeper's assistant. " + "The keeper logs the weather, the ships and the lamp every hour. " * 400


class CallState(TypedDict, total=False):
    variant: str
    messages: Annotated[list, add_messages]
    answer: str


def _chat_of(variant: str):
    if variant == "openai":
        return ChatOpenAI(model=OPENAI_MODEL, stream_usage=True)
    thinking = {"thinking": {"type": "adaptive"}, "max_tokens": 2048} if variant.startswith("thinking") else {"max_tokens": 64}
    return ChatAnthropic(model=MODEL, disable_streaming=variant.endswith("unstreamed"), **thinking)


def make_call(state: CallState) -> dict:
    """Make the call the variant names; the SDK's answer is kept as text only, as code calling it directly does."""
    if state["variant"] == "sdk":
        answer = anthropic.Anthropic().messages.create(model=MODEL, max_tokens=64, messages=[{"role": "user", "content": QUESTION}])
        return {"answer": answer.content[0].text}
    return {"messages": [_chat_of(state["variant"]).invoke([HumanMessage(QUESTION)])]}


calls = StateGraph(CallState).add_node(make_call).add_edge(START, "make_call").compile()


def _ask_with_shared_prefix(question: str) -> AIMessage:
    system = SystemMessage(content=[{"type": "text", "text": SHARED_PREFIX, "cache_control": {"type": "ephemeral"}}])
    return ChatAnthropic(model=MODEL, max_tokens=16).invoke([system, HumanMessage(question)])


def ask_left(state: CallState) -> dict:
    """One of the two parallel calls."""
    return {"messages": [_ask_with_shared_prefix("Name one colour.")]}


def ask_right(state: CallState) -> dict:
    """The other parallel call, the same prefix."""
    return {"messages": [_ask_with_shared_prefix("Name one ship.")]}


parallel = (
    StateGraph(CallState)
    .add_node(ask_left)
    .add_node(ask_right)
    .add_edge(START, "ask_left")
    .add_edge(START, "ask_right")
    .add_edge("ask_left", END)
    .add_edge("ask_right", END)
    .compile()
)
