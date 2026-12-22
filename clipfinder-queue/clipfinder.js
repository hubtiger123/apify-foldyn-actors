// Pure, dependency-free core: parse SRT/WebVTT, score candidate short-form
// clips with deterministic heuristics, return ranked non-overlapping clips.
// No network, no API keys, no LLM calls -> near-zero platform compute cost.

const HOOK_EN = [
    'secret', 'mistake', 'never', 'always', 'stop', 'warning', 'truth',
    'nobody', 'everyone', 'wrong', 'actually', 'surprising', 'shocking',
    'free', 'money', 'rich', 'poor', 'fail', 'failed', 'success',
    'important', 'remember', 'listen', 'imagine', 'believe', 'crazy',
    'insane', 'amazing', 'terrible', 'best', 'worst', 'first', 'only',
    'how to', 'why', 'because', 'but', 'however', 'instead', 'exactly',
    'proven', 'guarantee', 'risk', 'danger', 'problem', 'solution',
];
const HOOK_ZH = [
    '秘密', '错误', '千万不要', '永远', '真相', '没人', '所有人', '其实',
    '竟然', '免费', '赚钱', '失败', '成功', '重要', '记住', '想象',
    '疯狂', '最好', '最差', '第一', '唯一', '为什么', '因为', '但是',
    '反而', '风险', '危险', '问题', '关键', '千万', '注意', '别再',
];
const FILLER = /\b(um+|uh+|er+|like,|you know|sort of|kind of)\b/gi;

function parseTimestamp(ts) {
    const m = ts.trim().match(/(?:(\d+):)?(\d{1,2}):(\d{2})[.,](\d{1,3})/);
    if (!m) return null;
    const [, h, min, s, ms] = m;
    return (Number(h || 0) * 3600 + Number(min) * 60 + Number(s)
        + Number(ms.padEnd(3, '0')) / 1000);
}

export function parseSubtitles(text) {
    const clean = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
    const blocks = clean.split(/\n\s*\n/);
    const cues = [];
    for (const block of blocks) {
        const lines = block.split('\n').filter((l) => l.trim() !== '');
        const timeIdx = lines.findIndex((l) => l.includes('-->'));
        if (timeIdx === -1) continue;
        const [startRaw, endRaw] = lines[timeIdx].split('-->');
        const start = parseTimestamp(startRaw);
        const end = parseTimestamp(endRaw.trim().split(/\s+/)[0]);
        if (start === null || end === null || end <= start) continue;
        const body = lines.slice(timeIdx + 1).join(' ')
            .replace(/<[^>]+>/g, '')
            .replace(/\{[^}]+\}/g, '')
            .replace(/\s+/g, ' ')
            .trim();
        if (!body) continue;
        cues.push({ start, end, text: body });
    }
    cues.sort((a, b) => a.start - b.start);
    return cues;
}

function detectLanguage(cues) {
    const sample = cues.slice(0, 50).map((c) => c.text).join('');
    const cjk = (sample.match(/[\u4e00-\u9fff]/g) || []).length;
    return cjk > sample.length * 0.2 ? 'zh' : 'en';
}

