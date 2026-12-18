/* Clause 52 of the tax audit report (Form No. 26, "Schedule - GST"): drawing the schedule and its Excel, shared by the App screen
   (#c52, books kept in NSBiz: c52core.js) and audit.niveshsahayak.in (books in Tally: NSTallyIn.expenditure in tallyin.js).
   R = { fy, name, regs: [{type, no}], rows: [{group, party, gstin, amount, docs: [{date, no, amount, why}]}], tot, total,
         apart: {sal, jv, nosup: [{date, no, label, amount}]}, apartTot, check: [{date, party, amount, why}] }.
   Screen words: English (the App and the professionals' tools are English). Designed & Developed by: Nivesh Sahayak */
(function (G) {
  'use strict';
  var GROUPS = { reg: 'Registered under GST', unreg: 'Not registered under GST', exempt: 'Exempt from GST' };
  var APART = { sal: 'Salaries and wages', jv: 'Journal entries (depreciation, provisions and others)', nosup: 'Expenses and payments with no supplier recorded' };
  var ROW = { reg: 'entities registered under GST', unreg: 'entities not registered under GST', exempt: 'goods or services exempt from GST' };
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function m(n) { var v = Math.round((+n || 0) * 100) / 100; return (v < 0 ? '-' : '') + Math.abs(v).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
  function dmy(iso) { return /^\d{4}-\d{2}-\d{2}$/.test(iso || '') ? iso.slice(8, 10) + '-' + iso.slice(5, 7) + '-' + iso.slice(0, 4) : iso || ''; }
  function list(rows, cols) {
    return '<div class="tbl-wrap"><table class="tbl"><thead><tr>' + cols.map(function (c) { return '<th' + (c.n ? ' class="n"' : '') + '>' + esc(c.h) + '</th>'; }).join('') + '</tr></thead><tbody>' +
      rows.map(function (x) { return '<tr>' + cols.map(function (c) { var v = c.f(x); return '<td' + (c.n ? ' class="n"' : '') + ' data-l="' + esc(c.h) + '">' + (c.n ? m(v) : esc(v)) + '</td>'; }).join('') + '</tr>'; }).join('') + '</tbody></table></div>';
  }
  /* o: { day(iso) -> text, open: {group: true}, regsNote: html when no registration, whoSays: where "registered" comes from } */
  function sheet(R, o) {
    o = o || {}; var day = o.day || dmy, open = o.open || {};
    var h = '<div class="stsheet wide c52-sheet"><h3>' + esc(R.name) + ': Schedule - GST, tax year ' + esc(R.fy) + '</h3>' +
      '<h4>52(a) Particulars of registration numbers</h4>' + (R.regs.length ? list(R.regs, [{ h: 'Type', f: function (x) { return x.type; } }, { h: 'Registration number', f: function (x) { return x.no; } }]) : '<p class="soft">' + (o.regsNote || 'No GSTIN given.') + '</p>') +
      '<h4>52(b) Particulars of expenditure incurred</h4><div class="tbl-wrap"><table class="tbl"><thead><tr><th>Particulars</th><th class="n">Amount</th></tr></thead><tbody>' +
      ['reg', 'unreg', 'exempt'].map(function (k) { return '<tr><td>Expenditure relating to ' + ROW[k] + '</td><td class="n">' + m(R.tot[k]) + '</td></tr>'; }).join('') +
      '<tr><th scope="row">Total placed</th><th class="n">' + m(R.total) + '</th></tr></tbody></table></div>' +
      '<p class="soft">Amounts are before GST: the value of each purchase line, expense and asset as booked, less returns and debit notes to suppliers. ' + esc(o.whoSays || '') + '</p>';
    var at = R.apartTot, any = at.sal || at.jv || at.nosup;
    h += '<h4>Kept apart for you to place</h4>' + (any ? '<p class="soft">The form does not say where these go. Add each to the row you decide, or leave it out of clause 52, as your working papers support.</p>' +
      '<div class="tbl-wrap"><table class="tbl"><tbody>' + Object.keys(APART).map(function (k) { return at[k] ? '<tr><td>' + esc(APART[k]) + ' (' + R.apart[k].length + ')</td><td class="n">' + m(at[k]) + '</td></tr>' : ''; }).join('') + '</tbody></table></div>' :
      '<p class="soft">Nothing: every cost of the year has a supplier.</p>') + '</div>';
    if (R.check.length) h += '<div class="card"><h3>' + R.check.length + ' to check</h3><ul>' + R.check.slice(0, 200).map(function (c) { return '<li><b>' + esc(c.party) + '</b> (' + esc(day(c.date)) + ', ' + m(c.amount) + '): ' + esc(c.why) + '</li>'; }).join('') + '</ul>' + (R.check.length > 200 ? '<p class="soft">The rest are in the Excel file.</p>' : '') + '</div>';
    ['reg', 'unreg', 'exempt'].forEach(function (k) {
      var rows = R.rows.filter(function (r) { return r.group === k; }); if (!rows.length) return;
      h += '<details class="card no-print"' + (open[k] ? ' open' : '') + ' data-c52g="' + k + '"><summary><b>' + esc(GROUPS[k]) + '</b>: ' + rows.length + (rows.length === 1 ? ' supplier, ' : ' suppliers, ') + m(R.tot[k]) + '</summary>' +
        list(rows, [{ h: 'Supplier', f: function (x) { return x.party; } }, { h: 'GSTIN', f: function (x) { return x.gstin || '-'; } }, { h: 'Records', f: function (x) { return String(x.docs.length); } }, { h: 'Amount', n: 1, f: function (x) { return x.amount; } }]) + '</details>';
    });
    Object.keys(APART).forEach(function (k) {
      if (!R.apart[k].length) return;
      var rows = R.apart[k].slice(0, 300);
      h += '<details class="card no-print"><summary><b>' + esc(APART[k]) + '</b>: ' + m(at[k]) + '</summary>' +
        list(rows, [{ h: 'Date', f: function (x) { return day(x.date); } }, { h: 'No.', f: function (x) { return x.no || ''; } }, { h: 'Details', f: function (x) { return x.label; } }, { h: 'Amount', n: 1, f: function (x) { return x.amount; } }]) +
        (R.apart[k].length > 300 ? '<p class="soft">Showing 300 of ' + R.apart[k].length + '; all are in the Excel file.</p>' : '') + '</details>';
    });
    return h + '<p class="sb-note no-print">A working aid from the books: the auditor decides what is reported. Form No. 26 of the Income-tax Rules 2026 as published on incometaxindia.gov.in (read 18 December 2026).</p>';
  }
  function excelRows(R) {
    var rows = [['Schedule - GST (Form No. 26, clause 52)', R.name, 'Tax year ' + R.fy], [], ['52(a) Type', 'Registration number']];
    R.regs.forEach(function (x) { rows.push([x.type, x.no]); });
    rows.push([], ['52(b) Particulars', 'Amount']);
    ['reg', 'unreg', 'exempt'].forEach(function (k) { rows.push(['Expenditure relating to ' + ROW[k], R.tot[k]]); });
    rows.push(['Total placed', R.total], [], ['Kept apart', 'Amount']);
    Object.keys(APART).forEach(function (k) { rows.push([APART[k], R.apartTot[k]]); });
    var det = [['Row', 'Supplier', 'GSTIN', 'Date', 'No.', 'Amount', 'Note']];
    R.rows.forEach(function (r) { r.docs.forEach(function (d) { det.push([GROUPS[r.group], r.party, r.gstin, d.date, d.no, d.amount, d.why || '']); }); });
    Object.keys(APART).forEach(function (k) { R.apart[k].forEach(function (d) { det.push([APART[k], d.label, '', d.date, d.no, d.amount, '']); }); });
    var chk = [['Date', 'Supplier', 'Amount', 'What to check']]; R.check.forEach(function (c) { chk.push([c.date, c.party, c.amount, c.why]); });
    return [{ name: 'Clause 52', rows: rows }, { name: 'Details', rows: det }, { name: 'To check', rows: chk }];
  }
  function fileName(R) { return ((R.name || 'business').replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-') || 'business').toLowerCase() + '-clause-52-gst-' + R.fy + '.xlsx'; }
  G.NSC52V = { sheet: sheet, excelRows: excelRows, fileName: fileName, GROUPS: GROUPS, APART: APART };
})(typeof window !== 'undefined' ? window : this);
