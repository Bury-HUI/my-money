/* 免登录静态余额台账 — 读取 data.json */
(() => {
  const ACCOUNT_META = {
    微信: { short: "微信", color: "var(--wx)" },
    支付宝: { short: "支付宝", color: "var(--ali)" },
    工商银行: { short: "工商", color: "var(--icbc)" },
    工商VISA: { short: "VISA", color: "var(--visa)" },
    招商万事达: { short: "万事达", color: "var(--master)" },
    农村信用社: { short: "农信", color: "var(--rcu)" },
    中国农业银行: { short: "农行", color: "var(--abc)" },
    现金: { short: "现金", color: "var(--cash)" },
  };

  const els = {
    syncLine: document.getElementById("syncLine"),
    latestDate: document.getElementById("latestDate"),
    totalValue: document.getElementById("totalValue"),
    weekSpend: document.getElementById("weekSpend"),
    filledCount: document.getElementById("filledCount"),
    accountGrid: document.getElementById("accountGrid"),
    ledgerBody: document.getElementById("ledgerBody"),
    ledgerHead: document.getElementById("ledgerHead"),
    dayList: document.getElementById("dayList"),
    emptyHint: document.getElementById("emptyHint"),
    searchInput: document.getElementById("searchInput"),
    btnRefresh: document.getElementById("btnRefresh"),
    yearSelect: document.getElementById("yearSelect"),
    toast: document.getElementById("toast"),
  };

  let state = null;
  let year = null;
  let yearList = [];
  let lastKey = "";
  let toastTimer = null;

  function metaOf(key) {
    return ACCOUNT_META[key] || { short: key, color: "var(--accent)" };
  }

  function money(v) {
    if (v === null || v === undefined || v === "") return "—";
    const n = Number(v);
    if (!Number.isFinite(n)) return "—";
    const abs = Math.abs(n).toLocaleString("zh-CN", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
    return n < 0 ? `-${abs}` : abs;
  }

  function showToast(msg) {
    els.toast.hidden = false;
    els.toast.textContent = msg;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      els.toast.hidden = true;
    }, 2500);
  }

  function accountKeys() {
    return state?.account_keys || Object.keys(ACCOUNT_META);
  }

  function renderYearSelect(years, current) {
    yearList = years || [];
    els.yearSelect.innerHTML = yearList
      .map(
        (y) =>
          `<option value="${y}"${y === year ? " selected" : ""}>${y} 年</option>`
      )
      .join("");
  }

  els.yearSelect.addEventListener("change", () => {
    const y = parseInt(els.yearSelect.value, 10);
    if (!y || y === year) return;
    year = y;
    try {
      localStorage.setItem("balanceYear", String(y));
    } catch (err) { /* 隐私模式下忽略 */ }
    loadYear();
  });

  async function load() {
    try {
      els.syncLine.textContent = "同步中…";
      const res = await fetch("./years.json?t=" + Date.now());
      const manifest = await res.json();
      yearList = manifest.years || [];
      const saved = parseInt(localStorage.getItem("balanceYear"), 10);
      if (!year || !yearList.includes(year)) {
        year = yearList.includes(saved) ? saved
          : yearList.includes(manifest.current) ? manifest.current
          : yearList[0];
      }
      renderYearSelect(yearList, manifest.current);
      await loadYear();
    } catch (e) {
      els.syncLine.textContent = "加载失败，请刷新";
      showToast("无法读取数据文件");
    }
  }

  async function loadYear() {
    try {
      els.syncLine.textContent = `${year} 年 · 同步中…`;
      const res = await fetch(`./data-${year}.json?t=` + Date.now());
      if (!res.ok) throw new Error("http " + res.status);
      state = await res.json();
      lastKey = "";
      render();
      els.syncLine.textContent =
        `${year} 年 · 来自表格 · ` +
        new Date().toLocaleTimeString("zh-CN", { hour12: false });
    } catch (e) {
      els.syncLine.textContent = "加载失败，请刷新";
      showToast(`无法读取 ${year} 年数据`);
    }
  }

  function parseDateKey(s) {
    const m = String(s || "").trim().match(/^(\d+)\.(\d+)$/);
    if (!m) return -1;
    return parseInt(m[1], 10) * 100 + parseInt(m[2], 10);
  }

  // 只填了「现金」一列的行 = 还没开始记这一天（多半是往下拖拽的占位），不算有效记录
  function isMeaningful(r) {
    if (!r || r.total === null || r.total === undefined) return false;
    const acc = r.accounts || {};
    return accountKeys().some((k) => k !== "现金" && acc[k] !== null && acc[k] !== undefined);
  }

  // 头部展示用的「最新一行」：跳过只有现金的行
  function effectiveLatest() {
    const rows = state?.rows || [];
    for (let i = rows.length - 1; i >= 0; i--) {
      if (isMeaningful(rows[i])) return rows[i];
    }
    return null;
  }

  function visibleRows() {
    if (!state?.rows) return [];
    const q = els.searchInput.value.trim().toLowerCase();
    const list = state.rows.filter((r) => {
      if (!isMeaningful(r)) return false;
      if (q && !(r.date || "").toLowerCase().includes(q)) return false;
      return true;
    });
    list.sort((a, b) => parseDateKey(b.date) - parseDateKey(a.date));
    return list;
  }

  function renderHead() {
    els.ledgerHead.innerHTML = [
      `<th class="col-date">日期</th>`,
      ...accountKeys().map((k) => `<th>${metaOf(k).short}</th>`),
      `<th class="col-total">全部</th>`,
      `<th class="col-spend">消费</th>`,
    ].join("");
  }

  function renderSummary() {
    const s = state.summary || {};
    const y = s.year || year;
    // 如果表格里往下拖了占位行，summary 的最新日期可能是假的，用最后一条有效记录兜底
    const last = effectiveLatest();
    const useLast = last && last.row !== s.latest_row;
    const latestDate = useLast ? last.date : s.latest_date;
    const total = useLast ? last.total : s.total;
    const accounts = useLast ? last.accounts : s.accounts || {};
    els.latestDate.textContent = latestDate ? `· ${y} · ${latestDate}` : `· ${y || ""}`;
    els.totalValue.textContent = `¥ ${money(total)}`;
    // 统计也跟着有效记录重算，避免占位行把「已记账天数」和「近 7 日消费」算歪
    const meaningful = (state?.rows || []).filter(isMeaningful);
    const filledCount = meaningful.length || (s.filled_count ?? 0);
    const last7 = meaningful.slice(-7).filter((r) => typeof r.spend === "number");
    const weekSpend = last7.length
      ? last7.reduce((a, r) => a + r.spend, 0)
      : s.week_spend;
    els.weekSpend.textContent = `¥ ${money(weekSpend)}`;
    els.filledCount.textContent = `${filledCount} 天`;
    els.accountGrid.innerHTML = accountKeys()
      .map((k) => {
        const meta = metaOf(k);
        return `<article class="account-chip" style="--dot:${meta.color}">
          <p class="name">${meta.short}</p>
          <p class="val">¥ ${money(accounts[k])}</p>
        </article>`;
      })
      .join("");
  }

  function renderRows() {
    const rows = visibleRows();
    const latestRow = effectiveLatest()?.row;
    const yearEmpty = (state?.summary?.filled_count ?? 0) === 0;
    els.emptyHint.hidden = rows.length > 0;
    els.emptyHint.textContent = yearEmpty ? "这一年还没有记录" : "没有匹配的记录";

    els.ledgerBody.innerHTML = rows
      .map((r) => {
        const cells = accountKeys()
          .map((k) => {
            const v = r.accounts?.[k];
            return `<td class="${v === null || v === undefined ? "muted" : ""}">${money(v)}</td>`;
          })
          .join("");
        const spend =
          r.spend === null || r.spend === undefined
            ? `<td class="muted">—</td>`
            : `<td>${money(r.spend)}</td>`;
        const cls = [r.row === latestRow ? "is-latest" : ""].filter(Boolean).join(" ");
        return `<tr class="${cls}">
          <td class="col-date">${r.date || "—"}</td>
          ${cells}
          <td class="col-total">${money(r.total)}</td>
          ${spend}
        </tr>`;
      })
      .join("");

    els.dayList.innerHTML = rows
      .map((r) => {
        const accs = accountKeys()
          .map((k) => {
            const meta = metaOf(k);
            const v = r.accounts?.[k];
            return `<div class="day-acc has-dot" style="--dot:${meta.color}"><b>${meta.short}</b>${money(v)}</div>`;
          })
          .join("");
        const cls = ["day-card", r.row === latestRow ? "is-latest" : ""].filter(Boolean).join(" ");
        const spendTxt =
          r.spend === null || r.spend === undefined
            ? ""
            : `<span class="day-spend">${money(r.spend)}</span>`;
        return `<article class="${cls}">
          <div class="day-card-top">
            <div class="day-date">${r.date || "—"}</div>
            <div><span class="day-total">${money(r.total)}</span>${spendTxt}</div>
          </div>
          <div class="day-accounts">${accs}</div>
        </article>`;
      })
      .join("");
  }

  function render() {
    if (!state) return;
    const key = JSON.stringify({ m: state.summary, q: els.searchInput.value });
    renderHead();
    renderSummary();
    if (key !== lastKey) {
      renderRows();
      lastKey = key;
    }
  }

  els.searchInput.addEventListener("input", () => {
    lastKey = "";
    render();
  });
  els.btnRefresh.addEventListener("click", () => {
    if (year) loadYear();
    else load();
  });

  load();
})();
