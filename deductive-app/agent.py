"""Deductive reasoner as a real Claude agent (Claude Agent SDK).
It decides for itself what to read, searches, fetches, and reasons, using read-only tools."""
import asyncio, os
from pathlib import Path
from claude_agent_sdk import (query, ClaudeAgentOptions, AssistantMessage, ResultMessage,
                              TextBlock, ToolUseBlock)

SYSTEM = (Path(__file__).parent / "method.md").read_text()
READ_ONLY_TOOLS = ["Read", "Grep", "Glob", "WebSearch", "WebFetch"]


async def investigate(question, folder=None, notes=None):
    """Returns (final_report, tool_trace)."""
    prompt = question
    if notes:
        prompt += f"\n\nEvidence pasted by the user:\n{notes}"
    opts = ClaudeAgentOptions(
        system_prompt=SYSTEM,
        allowed_tools=READ_ONLY_TOOLS,
        disallowed_tools=["Bash", "Write", "Edit", "NotebookEdit"],
        permission_mode="dontAsk",           # anything not allowed is denied, never prompts
        cwd=str(Path(folder).expanduser()) if folder else os.getcwd(),
        max_turns=int(os.environ.get("MAX_TURNS", "40")),
        model=os.environ.get("MODEL") or None,
    )
    trace, final, last_text = [], "", ""
    async for m in query(prompt=prompt, options=opts):
        if isinstance(m, AssistantMessage):
            for b in m.content:
                if isinstance(b, ToolUseBlock):
                    trace.append(f"{b.name} {str(b.input)[:120]}")
                elif isinstance(b, TextBlock):
                    last_text = b.text
        elif isinstance(m, ResultMessage):
            final = m.result or last_text
    return final or last_text, trace


if __name__ == "__main__":
    import sys
    report, trace = asyncio.run(investigate(sys.argv[1], sys.argv[2] if len(sys.argv) > 2 else None))
    print("\n".join(trace), "\n", report, sep="\n")
