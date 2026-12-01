/* NSGtds: GST TDS (section 51, CGST Act) recorded on a purchase bill. Pure functions, used by the purchase bill form (gtdsbook.js),
   the GSTR-7 screen (gstisd.js) and scripts/test_gsttds.js. NSBiz only records and works out: nothing is ever deducted by itself.

   The one place it is kept: d.gstTds on the purchase bill (type 'pbill', not a return) =
     { rate (total %, 2 = 1% CGST + 1% SGST), base (value without GST), own (1 = base typed by the user, else it follows the bill),
       date (day it was deducted: its GSTR-7 month), igst, cgst, sgst (whole rupees; sgst is UTGST in a Union territory) }
   Books (books.js gstTds, postings, bills): supplier Dr, 'gsttds-igst' / 'gsttds-cgst' / 'gsttds-sgst' Cr, on the BILL date (so a closed
   year keeps the whole bill); purchase value, GST credit and the bill total do not change; the bill's due is the total less it.
   Paid with Other income and taxes > Pay tax, kind 'gtds' (books.js taxPay).

   Rules read on 30 Nov 2026:
   - Section 51 CGST Act (taxinformation.cbic.gov.in): deducted from the payment made or credited to the supplier, when the value of the
     supply under a contract is above Rs 2,50,000 without GST; not when the supplier's location and the place of supply are in a state
     different from the buyer's state of registration; paid within ten days after the month's end. Section 170: whole rupees (50 paise
     or more counts as a rupee).
   - Notification 25/2024-Central Tax (gstcouncil.gov.in): from 10 Oct 2024 a registered person buying metal scrap of Chapters 72 to 81
     from another registered person. Notification 07/2026-Central Tax: from 1 Nov 2026 also 1518 used cooking oil, 3915 plastics, 4004
     tyres and 8549 electrical and electronics waste (the same goods in GSTN's advisory of 1 Nov 2026, gst.gov.in/newsandupdates/read/684).
   - Rule 66 CGST Rules: GSTR-7 by the 10th of the next month. CBIC SOP on TDS (18 Feb 2019): 1% + 1% inside the state, 2% IGST between
     states; the limit is per contract. */
