/* Token Radar v4 — the page recomputes every row from its own factors.
   scored() is the model's function: fitted multiple x growth x maturity x
   launch, with the sandbox weights applied. The board the program writes and
   the board this page shows come from the same formula. */
(function () {
  'use strict';
  var R = window.RADAR;
  if (!R) return;
  var rows = R.rows, live = R.live;
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };
  var fmtMoney = function (n) {
    if (n == null) return '—';
    var a = Math.abs(n);
    if (a >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (a >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (a >= 1e3) return '$' + (n / 1e3).toFixed(1) + 'K';
    return '$' + Math.round(n);
  };
  var fmtPct = function (n) { return n == null ? '—' : (n > 0 ? '+' : '') + n.toFixed(1) + '%'; };
  var clamp = function (v, lo, hi) { return Math.min(hi, Math.max(lo, v)); };

  /* ---- the model, as the page runs it ---- */
  var W = { gw: 0.5, mr: 0.4, ls: 1 };
  function scored(r, w) {
    w = w || W;
    var g = clamp(r.growth_pct == null ? 0 : r.growth_pct, -60, 120);
    var gm = 1 + (g / 100) * w.gw;
    var age = r.age_days == null ? 365 : r.age_days;
    var mm = 0.6 + (Math.min(Math.max(age, 0), 1095) / 1095) * w.mr;
    var lm = 1 + (r.launch_factor - 1) * w.ls;
    return Math.max(1, Math.round(r.tvl_usd * r.multiple * gm * mm * lm));
  }
  function sandboxActive() { return W.gw !== 0.5 || W.mr !== 0.4 || W.ls !== 1; }

  /* ---- state ---- */
  var state = { q: '', cat: '', chain: '', watch: false, tab: 'pre', sort: 'rank', dir: 1, pins: [], cmp: [], detail: null, detailTab: 'model' };
  function readHash() {
    var h = location.hash.slice(1);
    var p = new URLSearchParams(h);
    if (p.get('pins')) state.pins = p.get('pins').split(',').filter(Boolean).slice(0, 6);
    if (p.get('detail')) state.detail = p.get('detail');
    if (p.get('tab')) state.detailTab = p.get('tab');
    if (p.get('sandbox') === '1') $('sandbox').hidden = false;
  }
  function writeHash() {
    var p = new URLSearchParams();
    if (state.pins.length) p.set('pins', state.pins.join(','));
    if (state.detail) p.set('detail', state.detail);
    if (state.detailTab !== 'model') p.set('tab', state.detailTab);
    if (!$('sandbox').hidden) p.set('sandbox', '1');
    history.replaceState(null, '', '#' + p.toString());
  }
  var bySlug = {};
  rows.forEach(function (r) { bySlug[r.slug] = r; });

  /* ---- header, hero, facts ---- */
  var counts = 'Watchlist 40/40 · Ranked 198 · Early 158 · Live 24';
  $('meta').innerHTML = 'Snapshot <b>' + esc(R.as_of) + '</b> · Floor <b>$50M TVL</b> · Model <b>radar-4</b>';
  $('lede').textContent = 'Every protocol in the snapshot that records no token, ranked by what its token would be worth if it launched — ' + R.board_size + ' rows, watchlist 40/40, each with a costed farm plan. The value is a fitted model, not a list: log(market cap) regressed on log(TVL) over 128 token-bearing comparables, with a per-category effect, growth, age and a launch factor.';
  $('facts').innerHTML = [
    ['Ranked', R.board_size], ['Watchlist', R.watchlist_size + '/40'], ['Early radar', R.early_size], ['Live tokens set aside', R.live_size]
  ].map(function (f) { return '<div class="fact"><b>' + f[1] + '</b><span>' + f[0] + '</span></div>'; }).join('');
  $('howto').innerHTML = '<b>How to read this radar.</b> The board ranks pre-token protocols by implied value = TVL × fitted multiple × growth × maturity × launch factor. The multiple is fitted, not chosen: log(market cap) on log(TVL), slope ' + R.regression.slope.toFixed(3) + ', over 128 comparables. Held-out error (5-fold, pooled): regression <b>' + R.validation.regression.pooled_med_ape_pct + '%</b> median, vs the v2 shrinkage rule ' + R.validation.shrink.pooled_med_ape_pct + '% and a flat multiple ' + R.validation.flat.pooled_med_ape_pct + '%. ' + counts + '. A protocol "records no token" — the record is not proof it has none.';
  $('caption').textContent = counts + ' · Snapshot ' + R.as_of + ' · Floor $50M TVL · Model radar-4 · k-fold median error ' + R.validation.regression.pooled_med_ape_pct + '% (shrinkage ' + R.validation.shrink.pooled_med_ape_pct + '%, flat ' + R.validation.flat.pooled_med_ape_pct + '%)';
  $('foot').textContent = 'Token Radar v4 · model radar-4 · snapshot ' + R.as_of + ' (DefiLlama protocols, sealed 2026-11-14) · floor $50M TVL · ' + counts + ' · implied values are this entry\u2019s own claims, never the market\u2019s · a protocol is said to record no token, never to have none.';

  /* ---- top picks ---- */
  function pickWhy(r) {
    if (r.rank === 1) return 'Largest pre-token TVL on the board, fitted multiple ' + r.multiple.toFixed(3) + ', launch factor ' + r.launch_factor.toFixed(2) + '.';
    var parts = [];
    if (r.tvl_usd >= 1e9) parts.push('TVL ' + fmtMoney(r.tvl_usd));
    if (r.growth_pct != null && r.growth_pct > 20) parts.push('growing ' + fmtPct(r.growth_pct) + ' in 7 days');
    if (r.launch_factor >= 1.15) parts.push('launch factor ' + r.launch_factor.toFixed(2));
    if (r.multiple >= 0.5) parts.push('fitted multiple ' + r.multiple.toFixed(2));
    if (r.rank_low === r.rank_high || r.rank_high - r.rank_low <= 2) parts.push('rank stable (' + r.rank_low + '–' + r.rank_high + ')');
    if (!parts.length) parts.push((r.category || 'No category') + ', multiple ' + r.multiple.toFixed(3));
    return parts.join(' · ') + '.';
  }
  $('pickList').innerHTML = rows.slice(0, 10).map(function (r) {
    return '<li data-slug="' + esc(r.slug) + '"><span class="pk-rank">#' + r.rank + '</span><span class="pk-name">' + esc(r.name) + '</span> · <span class="pk-val">' + fmtMoney(r.implied_value_usd) + '</span><span class="pk-why">' + esc(pickWhy(r)) + '</span></li>';
  }).join('');
  $('pickList').addEventListener('click', function (e) {
    var li = e.target.closest('li[data-slug]');
    if (li) openDetail(li.getAttribute('data-slug'), 'model');
  });

  /* ---- filters ---- */
  var cats = [...new Set(rows.map(function (r) { return r.category || '(none)'; }))].sort();
  var chains = [...new Set(rows.flatMap(function (r) { return r.chains; }))].sort();
  $('cat').innerHTML = '<option value="">All categories</option>' + cats.map(function (c) { return '<option>' + esc(c) + '</option>'; }).join('');
  $('chain').innerHTML = '<option value="">All chains</option>' + chains.map(function (c) { return '<option>' + esc(c) + '</option>'; }).join('');
  $('q').addEventListener('input', function () { state.q = $('q').value.trim().toLowerCase(); renderRows(); });
  $('cat').addEventListener('change', function () { state.cat = $('cat').value; renderRows(); });
  $('chain').addEventListener('change', function () { state.chain = $('chain').value; renderRows(); });
  $('watch').addEventListener('change', function () { state.watch = $('watch').checked; renderRows(); });
  $('tab-pre').addEventListener('click', function () { setTab('pre'); });
  $('tab-live').addEventListener('click', function () { setTab('live'); });
  function setTab(t) {
    state.tab = t;
    $('tab-pre').classList.toggle('on', t === 'pre');
    $('tab-live').classList.toggle('on', t === 'live');
    $('board').hidden = t !== 'pre';
    $('livetab').hidden = t !== 'live';
    if (t === 'live') renderLive();
  }
  $('csv').addEventListener('click', function () {
    var data = filtered().map(function (r) { return [r.rank, r.slug, r.name, r.category || '', r.tvl_usd, r.change_7d == null ? '' : r.change_7d, r.age_days == null ? '' : r.age_days, r.multiple, r.launch_factor, scored(r), r.rank_low, r.rank_high].join(','); });
    var csv = 'rank,slug,name,category,tvl_usd,change_7d,age_days,multiple,launch_factor,implied_value_usd,rank_low,rank_high\n' + data.join('\n');
    var a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    a.download = 'token-radar.csv';
    a.click();
  });
  $('sandboxBtn').addEventListener('click', function () { $('sandbox').hidden = !$('sandbox').hidden; writeHash(); });

  /* ---- sandbox ---- */
  function bindSlider(id, out, key, fmt) {
    $(id).addEventListener('input', function () {
      W[key] = parseFloat($(id).value);
      $(out).textContent = fmt(W[key]);
      $('sandboxNote').innerHTML = sandboxActive() ? '<b>Sandbox active — the board below is re-scored live from these weights.</b>' : '';
      renderRows();
    });
  }
  bindSlider('s-gw', 'o-gw', 'gw', function (v) { return v.toFixed(2); });
  bindSlider('s-mr', 'o-mr', 'mr', function (v) { return v.toFixed(2); });
  bindSlider('s-ls', 'o-ls', 'ls', function (v) { return v.toFixed(2); });
  $('sandboxReset').addEventListener('click', function () {
    W = { gw: 0.5, mr: 0.4, ls: 1 };
    $('s-gw').value = 0.5; $('s-mr').value = 0.4; $('s-ls').value = 1;
    $('o-gw').textContent = '0.50'; $('o-mr').textContent = '0.40'; $('o-ls').textContent = '1.00';
    $('sandboxNote').innerHTML = '';
    renderRows();
  });

  /* ---- board ---- */
  function filtered() {
    return rows.filter(function (r) {
      if (state.watch && !r.watch) return false;
      if (state.cat && (r.category || '(none)') !== state.cat) return false;
      if (state.chain && r.chains.indexOf(state.chain) < 0) return false;
      if (state.q && (r.name + ' ' + r.slug).toLowerCase().indexOf(state.q) < 0) return false;
      return true;
    });
  }
  function sorted(list) {
    var k = state.sort, d = state.dir;
    return list.slice().sort(function (a, b) {
      var va, vb;
      if (k === 'band') { va = a.rank_high - a.rank_low; vb = b.rank_high - b.rank_low; }
      else if (k === 'implied_value_usd') { va = scored(a); vb = scored(b); }
      else if (k === 'name') { va = a.name; vb = b.name; }
      else if (k === 'category') { va = a.category || ''; vb = b.category || ''; }
      else { va = a[k] == null ? -1e18 : a[k]; vb = b[k] == null ? -1e18 : b[k]; }
      return (va < vb ? -1 : va > vb ? 1 : (a.slug < b.slug ? -1 : 1)) * d;
    });
  }
  function renderRows() {
    var list = sorted(filtered());
    var maxImp = Math.max.apply(null, rows.map(function (r) { return scored(r); }));
    $('rows').innerHTML = list.map(function (r) {
      var imp = scored(r);
      var bandW = r.rank_high - r.rank_low;
      var bandCls = bandW <= 4 ? 'band tight' : bandW >= 30 ? 'band wide' : 'band';
      var g = r.change_7d == null ? '—' : '<span class="' + (r.change_7d >= 0 ? 'up' : 'down') + '">' + fmtPct(r.change_7d) + '</span>';
      var pinned = state.pins.indexOf(r.slug) >= 0;
      var cmp = state.cmp.indexOf(r.slug) >= 0;
      return '<tr class="' + (r.watch ? 'watch' : '') + '"><td>' + r.rank + '</td>' +
        '<td><span class="name">' + esc(r.name) + '<small>' + esc(r.slug) + (r.watch ? ' · watchlist' : '') + '</small></span></td>' +
        '<td>' + esc(r.category || '—') + '</td><td>' + esc(r.chains.slice(0, 1).join(', ') || '—') + '</td>' +
        '<td class="num">' + fmtMoney(r.tvl_usd) + '</td><td class="num">' + g + '</td>' +
        '<td class="num">' + (r.age_days == null ? '—' : r.age_days + 'd') + '</td>' +
        '<td class="num">' + r.multiple.toFixed(3) + '</td><td class="num">' + r.launch_factor.toFixed(2) + '</td>' +
        '<td><div class="valcell"><b>' + fmtMoney(imp) + '</b><span>' + fmtMoney(r.value_low_usd) + ' – ' + fmtMoney(r.value_high_usd) + '</span></div><div class="bar"><i style="width:' + Math.max(2, Math.round(imp / maxImp * 100)) + '%"></i></div></td>' +
        '<td><span class="' + bandCls + '">' + r.rank_low + '–' + r.rank_high + '</span></td>' +
        '<td><button class="rowbtn" data-detail="' + esc(r.slug) + '">Detail</button></td>' +
        '<td><button class="rowbtn' + (pinned ? ' on' : '') + '" data-pin="' + esc(r.slug) + '" title="Pin">📌</button> <button class="rowbtn' + (cmp ? ' on' : '') + '" data-cmp="' + esc(r.slug) + '" title="Compare">⇄</button></td></tr>';
    }).join('');
    renderPins();
  }
  document.querySelectorAll('#board th[data-k]').forEach(function (th) {
    th.addEventListener('click', function () {
      var k = th.getAttribute('data-k');
      if (state.sort === k) state.dir = -state.dir; else { state.sort = k; state.dir = 1; }
      renderRows();
    });
  });
  $('rows').addEventListener('click', function (e) {
    var d = e.target.getAttribute('data-detail'), p = e.target.getAttribute('data-pin'), c = e.target.getAttribute('data-cmp');
    if (d) openDetail(d, 'model');
    if (p) { togglePin(p); renderRows(); }
    if (c) { toggleCmp(c); renderRows(); renderCompare(); }
  });
  function togglePin(slug) {
    var i = state.pins.indexOf(slug);
    if (i >= 0) state.pins.splice(i, 1); else if (state.pins.length < 6) state.pins.push(slug);
    writeHash();
  }
  function toggleCmp(slug) {
    var i = state.cmp.indexOf(slug);
    if (i >= 0) state.cmp.splice(i, 1); else if (state.cmp.length < 3) state.cmp.push(slug);
  }
  function renderPins() {
    var el = $('pinned');
    if (!state.pins.length) { el.hidden = true; return; }
    el.hidden = false;
    $('pinList').innerHTML = state.pins.map(function (s) {
      var r = bySlug[s];
      return r ? '<span class="pin">#' + r.rank + ' ' + esc(r.name) + ' · ' + fmtMoney(r.implied_value_usd) + '<button data-unpin="' + esc(s) + '">✕</button></span>' : '';
    }).join('');
  }
  $('pinList').addEventListener('click', function (e) {
    var s = e.target.getAttribute('data-unpin');
    if (s) { togglePin(s); renderRows(); }
  });
  function renderLive() {
    $('liverows').innerHTML = live.map(function (p) {
      return '<tr><td><span class="name">' + esc(p.name) + '<small>' + esc(p.slug) + '</small></span></td><td>' + esc(p.category || '—') + '</td><td>' + esc(p.chains.slice(0, 2).join(', ') || '—') + '</td><td class="num">' + fmtMoney(p.tvl_usd) + '</td><td class="num">' + fmtMoney(p.mcap_usd) + '</td><td class="num">' + (p.mcap_usd && p.tvl_usd ? (p.mcap_usd / p.tvl_usd).toFixed(3) : '—') + '</td><td class="num">' + fmtPct(p.change_7d) + '</td></tr>';
    }).join('');
  }

  /* ---- compare ---- */
  function renderCompare() {
    var el = $('compare');
    if (state.cmp.length < 2) { el.hidden = true; return; }
    el.hidden = false;
    var sel = state.cmp.map(function (s) { return bySlug[s]; }).filter(Boolean);
    $('cmpTitle').textContent = sel.map(function (r) { return r.name; }).join(' vs ');
    $('cmpBody').innerHTML = '<div class="cmpgrid">' + sel.map(function (r) {
      return '<div><b>#' + r.rank + ' ' + esc(r.name) + '</b><span>Implied ' + fmtMoney(scored(r)) + ' · range ' + fmtMoney(r.value_low_usd) + '–' + fmtMoney(r.value_high_usd) + '<br>TVL ' + fmtMoney(r.tvl_usd) + ' · multiple ' + r.multiple.toFixed(3) + ' · launch ' + r.launch_factor.toFixed(2) + '<br>Rank band ' + r.rank_low + '–' + r.rank_high + ' · EV ' + fmtMoney(r.farm_total.ev_usd) + ' vs $' + r.farm_total.gas_usd + ' gas</span></div>';
    }).join('') + '</div>';
  }
  $('cmpClear').addEventListener('click', function () { state.cmp = []; renderRows(); renderCompare(); });

  /* ---- model panel ---- */
  (function renderModel() {
    var v = R.validation, rg = R.regression;
    var catRows = R.categories.map(function (c) {
      return '<tr><td>' + esc(c.category) + '</td><td class="num">' + c.protocols + '</td><td class="num">' + c.comparables + '</td><td class="num">' + c.launch_rate.toFixed(3) + '</td><td class="num">' + (c.median == null ? '—' : c.median.toFixed(3)) + '</td><td class="num">' + c.multiple.toFixed(3) + '</td></tr>';
    }).join('');
    var byCat = v.by_category.map(function (c) {
      return '<tr><td>' + esc(c.category) + '</td><td class="num">' + c.n + '</td><td class="num">' + c.regression_med_ape_pct + '%</td><td class="num">' + c.shrink_med_ape_pct + '%</td><td class="num">' + c.flat_med_ape_pct + '%</td></tr>';
    }).join('');
    $('modelBody').innerHTML =
      '<p>Implied value = TVL × fitted multiple × growth × maturity × launch factor. The multiple is fitted, not chosen: log(market cap) = ' + rg.intercept.toFixed(3) + ' + ' + rg.slope.toFixed(3) + ' × log(TVL) + category effect, on ' + rg.comparables + ' token-bearing comparables, log-ratios winsorized at the 5th/95th percentile (bounds ' + rg.winsor_low_value.toFixed(3) + ' / ' + rg.winsor_high_value.toFixed(3) + '), residual spread σ = ' + rg.sigma.toFixed(3) + '. A slope below 1 means the multiple falls as TVL grows: the median mcap/TVL is 0.870 for the smallest third of comparables, 0.293 for the middle third and 0.052 for the largest third. Growth is clamped to −60…+120% with weight 0.5; maturity is 0.6 + age/1095 × 0.4 (unknown age 365 days); the launch factor blends the category launch rate, the age curve and growth, bounded to 0.5–1.5. The value range is the middle half of the fitted prediction, implied × exp(±0.6745σ).</p>' +
      '<div class="kv"><div><b>' + v.regression.pooled_med_ape_pct + '%</b><span>k-fold median error, regression (pooled, ' + v.folds + ' folds)</span></div>' +
      '<div><b>' + v.shrink.pooled_med_ape_pct + '%</b><span>k-fold median error, v2 shrinkage rule, same folds</span></div>' +
      '<div><b>' + v.flat.pooled_med_ape_pct + '%</b><span>k-fold median error, flat global median, same folds</span></div>' +
      '<div><b>' + v.single_split.shrink_med_ape_pct + '% → ' + v.single_split.regression_med_ape_pct + '%</b><span>single split v2 published: shrinkage → regression (multiple only; flat ' + v.single_split.flat_med_ape_pct + '%)</span></div>' +
      '<div><b>' + R.bootstrap_median_band_top40 + ' ranks</b><span>median 10th–90th rank band, top 40 rows (200 bootstrap draws)</span></div>' +
      '<div><b>' + fmtMoney(R.rows[0].implied_value_usd) + '</b><span>top implied value, ' + esc(R.rows[0].name) + '</span></div></div>' +
      '<h3>Validation by category — pooled out-of-fold median error (categories with 6+ comparables)</h3>' +
      '<table><thead><tr><th>Category</th><th>n</th><th>Regression</th><th>Shrinkage</th><th>Flat</th></tr></thead><tbody>' + byCat + '</tbody></table>' +
      '<h3>Per-category multiples — fitted multiple is the median fitted multiple of the category\u2019s board rows</h3>' +
      '<table><thead><tr><th>Category</th><th>Protocols</th><th>Comparables</th><th>Launch rate</th><th>Median mcap/TVL</th><th>Fitted multiple</th></tr></thead><tbody>' + catRows + '</tbody></table>' +
      '<h3>Gas assumptions (labelled, not snapshot data)</h3>' +
      '<table><thead><tr><th>Chain</th><th>USD per transaction</th></tr></thead><tbody>' + R.gas_assumptions.map(function (g) { return '<tr><td>' + esc(g.chain) + '</td><td class="num">$' + g.usd_per_tx + '</td></tr>'; }).join('') + '</tbody></table>' +
      '<p>Expected value of a farm plan: launch chance × ' + (R.ev_assumptions.share_each * 100).toFixed(4) + '% share × implied value, where the share is a stated assumption — ' + (R.ev_assumptions.farmers_share * 100) + '% of the launch value to farmers, split across ' + R.ev_assumptions.wallets.toLocaleString('en-US') + ' wallets. An estimate, never a promise.</p>';
  })();

  /* ---- slide-over detail ---- */
  function openDetail(slug, tab) {
    var r = bySlug[slug];
    if (!r) return;
    state.detail = slug;
    state.detailTab = tab || 'model';
    $('slideover').hidden = false;
    $('backdrop').hidden = false;
    $('soKicker').textContent = 'Rank #' + r.rank + ' · ' + (r.watch ? 'Watchlist' : 'Early radar') + ' · rank band ' + r.rank_low + '–' + r.rank_high;
    $('soTitle').textContent = r.name;
    $('soSub').textContent = r.slug + ' · ' + (r.category || 'No category') + ' · ' + r.chains.join(', ');
    renderDetailTab();
    writeHash();
  }
  function closeDetail() {
    state.detail = null;
    $('slideover').hidden = true;
    $('backdrop').hidden = true;
    writeHash();
  }
  $('soClose').addEventListener('click', closeDetail);
  $('backdrop').addEventListener('click', closeDetail);
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') closeDetail(); });
  $('soTabModel').addEventListener('click', function () { state.detailTab = 'model'; renderDetailTab(); writeHash(); });
  $('soTabFarm').addEventListener('click', function () { state.detailTab = 'farm'; renderDetailTab(); writeHash(); });
  $('soTabCompare').addEventListener('click', function () { state.detailTab = 'compare'; renderDetailTab(); writeHash(); });
  function renderDetailTab() {
    var r = bySlug[state.detail];
    if (!r) return;
    ['Model', 'Farm', 'Compare'].forEach(function (t) {
      $('soTab' + t).classList.toggle('on', state.detailTab === t.toLowerCase());
    });
    var t = r.farm_total;
    if (state.detailTab === 'model') {
      $('soBody').innerHTML =
        '<h3>Model breakdown — radar-4</h3><table class="breakdown"><tbody>' +
        '<tr><td>TVL</td><td>' + fmtMoney(r.tvl_usd) + '</td></tr>' +
        '<tr><td>Fitted multiple (regression)</td><td>' + r.multiple.toFixed(4) + ' · ' + r.comparables + (r.comparables === 1 ? ' comparable in ' : ' comparables in ') + esc(r.category || 'this category') + '</td></tr>' +
        '<tr><td>Growth ' + fmtPct(r.growth_pct) + ' → multiplier</td><td>× ' + r.growth_multiplier.toFixed(4) + '</td></tr>' +
        '<tr><td>Maturity (' + (r.age_days == null ? 'age unknown, 365d' : r.age_days + ' days') + ') → multiplier</td><td>× ' + r.maturity_multiplier.toFixed(4) + '</td></tr>' +
        '<tr><td>If it launches</td><td>' + fmtMoney(r.if_launches_usd) + '</td></tr>' +
        '<tr><td>Launch factor (chance ' + Math.round(r.launch_prob * 100) + '%)</td><td>× ' + r.launch_factor.toFixed(3) + '</td></tr>' +
        '<tr class="total"><td>Implied value</td><td>' + fmtMoney(r.implied_value_usd) + '</td></tr>' +
        '<tr><td>Value range (middle half of the fit)</td><td>' + fmtMoney(r.value_low_usd) + ' – ' + fmtMoney(r.value_high_usd) + '</td></tr>' +
        '<tr><td>Rank band (200 bootstrap draws)</td><td>#' + r.rank_low + ' – #' + r.rank_high + '</td></tr>' +
        '</tbody></table>' +
        '<p style="color:var(--mut);font-size:13px">Multiple = exp(' + R.regression.intercept.toFixed(3) + ' + (' + R.regression.slope.toFixed(3) + ' − 1) × log(TVL) + category effect ' + (r.cat_effect >= 0 ? '+' : '') + r.cat_effect.toFixed(3) + '). Fitted on 128 token-bearing comparables; held-out median error ' + R.validation.regression.pooled_med_ape_pct + '% (5-fold pooled) vs ' + R.validation.shrink.pooled_med_ape_pct + '% for the v2 shrinkage rule.</p>' +
        '<h3>Farm at a glance</h3><div class="evbox"><b>Expected value ≈ ' + fmtMoney(t.ev_usd) + '</b><p>Launch chance ' + Math.round(t.ev_launch_prob * 100) + '% × ' + (t.ev_share * 100).toFixed(4) + '% share × ' + fmtMoney(r.implied_value_usd) + ' implied, against $' + t.gas_usd + ' gas and $' + t.capital_usd + ' capital at risk over ' + t.hold_days + ' days. An estimate, never a promise. Full plan in the Farm plan tab.</p></div>';
    } else if (state.detailTab === 'farm') {
      $('soBody').innerHTML =
        '<div class="evbox"><b>Total cost: $' + t.gas_usd + ' gas · $' + t.capital_usd + ' capital at risk · ' + t.active_min + ' min active over ' + t.hold_days + ' days (' + t.weeks + ' weeks)</b><p>Expected value ≈ ' + fmtMoney(t.ev_usd) + ' — launch chance ' + Math.round(t.ev_launch_prob * 100) + '% × ' + (t.ev_share * 100).toFixed(4) + '% share × ' + fmtMoney(r.implied_value_usd) + ' implied. Share assumption: 10% of the launch value to farmers, split across 25,000 wallets. An estimate, never a promise.</p></div>' +
        '<h3>Farm plan — 8 steps</h3><ol class="steps">' + r.farm_steps.map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('') + '</ol>';
    } else {
      var others = state.cmp.filter(function (s) { return s !== r.slug; }).map(function (s) { return bySlug[s]; }).filter(Boolean);
      if (!others.length) others = rows.filter(function (x) { return x.slug !== r.slug; }).slice(0, 2);
      $('soBody').innerHTML = '<h3>' + esc(r.name) + ' vs ' + others.map(function (o) { return esc(o.name); }).join(' vs ') + '</h3><div class="cmpgrid">' + [r].concat(others).map(function (x) {
        return '<div><b>#' + x.rank + ' ' + esc(x.name) + '</b><span>Implied ' + fmtMoney(scored(x)) + '<br>Range ' + fmtMoney(x.value_low_usd) + '–' + fmtMoney(x.value_high_usd) + '<br>TVL ' + fmtMoney(x.tvl_usd) + ' · multiple ' + x.multiple.toFixed(3) + '<br>Launch ' + x.launch_factor.toFixed(2) + ' · band ' + x.rank_low + '–' + x.rank_high + '<br>EV ' + fmtMoney(x.farm_total.ev_usd) + ' vs $' + x.farm_total.gas_usd + ' gas</span></div>';
      }).join('') + '</div><p style="color:var(--mut);font-size:13px">Add rows to the comparison from the board\u2019s ⇄ button (up to 3).</p>';
    }
  }

  /* ---- boot ---- */
  readHash();
  renderRows();
  if (state.detail) openDetail(state.detail, state.detailTab);
})();
