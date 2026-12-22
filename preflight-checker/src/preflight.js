// Packaging artwork preflight — lite edition.
// Parses real PNG / JPEG / PDF headers (no dependencies) and runs the
// checks that catch most rejected print files: effective resolution,
// bleed, trim size, colour mode hints, fonts, PDF/X identification.
// The full 34-item platemaking preflight lives at foldyn.co.uk.

const r1 = (n) => Math.round(n * 10) / 10;

export function parsePng(buf) {
    if (buf.length < 33 || buf.readUInt32BE(0) !== 0x89504e47) return null;
    const info = { format: 'PNG', widthPx: buf.readUInt32BE(16), heightPx: buf.readUInt32BE(20) };
    const bitDepth = buf[24]; const colorType = buf[25];
    info.bitDepth = bitDepth;
    info.colorMode = { 0: 'Grayscale', 2: 'RGB', 3: 'Indexed', 4: 'Grayscale+Alpha', 6: 'RGB+Alpha' }[colorType] || `type ${colorType}`;
    info.hasAlpha = colorType === 4 || colorType === 6;
    let off = 8;
    while (off + 12 <= buf.length) {
        const len = buf.readUInt32BE(off);
        const type = buf.toString('ascii', off + 4, off + 8);
        if (type === 'pHYs' && len >= 9) {
            const ppux = buf.readUInt32BE(off + 8);
            const unit = buf[off + 16];
            if (unit === 1 && ppux > 0) info.dpi = r1(ppux * 0.0254);
        }
        if (type === 'IEND') break;
        off += 12 + len;
    }
    return info;
}

export function parseJpeg(buf) {
    if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) return null;
    const info = { format: 'JPEG' };
    let off = 2;
    while (off + 4 <= buf.length) {
        if (buf[off] !== 0xff) break;
        const marker = buf[off + 1];
        if (marker === 0xd9 || marker === 0xda) break;
        const len = buf.readUInt16BE(off + 2);
        const seg = off + 4;
        if (marker === 0xe0 && buf.toString('ascii', seg, seg + 4) === 'JFIF') {
            const units = buf[seg + 7];
            const xd = buf.readUInt16BE(seg + 8);
            if (units === 1 && xd > 0) info.dpi = xd;
            else if (units === 2 && xd > 0) info.dpi = r1(xd * 2.54);
        }
        if (marker === 0xee && buf.toString('ascii', seg, seg + 5) === 'Adobe') {
            info.adobeTransform = buf[seg + 11]; // 2 = YCCK (CMYK JPEG)
        }
        if ((marker >= 0xc0 && marker <= 0xc3) || (marker >= 0xc5 && marker <= 0xc7)
            || (marker >= 0xc9 && marker <= 0xcb) || (marker >= 0xcd && marker <= 0xcf)) {
            info.bitDepth = buf[seg];
            info.heightPx = buf.readUInt16BE(seg + 1);
            info.widthPx = buf.readUInt16BE(seg + 3);
            const comps = buf[seg + 5];
            info.colorMode = comps === 1 ? 'Grayscale' : comps === 3 ? 'RGB/YCbCr' : comps === 4 ? 'CMYK' : `${comps} components`;
            info.components = comps;
        }
        off += 2 + len;
    }
    return info.widthPx ? info : null;
}

export function parsePdf(buf) {
    const head = buf.toString('latin1', 0, Math.min(buf.length, 1024));
    if (!head.startsWith('%PDF-')) return null;
    const text = buf.toString('latin1');
    const info = { format: 'PDF', version: head.slice(5, 8) };
    const box = (name) => {
        const m = text.match(new RegExp(`/${name}\\s*\\[\\s*([\\d.]+)\\s+([\\d.]+)\\s+([\\d.]+)\\s+([\\d.]+)\\s*\\]`));
        if (!m) return null;
        const wPt = Number(m[3]) - Number(m[1]);
        const hPt = Number(m[4]) - Number(m[2]);
        return { widthMm: r1(wPt * 25.4 / 72), heightMm: r1(hPt * 25.4 / 72) };
    };
    info.mediaBox = box('MediaBox');
    info.trimBox = box('TrimBox');
    info.bleedBox = box('BleedBox');
    info.pdfx = /GTS_PDFXVersion\s*\(([^)]+)\)/.exec(text)?.[1] || null;
    info.outputIntent = /\/OutputIntent/.test(text);
    const fonts = [...text.matchAll(/\/BaseFont\s*\/([A-Za-z0-9+\-]+)/g)].map((m) => m[1]);
    info.fonts = [...new Set(fonts)];
    info.fontsEmbeddedHint = /\/FontFile[23]?\b/.test(text);
    info.hasRgb = /\/DeviceRGB/.test(text);
    info.hasCmyk = /\/DeviceCMYK/.test(text);
    info.spotColors = [...new Set([...text.matchAll(/\/Separation\s*\/([A-Za-z0-9_\-]+)/g)].map((m) => m[1]))];
    info.encrypted = /\/Encrypt\b/.test(text);
    return info;
}

