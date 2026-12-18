/* NSC52: Form No. 26 (tax audit report under section 63 of the Income-tax Act 2025, Income-tax Rules 2026), clause 52 "Schedule - GST":
   52(a) the registration numbers and 52(b) the year's expenditure split into three rows:
     - expenditure relating to entities registered under GST,
     - expenditure relating to entities not registered under GST,
     - expenditure relating to goods or services exempt from GST.
   (Old Form 3CD clause 44 had five columns; Form 26 of the Rules 2026, read on 18 Dec 2026 from incometaxindia.gov.in, has these three.)
   The form gives no further rule, so nothing is decided here that the auditor must decide: costs with no supplier (salaries and wages,
   journal entries such as depreciation and provisions, payments with no party) are kept apart and listed for the auditor to place.
   How each record is placed, from the books (books.js roles):
   - purchase bill and a supplier's credit note (a return or a debit note to the supplier as a minus): each line's value before GST; a line at 0% GST from a supplier with a GSTIN = exempt;
     a bill of supply (no GST charged) from a supplier with a GSTIN = registered (a composition dealer is registered); no GSTIN = not registered;
   - self invoice (reverse charge on a purchase from an unregistered supplier) = not registered;
   - expense: the amount before GST; the supplier's GSTIN from the party list; 0% GST from a supplier with a GSTIN = exempt (listed to check);
   - payment voucher booked to expense heads: a payee with a GSTIN = registered, a payee without = not registered, no payee = no supplier;
   - fixed asset bought (capital expenditure): the cost before GST, placed by the seller's GSTIN; an asset already owned when the books
     started is not expenditure of the year;
   - salary slips and journal entries to expense or asset accounts: kept apart.
   split(docs, parties, from, to, biz) -> { rows, tot, apart, check, regs }. Pure working, no screen; node scripts/test_c52.js. */
