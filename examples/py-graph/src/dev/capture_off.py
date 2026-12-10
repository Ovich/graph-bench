"""capture_off: one model call the capture hook never sees (it goes through urllib, not httpx), so the bench reads it from the stream."""

from __future__ import annotations

import json
import os
import urllib.request
from typing import Any, Dict, List, Optional

from langchain_core.callbacks import CallbackManagerForLLMRun
from langchain_core.language_models.chat_models import BaseChatModel
from langchain_core.messages import AIMessage, BaseMessage
from langchain_core.outputs import ChatGeneration, ChatResult
from langchain_core.runnables import RunnableConfig
from langgraph.graph import END, START, MessagesState, StateGraph

from .fixtures import load

FIXTURE = load("capture_off")


class UrllibClaude(BaseChatModel):
    """A chat model that posts to the Messages API with urllib: LangChain sees the call, the hook does not."""

    model: str = "claude-haiku-5-5"

    @property
    def _llm_type(self) -> str:
        return "urllib-claude"

    def _generate(self, messages: List[BaseMessage], stop: Optional[List[str]] = None, run_manager: Optional[CallbackManagerForLLMRun] = None, **kwargs: Any) -> ChatResult:
        body = {"model": self.model, "max_tokens": 256, "messages": [{"role": "user", "content": str(message.content)} for message in messages]}
        request = urllib.request.Request(
            f"{os.environ['ANTHROPIC_API_URL']}/v1/messages",
            data=json.dumps(body).encode(),
            headers={"content-type": "application/json", "x-api-key": os.environ["ANTHROPIC_API_KEY"], "anthropic-version": "2023-06-01"},
            method="POST",
        )
        with urllib.request.urlopen(request, timeout=30) as response:
            answer = json.loads(response.read())
        text = "".join(block.get("text", "") for block in answer["content"])
        usage = {"input_tokens": answer["usage"]["input_tokens"], "output_tokens": answer["usage"]["output_tokens"], "total_tokens": answer["usage"]["input_tokens"] + answer["usage"]["output_tokens"]}
        return ChatResult(generations=[ChatGeneration(message=AIMessage(content=text, usage_metadata=usage, response_metadata={"model_name": self.model, "stop_reason": answer["stop_reason"]}))])


async def ask(state: MessagesState, config: RunnableConfig) -> Dict[str, Any]:
    """One call the hook cannot capture."""
    answer = await UrllibClaude().ainvoke(FIXTURE["ask"], config)
    return {"messages": [answer]}


graph = (
    StateGraph(MessagesState)
    .add_node(ask)
    .add_edge(START, "ask")
    .add_edge("ask", END)
    .compile(name="dev_capture_off_py")
)
