/* NSBillPhotos (byof3-billphotos, 28 Nov 2026): many supplier bill photos or PDFs at once -> a purchase register, a TallyPrime import file
   of purchase vouchers, or purchase bills saved in NSBiz. Pure functions, no screen (engine/bpbulk.js draws the screen; Node tests in
   scripts/test_bpcore.js).
   - The text of each bill comes from the bill-photo reader already in NSBiz: engine/billscan.js reads the picture on this device with
     Tesseract (OCR), engine/billcore.js (NSBill.parse) finds the fields and cross-checks the sums. This file does not read pictures.
   - A PDF that already holds text (a bill made by software) is read from its text layer instead: pdfText() turns PDF.js text items
     back into lines, and the same NSBill.parse reads them.
   - Tally: the rows go through engine/xltcore.js (NSXlTally.build + mastersXml/vouchersXml), the same writer as tally.niveshsahayak.in's
     "Excel to Tally" box: one row per bill (voucher type Purchase, supplier, GSTIN, taxable value, GST rate, CGST, SGST, IGST, total).
   Designed & Developed by: Nivesh Sahayak (https://www.niveshsahayak.in/) */
(function (G) {
  'use strict';
  var Bc = G.NSBill || (typeof require !== 'undefined' ? require('./billcore.js') : null);
  var SLABS = [0, 0.1, 0.25, 1, 1.5, 3, 5, 6, 7.5, 12, 18, 28, 40];
  function r2(n) { return Math.round((+n + Number.EPSILON) * 100) / 100; }
  function t(s) { return String(s == null ? '' : s).trim(); }
  function key(s) { return t(s).toLowerCase().replace(/[^a-z0-9]/g, ''); }
  function num(s) { if (typeof s === 'number') return isFinite(s) ? s : 0; var v = parseFloat(String(s == null ? '' : s).replace(/[,₹\s]/g, '').replace(/^rs\.?/i, '')); return isFinite(v) ? v : 0; }
  function isoOk(d) { if (!/^\d{4}-\d{2}-\d{2}$/.test(d || '')) return false; var x = new Date(d + 'T00:00:00Z'); return !isNaN(x) && x.toISOString().slice(0, 10) === d && +d.slice(0, 4) > 2000 && +d.slice(0, 4) < 2100; }
  /* dd-mm-yyyy, dd/mm/yy, yyyy-mm-dd typed in the review table -> YYYY-MM-DD ('' when not a real date) */
  function toIso(s) {
    s = t(s); var m;
    if ((m = s.match(/^(\d{4})[-\/.](\d{1,2})[-\/.](\d{1,2})$/))) s = m[1] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[3]).slice(-2);
    else if ((m = s.match(/^(\d{1,2})[-\/.](\d{1,2})[-\/.](\d{2,4})$/))) { var y = +m[3]; if (y < 100) y += 2000; s = y + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[1]).slice(-2); }
    return isoOk(s) ? s : '';
  }
  function dmy(iso) { return isoOk(iso) ? iso.slice(8, 10) + '-' + iso.slice(5, 7) + '-' + iso.slice(0, 4) : t(iso); }
  var CH = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  function gstinOk(g) { return Bc && Bc.gstinCheck ? Bc.gstinCheck(t(g).toUpperCase()) : /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][0-9A-Z]Z[0-9A-Z]$/.test(t(g).toUpperCase()); }
  /* the check character a 14-character GSTIN start should end with (to tell the user what it should be) */
  function gstinCheckChar(g14) {
    g14 = t(g14).toUpperCase().slice(0, 14); if (g14.length < 14) return '';
    var sum = 0; for (var i = 0; i < 14; i++) { var c = CH.indexOf(g14[i]); if (c < 0) return ''; var v = c * (i % 2 ? 2 : 1); sum += Math.floor(v / 36) + (v % 36); }
    return CH[(36 - (sum % 36)) % 36];
  }

  /* OCR look-alikes (0/O, 1/I, 5/S, 8/B, 2/Z): when a GSTIN fails its check digit and exactly ONE single-character swap gives a valid
     GSTIN, that one is used and the box stays marked for checking (the original reading is shown in a warning) */
  var LOOK = { '0': 'O', 'O': '0', '1': 'I', 'I': '1', '5': 'S', 'S': '5', '8': 'B', 'B': '8', '2': 'Z', 'Z': '2', 'D': '0', 'Q': '0' };
  function fixGstin(g) {
    g = t(g).toUpperCase(); if (g.length !== 15 || gstinOk(g)) return '';
    var hits = {};
    for (var i = 0; i < 15; i++) { var c = LOOK[g[i]]; if (!c) continue; var h = g.slice(0, i) + c + g.slice(i + 1); if (gstinOk(h)) hits[h] = 1; }
    var k = Object.keys(hits); return k.length === 1 ? k[0] : '';
  }

  /* ---------- PDF text layer -> lines (PDF.js getTextContent items: {str, transform:[a,b,c,d,x,y], width, height}) ---------- */
  function pdfText(items) {
    var rows = [];
    (items || []).forEach(function (it) {
      var s = String(it.str == null ? '' : it.str); if (!s.trim()) return;
      var tr = it.transform || [1, 0, 0, 1, 0, 0], x = tr[4], y = tr[5], h = Math.abs(it.height || tr[3] || 10) || 10;
      var row = null;
      for (var i = 0; i < rows.length; i++) if (Math.abs(rows[i].y - y) <= Math.max(2, h * 0.45)) { row = rows[i]; break; }
      if (!row) { row = { y: y, h: h, parts: [] }; rows.push(row); }
      row.parts.push({ x: x, w: it.width || s.length * h * 0.5, s: s });
    });
    rows.sort(function (a, b) { return b.y - a.y; });   /* PDF y grows upwards */
    return rows.map(function (r) {
      r.parts.sort(function (a, b) { return a.x - b.x; });
      var out = '', end = null;
      r.parts.forEach(function (p) { if (end != null) out += (p.x - end > r.h * 0.25 ? '  ' : ''); out += p.s; end = p.x + p.w; });
      return out.replace(/\s+$/, '');
    }).join('\n');
  }
  /* the text layer of a PDF is good enough to read when it has a fair amount of digits and letters */
  function textUsable(text) { var s = String(text || ''); return (s.match(/[0-9]/g) || []).length >= 12 && (s.match(/[A-Za-z]/g) || []).length >= 20; }

  /* ---------- one bill: the parsed fields -> the editable row ---------- */
  var FIELDS = ['supp', 'gstin', 'no', 'date', 'taxable', 'rate', 'cgst', 'sgst', 'igst', 'total'];
  function fromParsed(p, src) {
    p = p || {}; var S = p.supplier || {};
    var row = { id: (src && src.id) || '', file: (src && src.file) || '', page: (src && src.page) || 0, how: (src && src.how) || 'ocr',
      supp: t(S.name), gstin: t(S.gstin).toUpperCase(), no: t(p.no), date: isoOk(p.date) ? p.date : '', taxable: r2(num(p.taxable)),
      rate: p.gstRate != null ? p.gstRate : '', cgst: r2(num(p.cgst)), sgst: r2(num(p.sgst)), igst: r2(num(p.igst)), round: r2(num(p.round)), total: r2(num(p.total)),
      items: (p.items || []).map(function (x) { return { desc: t(x.desc), hsn: t(x.hsn), qty: num(x.qty) || 1, rate: num(x.rate), gst: x.gst, amt: num(x.amt) }; }),
      unsure: {}, match: S.match || 'new', ocrChecks: (p.checks || []).filter(function (c) { return c.level !== 'ok'; }).map(function (c) { return c.id; }) };
    var fx = fixGstin(row.gstin); if (fx) { row.gfix = row.gstin; row.gstin = fx; row.unsure.gstin = 1; }
    var st = p.status || {};
    if (st.party && st.party !== 'ok') row.unsure.supp = 1;
    if (st.gstin && st.gstin !== 'ok') row.unsure.gstin = 1;
    if (st.no !== 'ok') row.unsure.no = 1;   /* billcore never trusts a bill number fully: always look at it */
    if (st.date && st.date !== 'ok') row.unsure.date = 1;
    if (st.taxable && st.taxable !== 'ok') row.unsure.taxable = 1;
    if (st.total && st.total !== 'ok') row.unsure.total = 1;
    if (row.ocrChecks.some(function (c) { return /total|inclusive|items_taxable/.test(c); })) { row.unsure.total = 1; row.unsure.taxable = 1; }
    if (row.ocrChecks.some(function (c) { return /cgst_sgst|both_taxes|state_tax/.test(c); })) { row.unsure.cgst = 1; row.unsure.sgst = 1; row.unsure.igst = 1; }
    if (row.ocrChecks.indexOf('rate') >= 0 || row.rate === '') row.unsure.rate = 1;
    return row;
  }
  /* a typed change in the review table: numbers as numbers, the date as YYYY-MM-DD, GSTIN in capitals; the field is no longer "unsure" */
  function setField(row, f, v) {
    if (/^(taxable|cgst|sgst|igst|total)$/.test(f)) row[f] = r2(num(v));
    else if (f === 'rate') row[f] = t(v) === '' ? '' : num(v);
    else if (f === 'date') row[f] = toIso(v) || t(v);
    else if (f === 'gstin') row[f] = t(v).toUpperCase().replace(/\s/g, '');
    else row[f] = t(v);
    if (row.unsure) delete row.unsure[f];
    return row;
  }
  function tax(r) { return r2(num(r.cgst) + num(r.sgst) + num(r.igst)); }

  /* ---------- checks of every row (before any file is made) ----------
     ctx: { own: own GSTIN, ownState: '03', today: 'YYYY-MM-DD', docs: saved NSBiz documents (purchase bills already entered) }
     -> [{ lvl: 'err'|'warn', code, v }] ; errors keep the bill out of the Tally file and out of NSBiz */
  function check(row, all, ctx) {
    ctx = ctx || {}; var P = [], e = function (code, v) { P.push({ lvl: 'err', code: code, v: v || {} }); }, w = function (code, v) { P.push({ lvl: 'warn', code: code, v: v || {} }); };
    var g = t(row.gstin).toUpperCase(), tx = tax(row), tv = num(row.taxable), tot = num(row.total);
    if (!t(row.supp)) e('nosupp');
    if (g) {
      if (!/^[0-9]{2}[A-Z0-9]{13}$/.test(g)) e('gstin_form', { g: g });
      else if (!gstinOk(g)) e('gstin_check', { g: g, c: gstinCheckChar(g) });
      else if (ctx.own && g === t(ctx.own).toUpperCase()) e('gstin_own', { g: g });
    } else if (tx > 0) w('nogstin');
    if (row.gfix && g && row.gfix !== g && row.unsure && row.unsure.gstin) w('gstin_fixed', { a: row.gfix, g: g });
    if (!t(row.no)) e('nono');
    if (!t(row.date)) e('nodate'); else if (!isoOk(row.date)) e('baddate', { d: row.date });
    else if (ctx.today && row.date > ctx.today) w('future', { d: dmy(row.date) });
    if (!(tv > 0)) e('notaxable');
    if (!(tot > 0)) e('nototal');
    if (num(row.cgst) && num(row.sgst) === 0 || num(row.sgst) && num(row.cgst) === 0) e('cgsgst');
    else if (Math.abs(num(row.cgst) - num(row.sgst)) > 0.05) e('cgstne', { a: row.cgst, b: row.sgst });
    if ((num(row.cgst) || num(row.sgst)) && num(row.igst)) e('bothtax');
    if (tv > 0 && tot > 0 && Math.abs(r2(tv + tx + num(row.round)) - tot) > 1.0 + 1e-9 && Math.abs(r2(tv + tx) - tot) > 1.0 + 1e-9) e('sum', { a: r2(tv + tx), b: tot });
    if (t(row.rate) !== '') {
      var rt = num(row.rate);
      if (SLABS.indexOf(rt) < 0) w('rate', { r: rt });
      else if (tv > 0 && Math.abs(r2(tv * rt / 100) - tx) > Math.max(1, tv * 0.002)) w('ratetax', { r: rt, a: r2(tv * rt / 100), b: tx });
    } else if (tx > 0) w('norate');
    /* the supplier's state against our state: CGST+SGST inside the state, IGST across states */
    var os = t(ctx.ownState).slice(0, 2), ss = /^\d\d/.test(g) ? g.slice(0, 2) : '';
    if (os && ss && tx > 0) { if (ss !== os && (num(row.cgst) || num(row.sgst))) w('state_ig', { s: ss }); else if (ss === os && num(row.igst)) w('state_cs', { s: ss }); }
    /* the same bill twice in this batch, or already in NSBiz */
    var k = dupKey(row), cnt = ctx._cnt;
    if (k && (cnt ? cnt[k] > 1 : (all || []).some(function (o) { return o !== row && o.id !== row.id && !o.drop && dupKey(o) === k; }))) e('dupbatch', { n: row.no });
    var pool = ctx._byNo ? ctx._byNo[key(row.no)] || [] : ctx.docs || [];
    var saved = k && pool.filter(function (d) { return d.type === 'pbill' && d.kind !== 'return' && key(d.no) === key(row.no) && ((g && d.buyer && t(d.buyer.gstin).toUpperCase() === g) || (d.buyer && key(d.buyer.name) === key(row.supp))); })[0];
    if (saved) w('dupsaved', { n: row.no, d: dmy(saved.date) });
    return P;
  }
  function dupKey(r) { var who = t(r.gstin) ? t(r.gstin).toUpperCase() : key(r.supp); return t(r.no) && who ? who + '|' + key(r.no) : ''; }
  function checkAll(rows, ctx) {
    var c = Object.assign({}, ctx || {}), cnt = {}, by = {};
    rows.forEach(function (r) { var k = !r.drop && dupKey(r); if (k) cnt[k] = (cnt[k] || 0) + 1; });
    (c.docs || []).forEach(function (d) { var k = key(d.no); if (k) (by[k] = by[k] || []).push(d); });
    c._cnt = cnt; c._byNo = by;
    rows.forEach(function (r) { r.probs = r.drop ? [] : check(r, rows, c); r.ok = !r.drop && !r.probs.some(function (p) { return p.lvl === 'err'; }); });
    return rows;
  }

  /* ---------- the purchase register (Excel rows) ---------- */
  var REG_HEAD = ['Bill date', 'Supplier', 'Supplier GSTIN', 'Supplier state code', 'Bill no', 'Taxable value', 'GST %', 'CGST', 'SGST', 'IGST', 'Total tax', 'Round off', 'Bill total', 'Status', 'Problems', 'File'];
  function register(rows, words) {
    var w = words || function (c) { return c; }, out = [REG_HEAD.slice()], sum = [0, 0, 0, 0, 0, 0, 0];
    rows.filter(function (r) { return !r.drop; }).forEach(function (r) {
      var g = t(r.gstin).toUpperCase(), tx = tax(r);
      out.push([dmy(r.date), t(r.supp), g, /^\d\d/.test(g) ? g.slice(0, 2) : '', t(r.no), r2(num(r.taxable)), t(r.rate) === '' ? '' : num(r.rate), r2(num(r.cgst)), r2(num(r.sgst)), r2(num(r.igst)), tx, r2(num(r.round)), r2(num(r.total)),
        r.ok ? 'OK' : 'Check', (r.probs || []).map(function (p) { return (p.lvl === 'err' ? 'Error: ' : 'Warning: ') + w(p.code, p.v); }).join('; '), t(r.file) + (r.page > 1 ? ' (page ' + r.page + ')' : '')]);
      [num(r.taxable), 0, num(r.cgst), num(r.sgst), num(r.igst), tx, num(r.total)].forEach(function (v, i) { sum[i] += v; });
    });
    out.push(['', 'Total of ' + (out.length - 1) + ' bills', '', '', '', r2(sum[0]), '', r2(sum[2]), r2(sum[3]), r2(sum[4]), r2(sum[5]), '', r2(sum[6]), '', '', '']);
    return out;
  }

  /* ---------- Tally: rows for NSXlTally.build (one row per bill) ---------- */
  function tallyRows(rows) {
    return rows.filter(function (r) { return r.ok; }).map(function (r, i) {
      var o = { _r: i + 1, _s: t(r.file) || 'photos', vt: 'Purchase', date: r.date, no: t(r.no), party: t(r.supp), gstin: t(r.gstin).toUpperCase(),
        taxable: String(r2(num(r.taxable))), total: String(r2(num(r.total))), narr: 'Bill ' + t(r.no) + ' read from ' + (t(r.file) || 'a photo') };
      if (t(r.rate) !== '') o.gst = String(num(r.rate));
      ['cgst', 'sgst', 'igst'].forEach(function (k) { if (num(r[k])) o[k] = String(r2(num(r[k]))); });
      if (num(r.round)) o.round = String(r2(num(r.round)));
      return o;
    });
  }

  /* ---------- NSBiz: the purchase bill record (same shape as the App's purchase bill form, app.js billFromForm) ----------
     lines: the bill's own item lines when they add up to its taxable value, else one line per bill ("Goods as per bill <no>") at its GST rate */
  function toDoc(r, seller, photo) {
    var tv = r2(num(r.taxable)), rate = t(r.rate) === '' ? (tv > 0 ? snapRate(tax(r) / tv * 100) : 0) : num(r.rate);
    var it = (r.items || []).filter(function (x) { return x.amt > 0; }), sum = r2(it.reduce(function (a, x) { return a + x.amt; }, 0));
    var items = it.length && Math.abs(sum - tv) <= Math.max(1, tv * 0.002) && it.every(function (x) { return num(x.gst) === rate; })
      ? it.map(function (x) { return { desc: x.desc || 'Goods', hsn: x.hsn, qty: x.qty || 1, unit: 'Nos', rate: x.qty ? r2(x.amt / x.qty) : x.amt, disc: '', gst: rate }; })
      : [{ desc: 'Goods as per bill ' + t(r.no), hsn: '', qty: 1, unit: 'Nos', rate: tv, disc: '', gst: rate }];
    var g = t(r.gstin).toUpperCase();
    var d = { type: 'pbill', kind: 'bill', seller: seller || {}, buyer: { name: t(r.supp), gstin: g, state: /^\d\d/.test(g) ? g.slice(0, 2) : '' }, no: t(r.no), date: r.date,
      noGst: tax(r) === 0 && rate === 0, round: true, photo: photo || '', items: items, charges: [], due: '',
      total: r2(num(r.total)), tax: { taxable: tv, cgst: r2(num(r.cgst)), sgst: r2(num(r.sgst)), igst: r2(num(r.igst)) }, narr: 'Read from the bill photo ' + (t(r.file) || ''), from: 'billphotos' };
    return d;
  }
  function snapRate(v) { var best = null, d = 99; SLABS.forEach(function (s) { if (Math.abs(s - v) < d) { d = Math.abs(s - v); best = s; } }); return d <= 0.6 ? best : 0; }

  /* ---------- sample bills (made up; GSTINs carry correct check digits) to draw as pictures and read back ---------- */
  var SAMPLES = [
    { name: 'Sample Delhi Steels Pvt Ltd', addr: 'Plot 12, Okhla Phase 2, New Delhi 110020', gstin: '07AAACD9999B1ZD', no: 'DS/551', date: '03-04-2026',
      items: [['MS Pipe 1 inch', '7306', 100, 80], ['MS Pipe 2 inch', '7306', 50, 92]], rate: 18, inter: true },
    { name: 'Sample Kapoor Paints', addr: 'Shop 4, Gill Road, Ludhiana 141003', gstin: '03AAFFK2222B1Z9', no: 'KP/88', date: '06-04-2026',
      items: [['Wall Putty 20 kg', '3214', 10, 450]], rate: 18 },
    { name: 'Sample Garg Traders', addr: 'Mandi Road, Ludhiana 141008', gstin: '03AAACG1234A1ZO', no: 'GT-1042', date: '09-04-2026',
      items: [['Wheat Bags', '1001', 20, 1250]], rate: 5 }
  ];
  /* the printed lines of one sample bill (bpbulk.js draws them on a canvas, Tesseract then reads the picture like any photo) */
  function sampleLines(s, ownName, ownGstin) {
    var tv = 0, L = [];
    L.push(s.name.toUpperCase()); L.push(s.addr); L.push('GSTIN: ' + s.gstin); L.push('TAX INVOICE');
    L.push('Invoice No: ' + s.no + '        Date: ' + s.date);
    L.push('Bill To: ' + (ownName || 'Sample Sharma Hardware') + (ownGstin ? '  GSTIN: ' + ownGstin : ''));
    L.push('S.No  Description       HSN    Qty     Rate      Amount');
    s.items.forEach(function (it, i) { var a = it[2] * it[3]; tv += a; L.push((i + 1) + '  ' + it[0] + '  ' + it[1] + '  ' + it[2] + '  ' + it[3].toFixed(2) + '  ' + a.toFixed(2)); });
    var tx = r2(tv * s.rate / 100), tot = Math.round(tv + tx), ro = r2(tot - tv - tx);
    L.push('Taxable Value  ' + tv.toFixed(2));
    if (s.inter) L.push('IGST @ ' + s.rate + '%  ' + tx.toFixed(2));
    else { L.push('CGST @ ' + (s.rate / 2) + '%  ' + r2(tx / 2).toFixed(2)); L.push('SGST @ ' + (s.rate / 2) + '%  ' + r2(tx / 2).toFixed(2)); }
    if (ro) L.push('Round Off  ' + ro.toFixed(2));
    L.push('Grand Total  ' + tot.toFixed(2));
    L.push('This is a made-up sample bill.');
    return L;
  }

  var API = { pdfText: pdfText, textUsable: textUsable, fromParsed: fromParsed, setField: setField, check: check, checkAll: checkAll, register: register, REG_HEAD: REG_HEAD,
    tallyRows: tallyRows, toDoc: toDoc, tax: tax, toIso: toIso, dmy: dmy, gstinOk: gstinOk, fixGstin: fixGstin, gstinCheckChar: gstinCheckChar, dupKey: dupKey, FIELDS: FIELDS, SAMPLES: SAMPLES, sampleLines: sampleLines, num: num, r2: r2 };
  if (typeof module !== 'undefined' && module.exports) module.exports = API; else G.NSBillPhotos = API;
})(this);
