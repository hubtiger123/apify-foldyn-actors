// Two-piece rigid box (lid + base tray) dieline generator.
// Pure math + SVG string building. Zero dependencies, zero API calls.
//
// Geometry model (all mm):
//   Input L x W x H = usable INNER size of the base tray (product fit).
//   Board thickness t. Base outer = inner + 2t on L/W.
//   Lid telescopes over the base: lid inner = base outer + 2*clearance,
//   lid outer = lid inner + 2t. Lid height defaults to 45% of base height.
//   Each tray net is a cross: centre panel + 4 walls, corner squares cut out.
//   Wrap paper = net bounding box + turn-in allowance on every side.

const r2 = (n) => Math.round(n * 100) / 100;

function trayNet(panelL, panelW, wallH) {
    return {
        panelL: r2(panelL),
        panelW: r2(panelW),
        wallH: r2(wallH),
        netWidth: r2(panelL + 2 * wallH),
        netHeight: r2(panelW + 2 * wallH),
    };
}

function traySvg(net, x0, y0, label, turnIn) {
    const { panelL, panelW, wallH, netWidth, netHeight } = net;
    const x1 = x0 + wallH;               // left score line
    const x2 = x1 + panelL;              // right score line
    const x3 = x0 + netWidth;
    const y1 = y0 + wallH;
    const y2 = y1 + panelW;
    const y3 = y0 + netHeight;
    // Cut path: cross outline with corner squares removed.
    const cut = [
        [x1, y0], [x2, y0], [x2, y1], [x3, y1], [x3, y2], [x2, y2],
        [x2, y3], [x1, y3], [x1, y2], [x0, y2], [x0, y1], [x1, y1],
    ].map(([x, y]) => `${r2(x)},${r2(y)}`).join(' ');
    const score = [
        `M${r2(x1)} ${r2(y1)} V${r2(y2)}`, `M${r2(x2)} ${r2(y1)} V${r2(y2)}`,
        `M${r2(x1)} ${r2(y1)} H${r2(x2)}`, `M${r2(x1)} ${r2(y2)} H${r2(x2)}`,
    ].join(' ');
    return `
  <g>
    <rect x="${r2(x0 - turnIn)}" y="${r2(y0 - turnIn)}" width="${r2(netWidth + 2 * turnIn)}" height="${r2(netHeight + 2 * turnIn)}" fill="none" stroke="#00a651" stroke-width="0.35" stroke-dasharray="3 2"/>
    <polygon points="${cut}" fill="rgba(237,28,36,0.04)" stroke="#ed1c24" stroke-width="0.5"/>
    <path d="${score}" fill="none" stroke="#0066cc" stroke-width="0.35" stroke-dasharray="6 3 1 3"/>
    <rect x="${r2(x1 + 3)}" y="${r2(y1 + 3)}" width="${r2(panelL - 6)}" height="${r2(panelW - 6)}" fill="none" stroke="#999" stroke-width="0.25" stroke-dasharray="2 2"/>
    <text x="${r2(x0 + netWidth / 2)}" y="${r2(y0 - turnIn - 4)}" font-family="sans-serif" font-size="6" text-anchor="middle" fill="#222">${label} — panel ${panelL} x ${panelW} mm, wall ${wallH} mm, net ${netWidth} x ${netHeight} mm</text>
    <text x="${r2(x0 + netWidth / 2)}" y="${r2(y1 + panelW / 2)}" font-family="sans-serif" font-size="${r2(Math.min(5, (panelL - 6) / 17))}" text-anchor="middle" fill="#666">safe zone (3 mm inside scores)</text>
  </g>`;
}

