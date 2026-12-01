/* GST TDS on the App's Purchase bill form (owner 30 Nov 2026): a tick "GST TDS deducted" with rate, value and date, worked out while the
   bill is typed. Hooks of app.js, chained like tdsbook.js: formTail, formWire, formSave; pbillCheck stops a save with something missing.
   What is saved, the postings and the sources: gtdscore.js. Screen words: NS.t('gtv.*') (the App is English only). */
(function () {
  'use strict';
  var A = window.NSApp, G = window.NSGtds, B = window.NSBooks; if (!A || !G || !B) return;
  var $ = NS.$, esc = NS.esc, num = NS.num, money = NS.money;
  function T(k, v) { return NS.t('gtv.' + k, v); }
  var prevTail = A.formTail, prevWire = A.formWire, prevSave = A.formSave;
  function field(id, k, v, isDate) {
    return '<div class="f"><label for="' + id + '">' + esc(T(k)) + '</label><input id="' + id + '"' + (isDate ? ' type="date"' : ' inputmode="decimal" dir="ltr"') + ' value="' + esc(v) + '" autocomplete="off">' +
      '<small class="soft">' + esc(T(k + 'h')) + '</small></div>';
  }
  A.formTail = function (kind, rec) {
    var h = prevTail ? prevTail(kind, rec) || '' : ''; if (kind !== 'pbill') return h;
    var g = rec && rec.gstTds;
    return h + '<div class="gt-box"><p class="note" data-gthint hidden></p><label class="chk"><input type="checkbox" id="gt-on"' + (g ? ' checked' : '') + '> ' + esc(T('on')) + '</label>' +
      '<div data-gtf' + (g ? '' : ' hidden') + '><div class="fg">' + field('gt-rate', 'rate', g ? g.rate : G.RATE) + field('gt-base', 'base', g ? g.base : '') + field('gt-date', 'date', g ? g.date : '', true) + '</div>' +
      '<p data-gtmsg aria-live="polite"></p></div></div>';
  };
  function val(form, id) { return String(($('#' + id, form) || {}).value || '').trim(); }
  /* the bill as typed, with its GST TDS when ticked */
  function read(form, d) {
    var box = $('.gt-box', form), on = $('#gt-on', form); delete d.gstTds;
    if (box && on && on.checked) d.gstTds = G.make(d, { rate: val(form, 'gt-rate'), base: val(form, 'gt-base'), own: box._own, date: val(form, 'gt-date') || d.date });
    return d;
  }
  function draw(form) {
    var box = $('.gt-box', form), d = box && A.pbillNow && A.pbillNow(); if (!d) return;
    var on = $('#gt-on', form).checked, hint = $('[data-gthint]', box);
    $('[data-gtf]', box).hidden = !on;
    var bi = $('#gt-base', form), di = $('#gt-date', form), at = document.activeElement;   /* never written into while the user is in the box */
    if (!box._date && at !== di) di.value = d.date || '';
    read(form, d);
    var h = on ? null : G.hint(d);
    hint.hidden = !h; hint.textContent = h ? T('hint', { g: h.goods, v: money(h.value) }) : '';
    if (!on) return;
    var g = d.gstTds; if (!box._own && at !== bi) bi.value = g.base || '';
    var a = B.gstTds(d).amt, itx = val(form, 'tb-sec') ? Math.round(num(val(form, 'tb-amt'))) : 0, msg = [];
    msg.push(G.inter(d) ? T('igst', { i: money(g.igst) }) : T('cgst', { c: money(g.cgst), s: money(g.sgst), t: money(a) }));
    msg.push(itx ? T('net2', { b: money(d.total), t: money(a), x: money(itx), n: money(B.r2(num(d.total) - a - itx)) }) : T('net', { b: money(d.total), t: money(a), n: money(B.r2(num(d.total) - a)) }));
    if (g.base > d.tax.taxable + 0.004) msg.push(T('over', { v: money(d.tax.taxable) }));
    if (!G.okGstin(d.buyer.gstin)) msg.push(T('b_gstin'));
    if (d.date && g.date !== d.date) msg.push(T('later', { d: NS.fmtDate(d.date) }));
    $('[data-gtmsg]', box).textContent = msg.join(' ');
  }
  A.formWire = function (kind, form, F0) {
    if (prevWire) prevWire(kind, form, F0);
    form._gtGo = null; if (kind !== 'pbill') return;
    var box = $('.gt-box', form), rec = F0 && F0.rec, g = rec && rec.gstTds; if (!box) return;
    box._own = !!(g && g.own); box._date = !!(g && g.date && g.date !== rec.date);
    form._gtGo = function (e) {
      var id = e && e.type === 'input' && e.target.id;
      if (id === 'gt-base') box._own = !!e.target.value.trim();   /* emptied = the bill's taxable value again */
      if (id === 'gt-date') box._date = !!e.target.value;
      draw(form);
    };
    if (!form._gtWired) {   /* the form element stays when another entry opens: one set of listeners, for the box on screen */
      form._gtWired = true;
      var go = function (e) { if (form._gtGo) form._gtGo(e); };
      form.addEventListener('input', go); form.addEventListener('change', go);
      form.addEventListener('focusout', function () { setTimeout(go, 0); });
      form.addEventListener('click', function () { setTimeout(go, 0); });   /* lines or charges added or removed */
    }
    draw(form);
  };
  A.formSave = function (kind, d, form, F0) {
    if (prevSave) prevSave(kind, d, form, F0);
    if (kind === 'pbill' && $('.gt-box', form)) read(form, d); else if (kind === 'pret') delete d.gstTds;
  };
  /* [box, message] when the GST TDS part is not complete, else null (app.js asks before it saves the bill) */
  A.pbillCheck = function (d, form) {
    if (!$('.gt-box', form)) return null;
    var why = G.bad(read(form, Object.assign({}, d))); if (!why) return null;
    return [$({ gstin: '#f-gstin', rate: '#gt-rate', date: '#gt-date' }[why] || '#gt-base', form), T('b_' + why)];
  };
})();
