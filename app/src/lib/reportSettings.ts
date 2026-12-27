/** Thông tin in trên báo cáo: tên đơn vị và logo, lưu trên máy này. */
const KEY = 'qdv.report.v1';

export interface ReportBrand {
  org: string;
  /** Ảnh logo dạng data URL (PNG, JPEG, SVG), tối đa khoảng 300 KB */
  logo: string;
}

export function loadBrand(): ReportBrand {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || '{}');
    return { org: typeof v.org === 'string' ? v.org : '', logo: typeof v.logo === 'string' && v.logo.startsWith('data:image/') ? v.logo : '' };
  } catch {
    return { org: '', logo: '' };
  }
}

export function saveBrand(b: ReportBrand) {
  localStorage.setItem(KEY, JSON.stringify(b));
}
