export function topParagraphs(w) {
    const out = [];
    const add = (key, source) => { if (source.trim())
        out.push({ index: out.length, key, source }); };
    const blocks = (prefix, bs) => bs.forEach((b, i) => {
        if (b.heading)
            add(`${prefix}/${i}/heading`, b.heading);
        b.paragraphs.forEach((p, j) => add(`${prefix}/${i}/${j}`, p));
    });
    if (w.book && (w.work.kind === 'mixed' || w.work.kind === 'nonfiction')) {
        const pages = w.book.pages;
        blocks('book/summary', pages.find(p => p.slug === 'summary')?.blocks ?? []);
        pages.filter(p => p.slug !== 'summary' && p.blocks.length).forEach((p, i) => {
            add(`book/${p.slug}/heading`, w.paper ? p.label : `第${i + 1}章${p.label}`);
            blocks(`book/${p.slug}`, p.blocks);
        });
    }
    if (w.work.kind !== 'nonfiction') {
        const s = w.pages.synopsis;
        if (s) {
            blocks('synopsis/intro', s.intro);
            s.chapters.forEach((c, i) => {
                add(`synopsis/${i}/heading`, `第${i + 1}章${c.heading}`);
                blocks(`synopsis/${i}`, c.blocks);
            });
        }
        blocks('overview', w.pages.overview);
    }
    return out;
}
