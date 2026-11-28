/* "Bills from photos, many at once" on purchase.niveshsahayak.in (byof3-billphotos, 28 Nov 2026).
   Drop many supplier bill photos or PDFs -> each is read on this device, one after another (progress bar, Cancel) -> a review list with the
   photo beside every bill, every field can be corrected -> purchase register (Excel), TallyPrime import files (masters + purchase
   vouchers), or the bills saved into NSBiz (only when the user presses "Save to NSBiz").
   Reading: engine/billscan.js (NSBillScan: picture clean-up + Tesseract OCR from pinned CDN files, no upload) and engine/billcore.js
   (NSBill.parse); PDFs with a text layer are read from that text (PDF.js, /vendor/pdf.min.js). Rows, checks, register, Tally rows and the
   NSBiz record: engine/bpcore.js (NSBillPhotos). Tally XML: engine/xltcore.js (NSXlTally, the "Excel to Tally" writer).
   Screen words: engine/i18n.js EN keys bph.* (English only for now).
   Designed & Developed by: Nivesh Sahayak (https://www.niveshsahayak.in/) */
(function () {
  'use strict';
  var P = window.NSBillPhotos, Bc = window.NSBill, X = window.NSXlTally;
  if (!P || !Bc || !window.NS) return;
  var $ = function (s, r) { return (r || document).querySelector(s); }, esc = NS.esc;
  function t(k, v) { return NS.t('bph.' + k, v); }
  var PDFJS = '/vendor/pdf.min.js', PDFW = '/vendor/pdf.worker.min.js', MAXPAGES = 30, SKEY = 'ns-bph';
  var root, body, rows = [], skipped = [], busy = false, stop = false, seq = 0, filter = 'all', viewAt = -1, S = load();

  function load() { try { return Object.assign({ lang: 'eng', led: 'Purchase', byRate: false, state: '' }, JSON.parse(localStorage.getItem(SKEY) || '{}')); } catch (e) { return { lang: 'eng', led: 'Purchase', byRate: false, state: '' }; } }
  function save() { try { localStorage.setItem(SKEY, JSON.stringify(S)); } catch (e) {} }
  function A() { return window.NSApp || null; }
  function biz() { var a = A(); return (a && a.biz && a.biz()) || null; }
  function ownState() { var b = biz(); return S.state || (b && (b.state || (b.gstin ? String(b.gstin).slice(0, 2) : ''))) || ''; }
  function ctx() {
    var a = A(), b = biz() || {}, docs = [];
    try { docs = a && a.mine ? a.mine() : []; } catch (e) {}
    return { own: b.gstin || '', ownState: ownState(), today: NS.today(), docs: docs, parties: a && a.data ? (a.data().party || []) : [] };
  }
  function word(code, v) { return t('p_' + code, v || {}); }

  /* ---------- reading one picture or PDF page ---------- */
  function scan() { return window.NSBillScan || null; }
  function canvasJpeg(c, max, q) {
    var k = Math.min(1, max / Math.max(c.width, c.height)), o = document.createElement('canvas');
    o.width = Math.max(1, Math.round(c.width * k)); o.height = Math.max(1, Math.round(c.height * k));
    var x = o.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, o.width, o.height); x.drawImage(c, 0, 0, o.width, o.height);
    return o.toDataURL('image/jpeg', q || 0.72);
  }
  function blobOf(c) { return new Promise(function (res) { c.toBlob(function (b) { res(b); }, 'image/png'); }); }
  function pdfLib() { return NS.loadJs(PDFJS).then(function () { var l = window.pdfjsLib; if (!l) throw new Error('pdf'); l.GlobalWorkerOptions.workerSrc = PDFW; return l; }); }
  function isPdf(f) { return f.type === 'application/pdf' || /\.pdf$/i.test(f.name || ''); }
  function isImg(f) { return /^image\//.test(f.type || '') || /\.(jpe?g|png|webp|bmp|gif)$/i.test(f.name || ''); }

  /* a file -> jobs (one per bill: a picture, or one page of a PDF) */
  function jobsOf(f) {
    if (isImg(f)) return Promise.resolve([{ file: f, name: f.name || 'photo', page: 0 }]);
    if (!isPdf(f)) { skipped.push({ name: f.name, why: t('sk_type') }); return Promise.resolve([]); }
    return pdfLib().then(function (lib) {
      return f.arrayBuffer().then(function (buf) { return lib.getDocument({ data: new Uint8Array(buf) }).promise; }).then(function (doc) {
        var n = Math.min(doc.numPages, MAXPAGES), out = [];
        if (doc.numPages > MAXPAGES) skipped.push({ name: f.name, why: t('sk_pages', { n: MAXPAGES, m: doc.numPages }) });
        for (var i = 1; i <= n; i++) out.push({ pdf: doc, name: f.name, page: i, pages: doc.numPages });
        return out;
      }, function (e) { skipped.push({ name: f.name, why: /password/i.test(String(e && (e.name || e.message))) ? t('sk_locked') : t('sk_pdf') }); return []; });
    }, function () { skipped.push({ name: f.name, why: t('sk_pdflib') }); return []; });
  }
  function readJob(j, onPct) {
    var Sc = scan();
    function ocr(src) {
      return Sc.prepare(src).then(function (c) {
        return Sc.readKept(c, S.lang, onPct).then(function (r) { return { text: r.text, hin: r.hin, canvas: c, how: 'ocr' }; });
      });
    }
    if (!j.pdf) return ocr(j.file);
    return j.pdf.getPage(j.page).then(function (pg) {
      return pg.getTextContent().then(function (tc) {
        var text = P.pdfText(tc.items), v = pg.getViewport({ scale: 1 }), sc = Math.min(3, 1800 / Math.max(v.width, v.height));
        var vp = pg.getViewport({ scale: sc }), c = document.createElement('canvas'); c.width = Math.round(vp.width); c.height = Math.round(vp.height);
        var x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height);
        return pg.render({ canvasContext: x, viewport: vp }).promise.then(function () {
          if (P.textUsable(text)) return { text: text, hin: '', canvas: c, how: 'pdftext' };
          return blobOf(c).then(ocr);   /* a scanned PDF: the page picture is read like a photo */
        });
      });
    });
  }

  /* ---------- the run: every job one after another ---------- */
  function run(files) {
    if (busy) return; files = Array.prototype.slice.call(files || []);
    if (!files.length) return;
    if (!scan()) { NS.toast(t('noreader'), 'bad'); return; }
    busy = true; stop = false; skipped = skipped.filter(function () { return false; });
    document.body.classList.add('bph-busy');
    var jobs = [], need = files.some(function (f) { return isImg(f); });
    drawProgress(t('st_files'), 0, 0, 0);
    NS.eachSeq(files, function (f) { return jobsOf(f).then(function (js) { jobs = jobs.concat(js); }); }, { label: t('st_files') }).then(function () {
      if (!jobs.length) return null;
      var needOcr = need || jobs.some(function (j) { return j.pdf; });
      return (needOcr ? scan().ensure(S.lang, function (txt, fr) { drawProgress(txt, 0, jobs.length, fr); }) : Promise.resolve()).then(function () {
        var done = 0;
        return NS.eachSeq(jobs, function (j, i) {
          if (stop) return null;
          drawProgress(t('st_read', { a: i + 1, n: jobs.length }), i, jobs.length, 0);
          return readJob(j, function (p) { drawProgress(t('st_read', { a: i + 1, n: jobs.length }), i, jobs.length, p); }).then(function (r) {
            var parsed = Bc.parse(r.text, ctx()); if (r.hin) Bc.mergeHindi(parsed, r.hin);
            var row = P.fromParsed(parsed, { id: 'b' + (++seq), file: j.name, page: j.page, how: r.how });
            row.thumb = canvasJpeg(r.canvas, 1100, 0.7); row.text = r.text;
            rows.push(row); done++; P.checkAll(rows, ctx()); addRow(row); drawSummary();
          }, function () { skipped.push({ name: j.name + (j.page ? ' (' + t('page', { n: j.page }) + ')' : ''), why: navigator.onLine === false ? t('sk_offline') : t('sk_read') }); drawSkipped(); });
        }, { label: t('st_reading') }).then(function () { return done; });
      });
    }).then(function () { finish(); }, function () { skipped.push({ name: files.map(function (f) { return f.name; }).join(', '), why: navigator.onLine === false ? t('sk_offline') : t('sk_lib') }); finish(); });
  }
  function finish() {
    busy = false; document.body.classList.remove('bph-busy');
    if (scan() && scan().release) scan().release();
    if (stop) NS.toast(t('stopped', { n: rows.length }));
    P.checkAll(rows, ctx()); draw();
  }

  /* ---------- screen ---------- */
  function stateOpts() {
    var cur = ownState();
    return '<option value="">' + esc(t('state_none')) + '</option>' + (NS.STATES || []).map(function (s) { return '<option value="' + esc(s[0]) + '"' + (s[0] === cur ? ' selected' : '') + '>' + esc(s[0] + ' ' + s[1]) + '</option>'; }).join('');
  }
  function startHtml() {
    return '<ol class="bph-steps"><li>' + esc(t('s1')) + '</li><li>' + esc(t('s2')) + '</li><li>' + esc(t('s3')) + '</li></ol>' +
      '<label class="bph-drop" data-bph-drop><input type="file" multiple accept="image/*,.pdf,application/pdf" data-bph-file>' +
      '<b>' + esc(t('drop')) + '</b><span class="soft">' + esc(t('drop_h')) + '</span></label>' +
      '<div class="bph-opts"><label>' + esc(t('lang')) + ' <select data-bph-lang><option value="eng"' + (S.lang !== 'hin' ? ' selected' : '') + '>' + esc(t('l_en')) + '</option><option value="hin"' + (S.lang === 'hin' ? ' selected' : '') + '>' + esc(t('l_hi')) + '</option></select></label>' +
      '<button type="button" class="btn" data-bph-sample data-ic="spark">' + esc(t('sample')) + '</button></div>' +
      '<p class="soft bph-priv">' + esc(t('private')) + '</p>';
  }
  function draw() {
    if (!body) return;
    var has = rows.length || skipped.length;
    body.innerHTML = startHtml() + '<div data-bph-prog></div>' + (has ? '<div class="bph-sum" data-bph-sum></div><div data-bph-skip></div>' +
      '<div class="bph-filter" role="group" aria-label="' + esc(t('show')) + '">' + ['all', 'check', 'ok'].map(function (f) { return '<button type="button" class="btn sm' + (filter === f ? ' on' : '') + '" aria-pressed="' + (filter === f) + '" data-bph-filter="' + f + '">' + esc(t('f_' + f)) + '</button>'; }).join('') + '</div>' +
      '<div class="bph-list" data-bph-list></div>' + outHtml() : '');
    if (has) { var L = $('[data-bph-list]', body); rows.forEach(function (r, i) { if (!r.drop) L.insertAdjacentHTML('beforeend', rowHtml(r, i)); }); drawSummary(); drawSkipped(); applyFilter(); }
    if (window.NS.btnIcons) try { NS.btnIcons(body); } catch (e) {}
  }
  function drawProgress(txt, i, n, frac) {
    var box = $('[data-bph-prog]', body); if (!box) return;
    var pc = n ? Math.round(((i + (frac || 0)) / n) * 100) : Math.round((frac || 0) * 100);
    if (!$('.bph-prog', box)) box.innerHTML = '<div class="bph-prog" role="status" aria-live="polite"><span data-bph-pt></span><span class="bph-bar"><i></i></span><button type="button" class="btn sm" data-bph-stop>' + esc(t('cancel')) + '</button></div>';
    $('[data-bph-pt]', box).textContent = txt + (pc ? ' (' + pc + '%)' : '');
    $('.bph-bar i', box).style.width = pc + '%';
  }
  function clearProgress() { var box = $('[data-bph-prog]', body); if (box) box.innerHTML = ''; }

  var FL = [['supp', 'text', 'wide'], ['gstin', 'text', 'ltr wide'], ['no', 'text', 'ltr'], ['date', 'text', 'ltr'], ['taxable', 'num'], ['rate', 'num'], ['cgst', 'num'], ['sgst', 'num'], ['igst', 'num'], ['total', 'num']];
  function fieldVal(r, f) { if (f === 'date') return P.dmy(r.date); if (/^(taxable|cgst|sgst|igst|total)$/.test(f)) return r[f] ? String(r[f]) : (f === 'taxable' || f === 'total' ? '' : '0'); return r[f] == null ? '' : String(r[f]); }
  function gstinNote(r) {
    var g = r.gstin; if (!g) return '';
    if (P.gstinOk(g)) return '<span class="bph-gok">✓ ' + esc(t('g_ok', { s: NS.stateName ? NS.stateName(g.slice(0, 2)) || g.slice(0, 2) : g.slice(0, 2) })) + '</span>';
    return '<span class="bph-gbad">✗ ' + esc(t('g_bad')) + '</span>';
  }
  function rowHtml(r, i) {
    var id = r.id, cls = 'bph-row ' + (r.saved ? 'saved' : r.ok ? 'ok' : 'bad');
    return '<article class="' + cls + '" data-id="' + id + '" aria-label="' + esc(t('bill', { n: i + 1 })) + '">' +
      '<button type="button" class="bph-thumb" data-bph-view="' + id + '" aria-label="' + esc(t('view', { f: r.file })) + '"><img src="' + r.thumb + '" alt="" loading="lazy"></button>' +
      '<div class="bph-f"><div class="bph-head"><b>' + esc(t('bill', { n: i + 1 })) + '</b> <span class="soft bph-file" title="' + esc(r.file) + '">' + esc(r.file + (r.page ? ' · ' + t('page', { n: r.page }) : '')) + (r.how === 'pdftext' ? ' · ' + esc(t('fromtext')) : '') + '</span>' +
      '<span class="bph-st" data-bph-st></span><button type="button" class="btn sm" data-bph-del="' + id + '">' + esc(t('remove')) + '</button></div>' +
      '<div class="bph-grid">' + FL.map(function (f) {
        var fid = 'bph-' + id + '-' + f[0];
        return '<div class="bph-c ' + (f[2] || '') + (r.unsure[f[0]] ? ' un' : '') + '"><label for="' + fid + '">' + esc(t('c_' + f[0])) + '</label><input id="' + fid + '" data-f="' + f[0] + '" value="' + esc(fieldVal(r, f[0])) + '"' +
          (f[1] === 'num' ? ' inputmode="decimal"' : '') + (/ltr/.test(f[2] || '') || f[1] === 'num' ? ' dir="ltr"' : '') + ' autocomplete="off" spellcheck="false"' + (r.saved ? ' readonly' : '') + '>' + (f[0] === 'gstin' ? '<small data-bph-g>' + gstinNote(r) + '</small>' : '') + '</div>';
      }).join('') + '</div><ul class="bph-probs" data-bph-probs></ul></div></article>';
  }
  function addRow(r) {
    var L = $('[data-bph-list]', body);
    if (!L) { draw(); return; }
    L.insertAdjacentHTML('beforeend', rowHtml(r, rows.indexOf(r)));
    paintRow(r); applyFilter();
  }
  function paintRow(r) {
    var el = $('[data-id="' + r.id + '"]', body); if (!el) return;
    el.className = 'bph-row ' + (r.saved ? 'saved' : r.ok ? 'ok' : 'bad') + (filter !== 'all' && !show(r) ? ' hide' : '');
    var errs = (r.probs || []).filter(function (p) { return p.lvl === 'err'; }).length, warns = (r.probs || []).length - errs;
    $('[data-bph-st]', el).textContent = r.saved ? t('st_saved') : errs ? t('st_errs', { n: errs }) : warns ? t('st_warns', { n: warns }) : t('st_ok');
    $('[data-bph-probs]', el).innerHTML = (r.probs || []).map(function (p) { return '<li class="' + p.lvl + '">' + (p.lvl === 'err' ? '✗ ' : '⚠ ') + esc(word(p.code, p.v)) + '</li>'; }).join('') +
      (Object.keys(r.unsure).length && !r.saved ? '<li class="un">' + esc(t('unsure')) + '</li>' : '');
    var g = $('[data-bph-g]', el); if (g) g.innerHTML = gstinNote(r);
  }
  function show(r) { return filter === 'all' || (filter === 'ok' ? r.ok : !r.ok); }
  function applyFilter() { rows.forEach(function (r) { if (!r.drop) paintRow(r); }); }
  function live() { return rows.filter(function (r) { return !r.drop; }); }
  function drawSummary() {
    var box = $('[data-bph-sum]', body); if (!box) return;
    var L = live(), ok = L.filter(function (r) { return r.ok; }), tv = 0, tx = 0, tot = 0;
    ok.forEach(function (r) { tv += P.num(r.taxable); tx += P.tax(r); tot += P.num(r.total); });
    box.innerHTML = '<p><b>' + esc(t('sum_bills', { n: L.length, ok: ok.length, bad: L.length - ok.length })) + '</b></p>' +
      (ok.length ? '<p class="soft">' + esc(t('sum_money', { a: NS.money(P.r2(tv)), b: NS.money(P.r2(tx)), c: NS.money(P.r2(tot)) })) + '</p>' : '');
    var dl = $('[data-bph-out]', body); if (dl) dl.querySelectorAll('[data-bph-need]').forEach(function (b) { b.disabled = busy || !ok.length; });
  }
  function drawSkipped() {
    var box = $('[data-bph-skip]', body); if (!box) return;
    box.innerHTML = skipped.length ? '<details class="bph-skip" open><summary>' + esc(t('skipped', { n: skipped.length })) + '</summary><ul>' + skipped.map(function (s) { return '<li><b>' + esc(s.name) + '</b>: ' + esc(s.why) + '</li>'; }).join('') + '</ul></details>' : '';
  }
  function outHtml() {
    var a = A(), canSave = !!(a && window.NSStore);
    return '<section class="bph-out" data-bph-out aria-labelledby="bph-out-h"><h3 id="bph-out-h">' + esc(t('out_h')) + '</h3><p class="soft">' + esc(t('out_note')) + '</p>' +
      '<div class="bph-opts"><label>' + esc(t('state')) + ' <select data-bph-state>' + stateOpts() + '</select></label>' +
      '<label>' + esc(t('led')) + ' <input data-bph-led value="' + esc(S.led || 'Purchase') + '" autocomplete="off"></label>' +
      '<label class="chk"><input type="checkbox" data-bph-rate' + (S.byRate ? ' checked' : '') + '> ' + esc(t('byrate')) + '</label></div>' +
      '<div class="row bph-dl"><button type="button" class="btn primary" data-bph-do="reg" data-bph-need data-ic="download">' + esc(t('dl_reg')) + '</button>' +
      '<button type="button" class="btn" data-bph-do="tv" data-bph-need data-ic="download">' + esc(t('dl_tv')) + '</button>' +
      '<button type="button" class="btn" data-bph-do="tm" data-bph-need data-ic="download">' + esc(t('dl_tm')) + '</button>' +
      (canSave ? '<button type="button" class="btn" data-bph-do="save" data-bph-need data-ic="save">' + esc(t('dl_save')) + '</button>' : '') +
      '<button type="button" class="btn" data-bph-do="clear" data-ic="delete">' + esc(t('clear')) + '</button></div>' +
      '<p class="soft">' + esc(t('tally_note')) + '</p></section>';
  }

  /* ---------- the photo viewer ---------- */
  var dlg;
  function view(id) {
    var L = live(), k = L.map(function (r) { return r.id; }).indexOf(id); if (k < 0) return;
    viewAt = k;
    if (!dlg) {
      dlg = document.createElement('dialog'); dlg.className = 'bph-dlg'; document.body.appendChild(dlg);
      dlg.addEventListener('click', function (e) {
        var b = e.target.closest('[data-bv]'); if (!b) { if (e.target === dlg) dlg.close(); return; }
        var w = b.getAttribute('data-bv'), LL = live();
        if (w === 'x') dlg.close(); else if (w === 'zoom') dlg.classList.toggle('big'); else if (w === 'text') dlg.classList.toggle('txt');
        else { viewAt = (viewAt + (w === 'next' ? 1 : -1) + LL.length) % LL.length; paintView(); }
      });
      dlg.addEventListener('keydown', function (e) { if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { var LL = live(); viewAt = (viewAt + (e.key === 'ArrowRight' ? 1 : -1) + LL.length) % LL.length; paintView(); } });
    }
    paintView(); if (!dlg.open) dlg.showModal();
  }
  function paintView() {
    var L = live(), r = L[viewAt]; if (!r) return;
    dlg.setAttribute('aria-label', t('view', { f: r.file }));
    dlg.innerHTML = '<div class="bph-vh"><b>' + esc(t('bill', { n: rows.indexOf(r) + 1 })) + '</b> <span class="soft">' + esc(r.file) + '</span>' +
      '<span class="bph-vb"><button type="button" class="btn sm" data-bv="prev">' + esc(t('prev')) + '</button><button type="button" class="btn sm" data-bv="next">' + esc(t('next')) + '</button>' +
      '<button type="button" class="btn sm" data-bv="zoom">' + esc(t('zoom')) + '</button><button type="button" class="btn sm" data-bv="text">' + esc(t('readtext')) + '</button><button type="button" class="btn sm" data-bv="x">' + esc(t('close')) + '</button></span></div>' +
      '<div class="bph-vimg"><img src="' + r.thumb + '" alt="' + esc(t('view', { f: r.file })) + '"></div><pre class="bph-vtxt" dir="auto">' + esc(r.text || '') + '</pre>';
  }

  /* ---------- downloads and saving ---------- */
  function dl(b, name) { if (NS.saveFile) return NS.saveFile(b, name); var a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = name; document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 2000); }
  function today() { return NS.today(); }
  function tallyR() {
    var R = X.build(P.tallyRows(live()), { state: ownState(), round: true, byRate: !!S.byRate, today: today(), led: { purchase: S.led || 'Purchase' } });
    return { R: R, map: X.autoMap(R, null, {}) };
  }
  function doOut(w) {
    P.checkAll(rows, ctx()); applyFilter(); drawSummary();
    var ok = live().filter(function (r) { return r.ok; });
    if (w === 'clear') { if (busy) return; (NS.ask ? NS.ask(t('clear_q')) : Promise.resolve(confirm(t('clear_q')))).then(function (y) { if (!y) return; rows = []; skipped = []; draw(); }); return; }
    if (!ok.length) { NS.toast(t('none_ok'), 'bad'); return; }
    if (w === 'reg') {
      return NS.loadLazy(['xlsx.js']).then(function () {
        var b = NS.xlsx.write([['Purchase register', P.register(live(), word), [12, 30, 18, 8, 14, 13, 7, 11, 11, 11, 11, 9, 13, 8, 60, 28]]]);
        dl(b, 'Purchase register from bill photos ' + today() + '.xlsx'); NS.toast(t('saved_f'));
      }, function () { NS.toast(t('noxl'), 'bad'); });
    }
    if (!X) { NS.toast(t('notally'), 'bad'); return; }
    var T = tallyR();
    if (T.R.probs.some(function (p) { return p.lvl === 'err'; })) NS.toast(t('tally_probs', { n: T.R.probs.filter(function (p) { return p.lvl === 'err'; }).length }), 'bad');
    if (w === 'tv') { dl(new Blob([X.vouchersXml(T.R, T.map, {})], { type: 'application/xml' }), 'tally-purchase-vouchers-' + today() + '.xml'); NS.toast(t('saved_tv', { n: T.R.vouchers.length })); return; }
    if (w === 'tm') { dl(new Blob([X.mastersXml(T.R, T.map, {})], { type: 'application/xml' }), 'tally-masters-suppliers-' + today() + '.xml'); NS.toast(t('saved_f')); return; }
    if (w === 'save') return saveAll(ok);
  }
  function saveAll(ok) {
    var a = A(), b = biz();
    if (!a || !window.NSStore) return;
    if (!b) { NS.toast(t('nobiz'), 'bad'); return; }
    var todo = ok.filter(function (r) { return !r.saved && !(r.probs || []).some(function (p) { return p.code === 'dupsaved'; }); }), dup = ok.length - todo.length - ok.filter(function (r) { return r.saved; }).length;
    if (!todo.length) { NS.toast(t('save_none'), 'bad'); return; }
    var q = t('save_q', { n: todo.length, b: b.name || '' }) + (dup ? ' ' + t('save_dup', { n: dup }) : '');
    (NS.ask ? NS.ask(q) : Promise.resolve(confirm(q))).then(function (y) {
      if (!y) return;
      var seller = JSON.parse(JSON.stringify(b)); delete seller.id; delete seller.created; delete seller.updated;
      var n = 0; busy = true; drawSummary();
      NS.eachSeq(todo, function (r) {
        return NSStore.put('doc', P.toDoc(r, seller, r.thumb)).then(function () { r.saved = true; n++; paintRow(r); });
      }, { label: t('saving') }).then(function () {
        busy = false; drawSummary(); NS.toast(t('saved_n', { n: n }));
        try { if (a.show) a.show(false, true); } catch (e) {}
      }, function () { busy = false; drawSummary(); NS.toast(t('save_fail', { n: n }), 'bad'); });
    });
  }

  /* ---------- sample bills: drawn as pictures, then read like real photos ---------- */
  function samplePics() {
    return Promise.all(P.SAMPLES.map(function (s, i) {
      var L = P.sampleLines(s, 'Sample Sharma Hardware'), c = document.createElement('canvas'); c.width = 1240; c.height = 120 + L.length * 64;
      var x = c.getContext('2d'); x.fillStyle = '#fbfaf6'; x.fillRect(0, 0, c.width, c.height); x.fillStyle = '#1b1b1b';
      L.forEach(function (l, k) { x.font = (k === 0 ? 'bold 40px ' : '30px ') + 'Arial, Helvetica, sans-serif'; x.fillText(l, 60, 90 + k * 64); });
      x.strokeStyle = '#888'; x.strokeRect(30, 30, c.width - 60, c.height - 60);
      return blobOf(c).then(function (b) { try { return new File([b], 'Sample bill ' + (i + 1) + ' (made up).png', { type: 'image/png' }); } catch (e) { b.name = 'Sample bill ' + (i + 1) + ' (made up).png'; return b; } });
    }));
  }

  /* ---------- wiring ---------- */
  function wire() {
    root.addEventListener('change', function (e) {
      var el = e.target;
      if (el.matches('[data-bph-file]')) { run(el.files); el.value = ''; return; }
      if (el.matches('[data-bph-lang]')) { S.lang = el.value; save(); return; }
      if (el.matches('[data-bph-state]')) { S.state = el.value; save(); P.checkAll(rows, ctx()); applyFilter(); drawSummary(); return; }
      if (el.matches('[data-bph-led]')) { S.led = el.value.trim() || 'Purchase'; save(); return; }
      if (el.matches('[data-bph-rate]')) { S.byRate = el.checked; save(); return; }
    });
    var tm = null;
    root.addEventListener('input', function (e) {
      var el = e.target, f = el.getAttribute('data-f'); if (!f) return;
      var art = el.closest('[data-id]'), r = rows.filter(function (x) { return x.id === art.getAttribute('data-id'); })[0]; if (!r || r.saved) return;
      P.setField(r, f, el.value); el.parentNode.classList.remove('un');
      clearTimeout(tm); tm = setTimeout(function () { P.checkAll(rows, ctx()); applyFilter(); drawSummary(); }, 250);
    });
    root.addEventListener('focusout', function (e) {   /* a typed date or amount is shown back in the usual form */
      var el = e.target, f = el.getAttribute && el.getAttribute('data-f'); if (!f || !/^(date|taxable|cgst|sgst|igst|total|gstin)$/.test(f)) return;
      var r = rows.filter(function (x) { return x.id === el.closest('[data-id]').getAttribute('data-id'); })[0]; if (r && (f !== 'date' || P.toIso(el.value))) el.value = fieldVal(r, f);
    });
    root.addEventListener('click', function (e) {
      var b = e.target.closest('button'); if (!b || !root.contains(b)) return;
      if (b.hasAttribute('data-bph-stop')) { stop = true; b.disabled = true; b.textContent = t('stopping'); return; }
      if (b.hasAttribute('data-bph-sample')) { if (busy) return; b.disabled = true; samplePics().then(function (fs) { b.disabled = false; run(fs); }); return; }
      if (b.hasAttribute('data-bph-filter')) { filter = b.getAttribute('data-bph-filter'); root.querySelectorAll('[data-bph-filter]').forEach(function (x) { var on = x === b; x.classList.toggle('on', on); x.setAttribute('aria-pressed', on); }); applyFilter(); return; }
      if (b.hasAttribute('data-bph-view')) { view(b.getAttribute('data-bph-view')); return; }
      if (b.hasAttribute('data-bph-del')) { var id = b.getAttribute('data-bph-del'), r = rows.filter(function (x) { return x.id === id; })[0]; if (r) { r.drop = true; var el = b.closest('[data-id]'); if (el) el.remove(); P.checkAll(rows, ctx()); applyFilter(); drawSummary(); } return; }
      if (b.hasAttribute('data-bph-do')) { doOut(b.getAttribute('data-bph-do')); return; }
    });
    root.addEventListener('dragover', function (e) { var z = e.target.closest('[data-bph-drop]'); if (z) { e.preventDefault(); z.classList.add('on'); } });
    root.addEventListener('dragleave', function (e) { var z = e.target.closest('[data-bph-drop]'); if (z) z.classList.remove('on'); });
    root.addEventListener('drop', function (e) { var z = e.target.closest('[data-bph-drop]'); if (!z) return; e.preventDefault(); z.classList.remove('on'); if (e.dataTransfer && e.dataTransfer.files) run(e.dataTransfer.files); });
  }

  function init() {
    root = $('[data-bphotos]');
    if (!root) {   /* translated home pages: the section is added after the purchase book itself */
      var after = $('.tool-app'); if (!after) return;
      root = document.createElement('section'); root.className = 'wrap bph'; root.setAttribute('data-bphotos', ''); root.id = 'bills-from-photos'; root.lang = 'en';
      root.innerHTML = '<h2>' + esc(t('h2')) + '</h2><p class="soft">' + esc(t('lead')) + '</p><div data-bph-body></div>';
      after.parentNode.insertBefore(root, after.nextSibling);
    }
    body = $('[data-bph-body]', root); if (!body) { body = document.createElement('div'); body.setAttribute('data-bph-body', ''); root.appendChild(body); }
    wire(); draw();
    document.addEventListener('ns-data', function () { if (!busy && rows.length) { P.checkAll(rows, ctx()); applyFilter(); drawSummary(); } });
    window.addEventListener('beforeunload', function (e) { if (busy || rows.some(function (r) { return !r.drop && !r.saved; })) { e.preventDefault(); e.returnValue = ''; } });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
  window.NSBillPhotosUI = { run: run, rows: function () { return rows; }, skipped: function () { return skipped; }, sample: function () { return samplePics().then(run); }, out: doOut };
})();
