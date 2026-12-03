# 8 wrapped styles

Eight complete versions of the AI Recap story. Same 8 screens and sample data in each (intro, prompts, peak hour,
streak, projects, catchphrase, habits, share card), each in a different visual direction with its own animations.

| # | Version | Look | Motion |
|---|---|---|---|
| 1 | Terminal | amber CLI session, block-letter numbers, ASCII charts | commands type out, output prints line by line |
| 2 | Swiss poster | strict grid, red/black/white, giant numerals | hard slides along the grid, flipping digits |
| 3 | Risograph zine | pink + blue ink on newsprint, halftones | blue pass prints, pink slides into registration, stamps |
| 4 | Kinetic type | black and white words only, one acid accent | words drop, stretch and swap like a title sequence |
| 5 | Thermal receipt | each screen prints as a receipt | paper feeds, stamps thunk, receipts tear off |
| 6 | Retro desktop | made-up 90s "RecapOS" windows and dialogs | windows zoom open, a cursor clicks, bars fill |
| 7 | Bento widgets | flat candy-colored tiles with tiny drawings | tiles spring in, numbers roll, drawings wiggle |
| 8 | Particles | thousands of dots on a night sky | dots burst and re-form into each number and shape |

## See them

From the repo root:

```bash
python3 -m http.server 4390 --directory site/drafts
```

Then open http://localhost:4390/versions/ for the side-by-side gallery (buttons compare every version on the same
screen), or a single one like http://localhost:4390/versions/4-kinetic.html. Tap right / left or use the arrow keys;
hold to pause. `?s=N` jumps to screen N.

Each version is one self-contained HTML file with no network requests. `BRIEF.md` is the brief all eight were built from.

## Snapshots

Peak hour (screen 3):

![Peak hour in all 8 styles](shots/gallery-s3.png)

Share card (screen 8):

![Share card in all 8 styles](shots/gallery-s8.png)

Intro (screen 1):

![Intro in all 8 styles](shots/gallery-s1.png)
