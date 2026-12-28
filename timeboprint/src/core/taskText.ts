export type TextSegment =
  | { type: 'text'; text: string }
  | { type: 'link'; label: string; href: string };

const COMBINED_LINK_RE = /\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)|(https?:\/\/[^\s<>]+)/gi;

function compactUrlLabel(rawUrl: string): string {
  try {
    const u = new URL(rawUrl);
    const host = u.hostname.replace(/^www\./, '');
    const path = u.pathname === '/' ? '' : u.pathname.replace(/\/$/, '');
    const combined = `${host}${path}`;
    return combined.length > 48 ? `${combined.slice(0, 47)}…` : combined;
  } catch {
    const stripped = rawUrl.replace(/^https?:\/\/(www\.)?/, '');
    return stripped.length > 48 ? `${stripped.slice(0, 47)}…` : stripped;
  }
}

function splitTrailingPunctuation(rawUrl: string): { url: string; trailing: string } {
  let url = rawUrl;
  let trailing = '';
  while (url.length > 0 && /[.,;:!?)]$/.test(url)) {
    const ch = url[url.length - 1];
    if (ch === ')') {
      const opens = (url.match(/\(/g) ?? []).length;
      const closes = (url.match(/\)/g) ?? []).length;
      if (closes <= opens) break;
    }
    trailing = ch + trailing;
    url = url.slice(0, -1);
  }
  return { url, trailing };
}

export function parseTaskText(content: string): TextSegment[] {
  if (!content) return [];
  const out: TextSegment[] = [];
  let lastIndex = 0;

  for (const m of content.matchAll(COMBINED_LINK_RE)) {
    const idx = m.index ?? 0;
    if (idx > lastIndex) {
      out.push({ type: 'text', text: content.slice(lastIndex, idx) });
    }

    if (m[1] !== undefined && m[2] !== undefined) {
      const rawLabel = m[1].trim();
      const href = m[2];
      const label = /^https?:\/\//i.test(rawLabel) ? compactUrlLabel(rawLabel) : rawLabel;
      out.push({ type: 'link', label, href });
      lastIndex = idx + m[0].length;
    } else if (m[3] !== undefined) {
      const { url, trailing } = splitTrailingPunctuation(m[3]);
      if (url) {
        out.push({ type: 'link', label: compactUrlLabel(url), href: url });
      }
      if (trailing) {
        out.push({ type: 'text', text: trailing });
      }
      lastIndex = idx + m[0].length;
    }
  }

  if (lastIndex < content.length) {
    out.push({ type: 'text', text: content.slice(lastIndex) });
  }

  return out;
}

export function plainTaskLabel(content: string): string {
  return parseTaskText(content)
    .map((seg) => (seg.type === 'link' ? seg.label : seg.text))
    .join('')
    .trim();
}
