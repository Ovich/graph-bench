"""U9's graphs: what a graph keeps in state of each model call's usage, with the server alone (no traces).

`chat` appends the model's AIMessage to the messages; `parsed` keeps only the structured answer. The model is built
inside the node (D25), its endpoint from ANTHROPIC_BASE_URL.
"""

from __future__ import annotations

from langchain_anthropic import ChatAnthropic
from langchain_core.messages import SystemMessage
from langgraph.graph import START, MessagesState, StateGraph
from pydantic import BaseModel
from typing_extensions import TypedDict

MODEL = "claude-haiku-5-5"
CACHED_SYSTEM = SystemMessage(content=[{"type": "text", "text": "You answer in one short sentence.", "cache_control": {"type": "ephemeral"}}])


def ask_model(state: MessagesState) -> dict:
    """Append the model's answer, its AIMessage whole."""
    chat = ChatAnthropic(model=MODEL, max_tokens=64)
    return {"messages": [chat.invoke([CACHED_SYSTEM, *state["messages"]])]}


chat = StateGraph(MessagesState).add_node(ask_model).add_edge(START, "ask_model").compile()


class Answer(BaseModel):
    """The structured answer."""

    answer: str


class ParsedState(TypedDict):
    question: str
    answer: str


def ask_parsed(state: ParsedState) -> dict:
    """Keep only the parsed answer: the AIMessage and its usage are dropped."""
    chat = ChatAnthropic(model=MODEL, max_tokens=64).with_structured_output(Answer)
    return {"answer": chat.invoke(state["question"]).answer}


parsed = StateGraph(ParsedState).add_node(ask_parsed).add_edge(START, "ask_parsed").compile()
