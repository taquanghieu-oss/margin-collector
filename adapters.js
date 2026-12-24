// Mỗi CTCK một hàm: tìm danh mục MỚI NHẤT, trả về { kind:'pdf'|'text', name, url, body, notes[] }
const norm = s => { try { s = decodeURIComponent(s); } catch {} return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toLowerCase(); };

const SOURCES = {
  Vietcap: 'https://www.vietcap.com.vn/tin-tuc/tin-ky-quy',
  KIS:     'https://kisvn.vn/tin-tuc',
  VBSE:    'https://www.vbse.vn/taxonomy-khach-hang-ca-nhan/danh-muc-ky-quy/',
  VPS:     'https://vps.com.vn/bai-viet/danh-sach-chung-khoan-giao-dich-ky-quy-thang-{MMYYYY}',
  HSC:     'https://www.hsc.com.vn/vi/danh-sach-chung-khoan-duoc-phep-giao-dich',
};

async function open(page, url) {
  const res = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForTimeout(4000);
  if (res && res.status() >= 400) throw new Error(`Trang trả lỗi ${res.status()}: ${url}`);
}
const links = page => page.$$eval('a[href]', as => as.map(a => a.href));
const newest = (urls, re, key) => urls.map(u => ({ u, m: norm(u).match(re) })).filter(x => x.m)
  .sort((a, b) => key(b.m).localeCompare(key(a.m)))[0];

async function pdf(ctx, url) {
  const r = await ctx.request.get(url, { timeout: 90000 });
  const body = await r.body();
  if (!r.ok() || body.slice(0, 4).toString() !== '%PDF') throw new Error(`Không tải được PDF (${r.status()}): ${url}`);
  return { kind: 'pdf', url, name: decodeURIComponent(url.split('/').pop().split('?')[0]).trim(), body };
}
async function pdfFromArticle(page, ctx, article, match) {
  await open(page, article);
  const u = (await links(page)).find(h => /\.pdf/i.test(h) && match.test(norm(h)));
  if (!u) throw new Error('Không thấy file PDF danh mục trong bài ' + article);
  return pdf(ctx, u);
}

const ADAPTERS = {
  async Vietcap(page, ctx, src) {
    await open(page, src);
    const hit = newest(await links(page), /danh-muc-chung-khoan-duoc-phep-giao-dich-ky-quy-(\d{2})-(\d{2})-(\d{4})/, m => m[3] + m[2] + m[1]);
    if (!hit) throw new Error('Không thấy bài danh mục trên trang tin');
    return pdfFromArticle(page, ctx, hit.u, /danh\s*muc/);
  },
  async KIS(page, ctx, src) {
    await open(page, src);
    const hit = newest(await links(page), /danh-sach-giao-dich-ky-quy.*ap-dung-tu-ngay-(\d{2})(\d{2})(\d{4})/, m => m[3] + m[2] + m[1]);
    if (!hit) throw new Error('Không thấy thông báo danh mục trên trang tin');
    return pdfFromArticle(page, ctx, hit.u, /ky-quy/);
  },
  async VBSE(page, ctx, src) {
    await open(page, src);
    const all = await links(page);
    const key = m => m[2] + m[1].padStart(2, '0');
    const hit = newest(all, /giao-dich-ky-quy-thang-(\d{1,2})-(\d{4})\/?$/, key);
    if (!hit) throw new Error('Không thấy bài danh mục tháng');
    const month = key(hit.m);
    const extra = [...new Set(all.filter(u => { const m = norm(u).match(/ky-quy-thang-(\d{1,2})-(\d{4})-(dieu-chinh|them|loai)/); return m && key(m) >= month; }))];
    const out = await pdfFromArticle(page, ctx, hit.u, /danh[\s\-_]*muc/);
    out.notes = extra.map(u => 'Thông báo điều chỉnh, cần sửa tay: ' + u);
    return out;
  },
  async VPS(page, ctx, src, now = new Date()) {
    let lastErr;
    for (let back = 0; back < 3; back++) {
      const d = new Date(now.getFullYear(), now.getMonth() - back, 1);
      const mm = String(d.getMonth() + 1).padStart(2, '0'), y = d.getFullYear();
      const url = src.replace('{MMYYYY}', mm + y);
      try {
        await open(page, url);
        const rows = await page.$$eval('table tr', trs => trs.map(tr => [...tr.cells].map(c => c.textContent.replace(/\s+/g, ' ').trim())).filter(r => /^\d+$/.test(r[0])).map(r => r.join('\t')));
        if (!rows.length) throw new Error('Trang không có bảng: ' + url);
        return { kind: 'text', url, name: `VPS ${mm}.${y}`, body: `Tháng ${mm}.${y}\nTên tổ chức phát hành\tTL ký quỹ\n${rows.join('\n')}` };
      } catch (e) { lastErr = e; }
    }
    throw lastErr;
  },
  async HSC(page, ctx, src) {
    await open(page, src);
    // bảng đầu tiên trên trang là kỳ mới nhất; dừng khi số thứ tự quay lại 1
    const r = await page.evaluate(() => {
      const rows = [];
      for (const tr of document.querySelectorAll('table tr')) {
        const c = [...tr.cells].map(x => x.textContent.replace(/\s+/g, ' ').trim());
        if (!/^\d+$/.test(c[0])) continue;
        if (c[0] === '1' && rows.length) break;
        rows.push(c.join('\t'));
      }
      const d = document.body.textContent.match(/Áp dụng từ ngày:?\s*(\d{1,2}\s+[Tt]háng\s+\d{1,2}\s+năm\s+\d{4})/);
      return { rows, date: d ? d[1].replace(/\s+/g, ' ') : '' };
    });
    if (!r.rows.length) throw new Error('Không đọc được bảng');
    if (!r.date) throw new Error('Không thấy ngày áp dụng');
    return { kind: 'text', url: src, name: 'HSC ' + r.date, body: `Áp dụng từ ngày: ${r.date}\nLoại CK\tTỉ lệ ký quỹ duy trì\n${r.rows.join('\n')}` };
  },
};
module.exports = { ADAPTERS, SOURCES };
