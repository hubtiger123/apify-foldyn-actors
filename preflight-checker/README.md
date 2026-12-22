# Packaging Artwork Preflight Checker (PDF/PNG/JPEG)

Point it at an artwork file and it tells you, in plain English, whether the file will survive a print shop. I kept seeing the same rejections: artwork at 72 DPI, no bleed, RGB where CMYK was expected, fonts not embedded. This checks those before you send the file, not after the printer bounces it.

It reads the real file headers, so the numbers are measured, not guessed: effective DPI at your trim size, bleed from the PDF BleedBox, trim box, colour mode, embedded fonts, PDF/X identification, spot colours, transparency. Every warning comes with the fix, and you get a score and a clear verdict. Batch mode checks a whole folder of SKUs in one run, which is handy inside an n8n or Make workflow.

This is the lite check. The full 34-item platemaking preflight, with dielines, foil/UV separations and PDF/X-4 output, lives at foldyn.co.uk.

## Input

| Field | What it is |
|---|---|
| `fileUrl` / `fileUrls` | Public URL(s) of PDF, PNG or JPEG artwork |
| `fileBase64` | Or pass the file content as base64 |
| `trimWidthMm`, `trimHeightMm` | Finished size of the printed piece |
| `requiredBleedMm` | Default 3 mm |
| `minDpi` | Minimum effective DPI, default 300 |
| `expectCmyk` | Warn on RGB content, default true |

## Output

One dataset item per file: verdict (`PRINT-READY` / `PRINTABLE WITH WARNINGS` / `NOT PRINT-READY`), score out of 100, measured file facts, and the check-by-check list with fixes.

## Pricing

Pay per event: one charge per file checked. No subscription, no minimum.

## Local test

```bash
npm test          # synthetic PNG/PDF assertions
LOCAL_TEST=1 npm start   # reads input.json, writes output.json
```
