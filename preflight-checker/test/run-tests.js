import assert from 'node:assert';
import zlib from 'node:zlib';
import { preflight, inspectFile } from '../src/preflight.js';
import { processInput } from '../src/process-input.js';

function crc32(buf) {
    let table = crc32.table;
    if (!table) {
        table = crc32.table = [];
        for (let n = 0; n < 256; n++) {
            let c = n;
            for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
            table[n] = c >>> 0;
        }
    }
    let c = 0xffffffff;
    for (const b of buf) c = table[(c ^ b) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type), data]);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body));
    return Buffer.concat([len, body, crc]);
}
function makePng(w, h, dpi) {
    const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4);
    ihdr[8] = 8; ihdr[9] = 2; // 8-bit RGB
    const phys = Buffer.alloc(9);
    const ppm = Math.round(dpi / 0.0254);
    phys.writeUInt32BE(ppm, 0); phys.writeUInt32BE(ppm, 4); phys[8] = 1;
    const raw = Buffer.alloc(h * (1 + w * 3));
    return Buffer.concat([sig, chunk('IHDR', ihdr), chunk('pHYs', phys),
        chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

// 2551x3579 px ≈ A4 + 3mm bleed at 300 DPI, embedded 300 DPI
const good = preflight(makePng(2600, 3650, 300), { trimWidthMm: 210, trimHeightMm: 297 });
assert.equal(good.file.format, 'PNG');
assert.ok(good.file.effectiveDpi >= 295, `eff dpi ${good.file.effectiveDpi}`);
assert.equal(good.checks.find((c) => c.id === 'effective-resolution').status, 'pass');
assert.equal(good.checks.find((c) => c.id === 'color-mode').status, 'warn'); // RGB

// Low-res screenshot: must fail resolution
const bad = preflight(makePng(800, 600, 72), { trimWidthMm: 210, trimHeightMm: 297 });
assert.equal(bad.verdict, 'NOT PRINT-READY');
assert.equal(bad.checks.find((c) => c.id === 'effective-resolution').status, 'fail');

// Synthetic PDF with TrimBox/BleedBox (A4 trim, 3mm bleed), PDF/X-4, CMYK + spot
const mm = (v) => (v * 72 / 25.4).toFixed(2);
const pdf = Buffer.from(`%PDF-1.6
1 0 obj << /Type /Page /MediaBox [0 0 ${mm(222)} ${mm(309)}] /TrimBox [${mm(6)} ${mm(6)} ${mm(216)} ${mm(303)}] /BleedBox [${mm(3)} ${mm(3)} ${mm(219)} ${mm(306)}] /Resources << /ColorSpace << /CS1 /DeviceCMYK /CS2 [/Separation /PANTONE_877_C /DeviceCMYK] >> /Font << /F1 << /BaseFont /ABCDEE+Helvetica-Bold /FontDescriptor << /FontFile2 5 0 R >> >> >> >> >> endobj
2 0 obj << /Type /OutputIntent /S /GTS_PDFX /OutputConditionIdentifier (FOGRA39) >> endobj
3 0 obj << /GTS_PDFXVersion (PDF/X-4) >> endobj
%%EOF`, 'latin1');
const pdfRes = preflight(pdf, { trimWidthMm: 210, trimHeightMm: 297 });
assert.equal(pdfRes.file.format, 'PDF');
assert.equal(pdfRes.file.bleedMm, 3);
assert.equal(pdfRes.checks.find((c) => c.id === 'bleed').status, 'pass');
assert.equal(pdfRes.checks.find((c) => c.id === 'pdfx').status, 'pass');
assert.deepEqual(pdfRes.file.spotColors, ['PANTONE_877_C']);

for (const box of ['BleedBox', 'MediaBox']) {
    const uneven = Buffer.from(`%PDF-1.6\n/TrimBox [0 0 100 100] /${box} [-2 -10 118 110]\n%%EOF`);
    const result = preflight(uneven, { trimWidthMm: 35 });
    assert.equal(result.checks.find(c => c.id === 'bleed').status, 'fail');
    assert.ok(!result.checks.some(c => c.id === 'trim-size'));
    if (box === 'BleedBox') assert.equal(result.file.bleedMm, 0.7);
}
const clipped = preflight(Buffer.from('%PDF-1.6\n/TrimBox [0 0 100 100] /BleedBox [-10 -10 110 110] /MediaBox [-2 -10 110 110]\n%%EOF'));
assert.equal(clipped.file.bleedMm, 0.7);
assert.equal(clipped.checks.find(c => c.id === 'bleed').status, 'fail');
const override = preflight(Buffer.from(`%PDF-1.6
1 0 obj << /Type /Pages /MediaBox [0 0 120 120] /Kids [2 0 R] >> endobj
2 0 obj << /Type /Page /Parent 1 0 R /TrimBox [0 0 100 100] /MediaBox [-10 -10 110 110] >> endobj
%%EOF`));
assert.equal(override.checks.find(c => c.id === 'bleed').status, 'warn');
const png = makePng(10, 10, 72);
const transparent = Buffer.concat([png.subarray(0, 33), chunk('tRNS', Buffer.alloc(6)), png.subarray(33)]);
assert.equal(preflight(transparent).checks.find(c => c.id === 'transparency').status, 'warn');
assert.equal(inspectFile(png.subarray(0, 42)).format, 'unknown');
const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xc0, 0, 11, 8, 0, 24, 0, 32, 1, 1, 17, 0, 0xff, 0xd9]);
assert.equal(inspectFile(jpeg).widthPx, 32);
assert.equal(inspectFile(jpeg.subarray(0, 9)).format, 'unknown');
assert.throws(() => preflight(png, { requiredBleedMm: -1 }), /requiredBleedMm/);
assert.throws(() => preflight(png, { trimHeightMm: '210' }), /trimHeightMm/);