function scoreWindow(cues, i, j, lang, prevGap) {
    const slice = cues.slice(i, j + 1);
    const text = slice.map((c) => c.text).join(' ');
    const lower = text.toLowerCase();
    const duration = slice[slice.length - 1].end - slice[0].start;
    const words = lang === 'zh'
        ? text.replace(/\s/g, '').length
        : text.split(/\s+/).filter(Boolean).length;
    const reasons = [];
    let score = 0;

    const hooks = lang === 'zh' ? HOOK_ZH : HOOK_EN;
    let hookHits = 0;
    for (const h of hooks) {
        let idx = lower.indexOf(h);
        while (idx !== -1) { hookHits++; idx = lower.indexOf(h, idx + h.length); }
    }
    const hookScore = Math.min(30, hookHits * 4);
    score += hookScore;
    if (hookHits >= 3) reasons.push(`${hookHits} hook words`);

    const questions = (text.match(/[?？]/g) || []).length;
    if (questions > 0) { score += Math.min(12, questions * 6); reasons.push('asks a question'); }

    const numbers = (text.match(/\d[\d,.]*\s*(%|percent|dollars?|million|billion|thousand|万|亿|元|倍)?/gi) || []).length;
    if (numbers > 0) { score += Math.min(14, numbers * 5); reasons.push('concrete numbers'); }

    const you = lang === 'zh'
        ? (text.match(/你/g) || []).length
        : (lower.match(/\byou\b/g) || []).length;
    if (you >= 2) { score += Math.min(10, you * 2); reasons.push('speaks to the viewer'); }

    // Speech pace: ~150 wpm English / ~240 chars-per-min Chinese is lively.
    const pace = words / (duration / 60);
    const ideal = lang === 'zh' ? 240 : 155;
    const paceScore = Math.max(0, 12 - Math.abs(pace - ideal) / 12);
    score += paceScore;
    if (paceScore > 9) reasons.push('lively pace');

    // A pause right before the clip makes a clean edit point / hook reset.
    if (prevGap >= 0.8) { score += 6; reasons.push('clean pause before start'); }

    // Starts with a complete-feeling sentence, not mid-thought.
    if (/^[A-Z\u4e00-\u9fff"“]/.test(slice[0].text)) score += 4;

    const fillers = (text.match(FILLER) || []).length;
    score -= Math.min(10, fillers * 2);
    if (fillers >= 3) reasons.push('filler-heavy');

    // Prefer the 25-50s sweet spot for Shorts/Reels/TikTok.
    if (duration >= 25 && duration <= 50) score += 8;
    else if (duration < 18) score -= 4;

    return { score: Math.round(score * 10) / 10, reasons, text, duration, words };
}

function fmtTs(sec) {
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = Math.floor(sec % 60);
    const pad = (n) => String(n).padStart(2, '0');
    return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}

function suggestTitle(text, lang) {
    const sentences = text.split(/(?<=[.!?。！？])\s+/).filter((s) => s.trim().length > 8);
    if (!sentences.length) return text.slice(0, 60);
    const hooks = lang === 'zh' ? HOOK_ZH : HOOK_EN;
    let best = sentences[0]; let bestScore = -1;
    for (const s of sentences) {
        const lower = s.toLowerCase();
        let sc = hooks.filter((h) => lower.includes(h)).length * 3;
        if (/[?？]/.test(s)) sc += 4;
        if (/\d/.test(s)) sc += 3;
        if (s.length > 90) sc -= 2;
        if (sc > bestScore) { bestScore = sc; best = s; }
    }
    return best.trim().slice(0, 90);
}

function suggestHashtags(text, lang) {
    if (lang === 'zh') return ['#短视频', '#干货', '#涨知识'];
    const stop = new Set(('the a an and or but if then so of to in on for with is are was were be been it this that you your we they i he she them us our my me do does did have has had will would can could should not no yes what when where who how why all any more most other some such only own same than too very just about into over after before between out up down').split(' '));
    const freq = new Map();
    for (const w of text.toLowerCase().match(/[a-z][a-z-]{3,}/g) || []) {
        if (!stop.has(w)) freq.set(w, (freq.get(w) || 0) + 1);
    }
    const tags = [...freq.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4)
        .map(([w]) => `#${w.replace(/-/g, '')}`);
    return [...tags, '#shorts'].slice(0, 5);
}

export function findClips(subtitleText, options = {}) {
    const {
        maxClips = 10,
        minDurationSec = 20,
        maxDurationSec = 60,
        minScore = 0,
        language = 'auto',
    } = options;
    const cues = parseSubtitles(subtitleText);
    if (cues.length === 0) {
        throw new Error('No subtitle cues found. Paste SRT or WebVTT content with timestamps.');
    }
    const lang = language === 'auto' ? detectLanguage(cues) : language;
    const candidates = [];
    for (let i = 0; i < cues.length; i++) {
        const prevGap = i > 0 ? cues[i].start - cues[i - 1].end : 1;
        for (let j = i; j < cues.length; j++) {
            const dur = cues[j].end - cues[i].start;
            if (dur > maxDurationSec) break;
            if (dur < minDurationSec) continue;
            // Only score windows ending at a sentence boundary (clean out-point).
            if (!/[.!?。！？]["”']?$/.test(cues[j].text)) continue;
            const r = scoreWindow(cues, i, j, lang, prevGap);
            if (r.score >= minScore) {
                candidates.push({ i, j, start: cues[i].start, end: cues[j].end, ...r });
            }
        }
    }
    candidates.sort((a, b) => b.score - a.score);
    const picked = [];
    for (const c of candidates) {
        if (picked.length >= maxClips) break;
        const overlaps = picked.some((p) => c.start < p.end && p.start < c.end);
        if (!overlaps) picked.push(c);
    }
    picked.sort((a, b) => a.start - b.start);
    const clips = picked.map((c, idx) => ({
        rank: idx + 1,
        startSec: Math.round(c.start * 100) / 100,
        endSec: Math.round(c.end * 100) / 100,
        startTimestamp: fmtTs(c.start),
        endTimestamp: fmtTs(c.end),
        durationSec: Math.round(c.duration * 10) / 10,
        score: c.score,
        hookLine: cues[c.i].text,
        suggestedTitle: suggestTitle(c.text, lang),
        hashtags: suggestHashtags(c.text, lang),
        captionText: c.text,
        reasons: c.reasons,
    }));
    // Rank 1 = highest score, but keep chronological order in the dataset:
    // re-rank by score while preserving list order for editors.
    const byScore = [...clips].sort((a, b) => b.score - a.score);
    byScore.forEach((c, idx) => { c.rank = idx + 1; });
    return {
        language: lang,
        cueCount: cues.length,
        sourceDurationSec: Math.round(cues[cues.length - 1].end),
        clips,
    };
}
