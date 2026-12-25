// Mỗi CTCK một hàm: tìm danh mục MỚI NHẤT, trả về { kind:'pdf'|'text', name, url, body, notes[] }
const norm = s => { try { s = decodeURIComponent(s); } catch {} return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toLowerCase(); };

const SOURCES = {
  Vietcap: 'https://www.vietcap.com.vn/tin-tuc/tin-ky-quy',
  KIS:     'https://kisvn.vn/tin-tuc',
  VBSE:    'https://www.vbse.vn/taxonomy-khach-hang-ca-nhan/danh-muc-ky-quy/',
  VPS:     'https://vps.com.vn/bai-viet/danh-sach-chung-khoan-giao-dich-ky-quy-thang-{MMYYYY}',
  HSC:     'https://www.hsc.com.vn/vi/danh-sach-chung-khoan-duoc-phep-giao-dich',
  'Mirae Asset': 'https://masvn.com/',
  MBS:     'https://www.mbs.com.vn/ho-tro-tai-chinh/',
  ACBS:    'https://acbs.com.vn/cong-bo-thong-tin/theo-ngay',
  FPTS:    'https://fpts.com.vn/ho-tro-khach-hang/dich-vu-tai-chinh/giao-dich-ky-quy/danh-muc-ky-quy/danh-muc-ky-quy/{YYYY}/',
  Yuanta:  'https://yuanta.com.vn/category/danh-muc-ky-quy',
  Kafi:    'https://kafi.vn/support/detail?tab=ttgd_k_trade',
  DNSE:    'https://www.dnse.com.vn/tin-tuc/danh-muc-giao-dich-ky-quy-{KY}',
  KBSV:    'https://www.kbsec.com.vn/vi/danh-muc-co-phieu-ky-quy.htm',
  VIX:     'https://vixs.vn/ho-tro/danh-sach-ky-quy',
  LPBS:    'https://www.lpbs.com.vn/danh-muc-ky-quy-news33',
  VikkiBankS: 'https://vikkibanks.vn/dich-vu/giao-dich-ky-quy-danh-muc/danh-sach-chung-khoan-duoc-phep-giao-dich-ky-quy',
  EVS:     'https://www.eves.com.vn/san-pham-dich-vu/giao-dich-ky-quy/danh-muc-ky-quy/',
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

// Lấy file PDF mới nhất theo ngày ghi trong tên file, ngay trên trang danh sách
async function newestPdf(page, ctx, url, re, key) {
  await open(page, url);
  const hit = newest(await links(page), re, key);
  if (!hit) throw new Error('Không thấy file danh mục trên ' + url);
  return pdf(ctx, hit.u);
}

// Bảng đăng thẳng trên web: lấy các dòng có số thứ tự + ngày áp dụng
async function webTable(page, src, broker, dateRe) {
  await open(page, src);
  // đọc từ mã nguồn trang: khi hiển thị, có trang chia bảng thành nhiều phần nhỏ
  const r = await page.evaluate(async () => ({
    rows: [...new DOMParser().parseFromString(await (await fetch(location.href)).text(), 'text/html').querySelectorAll('table tr')].map(tr => [...tr.cells].map(c => c.textContent.replace(/\s+/g, ' ').trim())).filter(c => /^\d+$/.test(c[0]) && /^[A-Z][A-Z0-9]{2,9}$/.test(c[1] || '')),
    text: document.body.innerText,
  }));
  const last = r.rows.length && +r.rows[r.rows.length - 1][0];
  if (!r.rows.length || last !== r.rows.length) throw new Error(`Bảng không trọn vẹn (${r.rows.length} dòng, số thứ tự cuối ${last})`);
  const d = r.text.match(dateRe);
  if (!d) throw new Error('Không thấy ngày áp dụng');
  const day = [d[1].padStart(2, '0'), d[2].padStart(2, '0'), d[3]];
  return { kind: 'text', url: src, name: `${broker} ${day.join('.')}`, body: `${broker} áp dụng từ ngày ${day.join('/')}\n` + r.rows.map(c => c.join('\t')).join('\n') };
}

const ADAPTERS = {
  KBSV: (page, ctx, src) => webTable(page, src, 'KBSV', /từ ngày\s+(\d{1,2})\/(\d{1,2})\/(20\d{2})/i),
  EVS: (page, ctx, src) => webTable(page, src, 'EVS', /áp dụng[^\n]{0,60}?(\d{1,2})[.\/](\d{1,2})[.\/](20\d{2})/i),
  async VIX(page, ctx, src) {
    const out = await newestPdf(page, ctx, src, /vix_danhmuc_ck_kyquy_(\d{4})(\d{2})(\d{2})[^/]*\.pdf/, m => m[1] + m[2] + m[3]);
    const m = out.name.match(/(\d{4})(\d{2})(\d{2})/);
    out.name = `VIX ${m[3]}.${m[2]}.${m[1]}.pdf`;
    return out;
  },
  async LPBS(page, ctx, src) {
    await open(page, src);
    const hit = newest(await links(page), /danh-muc-giao-dich-ky-quy-hieu-luc-tu-ngay-(\d{2})-(\d{2})-(\d{4})-detail/, m => m[3] + m[2] + m[1]);
    if (!hit) throw new Error('Không thấy bài danh mục trên ' + src);
    const out = await pdfFromArticle(page, ctx, hit.u, /\.pdf/);
    out.name = `LPBS ${hit.m[1]}.${hit.m[2]}.${hit.m[3]}.pdf`;
    return out;
  },
  async VikkiBankS(page, ctx, src) {
    await open(page, src);
    // tên file mỗi lần một kiểu: ..._03_12_2026, ..._26052025, ..._100426
    const day = u => { const m = norm(u).match(/(\d{2})_(\d{2})_(20\d{2})[^/]*\.pdf/) || norm(u).match(/_(\d{2})(\d{2})(20\d{2})(?!\d)[^/]*\.pdf/) || norm(u).match(/_(\d{2})(\d{2})(\d{2})(?!\d)[^/]*\.pdf/); return m && [m[1], m[2], m[3].padStart(4, '20')]; };
    const hit = (await links(page)).filter(u => /ds-ck-giao-dich-ky-quy/.test(u)).map(u => ({ u, d: day(u) })).filter(x => x.d && +x.d[1] <= 12).sort((a, b) => (b.d[2] + b.d[1] + b.d[0]).localeCompare(a.d[2] + a.d[1] + a.d[0]))[0];
    if (!hit) throw new Error('Không thấy file danh mục trên ' + src);
    const out = await pdf(ctx, hit.u);
    out.name = `VikkiBankS ${hit.d.join('.')}.pdf`;
    return out;
  },
  async Kafi(page, ctx, src) {
    await open(page, src);
    // link không có địa chỉ: bấm vào thì trang mở file Google Drive trong khung xem
    const items = page.locator('a.linkpdf', { hasText: /cho vay GDKQ/i });
    await items.first().waitFor({ state: 'attached', timeout: 45000 });
    const dated = (await items.allInnerTexts())
      .map((t, i) => ({ i, d: t.match(/(\d{2})\/(\d{2})\/(\d{4})/) }))
      .filter(x => x.d)
      .sort((a, b) => (b.d[3] + b.d[2] + b.d[1]).localeCompare(a.d[3] + a.d[2] + a.d[1]));
    if (!dated.length) throw new Error('Không thấy mục danh mục trên ' + src);
    await items.nth(dated[0].i).click();
    const frame = page.locator('iframe[src*="drive.google.com/file/d/"]').first();
    await frame.waitFor({ state: 'attached', timeout: 30000 });
    const id = (await frame.getAttribute('src')).match(/\/file\/d\/([\w-]+)/)[1];
    const out = await pdf(ctx, 'https://drive.google.com/uc?export=download&id=' + id);
    out.name = `Kafi ${dated[0].d[1]}.${dated[0].d[2]}.${dated[0].d[3]}.pdf`;
    return out;
  },
  async 'Mirae Asset'(page, ctx, src) {
    await open(page, src);
    // trang dựng bằng JavaScript, link hiện chậm
    await page.waitForSelector('a[href*="margin-trading-securities-list"]', { state: 'attached', timeout: 45000 });
    const hit = newest(await links(page), /margin-trading-securities-list-(\d+)/, m => m[1].padStart(12, '0'));
    if (!hit) throw new Error('Không thấy bài cập nhật danh mục');
    await open(page, hit.u.replace('www.masvn.com', 'masvn.com'));
    await page.waitForFunction(() => /attachment\/file\/[^"'<> ]*GDKQ[^"'<> ]*\.pdf/.test(document.documentElement.innerHTML), null, { timeout: 45000 });
    const files = (await page.content()).match(/attachment\/file\/[^"'\\<> ]*GDKQ[^"'\\<> ]*\.pdf/g);
    if (!files) throw new Error('Bài viết không có file danh mục: ' + hit.u);
    return pdf(ctx, new URL('/api/' + files.sort().pop(), hit.u).href);
  },
  MBS: (page, ctx, src) => newestPdf(page, ctx, src, /danh-muc-dvtc-ap-dung-tu-(\d{2})\.(\d{2})\.(\d{2})\.pdf/, m => m[3] + m[2] + m[1]),
  ACBS: (page, ctx, src) => newestPdf(page, ctx, src, /final-room-(\d{6})\.pdf/, m => m[1]),
  Yuanta: (page, ctx, src) => newestPdf(page, ctx, src, /ysvn_marginstock_(\d{8})[^/]*\.pdf/, m => m[1]),
  async FPTS(page, ctx, src, now = new Date()) {
    const re = /\/danh-muc-ky-quy-(\d{2})(\d{2})(\d{4})\.pdf/, key = m => m[3] + m[2] + m[1];
    try { return await newestPdf(page, ctx, src.replace('{YYYY}', now.getFullYear()), re, key); }
    catch (e) { return await newestPdf(page, ctx, src.replace('{YYYY}', now.getFullYear() - 1), re, key); }
  },
  async DNSE(page, ctx, src, now = new Date()) {
    let last;
    for (let back = 0; back < 4; back++) {
      const d = new Date(now.getFullYear(), now.getMonth() - back, 1);
      const tail = String(d.getMonth() + 1).padStart(2, '0') + '-' + d.getFullYear();
      for (const ky of ['thang-' + tail, 'quy-' + tail]) {
        try {
          await open(page, src.replace('{KY}', ky));
          const id = (await links(page)).map(u => u.match(/drive\.google\.com\/file\/d\/([\w-]+)/)).find(Boolean);
          if (!id) throw new Error('Bài không có file: ' + ky);
          const out = await pdf(ctx, 'https://drive.google.com/uc?export=download&id=' + id[1]);
          out.name = `DNSE ${tail}.pdf`;
          return out;
        } catch (e) { last = e; }
      }
    }
    throw last;
  },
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