(function (G) {
  'use strict';
  var B = typeof module !== 'undefined' && module.exports ? require('./books.js') : G.NSBooks;
  if (!B) return;
  var num = B.num, r2 = B.r2;
  var LIMIT = 250000, RATE = 2, FROM1 = '2024-10-10', FROM2 = '2026-11-01';
  /* customs tariff headings that are waste and scrap only; any other line of Chapters 72 to 81 needs the word scrap or waste */
  var METAL = /^(7204|7404|7503|7602|7802|7902|8002)/;
  var OTHER = [[/^1518/, 'used cooking oil'], [/^3915/, 'plastic waste and scrap'], [/^4004/, 'tyre waste and scrap'], [/^8549/, 'electrical and electronics waste']];
  function g15(x) { return String(x || '').replace(/\s/g, '').toUpperCase(); }
  function okGstin(g) { return /^\d{2}[A-Z0-9]{13}$/.test(g15(g)); }
  function kind(it, date) {
    var h = String(it && it.hsn || '').replace(/\D/g, ''), s = String(it && it.desc || '');
    if (!h || !date || date < FROM1) return '';
    if (METAL.test(h) || /^(7[2-9]|8[01])/.test(h) && /scrap|waste/i.test(s)) return 'metal scrap';
    if (date >= FROM2) for (var i = 0; i < OTHER.length; i++) if (OTHER[i][0].test(h)) return OTHER[i][1];
    return '';
  }
  /* the quiet note on a bill: { goods: 'metal scrap (HSN 7204)', value } or null */
  function hint(d) {
    if (!d || d.type !== 'pbill' || d.kind === 'return' || d.gstTds || d.noGst || !okGstin(d.buyer && d.buyer.gstin)) return null;
    var v = B.itemTotals(d).taxable; if (!(v > LIMIT)) return null;
    var seen = {}, out = [];
    (d.items || []).forEach(function (it) {
      var k = kind(it, d.date), t = k && k + ' (HSN ' + String(it.hsn).replace(/\D/g, '').slice(0, 4) + ')';
      if (t && !seen[t]) { seen[t] = 1; out.push(t); }
    });
    return out.length ? { goods: out.join(', '), value: v } : null;
  }
  /* IGST, or CGST + SGST: as the bill's own GST; a bill without GST by the two states */
  function inter(d) {
    var t = B.itemTotals(d); if (t.igst) return true; if (t.cgst) return false;
    var a = d.buyer && (d.buyer.state || g15(d.buyer.gstin).slice(0, 2)), b = d.seller && (d.seller.state || g15(d.seller.gstin).slice(0, 2));
    return !!(a && b && a !== b);
  }
  function rupee(v) { return Math.round(v + 1e-6); }
  /* each tax head in whole rupees: { igst, cgst, sgst, amt } */
  function split(base, rate, isInter) {
    var v = num(base) * num(rate) / 100, h = isInter ? 0 : rupee(v / 2), i = isInter ? rupee(v) : 0;
    return { igst: i, cgst: h, sgst: h, amt: i + 2 * h };
  }
  /* what the form saves on the bill: o = { rate, base, own, date } */
  function make(d, o) {
    var own = !!o.own, base = own ? r2(num(o.base)) : B.itemTotals(d).taxable, rate = num(o.rate), s = split(base, rate, inter(d));
    var g = { rate: rate, base: base, date: o.date || d.date, igst: s.igst, cgst: s.cgst, sgst: s.sgst };
    if (own) g.own = 1;
    return g;
  }
  function days(a, b) { return Math.abs(Math.round((new Date(b + 'T00:00:00Z') - new Date(a + 'T00:00:00Z')) / 864e5)); }
  /* why a bill with d.gstTds cannot be saved: 'gstin' | 'rate' | 'base' | 'date' | 'zero' | 'big', or '' */
  function bad(d) {
    var g = d.gstTds; if (!g) return '';
    if (!okGstin(d.buyer && d.buyer.gstin)) return 'gstin';
    if (!(g.rate > 0) || g.rate > 100) return 'rate';
    if (!(g.base > 0)) return 'base';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(g.date) || days(d.date, g.date) > 183) return 'date';
    var a = B.gstTds(d).amt; if (!a) return 'zero';
    return a + B.tdsBk(d) >= num(d.total) ? 'big' : '';
  }
  function key(s) { return String(s || '').toLowerCase().replace(/[^a-z0-9]/g, ''); }
  /* GSTR-7 of one month (yyyy-mm) from the records of ONE business: the purchase bills with GST TDS (posted in the books) and the
     'gsttds' records typed on the GSTR-7 screen (not posted). A record of a bill that carries its own GST TDS (linked by ref, or the
     same GSTIN, bill number and bill date, or no bill date) has dup: it is listed but never counted.
     [{ src, id, ref, gstin, name, no, ddate, value, paid, date, igst, cgst, sgst, posted, dup }] */
  function rows(docs, month) {
    var own = {}, like = {}, out = [];
    (docs || []).forEach(function (d) {
      if (!d || d.deleted || !B.role(d) || !B.gstTds(d).amt) return;
      var g = d.gstTds, s = d.buyer || {}, on = g.date || d.date, k = g15(s.gstin) + '|' + key(d.no) + '|';
      own[d.id] = 1; like[k + d.date] = 1; like[k] = 1;
      if (String(on).slice(0, 7) === month) out.push({ src: 'bill', id: d.id, gstin: g15(s.gstin), name: s.name || '', no: d.no || '', ddate: d.date, value: B.itemTotals(d).total, paid: r2(num(g.base)), date: on, igst: num(g.igst), cgst: num(g.cgst), sgst: num(g.sgst), posted: true, dup: false });
    });
    (docs || []).forEach(function (d) {
      if (!d || d.type !== 'gsttds' || d.deleted || String(d.date || '').slice(0, 7) !== month) return;
      var dup = !!(d.ref && own[d.ref] || key(d.no) && like[g15(d.gstin) + '|' + key(d.no) + '|' + (d.ddate || '')]);
      out.push({ src: 'rec', id: d.id, ref: d.ref || '', gstin: g15(d.gstin), name: d.name || '', no: d.no || '', ddate: d.ddate || '', value: num(d.value), paid: num(d.paid), date: d.date, igst: num(d.igst), cgst: num(d.cgst), sgst: num(d.sgst), posted: false, dup: dup });
    });
    return out.sort(function (a, b) { return a.date.localeCompare(b.date) || String(a.no).localeCompare(String(b.no)); });
  }
  function counted(list) { return list.filter(function (x) { return !x.dup; }); }
  function total(list) { return list.reduce(function (a, x) { ['paid', 'igst', 'cgst', 'sgst'].forEach(function (k) { a[k] = r2(a[k] + num(x[k])); }); return a; }, { paid: 0, igst: 0, cgst: 0, sgst: 0 }); }
  /* the tax (without interest and late fee) already paid for a month with Pay tax */
  function paidFor(docs, month) {
    var o = { igst: 0, cgst: 0, sgst: 0 };
    (docs || []).forEach(function (d) {
      if (d && d.type === 'taxpay' && d.kind === 'gtds' && d.period === month && B.role(d)) Object.keys(o).forEach(function (h) { o[h] = r2(o[h] + num(d.gst && d.gst[h] && d.gst[h].tax)); });
    });
    return o;
  }
  var API = { LIMIT: LIMIT, RATE: RATE, okGstin: okGstin, kind: kind, hint: hint, inter: inter, split: split, make: make, bad: bad, rows: rows, counted: counted, total: total, paidFor: paidFor };
  if (typeof module !== 'undefined' && module.exports) module.exports = API; else G.NSGtds = API;
})(typeof window !== 'undefined' ? window : this);
