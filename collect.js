// Chạy trên GitHub Actions: lấy danh mục mới nhất -> lưu vào data/ -> dựng trang tĩnh trong site/
const fs = require('fs'), path = require('path'), crypto = require('crypto'), zlib = require('zlib');
const { chromium } = require('playwright');
const { ADAPTERS, SOURCES } = require('./adapters');
// GitHub (máy chủ nước ngoài) bị chặn ở một số trang -> chỉ chạy các trang vào được
const ENABLED = ['Vietcap', 'KIS', 'VBSE', 'VPS', 'Mirae Asset', 'MBS', 'FPTS', 'Yuanta', 'DNSE', 'Kafi', 'KBSV', 'LPBS', 'VikkiBankS', 'EVS'];
const sources = process.env.SOURCES_FILE ? require(path.resolve(process.env.SOURCES_FILE)) : Object.fromEntries(ENABLED.map(b => [b, SOURCES[b]]));
const FILES = 'data/files/', AT_ONCE = 4, LIMIT = +process.env.LIMIT || 90; // số website mở cùng lúc; mỗi website vẫn chỉ mở một lần

(async () => {
  fs.mkdirSync(FILES, { recursive: true });
  const state = fs.existsSync('data/state.json') ? JSON.parse(fs.readFileSync('data/state.json')) : { items: [] };
  const result = { at: new Date().toISOString(), brokers: {} };
  const browser = await chromium.launch();

  // Chuyển PDF bằng chính bộ đọc của tool, rồi đọc lại từ bản đã chuyển: phải ra y hệt thì mới bỏ PDF
  const tool = await browser.newPage();
  await tool.goto('file://' + path.resolve('tool.html'));
  const saveAsText = (...a) => convert(...a).catch(e => (console.log('chuyen loi', a[0], e.message.split('\n')[0]), false)); // lỗi -> giữ PDF, không bỏ công ty
  async function convert(id, broker, name, raw) {
    const r = await tool.evaluate(async ({ b64, broker, name }) => {
      const bytes = () => Uint8Array.from(atob(b64), c => c.charCodeAt(0));
      const read = () => { const t = document.getElementById('markdownInput').value.trim(), s = extractSmartColumns(t, broker); return JSON.stringify([s, buildCheck(t, s), extractDocDate(t), lastPdfFilenameDate]); };
      lastPdfRead = null; document.getElementById('markdownInput').value = '';
      await handlePdfSelect({ target: { files: [new File([bytes()], name, { type: 'application/pdf' })], value: '' } });
      const a = read(), layer = JSON.stringify(await packPdf(bytes()));
      lastPdfRead = null;
      const md = usePdfText(unpackPdf(JSON.parse(layer)), name);
      return { md, layer, same: a === read(), n: JSON.parse(a)[0].length };
    }, { b64: raw.toString('base64'), broker, name });
    if (!r.same || !r.n) return false; // PDF dạng ảnh hoặc chuyển không khớp -> giữ PDF để không mất dữ liệu
    fs.writeFileSync(FILES + id + '.md', r.md);
    fs.writeFileSync(FILES + id + '.vitri.gz', zlib.gzipSync(r.layer, { level: 9 }));
    return true;
  }

  async function visit(broker) {
    const ctx = await browser.newContext({ locale: 'vi-VN', timezoneId: 'Asia/Ho_Chi_Minh' });
    let timer; // một trang treo không được giữ chân cả lượt quét
    const late = new Promise((_, no) => { timer = setTimeout(() => no(Object.assign(new Error('Trang không trả lời sau ' + LIMIT + ' giây'), { late: true })), LIMIT * 1000); });
    try { return { r: await Promise.race([ADAPTERS[broker](await ctx.newPage(), ctx, sources[broker]), late]) }; }
    catch (e) { return { error: e.message.split('\n')[0], late: e.late }; }
    finally { clearTimeout(timer); await ctx.close(); }
  }
  async function visitAll(list) {
    const out = {}, queue = [...list];
    await Promise.all(Array.from({ length: AT_ONCE }, async () => { while (queue.length) { const b = queue.shift(), t = Date.now(); out[b] = await visit(b); console.log(b, out[b].error || 'OK', Math.round((Date.now() - t) / 1000) + 's'); } }));
    return out;
  }
  const names = Object.keys(sources), got = await visitAll(names);
  // Lỗi mạng thoáng qua: thử lại đúng một lần. Trang từ chối (4xx) hoặc treo thì để lượt quét sau.
  const again = names.filter(b => got[b].error && !got[b].late && !/lỗi 4\d\d/.test(got[b].error));
  if (again.length) Object.assign(got, await visitAll(again));

  for (const broker of names) {
    const { r, error } = got[broker];
    try {
      if (error) throw new Error(error);
      const id = broker + '-' + crypto.createHash('sha1').update(r.body).digest('hex').slice(0, 12);
      const isNew = !state.items.some(i => i.id === id);
      if (isNew) {
        let kind = r.kind;
        if (kind === 'pdf' && await saveAsText(id, broker, r.name, r.body)) kind = 'md';
        else fs.writeFileSync(FILES + id, r.body);
        state.items.push({ id, broker, kind, name: r.name, url: r.url, at: result.at });
      }
      result.brokers[broker] = { ok: true, isNew, name: r.name, notes: r.notes || [] };
    } catch (e) { result.brokers[broker] = { ok: false, error: e.message.split('\n')[0] }; }
  }
  // Các PDF đã lưu từ trước: chuyển nốt
  for (const i of state.items.filter(i => i.kind === 'pdf')) {
    const ok = await saveAsText(i.id, i.broker, i.name, fs.readFileSync(FILES + i.id));
    if (ok) { i.kind = 'md'; fs.unlinkSync(FILES + i.id); }
    console.log('chuyen', i.id, ok ? 'OK' : 'GIU PDF');
  }
  await browser.close();

  state.last = result;
  state.toolVersion = +fs.readFileSync('tool.html', 'utf8').match(/PARSER_VERSION = (\d+)/)[1]; // tab mở từ trước biết là đã cũ
  fs.writeFileSync('data/state.json', JSON.stringify(state, null, 1));
  fs.rmSync('site', { recursive: true, force: true });
  fs.cpSync('data', 'site', { recursive: true });
  fs.writeFileSync('site/index.html', fs.readFileSync('tool.html', 'utf8') + `\n<script src="auto.js?v=${Date.now()}"></script>`);
  fs.copyFileSync('auto.js', 'site/auto.js');
})();
