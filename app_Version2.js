/* 应用主逻辑（plain JS + jQuery）
 功能：
 - 加载 sample_data.json 或 上传的 JSON（数组或 {rows:[]} 或 {data:[]}）
 - 在首页渲染表格 + 筛选控件 + 三张图表（状态分布、主选球员 TopN、提交时间趋势）
 - 支持 hash 路由：#/ 主页，#/user/{userid} 用户详情，#/player/{name} 按主选球员查看
 - 导出当前表格为 CSV
 - 如需修改字段映射，请编辑 normalizeRows()
*/

const STATE = {
  rows: [],       // 标准化后的条目数组
  filtered: [],   // 当前筛选结果
  datatable: null,
  charts: { status: null, player: null, time: null },
};

// 将原始记录映射为标准字段
function normalizeRows(raw) {
  let arr = [];
  if (Array.isArray(raw)) arr = raw;
  else if (raw && Array.isArray(raw.rows)) arr = raw.rows;
  else if (raw && Array.isArray(raw.data)) arr = raw.data;
  else arr = [];

  return arr.map(r => {
    if (Array.isArray(r)) {
      // 如果是数组，按下标映射 (仅作兜底)
      return {
        userid: r[0] ?? "",
        username: r[1] ?? "",
        date: r[2] ?? "",
        primary_player: r[3] ?? "",
        backup_player: r[4] ?? "",
        status: r[5] ?? "",
        submit_time: r[6] ?? "",
        raw: r
      };
    } else {
      // 如果你的爬虫输出字段名不同，在这里添加映射
      // 例如：user_id -> userid, created_at -> submit_time
      return {
        userid: r.userid ?? r.user_id ?? "",
        username: r.username ?? r.name ?? r.user ?? "",
        date: r.date ?? r.match_date ?? "",
        primary_player: r.primary_player ?? r.player ?? r.main_player ?? "",
        backup_player: r.backup_player ?? r.alt_player ?? "",
        status: r.status ?? r.state ?? "",
        submit_time: r.submit_time ?? r.created_at ?? r.time ?? "",
        raw: r
      };
    }
  });
}

// 渲染首页视图
function renderHome() {
  const html = `
  <div class="row g-3">
    <div class="col-lg-8">
      <div class="card">
        <div class="card-header d-flex align-items-center">
          <strong>提交列表</strong>
          <div class="ms-auto d-flex align-items-center">
            <input id="searchInput" class="form-control form-control-sm me-2" placeholder="按用户名/球员搜索" style="width:220px;">
            <select id="statusFilter" class="form-select form-select-sm me-2" style="width:140px;">
              <option value="">全部状态</option>
            </select>
            <select id="perPage" class="form-select form-select-sm" style="width:100px;">
              <option value="10">10</option><option value="25">25</option><option value="50">50</option><option value="100" selected>100</option>
            </select>
          </div>
        </div>
        <div class="card-body">
          <div class="table-responsive">
            <table id="resultsTable" class="table table-sm table-hover">
              <thead>
                <tr>
                  <th>userid</th>
                  <th>用户名</th>
                  <th>日期</th>
                  <th>主选球员</th>
                  <th>备选球员</th>
                  <th>状态</th>
                  <th>提交时间</th>
                </tr>
              </thead>
              <tbody></tbody>
            </table>
          </div>
        </div>
      </div>
    </div>

    <div class="col-lg-4 charts">
      <div class="card mb-3">
        <div class="card-header"><strong>状态分布</strong></div>
        <div class="card-body"><canvas id="statusChart"></canvas></div>
      </div>
      <div class="card mb-3">
        <div class="card-header"><strong>主选球员 Top 10</strong></div>
        <div class="card-body"><canvas id="playerChart"></canvas></div>
      </div>
      <div class="card">
        <div class="card-header"><strong>提交趋势（按日）</strong></div>
        <div class="card-body"><canvas id="timeChart"></canvas></div>
      </div>
    </div>
  </div>
  `;
  $('#view').html(html);
  initTableAndCharts();
}

