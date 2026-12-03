# Wrapped versions brief (shared by all 8 drafts)

Product: AI Recap, an unofficial "Spotify Wrapped for your year with AI coding agents".
The current story is /Users/srijan/Documents/GitHub/wrapped/story.html (loud stickers, Anton). Skim it for content
and the tap-through mechanics, but DO NOT copy its look.

The goal is 8 COMPLETELY DIFFERENT versions of the whole wrapped. Each agent gets one visual direction and must
commit to it hard. If two versions were side by side, nobody should think they came from the same designer:
different palette, type, layout logic, motion language and texture. Do not use the "warm paper + blurred
gradient lights + serif headline with highlighted word" look; that's already been done.

What the owner liked in a reference: **simplicity and the animations**. So in every version:
- One idea per screen, lots of restraint, instantly readable.
- Every screen has a crafted entrance animation that suits the direction (not generic fade-ups everywhere).
  Quick: each screen settles in ~1.5–2.5s. Numbers count/roll, things build in a deliberate order.

## The story (same 8 screens in every version, sample data from site/demo.json)
1. Intro: "AI Recap 2026" + a hook line in your direction's voice. Hint: tap to start.
2. Prompts: 6,204 prompts sent, 188,430 words, 226 active days.
3. Peak hour: you peak at 9pm (hours 0–23 = [61,44,30,12,4,2,3,20,88,190,260,310,280,300,340,372,330,250,210,280,350,410,300,140]).
4. Streak: longest streak 27 days; busiest day Mar 14 with 241 prompts.
5. Top projects: invoice-thing 1320, ~ (home folder) 870, portfolio-v7 655, dog-tinder 402, todo-app-final-FINAL 288. 41 projects total. Ghosted: learn-rust (9 prompts, 2 hours).
6. Catchphrase: "ok so" 412 times (also "can you" 301, "why is" 188, "wait no" 120). Called it "bro" 63 times.
7. Bad habits: 2,481 typos (top: "teh" 611); 388 swears vs 212 pleases.
8. Personality + share card: "The Deadline Negotiator", "Starts every project at 11pm the night before."
   A summary card with: 6,204 prompts · 27-day streak · 9pm · top project invoice-thing · 3.9B tokens.

## Mechanics (all versions)
- 9:16 story card: `height:min(94dvh,900px)` centered on the page on desktop; full-bleed 100dvh on phones.
  Size things with container query units (cqh/cqw) so it scales.
- Segmented progress bar at the top (style it to your direction). Tap right 2/3 = next, left 1/3 = back,
  ArrowRight/ArrowLeft/Space keys. Auto-advance after ~6s, hold (pointerdown) pauses. Last screen doesn't advance.
  Re-entering a screen replays its entrance.
- ONE self-contained HTML file: no external fonts, images, CDNs or network requests. Inline CSS + JS only.
  Use system font stacks creatively (e.g. ui-monospace, "Helvetica Neue", Georgia, "Arial Black", "Courier New",
  "Times New Roman", "Futura", "Avenir Next Condensed", "Didot", "American Typewriter") plus SVG/canvas.
- Works at 1280x800 and 375x812. Respect prefers-reduced-motion (final states, no autoplay motion).
- Support `?s=N` (1-based) in the URL to open directly on screen N with its animation finished. Used for screenshots.
- Write only your file in /Users/srijan/Documents/GitHub/wrapped/site/drafts/versions/ and your screenshots.
  Touch nothing else in the repo.

## Screenshots
Playwright is installed at /private/tmp/claude-501/s/006856235989/scratchpad/node_modules (run node scripts from that
directory, use a uniquely named script like shot-<yourname>.mjs; do NOT overwrite other agents' scripts).
Save 1280x800 shots of screens 1, 3, 5 and 8 to site/drafts/versions/shots/<name>-s<N>.png. Look at them and fix what
looks off. Also check 375x812 once.

Report back in 4–6 lines: the direction in one sentence, how motion works, anything not verified.
