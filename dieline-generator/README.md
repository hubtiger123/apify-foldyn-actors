# Rigid Box Dieline Generator (Two-Piece Lid + Base)

Give it the inner size of your box and it hands back a proper SVG dieline for a two-piece rigid box, lid and base. I built this because most dieline templates online are locked to fixed sizes, and redrawing one by hand for every product is a waste of an afternoon.

You get cut lines, score lines, the wrap-paper outline with turn-in, and a safe zone so your text does not end up on a fold. The lid already includes the clearance it needs to slide over the base, which is the bit people usually get wrong. Board area and wrap-paper sizes are in the output too, so you can quote materials straight away.

It covers the standard lid-and-base structure only. If you need custom structures, foil or UV separations, or print-ready PDF/X-4 platemaking, that is what we do at foldyn.co.uk.

## Input

| Field | What it is |
|---|---|
| `innerLengthMm`, `innerWidthMm`, `innerHeightMm` | Usable inner size of the base tray, 30 to 600 mm |
| `boardThicknessMm` | Greyboard thickness, default 1.5 mm |
| `lidHeightRatio` | Lid wall height as a fraction of base height, default 0.45 |
| `clearanceMm` | Extra room per side so the lid telescopes, default 1 mm |
| `wrapTurnInMm` | Wrap paper turn-in, default 15 mm |

## Output

One dataset item: base and lid panel/net dimensions, outer sizes, board area in m², wrap-paper sizes, and the full SVG dieline as a string you can save as `.svg` and open in Illustrator or Inkscape.

## Pricing

Pay per event: one charge per dieline generated. No subscription, no minimum.

## Local test

```bash
npm test          # geometry assertions
LOCAL_TEST=1 npm start   # reads input.json, writes output.json
```
