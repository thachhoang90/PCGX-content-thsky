/**
 * Đọc chữ từ tệp .docx, .pdf, .txt (và trang nguồn dạng PDF, DOCX tải về khi quét).
 * Chạy trong trình duyệt (bản web) và trong cửa sổ Electron (bản Windows).
 */
import { unzipSync, strFromU8 } from 'fflate';
import { decodeEntities } from '@qdv/core';

export interface ExtractedFile {
  name: string;
  text: string;
  kind: 'docx' | 'pdf' | 'txt';
  pages?: number;
  warnings: string[];
  /** Với PDF: số trang không có chữ (có thể là ảnh chụp) và dữ liệu gốc để đọc ảnh thành chữ */
  emptyPageNumbers?: number[];
  pageTexts?: string[];
  bytes?: Uint8Array;
}

/** Lấy chữ từ word/document.xml: mỗi <w:p> là một đoạn, giữ tab và ngắt dòng. */
export function docxToText(bytes: Uint8Array): string {
  const files = unzipSync(bytes, { filter: (f) => f.name === 'word/document.xml' || /^word\/(footnotes)\.xml$/.test(f.name) });
  const xml = files['word/document.xml'];
  if (!xml) throw new Error('Tệp không phải định dạng .docx hợp lệ');
  const doc = strFromU8(xml);
  const body = doc.replace(/<w:del\b[\s\S]*?<\/w:del>/g, '') // bỏ phần đã xóa khi bật theo dõi thay đổi
    .replace(/<w:instrText\b[\s\S]*?<\/w:instrText>/g, ''); // mã trường (field code)
  const paras: string[] = [];
  const pre = /<w:p\b[\s\S]*?<\/w:p>|<w:p\b[^>]*\/>/g;
  let m: RegExpExecArray | null;
  while ((m = pre.exec(body))) {
    const p = m[0];
    let t = '';
    const re = /<w:t\b[^>]*>([\s\S]*?)<\/w:t>|<w:tab\/>|<w:br\b[^>]*\/>|<w:cr\/>/g;
    let r: RegExpExecArray | null;
    while ((r = re.exec(p))) {
      if (r[1] !== undefined) t += decodeEntities(r[1]);
      else if (r[0].startsWith('<w:tab')) t += '\t';
      else t += '\n';
    }
    paras.push(t);
  }
  return paras.join('\n').replace(/\n{3,}/g, '\n\n');
}

let pdfjsPromise: Promise<typeof import('pdfjs-dist')> | null = null;
async function pdfjs() {
  if (!pdfjsPromise) {
    pdfjsPromise = (async () => {
      const lib = await import('pdfjs-dist');
      const workerUrl = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default;
      lib.GlobalWorkerOptions.workerSrc = workerUrl;
      return lib;
    })();
  }
  return pdfjsPromise;
}

/** Lấy chữ từ PDF có lớp chữ. PDF chụp ảnh (scan) không có chữ: báo để người dùng biết. */
/** Vẽ các trang PDF thành ảnh JPEG (data URL) để gửi đọc chữ (OCR). */
export async function pdfPagesToImages(bytes: Uint8Array, pages: number[], scale = 1.6): Promise<string[]> {
  const lib = await pdfjs();
  const task = lib.getDocument({ data: bytes.slice() });
  const doc = await task.promise;
  const out: string[] = [];
  for (const n of pages) {
    const page = await doc.getPage(n);
    const vp = page.getViewport({ scale });
    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil(vp.width);
    canvas.height = Math.ceil(vp.height);
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvas, canvasContext: ctx, viewport: vp }).promise;
    out.push(canvas.toDataURL('image/jpeg', 0.85));
    page.cleanup();
  }
  await task.destroy();
  return out;
}

