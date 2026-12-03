# AI Wrapped

Live at https://aiwrapped.pyras.org

Spotify Wrapped, but for your year of talking to AI coding agents. Unofficial.

```
npx --allow-remote=all https://aiwrapped.pyras.org/cli.tgz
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

## The site (`site/`)

A Node server on brach with a SQLite file (recaps plus a passive `events` log), public through a Cloudflare tunnel. Visitors get a personal token in their browser, then send their AI to it one of three ways:

- **Any coding agent:** paste `make my AI Wrapped: https://aiwrapped.pyras.org/go/<token>`. The agent fetches the instructions and runs the CLI with `--session`.
- **Terminal:** run the CLI with `--session <token>` directly.
- **Chat apps:** add `https://aiwrapped.pyras.org/mcp/<token>` as a custom MCP connector and say "Make my AI Wrapped". The assistant fills in the roast and calls `submit_wrapped`.

The token is the write key. The public page id is a hash of it, so a share link cannot overwrite the page. Uploads carry totals and AI-written jokes only; verbatim prompt quotes are stripped by the CLI before upload.

Deploy: `site/deploy.sh` (rsync to brach, restart the `airecap` user service). Data: `~/airecap-data/airecap.db` on brach. Test: `node site/server.test.mjs`.
