// Dò xem từ GitHub Actions có đọc được trang danh mục ký quỹ của từng CTCK không
const fs = require('fs');
const { chromium } = require('playwright');

const SITES = process.env.SITES_FILE ? require(process.env.SITES_FILE) : {
  VCBS: 'https://www.vcbs.com.vn/chi-tiet-cong-bo-thong-tin/vcbs-thong-bao-dieu-chinh-danh-muc-cho-vay-ky-quy-ngay-15062026',
  KBSV: 'https://www.kbsec.com.vn/vi/danh-muc-co-phieu-ky-quy.htm',
  PHS: 'https://www.phs.vn/san-pham-dich-vu/danh-sach-ky-quy-cap-nhat-hien-tai/51',
  DSC: 'https://www.dsc.com.vn/dich-vu/danh-muc-giao-dich-ky-quy',
  Pinetree: 'https://pinetree.vn/ky-quy-uu-dai/',
  LPBS: 'https://www.lpbs.com.vn/',
  VIX: 'https://vixs.vn/',
  Shinhan: 'https://shinhansec.com.vn/vi/san-pham-dich-vu/moi-gioi-chung-khoan/dich-vu-tai-chinh.html',
  BMSC: 'https://bmsc.com.vn/download/Danh-muc-CK-GDKQ/Danh-muc-chung-khoan-giao-dich-ky-quy-cap-nhat-ngay-21-12-2026.html',
  BSC: 'https://www.bsc.com.vn/tin-tuc/tin-chi-tiet/102061-thong-bao-danh-sach-chung-khoan-giao-dich-ky-quy-thang-10-2026-tai-bsc/',
  PSI: 'https://www.psi.vn/',
  EVS: 'https://www.eves.com.vn/san-pham-dich-vu/giao-dich-ky-quy/danh-muc-ky-quy/',
  Vikki: 'https://vikkibanks.vn/',
  SHS: 'https://www.shs.com.vn/',
  ASEANSC: 'https://www.aseansc.com.vn/thong-bao-thay-doi-danh-muc-chung-khoan-giao-dich-ky-quy-tu-ngay-12-10-2026/',
  VDSC: 'https://www.vdsc.com.vn/',
  Agriseco: 'https://www.agriseco.com.vn/',
  ABS: 'https://www.abs.vn/',
};

// bỏ dấu để so khớp "ký quỹ" / "ky-quy" / "kyquy"
const norm = s => decodeSafe(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toLowerCase();
function decodeSafe(s) { try { return decodeURIComponent(s); } catch { return s; } }
const isMargin = s => /ky[\s\-_]*quy|margin|gdkq|cho[\s\-_]*vay/.test(norm(s));
const isFile = u => /\.(pdf|xlsx?|csv)(\?|$)|NewsAttachedFile|\/api\/attachment\/|\/documents\//i.test(u);

async function visit(page, url) {
  const res = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForTimeout(4000); // chờ trang tải dữ liệu bằng JavaScript
  const links = await page.$$eval('a[href]', as => as.map(a => ({ url: a.href, text: (a.innerText || a.title || '').trim().slice(0, 150) })));
  return { status: res ? res.status() : 0, title: await page.title(), links, rows: await page.$$eval('table tr', r => r.length), sample: await page.$$eval('table tr', r => r.slice(0, 3).map(x => x.innerText.replace(/\s+/g, ' ').slice(0, 120))) };
}

(async () => {
  const browser = await chromium.launch();
  const report = {};
  const queue = Object.entries(SITES);
  await Promise.all(Array.from({ length: 5 }, async () => { let job; while ((job = queue.shift())) { const [name, start] = job;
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
      out.pages.push({ url: start, status: first.status, title: first.title, tableRows: first.rows, sample: first.sample });
      const seen = new Set([start]);
      let found = first.links;
      const next = first.links.filter(l => !isFile(l.url) && /^https?:/.test(l.url) && (isMargin(l.url) || isMargin(l.text)));
      for (const l of next) {
        if (seen.size > 4) break;
        if (seen.has(l.url)) continue;
        seen.add(l.url);
        try {
          const p = await visit(page, l.url);
          out.pages.push({ url: l.url, status: p.status, title: p.title, tableRows: p.rows, sample: p.sample });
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
  } }));
  await browser.close();

  let md = `# Kết quả dò (${new Date().toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })})\n\n| CTCK | Trang chính | File tìm thấy | API | Tải thử |\n|---|---|---|---|---|\n`;
  for (const [n, o] of Object.entries(report)) {
    const d = o.download ? (o.download.error || `${o.download.status}, ${o.download.bytes} byte`) : '-';
    md += `| ${n} | ${o.error ? 'LỖI: ' + o.error.replace(/\|/g, '/') : o.pages[0].status} | ${o.files.length} | ${o.apis.length} | ${d} |\n`;
  }
  for (const [n, o] of Object.entries(report)) md += `\n### ${n}\n` + o.pages.map(p => `- PAGE ${p.status || p.error} rows=${p.tableRows || 0} ${p.url} ${(p.sample || []).join(' // ')}`).concat(o.files.map(f => `- FILE ${f.url} [${f.text.replace(/\s+/g, ' ')}]`), o.apis.map(a => `- API ${a}`)).join('\n') + '\n';
  fs.writeFileSync('report.md', md);
  fs.writeFileSync('report.json', JSON.stringify(report, null, 2));
})();
