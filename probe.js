// Chạy thử công ty mới: lấy danh mục, đọc bằng chính tool, chỉ ghi TÓM TẮT, không lưu và không đăng file
const fs = require('fs'), { chromium } = require('playwright'), { ADAPTERS, SOURCES } = require('./adapters');
const LIST = ['KBSV', 'VIX', 'LPBS', 'VikkiBankS', 'EVS'];
(async () => {
  const b = await chromium.launch(); let md = '# Chạy thử công ty mới\n';
  const tool = await b.newPage(); tool.on('dialog', d => d.accept());
  await tool.route('**/*', r => r.fulfill({ contentType: 'text/html; charset=utf-8', body: fs.readFileSync('tool.html', 'utf8') }));
  await tool.goto('https://tool.test/');
  if (await tool.evaluate(() => !BROKER_PARSERS.kbsv)) await tool.addScriptTag({ content: "        // ===== KBSV, EVS, VIX, VikkiBankS, LPBS =====\n        // cho vay = nhóm số thứ 'g' trong biểu thức\n        function parseSimpleRows(text, re, g) {\n            const out = [], seen = new Set(), src = cleanForParse(text); let m;\n            while ((m = re.exec(src)) !== null) if (!seen.has(m[1])) { seen.add(m[1]); out.push(makeStock(m[1], m[g] + '%', '', '', '')); }\n            return out;\n        }\n        const parseKBSV = t => parseSimpleRows(t, /(?:^|\\s)\\d{1,4}\\s+([A-Z][A-Z0-9]{2,9})\\s+(?=\\S*\\p{L}).+?\\s+(\\d{1,3})\\s?%(?=\\s|$)/gu, 2);\n        const parseEVS = t => parseSimpleRows(t, /(?:^|\\s)\\d{1,4}\\s+([A-Z][A-Z0-9]{2,9})\\s+(?:HSX|HOSE|HNX|UPCOM)\\s+(\\d{1,3})\\s?%\\s+\\d{1,3}\\s?%/g, 2);\n        const parseVIX = t => parseSimpleRows(t, /(?:^|\\s)\\d{1,4}\\s+([A-Z][A-Z0-9]{2,9})\\s+\\S.*?\\s+(?:HSX|HOSE|HNX|UPCOM)\\s+(\\d{1,3})\\s?%/g, 2);\n        const parseVikki = t => parseSimpleRows(t, /(?:^|\\s)\\d{1,4}\\s+([A-Z][A-Z0-9]{2,9})\\s+\\S.*?\\s+(?:HSX|HOSE|HNX|UPCOM)\\s+\\d{1,3}\\s?%\\s+(\\d{1,3})\\s?%/g, 2);\n        // LPBS: \"STT Mã Sàn Tên  ký quỹ  cho vay\", số không có dấu % -> lấy cặp số có tổng 100 trong từng dòng\n        function parseLPBS(text) {\n            const src = cleanForParse(text), rows = [...src.matchAll(/(?:^|\\s)\\d{1,4}\\s+([A-Z][A-Z0-9]{2,9})\\s+(?:HSX|HOSE|HNX|UPCOM)(?=\\s)/g)], out = [], seen = new Set();\n            rows.forEach((r, i) => {\n                const seg = src.slice(r.index + r[0].length, rows[i + 1]?.index ?? src.length);\n                const pair = [...seg.matchAll(/(?<=\\s)(?=(\\d{1,3})\\s?%?\\s+(\\d{1,3})(?:\\s?%)?(?:\\s|$))/g)].find(m => +m[1] + +m[2] === 100);\n                if (seen.has(r[1])) return; seen.add(r[1]);\n                out.push(makeStock(r[1], pair ? pair[2] + '%' : '', '', '', ''));\n            });\n            return out;\n        }\n\n\nif (!BROKER_PARSERS.kbsv) Object.assign(BROKER_PARSERS, { kbsv: parseKBSV, evs: parseEVS, vix: parseVIX, vikkibanks: parseVikki, lpbs: parseLPBS });" });
  for (const n of LIST) {
    const ctx = await b.newContext({ locale: 'vi-VN', timezoneId: 'Asia/Ho_Chi_Minh' });
    try {
      const r = await ADAPTERS[n](await ctx.newPage(), ctx, SOURCES[n]);
      const o = await tool.evaluate(async ({ b64, n, kind, name }) => {
        const y = Uint8Array.from(atob(b64), c => c.charCodeAt(0)); lastPdfRead = null; lastPdfFilenameDate = null;
        if (kind === 'pdf') await handlePdfSelect({ target: { files: [new File([y], name, { type: 'application/pdf' })], value: '' } });
        else document.getElementById('markdownInput').value = new TextDecoder().decode(y);
        const t = document.getElementById('markdownInput').value, s = extractSmartColumns(t, n), k = buildCheck(t.trim(), s), rate = {};
        s.forEach(x => rate[x['Tỷ lệ cho vay']] = (rate[x['Tỷ lệ cho vay']] || 0) + 1);
        const f = x => x && x['Mã CK'] + ' ' + x['Tỷ lệ cho vay'];
        return { ma: s.length, ngay: extractDocDate(t) || lastPdfFilenameDate, stt: k && k.max, sot: k && k.missing, doi_chieu: k && k.cross && { n: k.cross.n, lost: k.cross.lost, extra: k.cross.extra, diff: k.cross.diff.slice(0, 10) }, rate, dau: s.slice(0, 4).map(f), cuoi: s.slice(-3).map(f), van_de: versionProblems({ date: '2026-12-01', stocks: s, check: k }), mau: s.length < 20 ? t.slice(0, 900) : '' };
      }, { b64: r.body.toString('base64') === r.body ? r.body : Buffer.from(r.body).toString('base64'), n, kind: r.kind, name: r.name });
      md += `\n### ${n}\n- ${r.name} (${r.url})\n- ${JSON.stringify(o)}\n`;
    } catch (e) { md += `\n### ${n}\n- LỖI ${e.message.split('\n')[0]}\n`; }
    await ctx.close();
  }
  await b.close(); fs.writeFileSync('report.md', md); fs.writeFileSync('report.json', '{}');
})();
