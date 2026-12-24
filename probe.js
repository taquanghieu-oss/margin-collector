// Dò xem từ GitHub Actions có đọc được trang danh mục ký quỹ của từng CTCK không
const fs = require('fs');
const { chromium } = require('playwright');

const SITES = process.env.SITES_FILE ? require(process.env.SITES_FILE) : {
  Vietcap:  'https://www.vietcap.com.vn/tin-tuc/tin-ky-quy',
  VPS:      'https://vps.com.vn/bai-viet/danh-sach-chung-khoan-giao-dich-ky-quy-thang-112026',
  HSC:      'https://www.hsc.com.vn/vi/danh-sach-chung-khoan-duoc-phep-giao-dich',
  SSI:      'https://www.ssi.com.vn/khach-hang-ca-nhan/giao-dich-ky-quy',
  VPBankS:  'https://www.vpbanks.com.vn/',
  TCBS:     'https://www.tcbs.com.vn/',
  Mirae:    'https://masvn.com/',
  KIS:      'https://kisvn.vn/',
  MBS:      'https://www.mbs.com.vn/',
  VNDIRECT: 'https://www.vndirect.com.vn/dich-vu-chung-khoan/san-pham-dich-vu/margin/danh-muc-ky-quy/',
  ACBS:     'https://acbs.com.vn/',
  Kafi:     'https://www.kafi.vn/',
  FPTS:     'https://fpts.com.vn/',
  VBSE:     'https://www.vbse.vn/taxonomy-khach-hang-ca-nhan/danh-muc-ky-quy/',
};

// bỏ dấu để so khớp "ký quỹ" / "ky-quy" / "kyquy"
const norm = s => decodeSafe(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toLowerCase();
function decodeSafe(s) { try { return decodeURIComponent(s); } catch { return s; } }
const isMargin = s => /ky[\s\-_]*quy|margin|gdkq|cho[\s\-_]*vay/.test(norm(s));
const isFile = u => /\.(pdf|xlsx?|csv)(\?|$)|\/api\/attachment\/|\/documents\//i.test(u);

async function visit(page, url) {
  const res = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 });
  await page.waitForTimeout(4000); // chờ trang tải dữ liệu bằng JavaScript
  const links = await page.$$eval('a[href]', as => as.map(a => ({ url: a.href, text: (a.innerText || a.title || '').trim().slice(0, 150) })));
  return { status: res ? res.status() : 0, title: await page.title(), links, rows: await page.$$eval('table tr', r => r.length) };
}

(async () => {
  const browser = await chromium.launch();
  const report = {};
  for (const [name, start] of Object.entries(SITES)) {
    const ctx = await browser.newContext({ locale: 'vi-VN', timezoneId: 'Asia/Ho_Chi_Minh' });
    const page = await ctx.newPage();
    const apis = new Set();
    page.on('response', r => {
      const u = r.url();
      if (/json/.test(r.headers()['content-type'] || '') && isMargin(u)) apis.add(u);
    });
    const out = { start, pages: [], files: [], apis: [] };
    try {
      const first = await visit(page, start);
      out.pages.push({ url: start, status: first.status, title: first.title, tableRows: first.rows });
      const seen = new Set([start]);
      let found = first.links;
      const next = first.links.filter(l => !isFile(l.url) && /^https?:/.test(l.url) && (isMargin(l.url) || isMargin(l.text)));
      for (const l of next) {
        if (seen.size > 5) break;
        if (seen.has(l.url)) continue;
        seen.add(l.url);
        try {
          const p = await visit(page, l.url);
          out.pages.push({ url: l.url, status: p.status, title: p.title, tableRows: p.rows });
          found = found.concat(p.links);
        } catch (e) { out.pages.push({ url: l.url, error: e.message.split('\n')[0] }); }
      }
      const files = new Map();
      found.filter(l => isFile(l.url) && (isMargin(l.url) || isMargin(l.text))).forEach(l => files.set(l.url, l.text));
      for (const [url, text] of [...files].slice(0, 15)) out.files.push({ url, text });
      // thử tải 1 file để biết máy chủ có cho tải tự động không
      if (out.files[0]) {
        try {
          const r = await ctx.request.get(out.files[0].url, { timeout: 60000 });
          out.download = { status: r.status(), type: r.headers()['content-type'], bytes: (await r.body()).length };
        } catch (e) { out.download = { error: e.message.split('\n')[0] }; }
      }
    } catch (e) { out.error = e.message.split('\n')[0]; }
    out.apis = [...apis].slice(0, 15);
    report[name] = out;
    console.log(name, out.error || `http ${out.pages[0].status}, ${out.files.length} file, ${out.apis.length} api`);
    await ctx.close();
  }
  await browser.close();

  let md = `# Kết quả dò (${new Date().toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })})\n\n| CTCK | Trang chính | File tìm thấy | API | Tải thử |\n|---|---|---|---|---|\n`;
  for (const [n, o] of Object.entries(report)) {
    const d = o.download ? (o.download.error || `${o.download.status}, ${o.download.bytes} byte`) : '-';
    md += `| ${n} | ${o.error ? 'LỖI: ' + o.error.replace(/\|/g, '/') : o.pages[0].status} | ${o.files.length} | ${o.apis.length} | ${d} |\n`;
  }
  fs.writeFileSync('report.md', md);
  fs.writeFileSync('report.json', JSON.stringify(report, null, 2));
})();