export async function pdfToText(bytes: Uint8Array): Promise<{ text: string; pages: number; emptyPages: number; emptyPageNumbers: number[]; pageTexts: string[] }> {
  const lib = await pdfjs();
  const task = lib.getDocument({ data: bytes.slice(), useSystemFonts: true });
  const doc = await task.promise;
  const parts: string[] = [];
  let empty = 0;
  const emptyNums: number[] = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i);
    const content = await page.getTextContent();
    let line = '';
    const lines: string[] = [];
    for (const it of content.items as Array<{ str?: string; hasEOL?: boolean }>) {
      if (typeof it.str !== 'string') continue;
      line += it.str;
      if (it.hasEOL) {
        lines.push(line);
        line = '';
      }
    }
    if (line) lines.push(line);
    const pageText = joinPdfLines(lines);
    if (pageText.replace(/\s/g, '').length < 20) {
      empty++;
      emptyNums.push(i);
    }
    parts.push(pageText);
    page.cleanup();
  }
  const pages = doc.numPages;
  await task.destroy();
  return { text: parts.join('\n\n'), pages, emptyPages: empty, emptyPageNumbers: emptyNums, pageTexts: parts };
}

/**
 * PDF ngắt dòng theo khổ giấy, không theo câu. Nối các dòng thuộc cùng một đoạn:
 * dòng không kết thúc bằng dấu câu và dòng sau bắt đầu bằng chữ thường thì nối bằng dấu cách.
 */
export function joinPdfLines(lines: string[]): string {
  const out: string[] = [];
  for (const raw of lines) {
    const line = raw.replace(/\s+/g, ' ').trim();
    if (!line) {
      out.push('');
      continue;
    }
    const prev = out[out.length - 1];
    if (prev && !/[.!?:;…”"»)]$/.test(prev) && /^[\p{Ll}\p{N}(,]/u.test(line)) out[out.length - 1] = prev + ' ' + line;
    else out.push(line);
  }
  return out.join('\n');
}

export async function extractFile(file: File): Promise<ExtractedFile> {
  const name = file.name;
  const lower = name.toLowerCase();
  const bytes = new Uint8Array(await file.arrayBuffer());
  const warnings: string[] = [];
  if (lower.endsWith('.docx')) return { name, text: docxToText(bytes), kind: 'docx', warnings };
  if (lower.endsWith('.pdf')) {
    const r = await pdfToText(bytes);
    if (r.emptyPages === r.pages) warnings.push('Tệp PDF không có lớp chữ (có thể là bản chụp). Cần đọc ảnh thành chữ (OCR) trước khi quét.');
    else if (r.emptyPages) warnings.push(`${r.emptyPages}/${r.pages} trang PDF không có chữ, có thể là ảnh chụp. Nếu không đọc ảnh thành chữ, các trang này bị bỏ qua.`);
    return { name, text: r.text, kind: 'pdf', pages: r.pages, warnings, emptyPageNumbers: r.emptyPageNumbers, pageTexts: r.pageTexts, bytes };
  }
  if (lower.endsWith('.doc')) throw new Error('Định dạng .doc (Word 97-2003) chưa hỗ trợ. Hãy mở bằng Word và lưu lại thành .docx.');
  if (lower.endsWith('.txt') || file.type.startsWith('text/')) {
    let text = new TextDecoder('utf-8').decode(bytes);
    if (text.includes('\uFFFD')) {
      text = new TextDecoder('utf-16le').decode(bytes);
      if (text.includes('\uFFFD')) warnings.push('Không chắc bảng mã của tệp văn bản; hãy lưu lại dưới dạng UTF-8.');
    }
    return { name, text: text.replace(/^\uFEFF/, ''), kind: 'txt', warnings };
  }
  throw new Error('Chỉ nhận tệp .docx, .pdf hoặc .txt');
}

/** Đổi nội dung tải về của trang nguồn thành chữ. */
export async function sourceBytesToText(
  bytes: Uint8Array,
  contentType: string,
  url: string,
  decodeHtml: (b: Uint8Array, ct: string) => { title: string; text: string },
): Promise<{ text: string; title?: string } | null> {
  const ct = contentType.toLowerCase();
  const path = url.toLowerCase().split(/[?#]/)[0];
  if (ct.includes('pdf') || path.endsWith('.pdf') || (bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46)) {
    const r = await pdfToText(bytes);
    return { text: r.text };
  }
  if (ct.includes('officedocument.wordprocessingml') || path.endsWith('.docx')) return { text: docxToText(bytes) };
  if (ct.includes('html') || ct.includes('xml') || ct.startsWith('text/') || !ct) return decodeHtml(bytes, contentType);
  return null;
}