// 初始化 DataTable 和图表（可多次调用来刷新）
function initTableAndCharts() {
  const rows = STATE.rows;
  STATE.filtered = rows.slice();

  // 填充 status 筛选选项
  const statuses = [...new Set(rows.map(r => r.status || '未知'))];
  const $sf = $('#statusFilter');
  $sf.empty().append('<option value="">全部状态</option>');
  statuses.forEach(s => $sf.append(`<option value="${escapeHtml(s)}">${escapeHtml(s)}</option>`));

  // 初始化 DataTable
  if (STATE.datatable) {
    STATE.datatable.clear().rows.add(rowsToDatatableRows(STATE.filtered)).draw();
  } else {
    STATE.datatable = $('#resultsTable').DataTable({
      data: rowsToDatatableRows(STATE.filtered),
      columns: [
        { title: 'userid' },
        { title: '用户名' },
        { title: '日期' },
        { title: '主选球员' },
        { title: '备选球员' },
        { title: '状态' },
        { title: '提交时间' }
      ],
      pageLength: parseInt($('#perPage').val() || '25', 10),
      lengthChange: false,
      dom: 't<"mt-2"p>',
      order: [[2, 'asc']],
      createdRow: function (row, data) {
        // 点击用户跳转到用户详情
        $(row).find('td').eq(1).css('cursor','pointer').on('click', function () {
          const userid = data[0];
          location.hash = `#/user/${encodeURIComponent(userid)}`;
        });
        // 点击主选球员跳转到 player view
        $(row).find('td').eq(3).css('cursor','pointer').on('click', function () {
          const player = data[3];
          location.hash = `#/player/${encodeURIComponent(player)}`;
        });
      }
    });
  }

  // 搜索、筛选事件
  $('#searchInput').off('input').on('input', function () {
    applyFilters();
  });
  $('#statusFilter').off('change').on('change', function () { applyFilters(); });
  $('#perPage').off('change').on('change', function () {
    STATE.datatable.page.len(parseInt($(this).val(), 10)).draw(false);
  });

  // 渲染图表
  renderStatusChart(STATE.filtered);
  renderPlayerChart(STATE.filtered);
  renderTimeChart(STATE.filtered);
}

function rowsToDatatableRows(arr) {
  return arr.map(r => [
    r.userid, r.username, r.date, r.primary_player, r.backup_player, r.status, r.submit_time
  ]);
}

function applyFilters() {
  const q = ($('#searchInput').val() || '').toLowerCase().trim();
  const status = ($('#statusFilter').val() || '').trim();
  STATE.filtered = STATE.rows.filter(r => {
    if (status && (r.status || '') !== status) return false;
    if (!q) return true;
    // 匹配用户名、主/备选球员或 userid
    return ((r.username||'').toLowerCase().includes(q)
      || (r.primary_player||'').toLowerCase().includes(q)
      || (r.backup_player||'').toLowerCase().includes(q)
      || (r.userid||'').toLowerCase().includes(q));
  });
  if (STATE.datatable) {
    STATE.datatable.clear().rows.add(rowsToDatatableRows(STATE.filtered)).draw();
  }
  renderStatusChart(STATE.filtered);
  renderPlayerChart(STATE.filtered);
  renderTimeChart(STATE.filtered);
}

// 图表：状态分布（Pie）
function renderStatusChart(rows) {
  const ctx = document.getElementById('statusChart').getContext('2d');
  const counts = rows.reduce((m,r)=>{ const k = r.status||'未知'; m[k]= (m[k]||0)+1; return m; }, {});
  const labels = Object.keys(counts);
  const data = Object.values(counts);
  if (STATE.charts.status) {
    STATE.charts.status.data.labels = labels;
    STATE.charts.status.data.datasets[0].data = data;
    STATE.charts.status.update();
    return;
  }
  STATE.charts.status = new Chart(ctx, {
    type: 'pie',
    data: { labels, datasets: [{ data, backgroundColor: labels.map((_,i)=>`hsl(${(i*60)%360} 70% 60%)`) }] },
    options: { plugins: { legend: { position: 'bottom' } } }
  });
}

