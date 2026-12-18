/* NSCard: a credit card statement PDF -> its entries and a check of them against the statement's own summary.
   Pure working, no screen; bankimp.js uses it for PDFs that are card statements, and node scripts/test_cardread.js tests it.
   Input: the lines of each page as NSBankPdf.rows(file, { lines: true }) gives them: [{ y, items: [{ x, x2, s }] }], top to bottom.
   Studied on real statements of four banks (18 Dec 2026), each laid out its own way:
   - YES Bank: 17/06/2023 | details | 1,199.00 Dr (or Cr) after the amount;
   - RBL Bank: 22 May 2023 | details | 3,572.69 with no mark: a payment shows only in its words ("PAYMENT RECEIVED");
   - SBI Card: 19 Sep 24 | details | 199.00 | D (or C); fee lines under an entry have no date of their own (they take the date above);
     a foreign charge shows its own currency inside the details ("23.00 USD") before the rupee amount;
   - HDFC Bank: 05/11/2026| 15:30 | + C 5,00,000.00 (the C is the rupee sign; "+" marks a payment); the details are printed on the
     lines just above and below the date, so a line without a date goes to the date line nearest to it.
   The summary of every one of them gives the previous balance and the amount due: previous + charges - payments = amount due.
   read(pages) -> { card, bank, lines: [{ date, desc, dr, cr }], prev, due, check: { ok, sum, diff } | null }.
   rows(r) -> the lines as a table for the bank statement import (Date, Details, Debit, Credit). Nothing is guessed: a statement
   whose totals do not agree says so. */
