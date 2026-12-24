import { preflight } from './preflight.js';

const maxBytes = 50 * 1024 * 1024;
const downloadTimeoutMs = 120_000; // Actor default run timeout

function checkSize(bytes) {
    if (bytes > maxBytes) throw new Error('File larger than 50 MB.');
}

function decodeFile(value) {
    const encoded = value.replace(/\s/g, '');
    if (!/^[A-Za-z0-9+/_-]+={0,2}$/.test(encoded) || encoded.length % 4 === 1
        || (encoded.endsWith('=') && encoded.length % 4 !== 0)) {
        throw new Error('Invalid fileBase64.');
    }
    checkSize(Buffer.byteLength(encoded, 'base64'));
    return Buffer.from(encoded, 'base64');
}

async function download(url, request) {
    const res = await request(url, { signal: AbortSignal.timeout(downloadTimeoutMs) });
    if (!res.ok || Number(res.headers.get('content-length')) > maxBytes) {
        await res.body?.cancel();
        if (!res.ok) throw new Error(`Download failed (${res.status}) for ${url}`);
        throw new Error('File larger than 50 MB.');
    }
    const chunks = [];
    let size = 0;
    if (res.body) {
        for await (const chunk of res.body) {
            size += chunk.length;
            checkSize(size);
            chunks.push(chunk);
        }
    }
    return Buffer.concat(chunks, size);
}

export async function processInput(input, charge, publish, request = fetch) {
    const { fileUrls = [], fileUrl = '', fileBase64 = '' } = input;
    if (!Array.isArray(fileUrls)) throw new Error('fileUrls must be an array.');
    if (typeof fileUrl !== 'string' || typeof fileBase64 !== 'string') {
        throw new Error('fileUrl and fileBase64 must be strings.');
    }
    const urls = fileUrls.length ? fileUrls : (fileUrl ? [fileUrl] : []);
    if (!urls.length && !fileBase64) throw new Error('Provide fileUrl, fileUrls or fileBase64.');
    for (const url of urls) {
        if (typeof url !== 'string' || !['http:', 'https:'].includes(new URL(url).protocol)) {
            throw new Error('Provide HTTP or HTTPS artwork URLs.');
        }
    }
    async function check(source, buf) {
        const result = preflight(buf, input);
        await charge('file-checked');
        await publish({ source, fileSizeBytes: buf.length, ...result });
    }
    for (const url of urls) await check(url, await download(url, request));
    if (fileBase64) await check('base64 upload', decodeFile(fileBase64));
}
