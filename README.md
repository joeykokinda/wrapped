# claudewrapped

Spotify Wrapped, but for your year of talking to AI coding agents. Unofficial.

```
npx --allow-git=all github:joeykokinda/claudewrapped
```

One command. It reads your local history, has your own Claude roast you, and opens a tap-through story in your browser with a shareable card at the end.

## What you get

Prompts sent, tokens burned, your prime-time hour, longest streak, most unhinged day, top projects, the project you ghosted, your catchphrase, typo count, swears vs pleases, tool calls, what you actually talked about, the weirdest thing you asked, and your AI personality.

## Sources

| Source | Read from |
| --- | --- |
| Claude Code | `~/.claude/history.jsonl`, `stats-cache.json`, `projects/` transcripts |
| Codex CLI | `~/.codex/history.jsonl` |
| Grok CLI | `~/.grok/sessions/*/prompt_history.jsonl` |

Adding a source is one entry in `promptReaders` in `local.mjs`.

## Privacy

Everything runs on your machine and the output is a single local HTML file. The only thing that leaves is a sample of ~150 prompts sent to your own `claude -p` (no tools, no MCP) for the funny slides. Skip that with `--no-ai`.

## Options

```
--year 2025     pick a year (defaults to this year, or last year in January)
--no-ai         no Claude call, canned jokes instead
--no-open       don't open the browser
--out file.html where to write the story
```

`node test.mjs` runs the stats check.
