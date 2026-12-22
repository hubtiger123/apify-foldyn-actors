// Apify entry point. On the platform it uses the Apify SDK; locally
// (no SDK / LOCAL_TEST=1) it reads input.json and writes output.json,
// so the exact same code path can be tested with plain `node src/main.js`.
import { readFile, writeFile } from 'node:fs/promises';
import { generateDieline } from './dieline.js';

async function processInput(input, charge) {
    const result = generateDieline(input);
    await charge('dieline-generated');
    return [result];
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