// Garbage file
assert.equal(inspectFile(Buffer.from('hello world')).format, 'unknown');
assert.equal(preflight(Buffer.from('hello')).verdict, 'NOT PRINT-READY');

const url = 'https://example.com/art.png';
const charged = [];
const published = [];
const run = (input, request) => processInput(input, event => charged.push(event), item => published.push(item), request);
await run({ fileUrl: url, fileBase64: png.toString('base64') }, (_, { signal }) => {
    assert.ok(signal instanceof AbortSignal);
    return new Response(png);
});
assert.deepEqual(published.map(item => item.source), [url, 'base64 upload']);
assert.ok(published.every(item => item.fileSizeBytes === png.length && item.file.format === 'PNG'));
await assert.rejects(run({ fileUrls: [url, url + '2'] }, source => source === url
    ? new Response(png) : new Response(null, { status: 404 })), /Download failed/);
assert.equal(published.length, 3);
await assert.rejects(run({ fileUrl: url }, () => new Response(null, {
    headers: { 'content-length': String(50 * 1024 * 1024 + 1) },
})), /50 MB/);
const chunk1MiB = Buffer.alloc(1024 * 1024);
await assert.rejects(run({ fileUrl: url }, () => ({
    ok: true,
    headers: new Headers(),
    body: Array(51).fill(chunk1MiB),
})), /50 MB/);
await assert.rejects(run({ fileBase64: 'not base64!' }), /fileBase64/);
assert.deepEqual(charged, Array(3).fill('file-checked'));

console.log('preflight tests OK');
console.log(JSON.stringify({ good: { verdict: good.verdict, score: good.score, effDpi: good.file.effectiveDpi },
    bad: { verdict: bad.verdict, score: bad.score },
    pdf: { verdict: pdfRes.verdict, score: pdfRes.score, bleedMm: pdfRes.file.bleedMm } }, null, 2));
