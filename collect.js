// Chạy trên GitHub Actions: lấy danh mục mới nhất -> lưu vào data/ -> dựng trang tĩnh trong site/
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const { chromium } = require('playwright');
const { ADAPTERS, SOURCES } = require('./adapters');
// GitHub (máy chủ nước ngoài) bị chặn ở một số trang -> chỉ chạy các trang vào được
const ENABLED = ['Vietcap', 'KIS', 'VBSE', 'VPS', 'Mirae Asset', 'MBS', 'FPTS', 'Yuanta', 'DNSE', 'Kafi', 'KBSV', 'LPBS', 'VikkiBankS', 'EVS'];
const sources = process.env.SOURCES_FILE ? require(path.resolve(process.env.SOURCES_FILE)) : Object.fromEntries(ENABLED.map(b => [b, SOURCES[b]]));

(async () => {
  fs.mkdirSync('data/files', { recursive: true });
  const state = fs.existsSync('data/state.json') ? JSON.parse(fs.readFileSync('data/state.json')) : { items: [] };
  const result = { at: new Date().toISOString(), brokers: {} };
  const browser = await chromium.launch();
  for (const [broker, src] of Object.entries(sources)) {
    const ctx = await browser.newContext({ locale: 'vi-VN', timezoneId: 'Asia/Ho_Chi_Minh' });
    try {
      const r = await ADAPTERS[broker](await ctx.newPage(), ctx, src);
      const id = broker + '-' + crypto.createHash('sha1').update(r.body).digest('hex').slice(0, 12);
      const isNew = !state.items.some(i => i.id === id);
      if (isNew) {
        fs.writeFileSync('data/files/' + id, r.body);
        state.items.push({ id, broker, kind: r.kind, name: r.name, url: r.url, at: result.at });
      }
      result.brokers[broker] = { ok: true, isNew, name: r.name, notes: r.notes || [] };
    } catch (e) { result.brokers[broker] = { ok: false, error: e.message.split('\n')[0] }; }
    console.log(broker, JSON.stringify(result.brokers[broker]));
    await ctx.close();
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
