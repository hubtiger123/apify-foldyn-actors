import assert from 'node:assert';
import { generateDieline } from '../src/dieline.js';

const r = generateDieline({ innerLengthMm: 200, innerWidthMm: 150, innerHeightMm: 80, boardThicknessMm: 1.5 });
// base outer = inner + 2t
assert.equal(r.base.outerLengthMm, 203);
assert.equal(r.base.outerWidthMm, 153);
// base net = panel + 2*wall
assert.equal(r.base.netWidth, 203 + 160);
assert.equal(r.base.netHeight, 153 + 160);
// lid inner = base outer + 2*clearance(1), lid height = 45% of 80
assert.equal(r.lid.innerLengthMm, 205);
assert.equal(r.lid.heightMm, 36);
assert.equal(r.lid.netWidth, 205 + 3 + 72);
assert.ok(r.svg.startsWith('<svg'));
assert.ok(r.svg.includes('LID') && r.svg.includes('BASE'));
assert.ok(r.wrapPaper.lidMm[0] > r.lid.netWidth);
assert.throws(() => generateDieline({ innerLengthMm: 10, innerWidthMm: 150, innerHeightMm: 80 }), /30 and 600/);
console.log('dieline tests OK');
console.log(JSON.stringify({ base: r.base, lid: r.lid, wrapPaper: r.wrapPaper }, null, 2));
