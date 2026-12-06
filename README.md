# Claude-
## Deductive Reasoner (Claude agent, runs on localhost)

```
cd deductive-app
pip install -r requirements.txt
python3 server.py        # prints your links; uses your Claude Code login, or set ANTHROPIC_API_KEY
```
The terminal prints two links. Open the first on your computer, or the second on your phone (same Wi-Fi). Each ends in `?t=<token>`, which is required. Set `HOST=127.0.0.1` to keep it computer-only. Ask a question and optionally give a folder and pasted evidence.
The agent decides what to read and search itself. Tools are read-only (Read, Grep, Glob, WebSearch, WebFetch); Bash and edits are denied.

The same reasoner is also a Claude Code subagent: `.claude/agents/deductive-reasoner.md`.