// 图表：主选球员 TopN（Bar horizontal）
function renderPlayerChart(rows, topN = 10) {
  const ctx = document.getElementById('playerChart').getContext('2d');
  const map = {};
  rows.forEach(r => { const k = (r.primary_player||'未知'); map[k] = (map[k]||0)+1; });
  const sorted = Object.entries(map).sort((a,b)=>b[1]-a[1]).slice(0, topN);
  const labels = sorted.map(s=>s[0]);
  const data = sorted.map(s=>s[1]);
  if (STATE.charts.player) {
    STATE.charts.player.data.labels = labels;
    STATE.charts.player.data.datasets[0].data = data;
    STATE.charts.player.update();
    return;
  }
  STATE.charts.player = new Chart(ctx, {
    type: 'bar',
    data: { labels, datasets: [{ label: '次数', data, backgroundColor: 'rgba(54,162,235,0.8)' }] },
    options: { indexAxis: 'y', plugins: { legend: { display: false } } }
  });
}

// 图表：按日提交趋势（line）
function renderTimeChart(rows) {
  const ctx = document.getElementById('timeChart').getContext('2d');
  const map = {};
  rows.forEach(r => {
    const t = r.submit_time || r.date || '';
    let d = '未知';
    if (t) {
      const parsed = dayjs(t);
      if (parsed.isValid()) d = parsed.format('YYYY-MM-DD');
      else {
        const m = (t.match(/\d{4}[-\/]\d{1,2}[-\/]\d{1,2}/) || [null])[0];
        d = m || '未知';
      }
    }
    map[d] = (map[d]||0) + 1;
  });
  const known = Object.entries(map).filter(([k])=>k!=='未知').sort((a,b)=>a[0].localeCompare(b[0]));
  const unknown = Object.entries(map).filter(([k])=>k==='未知');
  const entries = known.concat(unknown);
  const labels = entries.map(e=>e[0]);
  const data = entries.map(e=>e[1]);
  if (STATE.charts.time) {
    STATE.charts.time.data.labels = labels;
    STATE.charts.time.data.datasets[0].data = data;
    STATE.charts.time.update();
    return;
  }
  STATE.charts.time = new Chart(ctx, {
    type: 'line',
    data: { labels, datasets: [{ label: '提交数', data, borderColor: 'rgba(255,99,132,0.9)', tension: 0.2 }] },
    options: { plugins: { legend: { display: false } } }
  });
}

// 用户详情页
function renderUserView(userid) {
  const user = STATE.rows.find(r=>String(r.userid) === String(userid));
  if (!user) {
    $('#view').html(`<div class="alert alert-warning">找不到用户 ${escapeHtml(userid)} （可能没有数据）</div><p><a href="#/">返回</a></p>`);
    return;
  }
  // 找到该用户的所有提交历史
  const history = STATE.rows.filter(r => String(r.userid) === String(userid));
  const html = `
    <div class="card">
      <div class="card-header d-flex align-items-center">
        <div>
          <h5 class="mb-0">${escapeHtml(user.username)} <small class="text-muted">(${escapeHtml(user.userid)})</small></h5>
          <div class="text-muted small">主选：${escapeHtml(user.primary_player)} &nbsp; 备选：${escapeHtml(user.backup_player)}</div>
        </div>
        <div class="ms-auto"><a href="#/" class="btn btn-sm btn-outline-secondary">返回</a></div>
      </div>
      <div class="card-body">
        <div class="table-responsive">
          <table class="table">
            <thead><tr><th>日期</th><th>主选</th><th>备选</th><th>状态</th><th>提交时间</th></tr></thead>
            <tbody>
              ${history.map(h=>`<tr>
                <td>${escapeHtml(h.date)}</td>
                <td>${escapeHtml(h.primary_player)}</td>
                <td>${escapeHtml(h.backup_player)}</td>
                <td>${escapeHtml(h.status)}</td>
                <td>${escapeHtml(h.submit_time)}</td>
              </tr>`).join('')}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  `;
  $('#view').html(html);
}