export function generateDieline(input = {}) {
    const {
        innerLengthMm, innerWidthMm, innerHeightMm,
        boardThicknessMm = 1.5,
        lidHeightRatio = 0.45,
        clearanceMm = 1,
        wrapTurnInMm = 15,
    } = input;
    for (const [name, value, min, max] of [
        ['innerLengthMm', innerLengthMm, 30, 600],
        ['innerWidthMm', innerWidthMm, 30, 600],
        ['innerHeightMm', innerHeightMm, 30, 600],
        ['boardThicknessMm', boardThicknessMm, 0.8, 3.5],
        ['lidHeightRatio', lidHeightRatio, 0.2, 1],
        ['clearanceMm', clearanceMm, 0, 5],
        ['wrapTurnInMm', wrapTurnInMm, 8, 30],
    ]) {
        if (!Number.isFinite(value) || value < min || value > max) {
            throw new Error(`${name} must be between ${min} and ${max}${name === 'lidHeightRatio' ? '' : ' mm'}`);
        }
    }
    const t = boardThicknessMm;
    const baseOuterL = innerLengthMm + 2 * t;
    const baseOuterW = innerWidthMm + 2 * t;
    const lidInnerL = baseOuterL + 2 * clearanceMm;
    const lidInnerW = baseOuterW + 2 * clearanceMm;
    const lidHeight = r2(innerHeightMm * lidHeightRatio);

    const base = trayNet(baseOuterL, baseOuterW, innerHeightMm);
    const lid = trayNet(lidInnerL + 2 * t, lidInnerW + 2 * t, lidHeight);

    const gap = 2 * wrapTurnInMm + 16;
    const margin = wrapTurnInMm + 12;
    const totalW = Math.max(360, Math.max(base.netWidth, lid.netWidth) + 2 * margin);
    const top = margin + 20;
    const totalH = top + lid.netHeight + gap + base.netHeight + margin;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${r2(totalW)}mm" height="${r2(totalH)}mm" viewBox="0 0 ${r2(totalW)} ${r2(totalH)}">
  <rect width="100%" height="100%" fill="white"/>
  <text x="${r2(totalW / 2)}" y="9" font-family="sans-serif" font-size="7" text-anchor="middle" fill="#222">Two-piece rigid box dieline — inner ${innerLengthMm} x ${innerWidthMm} x ${innerHeightMm} mm, board ${t} mm</text>
  <text x="${r2(totalW / 2)}" y="16" font-family="sans-serif" font-size="4.5" text-anchor="middle" fill="#555">red = cut · blue dash = score/fold · green dash = wrap paper edge (turn-in ${wrapTurnInMm} mm) · grey dash = artwork safe zone</text>
${traySvg(lid, (totalW - lid.netWidth) / 2, top, 'LID', wrapTurnInMm)}
${traySvg(base, (totalW - base.netWidth) / 2, top + lid.netHeight + gap, 'BASE', wrapTurnInMm)}
</svg>`;

    const boardArea = (n) => Math.round(n.netWidth * n.netHeight - 4 * n.wallH * n.wallH) / 1e6;
    return {
        boxType: 'two-piece rigid box (lid + base)',
        input: { innerLengthMm, innerWidthMm, innerHeightMm, boardThicknessMm: t, lidHeightRatio, clearanceMm, wrapTurnInMm },
        base: { ...base, outerLengthMm: r2(baseOuterL), outerWidthMm: r2(baseOuterW), boardAreaM2: boardArea(base) },
        lid: {
            ...lid, heightMm: lidHeight,
            innerLengthMm: r2(lidInnerL), innerWidthMm: r2(lidInnerW),
            outerLengthMm: r2(lidInnerL + 2 * t), outerWidthMm: r2(lidInnerW + 2 * t),
            boardAreaM2: boardArea(lid),
        },
        wrapPaper: {
            lidMm: [r2(lid.netWidth + 2 * wrapTurnInMm), r2(lid.netHeight + 2 * wrapTurnInMm)],
            baseMm: [r2(base.netWidth + 2 * wrapTurnInMm), r2(base.netHeight + 2 * wrapTurnInMm)],
        },
        svg,
        notes: [
            'Lid inner size already includes telescoping clearance over the base.',
            'Artwork: extend background to the green wrap-paper edge; keep text inside the grey safe zone.',
            'Standard sizes only. Custom structures, spot finishes and print-ready PDF/X-4 platemaking: foldyn.co.uk',
        ],
    };
}