export function inspectFile(buf) {
    return parsePng(buf) || parseJpeg(buf) || parsePdf(buf)
        || { format: 'unknown' };
}

export function preflight(buf, options = {}) {
    const {
        trimWidthMm, trimHeightMm,
        requiredBleedMm = 3,
        minDpi = 300,
        expectCmyk = true,
    } = options;
    const info = inspectFile(buf);
    const checks = [];
    const add = (id, status, detail, fix) => checks.push({ id, status, detail, ...(fix ? { fix } : {}) });

    if (info.format === 'unknown') {
        add('file-format', 'fail', 'File is not a readable PNG, JPEG or PDF.', 'Export artwork as PDF (preferred), PNG or JPEG.');
        return finish(info, checks);
    }
    add('file-format', info.format === 'PDF' ? 'pass' : 'warn',
        `${info.format} file${info.format === 'PDF' ? ` (PDF ${info.version})` : ''}.`,
        info.format === 'PDF' ? undefined : 'Printers prefer PDF; raster files must carry bleed and 300 DPI.');

    if (info.widthPx) {
        if (trimWidthMm && trimHeightMm) {
            const effDpiW = info.widthPx / ((trimWidthMm + 2 * requiredBleedMm) / 25.4);
            const effDpiH = info.heightPx / ((trimHeightMm + 2 * requiredBleedMm) / 25.4);
            const eff = Math.floor(Math.min(effDpiW, effDpiH));
            info.effectiveDpi = eff;
            add('effective-resolution', eff >= minDpi ? 'pass' : eff >= 200 ? 'warn' : 'fail',
                `${info.widthPx} x ${info.heightPx} px over ${trimWidthMm} x ${trimHeightMm} mm trim + ${requiredBleedMm} mm bleed = ${eff} effective DPI.`,
                eff >= minDpi ? undefined : `Re-export at ${minDpi} DPI at final size (min ${Math.ceil((trimWidthMm + 2 * requiredBleedMm) / 25.4 * minDpi)} x ${Math.ceil((trimHeightMm + 2 * requiredBleedMm) / 25.4 * minDpi)} px).`);
            const artRatio = info.widthPx / info.heightPx;
            const trimRatio = (trimWidthMm + 2 * requiredBleedMm) / (trimHeightMm + 2 * requiredBleedMm);
            const ratioOk = Math.abs(artRatio - trimRatio) / trimRatio < 0.01;
            add('aspect-ratio', ratioOk ? 'pass' : 'warn',
                `Artwork ratio ${r1(artRatio * 100) / 100} vs trim+bleed ratio ${r1(trimRatio * 100) / 100}.`,
                ratioOk ? undefined : 'Artwork proportions do not match trim + bleed; check for missing bleed or wrong trim size.');
        } else {
            add('effective-resolution', 'warn', `${info.widthPx} x ${info.heightPx} px. No trim size supplied, so effective DPI cannot be judged.`,
                'Supply trimWidthMm / trimHeightMm for a resolution verdict.');
        }
        if (info.dpi) add('embedded-dpi', info.dpi >= minDpi ? 'pass' : 'warn',
            `Embedded density ${info.dpi} DPI.`, info.dpi >= minDpi ? undefined : 'Embedded DPI is metadata only; effective DPI above is what prints.');
        else add('embedded-dpi', 'warn', 'No embedded DPI metadata.', 'Set DPI metadata on export so prepress software scales the file correctly.');
    }

    if (info.colorMode) {
        const cmyk = info.colorMode === 'CMYK';
        add('color-mode', !expectCmyk || cmyk ? 'pass' : 'warn',
            `Colour mode: ${info.colorMode}.`,
            cmyk || !expectCmyk ? undefined : 'RGB artwork will be converted by the printer; colours may shift. Convert to CMYK and proof.');
    }
    if (info.hasAlpha) add('transparency', 'warn', 'File carries an alpha channel.',
        'Flatten transparency onto the final background before print.');

    if (info.format === 'PDF') {
        add('trim-box', info.trimBox ? 'pass' : 'warn',
            info.trimBox ? `TrimBox ${info.trimBox.widthMm} x ${info.trimBox.heightMm} mm.` : 'No TrimBox defined.',
            info.trimBox ? undefined : 'Set a TrimBox so the printer knows the finished size.');
        if (info.trimBox && info.bleedBox) {
            const bleed = r1(Math.min(
                (info.bleedBox.widthMm - info.trimBox.widthMm) / 2,
                (info.bleedBox.heightMm - info.trimBox.heightMm) / 2));
            info.bleedMm = bleed;
            add('bleed', bleed >= requiredBleedMm ? 'pass' : 'fail',
                `BleedBox gives ${bleed} mm bleed per side (required ${requiredBleedMm} mm).`,
                bleed >= requiredBleedMm ? undefined : `Extend artwork ${requiredBleedMm} mm beyond trim on every side and set the BleedBox.`);
        } else if (info.trimBox && info.mediaBox) {
            const room = r1(Math.min(
                (info.mediaBox.widthMm - info.trimBox.widthMm) / 2,
                (info.mediaBox.heightMm - info.trimBox.heightMm) / 2));
            add('bleed', room >= requiredBleedMm ? 'warn' : 'fail',
                `No BleedBox; page leaves ${room} mm around trim.`,
                'Define a BleedBox and make sure artwork actually extends into the bleed area.');
        }
        if (trimWidthMm && info.trimBox) {
            const ok = Math.abs(info.trimBox.widthMm - trimWidthMm) <= 0.5
                && Math.abs(info.trimBox.heightMm - trimHeightMm) <= 0.5;
            add('trim-size', ok ? 'pass' : 'warn',
                `TrimBox ${info.trimBox.widthMm} x ${info.trimBox.heightMm} mm vs requested ${trimWidthMm} x ${trimHeightMm} mm.`);
        }
        add('pdfx', info.pdfx ? 'pass' : 'warn',
            info.pdfx ? `Identified as ${info.pdfx}.` : 'No PDF/X identification.',
            info.pdfx ? undefined : 'Export as PDF/X-4 for predictable print output.');
        add('output-intent', info.outputIntent ? 'pass' : 'warn',
            info.outputIntent ? 'Output intent present.' : 'No output intent (ICC profile) embedded.');
        if (info.fonts.length) {
            add('fonts', info.fontsEmbeddedHint ? 'pass' : 'warn',
                `Fonts: ${info.fonts.join(', ')}${info.fontsEmbeddedHint ? ' (embedded)' : ' (embedding not detected)'}.`,
                info.fontsEmbeddedHint ? undefined : 'Embed all fonts or outline text before sending to print.');
        }
        if (info.hasRgb && expectCmyk) add('rgb-content', 'warn', 'PDF contains DeviceRGB content.',
            'Convert RGB objects to CMYK; screen colours will shift in print.');
        if (info.spotColors.length) add('spot-colors', 'pass',
            `Spot colours found: ${info.spotColors.join(', ')}. Confirm each maps to a finish (foil/UV/emboss) with your printer.`);
        if (info.encrypted) add('encryption', 'fail', 'PDF is encrypted.',
            'Remove password protection; prepress cannot process encrypted files.');
    }
    return finish(info, checks);
}

function finish(info, checks) {
    const fails = checks.filter((c) => c.status === 'fail').length;
    const warns = checks.filter((c) => c.status === 'warn').length;
    const score = Math.max(0, 100 - fails * 25 - warns * 8);
    return {
        verdict: fails > 0 ? 'NOT PRINT-READY' : warns > 0 ? 'PRINTABLE WITH WARNINGS' : 'PRINT-READY',
        score,
        file: info,
        checks,
        note: 'Lite preflight (header-level). Full 34-item platemaking preflight with dieline, spot separations and PDF/X-4 output: foldyn.co.uk',
    };
}