// 按主选球员查看（player view）
function renderPlayerView(playerName) {
  const name = decodeURIComponent(playerName);
  const filtered = STATE.rows.filter(r => (r.primary_player || '').toLowerCase() === (name || '').toLowerCase());
  const html = `
    <div class="card">
      <div class="card-header d-flex align-items-center">
        <div><h5 class="mb-0">主选球员：${escapeHtml(name)} <small class="text-muted">（${filtered.length} 次）</small></h5></div>
        <div class="ms-auto"><a href="#/" class="btn btn-sm btn-outline-secondary">返回</a></div>
      </div>
      <div class="card-body">
        ${filtered.length ? `
        <div class="table-responsive">
          <table class="table table-sm">
            <thead><tr><th>userid</th><th>用户名</th><th>日期</th><th>状态</th><th>提交时间</th></tr></thead>
            <tbody>
              ${filtered.map(r=>`<tr>
                <td>${escapeHtml(r.userid)}</td>
                <td>${escapeHtml(r.username)}</td>
                <td>${escapeHtml(r.date)}</td>
                <td>${escapeHtml(r.status)}</td>
                <td>${escapeHtml(r.submit_time)}</td>
              </tr>`).join('')}
            </tbody>
          </table>
        </div>` : `<div class="alert alert-info">暂无记录</div>`}
      </div>
    </div>
  `;
  $('#view').html(html);
}

// 导出 CSV（当前 filtered）
function exportCsv() {
  const rows = STATE.filtered.length ? STATE.filtered : STATE.rows;
  if (!rows.length) { alert('无数据可导出'); return; }
  const headers = ['userid','username','date','primary_player','backup_player','status','submit_time'];
  const lines = [headers.join(',')];
  rows.forEach(r => {
    const vals = headers.map(h => {
      const v = r[h] ?? '';
      if (typeof v === 'string' && (v.includes(',')||v.includes('"')||v.includes('\n'))) {
        return '"' + v.replace(/"/g,'""') + '"';
      }
      return v;
    });
    lines.push(vals.join(','));
  });
  const blob = new Blob([lines.join('\n')], {type: 'text/csv;charset=utf-8;'});
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a'); a.href = url; a.download = 'survivor_export.csv'; a.click();
  URL.revokeObjectURL(url);
}

// 简单路由
function router() {
  const hash = location.hash || '#/';
  if (hash === '#/' || hash === '') {
    renderHome();
  } else if (hash.startsWith('#/user/')) {
    const id = decodeURIComponent(hash.replace('#/user/',''));
    renderUserView(id);
  } else if (hash.startsWith('#/player/')) {
    const name = decodeURIComponent(hash.replace('#/player/',''));
    renderPlayerView(name);
  } else {
    $('#view').html('<div class="alert alert-danger">未知路由</div>');
  }
}

function escapeHtml(s) {
  return String(s||'').replace(/[&<>"']/g, function(m){ return ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[m]; });
}

// 事件/初始化
$(function() {
  // 加载 sample 数据（默认）
  $('#btnLoadSample').on('click', function() {
    fetch('sample_data.json').then(r=>r.json()).then(j=>{
      STATE.rows = normalizeRows(j);
      location.hash = '#/';
      router();
    }).catch(e=>{
      alert('加载 sample_data.json 失败，请检查 CORS 或使用本地服务器：' + e);
    });
  });

  // 文件上传
  $('#fileInput').on('change', function(e){
    const f = e.target.files[0];
    if (!f) return;
    const reader = new FileReader();
    reader.onload = function(ev) {
      try {
        const j = JSON.parse(ev.target.result);
        STATE.rows = normalizeRows(j);
        location.hash = '#/';
        router();
      } catch(err) { alert('解析 JSON 失败：' + err); }
    };
    reader.readAsText(f, 'utf-8');
  });

  // 导出按钮
  $('#btnExportCsv').on('click', exportCsv);

  // hash change
  $(window).on('hashchange', router);

  // 如果页面首次打开有没有数据，尝试加载 sample
  fetch('sample_data.json').then(r=>{
    if (!r.ok) throw new Error('no sample');
    return r.json();
  }).then(j=>{
    STATE.rows = normalizeRows(j);
    router();
  }).catch(()=>{ $('#view').html('<div class="alert alert-info">请点击 “加载示例” 或 上传 JSON 数据。</div>'); });
});