(function (root) {
  'use strict';
  var MON = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
  /* a date at the start of an item: 17/06/2023, 17-06-2023, 22 May 2023, 19 Sep 24, 16 Nov, 2026 */
  var DATE = /^(\d{1,2})[\/\-. ](\d{1,2}|[A-Za-z]{3})[a-z]*,?\s?[\/\-. '’](\d{4}|\d{2})\b\|?/;
  /* also written year first (2026-11-05) or month first (Nov 05, 2026 / November 5 2026) */
  var DATE_Y = /^(\d{4})-(\d{2})-(\d{2})\b/, DATE_M = /^([A-Za-z]{3})[a-z]*\.?\s+(\d{1,2}),?\s+(\d{4})\b/;
  /* an amount: optional rupee sign (HDFC prints it as C, others as Rs. or a backtick), digits with a decimal part */
  var AMT = /^(?:C|Rs\.?|INR|₹|`)?\s*([+\-]?\(?[\d,]+\.\d{2}\)?)(?:\s*(Cr|Dr|CR|DR|C|D)\.?)?$/;
  /* words of a payment or credit, for statements that print no Dr / Cr mark at all (RBL Bank) */
  var CREDIT_WORDS = /payment\s*(received|recd|thank|-\s*thank)|thank\s*you|refund|reversal|reversed|charge\s*back|cash\s*back|cashback|waiver|waived|credit\s*(adj|adjustment|voucher)|autopay|auto\s*debit|si\s*payment|neft|imps|rtgs|upi\s*payment|bbps|bill\s*desk|billdesk/i;
  function r2(x) { return Math.round((+x + Number.EPSILON) * 100) / 100; }
  function num(s) { var m = String(s == null ? '' : s).replace(/[,\s]/g, '').match(/-?\d+(\.\d+)?/); return m ? parseFloat(m[0]) : 0; }
  function text(l) { return l.items.map(function (i) { return i.s; }).join(' ').replace(/\s+/g, ' ').trim(); }
  function isoDate(s) {
    s = String(s || '').trim();
    var y4 = DATE_Y.exec(s); if (y4) return +y4[2] >= 1 && +y4[2] <= 12 ? y4[1] + '-' + y4[2] + '-' + y4[3] : '';
    var mf = DATE_M.exec(s); if (mf && MON[mf[1].toLowerCase()]) return mf[3] + '-' + ('0' + MON[mf[1].toLowerCase()]).slice(-2) + '-' + ('0' + mf[2]).slice(-2);
    var m = DATE.exec(s); if (!m) return '';
    var d = +m[1], mo = /^\d+$/.test(m[2]) ? +m[2] : MON[m[2].toLowerCase().slice(0, 3)], y = +m[3];
    if (!mo || mo > 12 || d < 1 || d > 31) return '';
    if (y < 100) y += 2000;
    return y + '-' + ('0' + mo).slice(-2) + '-' + ('0' + d).slice(-2);
  }
  function isCard(pages) {
    var t = (pages || []).slice(0, 2).map(function (ls) { return ls.map(text).join('\n'); }).join('\n');
    return /credit\s*card|card\s*statement|card\s*account/i.test(t) && /(total\s*amount\s*due|total\s*payment\s*due|total\s*due|minimum\s*(amount\s*|payment\s*)?due|min\.?\s*amt\.?\s*due|total\s*outstanding|amount\s*payable)/i.test(t);
  }
  /* the amount items of a line, right to left: { i (item index), v, mark ('cr'/'dr'/''), foreign (true when a currency code follows) } */
  function amounts(l) {
    var out = [], its = l.items;
    for (var i = 0; i < its.length; i++) {
      var s = its[i].s.trim(), m = AMT.exec(s), sign = '';
      if (!m) { var mm = s.match(/^(.*?)\s+(-?[\d,]+\.\d{2})\s*(USD|EUR|GBP|AED|SGD|[A-Z]{3})$/); if (mm) out.push({ i: i, v: num(mm[2]), mark: '', foreign: true }); continue; }
      var next = its[i + 1] ? its[i + 1].s.trim() : '', prev = its[i - 1] ? its[i - 1].s.trim() : '';
      if (/^(USD|EUR|GBP|AED|SGD|[A-Z]{3})$/.test(next) && !/^(Cr|Dr|CR|DR)$/.test(next)) { out.push({ i: i, v: num(m[1]), mark: '', foreign: true }); continue; }
      var mk = m[2] || (/^(Cr|CR|C)$/.test(next) ? 'C' : /^(Dr|DR|D)$/.test(next) ? 'D' : '');
      if (mk) sign = /^c/i.test(mk) ? 'cr' : 'dr';
      else if (prev === '+' || /^\+/.test(m[1]) || /^\(.*\)$/.test(m[1])) sign = 'cr';   /* + 1,000.00 or (1,000.00): a credit */
      else if (/^-/.test(m[1])) sign = 'cr';   /* -1,000.00: a credit */
      out.push({ i: i, v: Math.abs(num(m[1])), mark: sign, foreign: false });
    }
    return out;
  }
  /* the value of a summary label: on the same line to its right, or on a line just below, under the label */
  function labelled(pages, re, pageMax) {
    var best = null;
    (pages || []).slice(0, pageMax || 2).forEach(function (ls, p) {
      ls.forEach(function (l, li) {
        l.items.forEach(function (it) {
          if (best || !re.test(it.s)) return;
          var same = l.items.filter(function (o) { return o.x > it.x && /\d/.test(o.s) && AMTV(o.s) != null; });
          if (same.length) { best = AMTV(same[0].s, l.items[l.items.indexOf(same[0]) + 1]); return; }
          for (var j = li + 1; j < Math.min(ls.length, li + 6); j++) {
            var b = ls[j]; if (l.y - b.y > 45) break;
            var under = b.items.filter(function (o) { return o.x2 >= it.x - 20 && o.x <= it.x2 + 25 && AMTV(o.s) != null; });
            if (under.length) { under.sort(function (a, c) { return Math.abs(a.x - it.x) - Math.abs(c.x - it.x); }); best = AMTV(under[0].s, b.items[b.items.indexOf(under[0]) + 1]); return; }
          }
        });
      });
    });
    return best;
  }
  /* an amount written in a summary: "Rs. 0.52 Cr" (a credit balance = owed to the cardholder: minus), "C-1,22,099.02", "48,372.00" */
  function AMTV(s, after) {
    var t = String(s || '').replace(/^\s*(Rs\.?|INR|C|₹|`)\s*/, '').trim(), m = t.match(/^(-?[\d,]+(\.\d{1,2})?)\s*(Cr|Dr|CR|DR)?\.?$/);
    if (!m || !/\d/.test(m[1])) return null;
    var v = num(m[1]), mk = m[3] || (after && /^(Cr|CR)$/.test(after.s.trim()) ? 'Cr' : '');
    return /^cr$/i.test(mk) ? -Math.abs(v) : v;
  }
  function read(pages) {
    var lines = [], loose = [], inT = false, minX = 0, maxX = 1e9, lastDate = '', top = {};
    (pages || []).forEach(function (ls, p) {
      inT = false;
      ls.forEach(function (l) {
        var t = text(l);
        /* the entries start under a heading with Date and Amount and end at the statement's own end or the next part */
        if (/\bdate\b/i.test(t) && /amount/i.test(t) && /(transaction|description|details|particulars|narration|merchant)/i.test(t)) { inT = true; var di = l.items.filter(function (i) { return /date/i.test(i.s); })[0], ai = l.items.filter(function (i) { return /amount/i.test(i.s); }).pop(), ax = l.items.filter(function (i) { return i.x >= (ai ? ai.x : 0); }).pop();
          /* the dates may start a little left of their heading (SBI Card: 9 points); things right of the amount column are another column (RBL: offers) */
          minX = di ? di.x - 20 : 0; maxX = ax ? (ax.x2 || ax.x + 30) + 45 : 1e9; return; }
        /* what page 1 prints before the entries (the cardholder's name and address): never part of an entry's details */
        if (!inT) { if (p === 0) l.items.forEach(function (i) { top[i.s.trim()] = 1; }); return; }
        if (/end of (the )?statement|transactions highlighted|rewards program|reward summary|reward points summary|important messages|emi summary|^page \d/i.test(t)) { inT = false; return; }
        var its = l.items.filter(function (i) { return i.x >= minX && i.x <= maxX; }); if (!its.length) return;
        var L = { y: l.y, items: its }, d0 = isoDate(its[0].s), A = amounts(L).filter(function (a) { return !a.foreign; }), a = A[A.length - 1];
        if (a && (d0 || a.mark)) {
          /* an entry: from the date (or, for a fee line under an entry, the date above) to the amount */
          var date = d0 || lastDate; if (!date) return;
          var words = its.slice(d0 ? 1 : 0, a.i).map(function (i) { return i.s; }).filter(function (s) { return s !== '+' && !/^\d{1,2}:\d{2}$/.test(s); });
          var desc = words.join(' ').replace(/^\|\s*/, '').replace(/\s+/g, ' ').trim(), cr = a.mark === 'cr' || (!a.mark && CREDIT_WORDS.test(desc));
          lines.push({ date: date, desc: desc, dr: cr ? 0 : r2(Math.abs(a.v)), cr: cr ? r2(Math.abs(a.v)) : 0, y: l.y, p: p });
          lastDate = date; return;
        }
        /* a line with no amount: details printed above or below an entry, or a heading inside the list */
        if (!A.length && !d0 && !/^(transactions for|for statement dated|domestic transactions|international transactions)\b/i.test(t) && !/ckyc/i.test(t) && !top[its.map(function (i) { return i.s; }).join(' ').trim()]) loose.push({ y: l.y, p: p, s: its.map(function (i) { return i.s; }).join(' ') });
      });
    });
    /* each loose line goes to the entry nearest to it on the same page (within two lines) */
    loose.forEach(function (o) {
      var best = null, bd = 1e9;
      lines.forEach(function (e) { if (e.p !== o.p) return; var dd = Math.abs(e.y - o.y); if (dd < bd) { bd = dd; best = e; } });
      if (best && bd <= 24) { (best.extra = best.extra || []).push(o); }
    });
    lines.forEach(function (e) {
      if (e.extra) { var up = e.extra.filter(function (o) { return o.y > e.y; }).map(function (o) { return o.s; }), dn = e.extra.filter(function (o) { return o.y < e.y; }).map(function (o) { return o.s; }); e.desc = up.concat(e.desc ? [e.desc] : [], dn).join(' ').replace(/\s+/g, ' ').trim(); }
      delete e.extra; delete e.y; delete e.p;
    });
    var all = (pages || []).slice(0, 2).map(function (ls) { return ls.map(text).join('\n'); }).join('\n');
    var bank = (all.match(/\b(HDFC Bank|SBI Card|RBL Bank|YES BANK|ICICI Bank|Axis Bank|Kotak Mahindra Bank|Kotak|IDFC FIRST Bank|IndusInd Bank|AU Small Finance Bank|Federal Bank|OneCard|BOBCARD|Bank of Baroda|Standard Chartered|HSBC|American Express|Citibank|Citi|Bank of India|Union Bank of India|Canara Bank|Punjab National Bank|IDBI Bank|Indian Bank|Central Bank of India|DBS Bank|Bandhan Bank|SBM Bank|Bajaj Finserv|Scapia)\b/i) || [])[1] || '';
    /* the card number as printed, masked: 14-16 digits and X's with at least four X's (a masked mobile number is shorter) */
    var card = '';
    (pages || []).slice(0, 2).forEach(function (ls) { ls.forEach(function (l) { l.items.forEach(function (i) { [i.s].concat(i.s.split(/\s+/)).forEach(function (w) { var t = w.replace(/[\s-]/g, ''); if (!card && /^[\dX]{14,16}$/.test(t) && (t.match(/X/g) || []).length >= 4) card = t; }); }); }); });
    /* entries far from the statement date are an example printed on the statement (RBL prints one from 2018-19): left out */
    var sd = stmtDate(pages);
    if (sd) lines = lines.filter(function (e) { var dd = (Date.parse(sd) - Date.parse(e.date)) / 864e5; return dd >= -5 && dd <= 100; });
    var prev = labelled(pages, /^(previous\s*(balance|statement\s*(dues|balance)|amount\s*due|outstanding)|last\s*(bill\s*amount|statement\s*balance)|opening\s*bal(ance)?|balance\s*b\/?f)\b/i);
    var due = labelled(pages, /^(\*?total\s*amount\s*due|total\s*payment\s*due|total\s*outstanding|total\s*dues?|closing\s*balance|new\s*balance|statement\s*balance|amount\s*payable)\b/i);
    var dr = 0, cr = 0; lines.forEach(function (e) { dr += e.dr; cr += e.cr; });
    var check = null;
    if (prev != null && due != null) { var sum = r2(prev + dr - cr); check = { ok: Math.abs(sum - due) <= 1, sum: sum, diff: r2(due - sum) }; }
    return { card: card, date: sd, bank: bank, lines: lines, prev: prev, due: due, dr: r2(dr), cr: r2(cr), check: check };
  }
  /* the statement date: the date written by the label "Statement Date" (same line or just below) */
  function stmtDate(pages) {
    var out = '';
    (pages || []).slice(0, 1).forEach(function (ls) { ls.forEach(function (l, li) { l.items.forEach(function (it, k) {
      if (out || !/statement\s*date/i.test(it.s)) return;
      var after = l.items.slice(k).map(function (o) { return o.s.replace(/^.*statement\s*date\s*:?\s*/i, ''); });
      for (var a = 0; a < after.length && !out; a++) out = isoDate(after[a].trim());
      for (var j = li + 1; j < Math.min(ls.length, li + 4) && !out; j++) { if (l.y - ls[j].y > 45) break; ls[j].items.forEach(function (o) { if (!out && o.x2 >= it.x - 30 && o.x <= it.x2 + 60) out = isoDate(o.s.trim()); }); }
    }); }); });
    return out;
  }
  function rows(r) {
    return [['Date', 'Details', 'Debit', 'Credit']].concat((r.lines || []).map(function (e) { return [e.date.split('-').reverse().join('/'), e.desc, e.dr ? e.dr.toFixed(2) : '', e.cr ? e.cr.toFixed(2) : '']; }));
  }
  var API = { isCard: isCard, read: read, rows: rows, isoDate: isoDate };
  if (typeof module !== 'undefined' && module.exports) module.exports = API; else root.NSCard = API;
})(typeof window !== 'undefined' ? window : this);