(function (root) {
  'use strict';
  function r2(x) { return Math.round((+x + Number.EPSILON) * 100) / 100; }
  function num(v) { var n = parseFloat(String(v == null ? '' : v).replace(/[,\s₹]/g, '')); return isNaN(n) ? 0 : n; }
  function key(s) { return String(s || '').trim().toLowerCase().replace(/\s+/g, ' '); }
  function g15(x) { return String(x || '').trim().toUpperCase(); }
  function okGstin(g) { return /^\d{2}[A-Z]{5}\d{4}[A-Z][0-9A-Z]Z[0-9A-Z]$/.test(g15(g)); }
  function partyName(d) { return String(d.buyer && d.buyer.name || '').trim(); }
  var GROUPS = { reg: 'Registered under GST', unreg: 'Not registered under GST', exempt: 'Goods or services exempt from GST' };
  var APART = { sal: 'Salaries and wages (salary slips)', jv: 'Journal entries to expense or asset accounts (depreciation, provisions and others)', nosup: 'Expenses and payments with no supplier recorded' };

  function split(docs, parties, from, to, biz) {
    var P = {}; (parties || []).forEach(function (p) { if (p && p.name) P[key(p.name)] = p; });
    function gstinOf(d) { var g = g15(d.buyer && d.buyer.gstin); if (okGstin(g)) return g; var p = P[key(partyName(d))]; return p && okGstin(p.gstin) ? g15(p.gstin) : ''; }
    var by = {}, apart = { sal: [], jv: [], nosup: [] }, check = [];
    function add(group, party, gstin, amt, d, why) {
      amt = r2(amt); if (!amt) return;
      var k = group + '|' + key(party) + '|' + gstin, e = by[k] = by[k] || { group: group, party: party || '(no name)', gstin: gstin, amount: 0, docs: [] };
      e.amount = r2(e.amount + amt); e.docs.push({ id: d.id, type: d.type, no: d.no || d.vno || '', date: d.date, amount: amt, why: why || '' });
    }
    function aside(k, label, amt, d) { amt = r2(amt); if (amt) apart[k].push({ id: d.id, type: d.type, no: d.no || d.vno || '', date: d.date, label: label, amount: amt }); }
    (docs || []).forEach(function (d) {
      if (!d || d.deleted || d.cancelled || d.cyc || !d.date || d.date < from || d.date > to) return;
      if (biz && key(d.seller && d.seller.name) && key(d.seller.name) !== key(biz)) return;
      var name = partyName(d), g = gstinOf(d);
      var pnote = d.type === 'note' && d.side === 'purchase';
      if (d.type === 'pbill' || d.type === 'self' || pnote) {
        var sign = d.kind === 'return' || pnote && d.kind === 'debit' ? -1 : 1, noTax = d.noGst || d.withGst === false || d.kind === 'supply' || d.kind === 'plain';
        (d.items || []).forEach(function (it) {
          var q = it.qty === '' || it.qty == null ? 1 : num(it.qty), rate = num(it.rate); if (!it.desc && !rate) return;
          var v = sign * r2(q * rate - q * rate * num(it.disc) / 100);
          if (d.type === 'self') add('unreg', name, '', v, d, 'self invoice (reverse charge)');
          else if (!g) add('unreg', name, '', v, d);
          else if (!noTax && !num(it.gst)) add('exempt', name, g, v, d, '0% GST line');
          else add('reg', name, g, v, d, noTax ? 'bill of supply' : '');
        });
        return;
      }
      if (d.type === 'exp' && !d.items) {
        var gst = num(d.gst), amt = num(d.amount), base = gst ? r2(amt * 100 / (100 + gst)) : amt;
        if (!name) { aside('nosup', d.cat || 'Expense', base, d); return; }
        if (g && !gst) { add('exempt', name, g, base, d, 'no GST charged by a registered supplier'); check.push({ id: d.id, date: d.date, party: name, amount: base, why: 'Expense with 0% GST from a supplier with a GSTIN: placed as exempt. If the supplier simply did not charge GST, move it to registered.' }); return; }
        if (!g && gst) { add('reg', name, '', base, d, 'GST charged, GSTIN not saved'); check.push({ id: d.id, date: d.date, party: name, amount: base, why: 'GST was charged but the supplier\'s GSTIN is not saved: placed as registered. Add the GSTIN to the party.' }); return; }
        add(g ? 'reg' : 'unreg', name, g, base, d);
        return;
      }
      if (d.type === 'voucher' && !d.forBill && !d.gen) {
        var v2 = (d.lines || []).reduce(function (a, l) { return a + num(l.amt); }, 0);
        if (!name) { aside('nosup', (d.lines || []).map(function (l) { return l.head; }).filter(Boolean).join(', ') || 'Payment', v2, d); return; }
        add(g ? 'reg' : 'unreg', name, g, v2, d, 'payment voucher');
        return;
      }
      if (d.type === 'fa' && d.kind !== 'sale') {
        if (d.mode === 'own') return;
        var fv = num(d.amount);
        if (!name) { aside('nosup', 'Fixed asset: ' + (d.name || ''), fv, d); return; }
        add(g || num(d.gstAmt) ? 'reg' : 'unreg', name, g, fv, d, 'fixed asset (capital expenditure)');
        if (!g && num(d.gstAmt)) check.push({ id: d.id, date: d.date, party: name, amount: fv, why: 'GST was charged on the asset but the seller\'s GSTIN is not saved: placed as registered. Add the GSTIN to the party.' });
        return;
      }
      if (d.type === 'salary') {   /* only slips added to the accounts (books.js: d.acct); cost = earnings + employer's PF, ESI and LWF */
        if (!d.acct) return;
        var gross = (d.earn || []).reduce(function (a, l) { return a + num(l.amt); }, 0) + num(d.erPf) + num(d.erEsi) + num(d.erLwf);
        aside('sal', name || 'Salary', gross, d); return;
      }
      if (d.type === 'jv') {
        var jv = 0; (d.lines || []).forEach(function (l) { var a = String(l.a || ''); if (/^(exp|fa):/.test(a)) jv += num(l.dr) - num(l.cr); });
        aside('jv', d.narr || d.no || 'Journal', jv, d);
      }
    });
    var rows = Object.keys(by).map(function (k) { return by[k]; }).sort(function (a, b) { return a.group.localeCompare(b.group) || b.amount - a.amount; });
    var tot = { reg: 0, unreg: 0, exempt: 0 }; rows.forEach(function (r) { tot[r.group] = r2(tot[r.group] + r.amount); });
    var at = {}; Object.keys(apart).forEach(function (k) { at[k] = r2(apart[k].reduce(function (a, x) { return a + x.amount; }, 0)); });
    return { rows: rows, tot: tot, total: r2(tot.reg + tot.unreg + tot.exempt), apart: apart, apartTot: at, check: check };
  }
  /* 52(a): the GSTINs of the business (and of the other saved businesses with the same PAN: the same assessee's other registrations) */
  function regs(bizList, biz) {
    var me = (bizList || []).filter(function (b) { return key(b.name) === key(biz); })[0] || {}, pan = g15(me.gstin).slice(2, 12), out = [];
    (bizList || []).forEach(function (b) { var g = g15(b.gstin); if (okGstin(g) && (b === me || pan && g.slice(2, 12) === pan) && out.indexOf(g) < 0) out.push(g); });
    return out.map(function (g) { return { type: 'GSTIN', no: g, state: g.slice(0, 2) }; });
  }
  var API = { split: split, regs: regs, okGstin: okGstin, GROUPS: GROUPS, APART: APART };
  if (typeof module !== 'undefined' && module.exports) module.exports = API; else root.NSC52 = API;
})(typeof window !== 'undefined' ? window : this);
