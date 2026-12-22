// Apify entry point. On the platform it uses the Apify SDK; locally
// (no SDK / LOCAL_TEST=1) it reads input.json and writes output.json,
// so the exact same code path can be tested with plain `node src/main.js`.
import { readFile, writeFile } from 'node:fs/promises';
import { preflight } from './preflight.js';

async function processInput(input, charge) {
    const urls = input.fileUrls?.length ? input.fileUrls : (input.fileUrl ? [input.fileUrl] : []);
    if (!urls.length && !input.fileBase64) throw new Error('Provide fileUrl, fileUrls or fileBase64.');
    const items = [];
    const jobs = urls.map((u) => ({ url: u }));
    if (input.fileBase64) jobs.push({ base64: input.fileBase64 });
    for (const job of jobs) {
        let buf;
        if (job.base64) buf = Buffer.from(job.base64, 'base64');
        else {
            const res = await fetch(job.url);
            if (!res.ok) throw new Error(`Download failed (${res.status}) for ${job.url}`);
            buf = Buffer.from(await res.arrayBuffer());
        }
        if (buf.length > 50 * 1024 * 1024) throw new Error('File larger than 50 MB.');
        const result = preflight(buf, input);
        await charge('file-checked');
        items.push({ source: job.url || 'base64 upload', fileSizeBytes: buf.length, ...result });
    }
    return items;
}

async function runLocal() {
    const input = JSON.parse(await readFile(new URL('../input.json', import.meta.url), 'utf8'));
    const items = await processInput(input, async () => {});
    await writeFile(new URL('../output.json', import.meta.url), JSON.stringify(items, null, 2));
    console.log(JSON.stringify(items, null, 2));
}

async function runActor() {
    const { Actor } = await import('apify');
    await Actor.init();
    const input = (await Actor.getInput()) || {};
    const charge = async (eventName, count = 1) => {
        try { await Actor.charge({ eventName, count }); } catch { /* free/local runs */ }
    };
    const items = await processInput(input, charge);
    for (const item of items) await Actor.pushData(item);
    await Actor.exit();
}

if (process.env.LOCAL_TEST === '1') await runLocal();
else {
    try { await runActor(); }
    catch (e) {
        if (e.code === 'ERR_MODULE_NOT_FOUND') await runLocal();
        else throw e;
    }
}
