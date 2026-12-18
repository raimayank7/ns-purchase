/* #c52: Form No. 26 clause 52 "Schedule - GST" helper (tax audit report under section 63, Income-tax Rules 2026): 52(a) registrations and
   52(b) the year's expenditure split into registered / not registered / exempt, worked out from the books by c52core.js (NSC52; how each
   record is placed is written at the top of that file). Costs with no supplier are kept apart for the auditor to place; nothing is decided
   for them. Screen words: English (the App is English only). */
(function () {
  'use strict';
  var A = window.NSApp, C = window.NSC52; if (!A || !C || !window.NSC52V) return;
  var $ = NS.$, $$ = NS.$$, esc = NS.esc, money = NS.money;
  function m(n) { return money(n, false); }
  function fyOf(d) { var y = +d.slice(0, 4), mo = +d.slice(5, 7), s = mo >= 4 ? y : y - 1; return s + '-' + String(s + 1).slice(2); }
  function prev(fy) { var s = +fy.slice(0, 4) - 1; return s + '-' + String(s + 1).slice(2); }
  var ST = { fy: '', open: {} }, CUR = null;
  function range(fy) { var s = +fy.slice(0, 4); return [s + '-04-01', (s + 1) + '-03-31']; }
  function day(iso) { return A.ldate ? A.ldate(iso) : iso; }
  function calc() {
    var D = A.data(), fy = ST.fy || prev(fyOf(NS.today())), r = range(fy);
    if (A.needYears) A.needYears(r[0]);   /* a closed year's records are read in when asked for (the App then draws again) */
    var R = C.split(D.doc, D.party, r[0], r[1], A.bizName());
    R.fy = fy; R.name = A.bizName(); R.regs = C.regs(D.biz || [], A.bizName()); return R;
  }
  function html() {
    var R = CUR = calc(), cur = fyOf(NS.today()), fys = [cur, prev(cur), prev(prev(cur))];
    return '<div class="pane-hd"><h2>' + esc(A.T('c52')) + '</h2></div>' +
      '<p class="soft no-print">The GST part of the tax audit report (Form No. 26, clause 52, which replaced clause 44 of the old Form 3CD), worked out from your books. The form asks for the year\'s expenditure in three rows; costs that have no supplier are listed apart for you to place. A client\'s books in Tally? Use <a href="https://audit.niveshsahayak.in/#c52" target="_blank" rel="noopener">clause 52 from a Tally file</a> on audit.niveshsahayak.in.</p>' +
      '<div class="tools-row no-print"><label>Tax year <select data-c52fy>' + fys.map(function (f) { return '<option value="' + f + '"' + (f === R.fy ? ' selected' : '') + '>' + esc(f) + '</option>'; }).join('') + '</select></label>' +
      '<button type="button" class="btn" data-c52xl data-ic="xls">Excel</button> <button type="button" class="btn" data-c52print>Print / PDF</button></div>' +
      NSC52V.sheet(R, { day: day, open: ST.open, regsNote: 'No GSTIN is saved for this business. Add it in My data.', whoSays: 'A supplier counts as registered when a GSTIN is saved on the bill or in the party list.' });
  }
  function excel() { var R = CUR || calc(); NS.xlsx(NSC52V.fileName(R), NSC52V.excelRows(R)); }
  function wire(pane) {
    var fy = $('[data-c52fy]', pane); if (fy) fy.addEventListener('change', function () { ST.fy = fy.value; A.show(); });
    var x = $('[data-c52xl]', pane); if (x) x.addEventListener('click', excel);
    var p = $('[data-c52print]', pane); if (p) p.addEventListener('click', function () { window.print(); });
    $$('[data-c52g]', pane).forEach(function (d) { d.addEventListener('toggle', function () { ST.open[d.getAttribute('data-c52g')] = d.open; }); });
  }
  A.addSection('c52', html, wire);
})();
