(function () {
  const data = window.__RADAR_DATA__;
  if (!data) {
    document.getElementById('meta-line').textContent = 'Missing ../data.js';
    return;
  }

  const params = new URLSearchParams(window.location.search);
  const viewParam = params.get('view') || 'board';
  const bestWatchlist = [...data.rows]
    .filter((r) => r.bucket === 'watchlist')
    .sort((a, b) => b.net_hourly_usd - a.net_hourly_usd || a.rank - b.rank)[0];
  const defaultSlug =
    viewParam === 'detail'
      ? (data.rows.find((r) => r.verdict === 'HIGH CONVICTION' && r.net_hourly_usd > 0) ||
          bestWatchlist ||
          data.rows.find((r) => r.net_hourly_usd > 0) ||
          data.rows[0] ||
          {}).slug || ''
      : data.rows[0]
      ? data.rows[0].slug
      : '';
  const state = {
    view: viewParam,
    bucket: params.get('bucket') || 'all',
    category: params.get('category') || 'all',
    verdict: params.get('verdict') || 'all',
    sort: params.get('sort') || 'implied',
    q: params.get('q') || '',
    selectedSlug: params.get('slug') || defaultSlug,
  };

  function fmtUsd(n) {
    if (n >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (n >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (n >= 1e3) return '$' + (n / 1e3).toFixed(0) + 'K';
    return '$' + Math.round(n);
  }

  function fmtPct(v) {
    if (v === null || v === undefined || Number.isNaN(v)) return '—';
    const pct = (v * 100).toFixed(1);
    return (v >= 0 ? '+' : '') + pct + '%';
  }

  function esc(s) {
    return String(s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function verdictClass(v) {
    if (v === 'HIGH CONVICTION') return 'v-HIGH';
    if (v === 'POSITIVE EV') return 'v-POSITIVE';
    if (v === 'CAPITAL HEAVY') return 'v-CAPITAL';
    return 'v-MONITOR';
  }

  function renderHeader() {
    const rec = data.reconciliation;
    document.getElementById('meta-line').textContent =
      `Snapshot ${data.as_of} · ${data.source} · TVL Floor ${fmtUsd(data.floor_usd)}`;

    document.getElementById('reconcile-strip').innerHTML = [
      `<div class="stat-chip">Total <strong>${rec.total}</strong></div>`,
      `<div class="stat-chip">Peers <strong>${rec.tokenizedPeers}</strong></div>`,
      `<div class="stat-chip">Excluded <strong>${rec.excludedWrappedBridge}</strong></div>`,
      `<div class="stat-chip">Watchlist <strong>${rec.watchlistCovered}/40</strong></div>`,
      `<div class="stat-chip">Early <strong>${rec.earlyRanked}</strong>/${rec.earlyPool}</div>`,
      `<div class="stat-chip accent">Board <strong>${rec.boardRows}</strong> Ranked</div>`,
    ].join('');

    const val = data.validation;
    const walkImp = ((1 - val.finalWalkRmse / val.baselineWalkRmse) * 100).toFixed(1);
    const looImp = ((1 - val.finalLooRmse / val.baselineLooRmse) * 100).toFixed(1);

    document.getElementById('validation-panel').innerHTML = `
      <div class="val-metrics">
        <div class="val-box">
          <span class="val-label">Walk-Forward (70/30, ${val.walkTestCount} test)</span>
          <span class="val-num">${val.baselineWalkRmse.toFixed(3)} → <span class="good">${val.finalWalkRmse.toFixed(3)}</span> (${walkImp}% better)</span>
        </div>
        <div class="val-box">
          <span class="val-label">Leave-One-Out (${val.peerCount} peers)</span>
          <span class="val-num">${val.baselineLooRmse.toFixed(3)} → <span class="good">${val.finalLooRmse.toFixed(3)}</span> (${looImp}% better)</span>
        </div>
        <div class="val-box">
          <span class="val-label">Median Mcap/TVL</span>
          <span class="val-num">${val.medianMcapTvlRatio.toFixed(2)}x</span>
        </div>
      </div>
      <div class="term-pills">
        ${val.terms
          .map(
            (t) =>
              `<span class="term-pill ${t.kept ? 'kept' : 'dropped'}" title="Walk Δ ${t.walkDelta.toFixed(4)} | LOO Δ ${t.looDelta.toFixed(4)}">${t.kept ? 'KEPT' : 'DROP'}: ${esc(t.label)}</span>`
          )
          .join('')}
      </div>
    `;

    const catSel = document.getElementById('category-select');
    data.categories.forEach((c) => {
      const opt = document.createElement('option');
      opt.value = c;
      opt.textContent = c;
      catSel.appendChild(opt);
    });
  }

  function filteredRows() {
    const q = state.q.trim().toLowerCase();
    const list = data.rows.filter((r) => {
      if (state.bucket !== 'all' && r.bucket !== state.bucket) return false;
      if (state.category !== 'all' && r.category !== state.category) return false;
      if (state.verdict !== 'all' && r.verdict !== state.verdict) return false;
      if (q) {
        const hay = `${r.name} ${r.slug} ${r.category} ${r.chains.join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    list.sort((a, b) => {
      if (state.sort === 'yield') return b.net_hourly_usd - a.net_hourly_usd || a.rank - b.rank;
      if (state.sort === 'tvl') return b.tvl_usd - a.tvl_usd || a.rank - b.rank;
      if (state.sort === 'change') return (b.change_7d ?? -999) - (a.change_7d ?? -999) || a.rank - b.rank;
      if (state.sort === 'odds') return b.token_odds_pct - a.token_odds_pct || a.rank - b.rank;
      return a.rank - b.rank;
    });
    return list;
  }

  function renderDetail(row) {
    const pane = document.getElementById('detail-pane');
    if (!row) {
      pane.innerHTML = '<p class="sub">No protocol matches the current filters.</p>';
      return;
    }

    const span = Math.max(1, row.high_usd - row.low_usd);
    const pinPct = Math.max(4, Math.min(96, ((row.implied_value_usd - row.low_usd) / span) * 100));
    const attr = row.attribution;
    const fmtEff = (v) => (v >= 0 ? '+' : '') + v.toFixed(1) + '%';

    pane.innerHTML = `
      <div class="d-head">
        <div>
          <h2 class="d-title">#${row.rank} ${esc(row.name)} ${row.bucket === 'watchlist' ? '<span class="b-wl">WATCHLIST</span>' : ''}</h2>
          <div class="d-meta">${esc(row.category)} · TVL ${fmtUsd(row.tvl_usd)} (${fmtPct(row.change_7d)} 7d) · ${esc(row.chains.join(', '))} · Listed ${esc(row.listed_at || 'N/A')} (${row.age_years}y)</div>
        </div>
        <span class="vbadge ${verdictClass(row.verdict)}">${esc(row.verdict)}</span>
      </div>

      <div class="d-section">
        <h3>Empirical Valuation Range (Held-Out P25 / P50 / P75)</h3>
        <div class="range-bar-box">
          <div class="range-nums">
            <span>Low: <strong>${fmtUsd(row.low_usd)}</strong></span>
            <span>Base: <strong class="pos">${fmtUsd(row.implied_value_usd)}</strong></span>
            <span>High: <strong>${fmtUsd(row.high_usd)}</strong></span>
          </div>
          <div class="range-track">
            <div class="range-fill" style="left: 6%; right: 6%;"></div>
            <div class="range-pin" style="left: ${pinPct.toFixed(1)}%;"></div>
          </div>
        </div>
      </div>

      <div class="d-section">
        <h3>Model Term Attribution</h3>
        <div class="attr-grid">
          <div class="mini-card"><div class="k">TVL Baseline</div><div class="v">${fmtUsd(attr.tvlBaseUsd)}</div></div>
          <div class="mini-card"><div class="k">Category Multiple</div><div class="v ${attr.catEffectPct >= 0 ? 'pos' : 'neg'}">${fmtEff(attr.catEffectPct)}</div></div>
          <div class="mini-card"><div class="k">Age / Maturity</div><div class="v ${attr.ageEffectPct >= 0 ? 'pos' : 'neg'}">${fmtEff(attr.ageEffectPct)}</div></div>
          <div class="mini-card"><div class="k">7d Momentum</div><div class="v ${attr.momentumEffectPct >= 0 ? 'pos' : 'neg'}">${fmtEff(attr.momentumEffectPct)}</div></div>
        </div>
      </div>

      <div class="d-section">
        <h3>Top 3 Empirical Tokenized Peers</h3>
        <div class="peer-list">
          ${row.peers
            .map(
              (p) => `
              <div class="peer-row">
                <div><strong>${esc(p.name)}</strong> <span class="pslug">${esc(p.category)}</span></div>
                <div class="mono">TVL ${fmtUsd(p.tvl_usd)} · Mcap <strong>${fmtUsd(p.mcap_usd)}</strong> (${p.ratio}x)</div>
              </div>`
            )
            .join('')}
        </div>
      </div>

      <div class="d-section">
        <h3>Costed Farm Blueprint</h3>
        <div class="ev-grid" style="margin-bottom: 10px;">
          <div class="mini-card"><div class="k">Net Hourly EV</div><div class="v pos">$${row.net_hourly_usd.toFixed(1)}/hr</div></div>
          <div class="mini-card"><div class="k">Token Odds</div><div class="v">${row.token_odds_pct}%</div></div>
          <div class="mini-card"><div class="k">Capital Tier / Time</div><div class="v">${fmtUsd(row.capital_tier_usd)} · ${row.hours_est}h</div></div>
          <div class="mini-card"><div class="k">Est. Gas (${esc(row.primary_chain)})</div><div class="v">$${row.gas_usd.toFixed(2)}</div></div>
        </div>
        <ol class="steps-list">
          ${row.farm_steps.map((s) => `<li>${esc(s)}</li>`).join('')}
        </ol>
      </div>
    `;
  }

  function render() {
    const rows = filteredRows();
    document.getElementById('showing-count').textContent = `${rows.length} of ${data.rows.length} rows`;

    if (!rows.some((r) => r.slug === state.selectedSlug)) {
      state.selectedSlug = rows[0] ? rows[0].slug : '';
    }

    const ws = document.getElementById('workspace');
    ws.classList.toggle('detail-focus', state.view === 'detail');
    if (state.view === 'filtered' && state.bucket === 'all' && state.verdict === 'all' && !state.q) {
      state.bucket = 'early';
      syncControls();
    }

    const tbody = document.getElementById('board-body');
    tbody.innerHTML = rows
      .map((r) => {
        const chCls = (r.change_7d ?? 0) >= 0 ? 'pos' : 'neg';
        const selCls = r.slug === state.selectedSlug ? 'selected' : '';
        return `
          <tr class="${selCls}" data-slug="${esc(r.slug)}">
            <td class="num mono">${r.rank}</td>
            <td>
              <div class="pname">${esc(r.name)} ${r.bucket === 'watchlist' ? '<span class="b-wl">WL</span>' : ''}</div>
              <div class="pslug">${esc(r.slug)}</div>
            </td>
            <td>
              <div>${esc(r.category)}</div>
              <div class="range-sub">${esc(r.primary_chain)}${r.chains.length > 1 ? ` +${r.chains.length - 1}` : ''}</div>
            </td>
            <td class="num mono">${fmtUsd(r.tvl_usd)}</td>
            <td class="num mono ${chCls}">${fmtPct(r.change_7d)}</td>
            <td class="num mono">
              <div><strong>${fmtUsd(r.implied_value_usd)}</strong></div>
              <div class="range-sub">${fmtUsd(r.low_usd)}–${fmtUsd(r.high_usd)}</div>
            </td>
            <td class="num mono">${r.token_odds_pct}%</td>
            <td class="num mono pos">$${r.net_hourly_usd.toFixed(1)}</td>
            <td><span class="vbadge ${verdictClass(r.verdict)}">${esc(r.verdict)}</span></td>
          </tr>
        `;
      })
      .join('');

    const selected = rows.find((r) => r.slug === state.selectedSlug) || rows[0] || null;
    renderDetail(selected);
    if (state.view === 'detail') {
      const dp = document.getElementById('detail-pane');
      if (dp) dp.scrollIntoView({ block: 'start' });
    }
  }

  function syncControls() {
    document.getElementById('search-input').value = state.q;
    document.getElementById('category-select').value = state.category;
    document.getElementById('verdict-select').value = state.verdict;
    document.getElementById('sort-select').value = state.sort;
    document.querySelectorAll('#bucket-seg button').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.bucket === state.bucket);
    });
  }

  document.getElementById('search-input').addEventListener('input', (e) => {
    state.q = e.target.value;
    render();
  });
  document.getElementById('category-select').addEventListener('change', (e) => {
    state.category = e.target.value;
    render();
  });
  document.getElementById('verdict-select').addEventListener('change', (e) => {
    state.verdict = e.target.value;
    render();
  });
  document.getElementById('sort-select').addEventListener('change', (e) => {
    state.sort = e.target.value;
    render();
  });
  document.getElementById('bucket-seg').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-bucket]');
    if (!btn) return;
    state.bucket = btn.dataset.bucket;
    syncControls();
    render();
  });
  document.getElementById('board-body').addEventListener('click', (e) => {
    const tr = e.target.closest('tr[data-slug]');
    if (!tr) return;
    state.selectedSlug = tr.dataset.slug;
    render();
  });

  renderHeader();
  syncControls();
  render();
})();
