/**
 * Lấy nội dung chữ từ trang HTML. Chạy được cả trong trình duyệt lẫn Node/Electron
 * vì không phụ thuộc DOM. Bỏ script, style, menu, chân trang, quảng cáo phổ biến.
 */

const ENTITIES: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', hellip: '…',
  lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', laquo: '«', raquo: '»', copy: '©', reg: '®', deg: '°',
  agrave: 'à', aacute: 'á', acirc: 'â', atilde: 'ã', egrave: 'è', eacute: 'é', ecirc: 'ê', igrave: 'ì',
  iacute: 'í', ograve: 'ò', oacute: 'ó', ocirc: 'ô', otilde: 'õ', ugrave: 'ù', uacute: 'ú', yacute: 'ý',
  Agrave: 'À', Aacute: 'Á', Acirc: 'Â', Atilde: 'Ã', Egrave: 'È', Eacute: 'É', Ecirc: 'Ê', Igrave: 'Ì',
  Iacute: 'Í', Ograve: 'Ò', Oacute: 'Ó', Ocirc: 'Ô', Otilde: 'Õ', Ugrave: 'Ù', Uacute: 'Ú', Yacute: 'Ý',
  times: '×', divide: '÷', plusmn: '±', micro: 'µ', middot: '·', bull: '•', shy: '',
};

export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+\d*);?/gi, (m, e: string) => {
    if (e[0] === '#') {
      const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      if (!Number.isFinite(code) || code <= 0 || code > 0x10ffff) return m;
      try {
        return String.fromCodePoint(code);
      } catch {
        return m;
      }
    }
    const v = ENTITIES[e];
    return v === undefined ? m : v;
  });
}

const DROP_BLOCKS = ['script', 'style', 'noscript', 'svg', 'template', 'iframe', 'head', 'canvas', 'select', 'button', 'nav', 'footer', 'aside'];
const BLOCK_TAGS =
  /<\/?(p|div|br|li|ul|ol|h[1-6]|tr|table|section|article|blockquote|header|main|figcaption|figure|dd|dt|pre|hr|td|th)\b[^>]*>/gi;

/** Thẻ có class/id gợi ý là quảng cáo, bình luận, tin liên quan. */
const NOISE_ATTR = /<(div|section|ul|aside)\b[^>]*(?:class|id)\s*=\s*["'][^"']*\b(menu|breadcrumb|sidebar|related|comment|share|social|advert|ads|banner|footer|header|cookie|popup|tag-list|tin-lien-quan|box-tinkhac)\b[^"']*["'][^>]*>/i;

function removeElement(html: string, tag: string): string {
  // Xóa không tham lam, lặp vài lần để xử lý lồng nhau đơn giản
  const re = new RegExp(`<${tag}\\b[^>]*>[\\s\\S]*?<\\/${tag}\\s*>`, 'gi');
  let prev = '';
  let cur = html;
  for (let k = 0; k < 4 && prev !== cur; k++) {
    prev = cur;
    cur = cur.replace(re, ' ');
  }
  return cur.replace(new RegExp(`<${tag}\\b[^>]*\\/?>`, 'gi'), ' ');
}

/** Xóa các khối có class gây nhiễu, đếm thẻ mở, đóng để tìm đúng điểm kết thúc. */
function removeNoisyBlocks(html: string): string {
  let out = html;
  for (let guard = 0; guard < 200; guard++) {
    const m = NOISE_ATTR.exec(out);
    if (!m) break;
    const tag = m[1].toLowerCase();
    const start = m.index;
    const re = new RegExp(`<(/?)${tag}\\b[^>]*>`, 'gi');
    re.lastIndex = start + m[0].length;
    let depth = 1;
    let end = out.length;
    let t: RegExpExecArray | null;
    while ((t = re.exec(out))) {
      depth += t[1] ? -1 : 1;
      if (depth === 0) {
        end = t.index + t[0].length;
        break;
      }
    }
    out = out.slice(0, start) + ' ' + out.slice(end);
  }
  return out;
}

export interface PageText {
  title: string;
  text: string;
}

export function htmlToText(html: string): PageText {
  const titleM = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const ogTitle = html.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i);
  const title = decodeEntities((ogTitle?.[1] || titleM?.[1] || '').replace(/\s+/g, ' ').trim());
  let h = html.replace(/<!--[\s\S]*?-->/g, ' ');
  const bodyM = h.match(/<body\b[^>]*>([\s\S]*)<\/body>/i);
  if (bodyM) h = bodyM[1];
  for (const tag of DROP_BLOCKS) h = removeElement(h, tag);
  h = removeNoisyBlocks(h);
  // Nếu có <article> đủ dài thì ưu tiên nội dung trong đó
  const articles = [...h.matchAll(/<article\b[^>]*>([\s\S]*?)<\/article>/gi)].map((m) => m[1]);
  const longest = articles.sort((a, b) => b.length - a.length)[0];
  if (longest && stripTags(longest).length > 600) h = longest;
  const text = stripTags(h);
  return { title, text };
}

function stripTags(h: string): string {
  let s = h.replace(BLOCK_TAGS, '\n').replace(/<[^>]+>/g, ' ');
  s = decodeEntities(s);
  s = s.replace(/[ \t\u00A0]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{2,}/g, '\n');
  return s.trim();
}

/** Đoán bảng mã từ header Content-Type hoặc thẻ meta, rồi giải mã. */
export function decodeHtmlBytes(bytes: Uint8Array, contentType?: string | null): string {
  let charset = /charset=([\w-]+)/i.exec(contentType || '')?.[1];
  if (!charset) {
    const head = new TextDecoder('latin1').decode(bytes.subarray(0, 4096));
    charset = /<meta[^>]+charset=["']?([\w-]+)/i.exec(head)?.[1];
  }
  const label = (charset || 'utf-8').toLowerCase();
  try {
    return new TextDecoder(label).decode(bytes);
  } catch {
    return new TextDecoder('utf-8').decode(bytes);
  }
}

/** Tên miền rút gọn để hiển thị và so danh sách loại trừ. */
export function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '').toLowerCase();
  } catch {
    return url;
  }
}

export function isExcludedHost(url: string, excluded: string[]): boolean {
  const h = hostOf(url);
  return excluded.some((d) => {
    const x = d.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/.*$/, '');
    return x && (h === x || h.endsWith('.' + x));
  });
}
