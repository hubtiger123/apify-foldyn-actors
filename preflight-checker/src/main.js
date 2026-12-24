// Apify entry point. On the platform it uses the Apify SDK; locally
// (no SDK / LOCAL_TEST=1) it reads input.json and writes output.json,
// so the exact same code path can be tested with plain `node src/main.js`.
import { readFile, writeFile } from 'node:fs/promises';
import { processInput } from './process-input.js';

async function runLocal() {
    const input = JSON.parse(await readFile(new URL('../input.json', import.meta.url), 'utf8'));
    const items = [];
    await processInput(input, async () => {}, item => items.push(item));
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
    await processInput(input, charge, item => Actor.pushData(item));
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
