// relux-ui-webkit/markdown.js — XSS-safe Markdown renderer & JSON highlighter (SPEC-034 AXL-WK-002).

const HTML_ESCAPE_MAP = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

export function escapeHtml(str) {
  return String(str ?? '').replace(/[&<>"']/g, (c) => HTML_ESCAPE_MAP[c]);
}

export const esc = escapeHtml;

export function highlightJSON(input) {
  let raw = '';
  if (typeof input === 'string') {
    try {
      raw = JSON.stringify(JSON.parse(input), null, 2);
    } catch (_) {
      raw = input;
    }
  } else {
    raw = JSON.stringify(input, null, 2) ?? '';
  }
  return escapeHtml(raw).replace(
    /(&quot;(?:\\\\|\\&quot;|\\u[a-zA-Z0-9]{4}|\\[^u]|[^\\&]|&(?!quot;))*?&quot;(\s*:)?|\b(?:true|false|null)\b|-?\d+(?:\.\d*)?(?:[eE][+-]?\d+)?)/g,
    (m) => {
      if (m.startsWith('&quot;')) {
        return /:$/.test(m) ? `<span class="jk">${m}</span>` : `<span class="js">${m}</span>`;
      }
      if (/^(?:true|false|null)$/.test(m)) return `<span class="jb">${m}</span>`;
      return `<span class="jn">${m}</span>`;
    }
  );
}

export function formatInlineMd(text, opts = {}) {
  const { rfcKeywords = true } = opts;
  const codeSlots = [];
  const hrefSlots = [];
  // NUL is reserved for slot markers; drop it from untrusted input so it cannot forge a slot.
  // Extract inline code before escaping so markdown markers inside code stay untouched.
  let s = String(text ?? '').replace(/\x00/g, '').replace(/`([^`\n]+)`/g, (_, code) => {
    const idx = codeSlots.length;
    codeSlots.push(`<code class="md-code md-inline">${escapeHtml(code)}</code>`);
    return `\x00CODE${idx}\x00`;
  });
  // Escape all untrusted HTML before any inline token replacement (XSS-safe by construction).
  s = escapeHtml(s);
  // Allow only https://, http://, file:// protocols (or safe local #anchor fragments).
  // The (already escaped) URL is parked in a slot so emphasis/RFC passes cannot rewrite the href.
  s = s.replace(
    /\[([^\]]+)\]\(((?:https?:\/\/|file:\/\/)[^\s)"'<>\x00]+|#[a-zA-Z0-9_-]+)\)/g,
    (_, label, url) => {
      const idx = hrefSlots.length;
      hrefSlots.push(url);
      const ext = url.startsWith('#') ? '' : ' target="_blank" rel="noopener noreferrer"';
      return `<a class="md-link" href="\x00HREF${idx}\x00"${ext}>${label}</a>`;
    }
  );
  s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  s = s.replace(/(^|[\s(])\*([^*\n]+)\*(?=[\s).,;:!?]|$)/g, '$1<em>$2</em>');
  s = s.replace(/&lt;br\s*\/?&gt;/gi, '<br>');
  if (rfcKeywords) {
    s = s.replace(
      /\b(MUST NOT|SHALL NOT|SHOULD NOT|MUST|REQUIRED|SHALL|SHOULD|RECOMMENDED|MAY|OPTIONAL)\b/g,
      '<span class="md-rfc">$1</span>'
    );
  }
  s = s.replace(/\x00HREF(\d+)\x00/g, (_, idx) => hrefSlots[Number(idx)] || '');
  return s.replace(/\x00CODE(\d+)\x00/g, (_, idx) => codeSlots[Number(idx)] || '');
}

// opts.breaks: when true, single newlines inside a paragraph render as <br> (comment/body style);
// when false (default), they join with a space (GFM document style).
export function renderMarkdown(md, opts = {}) {
  const { emptyHtml = '', rfcKeywords = true, breaks = false } = opts;
  if (!md) return emptyHtml;
  let text = String(md).replace(/\r\n/g, '\n');
  if (!text.includes('\n') && text.includes('\\n')) text = text.replace(/\\n/g, '\n');
  const lines = text.split('\n');
  const out = [];
  const inlineOpts = { rfcKeywords };
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    // Fenced code block
    const fenceMatch = trimmed.match(/^```([a-zA-Z0-9_-]*)\s*$/);
    if (fenceMatch) {
      const lang = fenceMatch[1] || '';
      i++;
      const codeLines = [];
      while (i < lines.length && !/^```\s*$/.test(lines[i].trim())) {
        codeLines.push(lines[i]);
        i++;
      }
      if (i < lines.length) i++;
      const rawCode = codeLines.join('\n');
      let renderedCode = escapeHtml(rawCode);
      if (lang.toLowerCase() === 'json') {
        try {
          renderedCode = highlightJSON(JSON.parse(rawCode));
        } catch (_) {}
      }
      const langBadge = lang ? `<div class="md-code-header mono">${escapeHtml(lang)}</div>` : '';
      out.push(`<div class="md-code-block">${langBadge}<pre class="md-pre md-code"><code>${renderedCode}</code></pre></div>`);
      continue;
    }

    if (!trimmed) { i++; continue; }

    // Horizontal rule
    if (/^(?:-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      out.push('<hr class="md-hr" />');
      i++;
      continue;
    }

    // Heading h1..h6
    const hMatch = trimmed.match(/^(#{1,6})\s+(.+)$/);
    if (hMatch) {
      const lvl = Math.min(6, hMatch[1].length);
      out.push(`<h${lvl} class="md-h md-h${lvl}">${formatInlineMd(hMatch[2].trim(), inlineOpts)}</h${lvl}>`);
      i++;
      continue;
    }

    // GFM pipe table
    if (line.includes('|') && i + 1 < lines.length && /^\s*\|?[\s:|-]+\|[\s:|-]*$/.test(lines[i + 1])) {
      const parseRow = (r) => r.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
      const headers = parseRow(line);
      i += 2;
      const rows = [];
      while (i < lines.length && lines[i].includes('|') && lines[i].trim() !== '') {
        rows.push(parseRow(lines[i]));
        i++;
      }
      const thead = `<thead><tr>${headers.map((h) => `<th>${formatInlineMd(h, inlineOpts)}</th>`).join('')}</tr></thead>`;
      const tbody = `<tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${formatInlineMd(c, inlineOpts)}</td>`).join('')}</tr>`).join('')}</tbody>`;
      out.push(`<div class="md-table-wrap"><table class="md-table">${thead}${tbody}</table></div>`);
      continue;
    }

    // Blockquote
    if (/^\s*>\s?/.test(line)) {
      const qLines = [];
      while (i < lines.length && /^\s*>\s?/.test(lines[i])) {
        qLines.push(lines[i].replace(/^\s*>\s?/, ''));
        i++;
      }
      out.push(`<blockquote class="md-quote">${qLines.map((l) => formatInlineMd(l, inlineOpts)).join('<br />')}</blockquote>`);
      continue;
    }

    // Ordered / unordered list
    if (/^\s*(?:[-*+]|\d+\.)\s+/.test(line)) {
      const isOrdered = /^\s*\d+\.\s+/.test(line);
      const tag = isOrdered ? 'ol' : 'ul';
      const itemRe = isOrdered ? /^\s*\d+\.\s+/ : /^\s*[-*+]\s+/;
      const items = [];
      while (i < lines.length && itemRe.test(lines[i])) {
        items.push(`<li>${formatInlineMd(lines[i].replace(itemRe, ''), inlineOpts)}</li>`);
        i++;
      }
      out.push(`<${tag} class="md-list">${items.join('')}</${tag}>`);
      continue;
    }

    // Paragraph
    const pLines = [];
    while (
      i < lines.length &&
      lines[i].trim() !== '' &&
      !/^```/.test(lines[i].trim()) &&
      !/^(#{1,6})\s+/.test(lines[i].trim()) &&
      !/^(?:-{3,}|\*{3,}|_{3,})$/.test(lines[i].trim()) &&
      !/^\s*(?:[-*+]|\d+\.)\s+/.test(lines[i]) &&
      !/^\s*>\s?/.test(lines[i])
    ) {
      pLines.push(lines[i].trim());
      i++;
    }
    if (pLines.length) {
      const pHtml = breaks
        ? pLines.map((l) => formatInlineMd(l, inlineOpts)).join('<br>')
        : formatInlineMd(pLines.join(' '), inlineOpts);
      out.push(`<p class="md-p">${pHtml}</p>`);
    } else {
      i++;
    }
  }
  return out.join('\n');
}
