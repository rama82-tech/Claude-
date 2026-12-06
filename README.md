# Claude-
## Deductive Reasoner (Claude agent, runs on localhost)

```
cd deductive-app
pip install -r requirements.txt
python3 server.py        # uses your Claude Code login, or set ANTHROPIC_API_KEY
```
Open http://localhost:8000. Ask a question and optionally give a folder and pasted evidence.
The agent decides what to read and search itself. Tools are read-only (Read, Grep, Glob, WebSearch, WebFetch); Bash and edits are denied.

The same reasoner is also a Claude Code subagent: `.claude/agents/deductive-reasoner.md`.
