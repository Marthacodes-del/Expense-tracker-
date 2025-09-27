document.addEventListener("DOMContentLoaded", () => {
  // DOM refs 
  const expenseForm = document.getElementById("expenseForm");
  const expenseTableBody = document.querySelector("#expenseTable tbody");
  const totalAmountEl = document.getElementById("totalAmount");
  const searchInput = document.getElementById("searchInput");
  const startDateInput = document.getElementById("startDate");
  const endDateInput = document.getElementById("endDate");
  const budgetInput = document.getElementById("budgetInput");
  const progressFill = document.getElementById("progressFill");
  const budgetStatus = document.getElementById("budgetStatus");
  const exportBtn = document.getElementById("exportCSV");
  const clearAllBtn = document.getElementById("clearAll");
  const darkModeToggle = document.getElementById("darkModeToggle");
  const currencySelector = document.getElementById("currencySelector");

  const editModal = document.getElementById("editModal");
  const editForm = document.getElementById("editForm");
  const editName = document.getElementById("editName");
  const editAmount = document.getElementById("editAmount");
  const editCategory = document.getElementById("editCategory");
  const closeModal = document.getElementById("closeModal");
  const cancelEdit = document.getElementById("cancelEdit");

  const reportOutput = document.getElementById("reportOutput");
  const generateReportBtn = document.getElementById("generateReport");
  const yearlyReportGrid = document.getElementById("yearlyReportGrid");

  // State & constants 
  let expenses = JSON.parse(localStorage.getItem("expenses")) || [];
  let recurringTemplates = JSON.parse(localStorage.getItem("recurringTemplates")) || [];
  let editingId = null;

  const DEFAULT_CATEGORIES = ["Food","Transport","Shopping","Health","Other"];
  const PIE_COLORS = ["#96e774","#e7da4d","#8374e7","#60a5e7","#e74327","#e7d160","#ef4444"];

  const currencySymbols = { USD: "$", EUR: "€", KES: "KSh", INR: "₹" };
  let currentCurrency = localStorage.getItem("currency") || (currencySelector && currencySelector.value) || "USD";
  if (currencySelector) currencySelector.value = currentCurrency;

  // Chart variable (single instance, updated)
  let expenseChart = null;

  // Helpers 
  const isoToday = () => new Date().toISOString().split("T")[0];

  function saveAll() {
    localStorage.setItem("expenses", JSON.stringify(expenses));
    localStorage.setItem("recurringTemplates", JSON.stringify(recurringTemplates));
  }

  function formatCurrency(num) {
    const sym = currencySymbols[currentCurrency] || currencySymbols.USD;
    const n = Number(num) || 0;
    return `${sym}${n.toFixed(2)}`;
  }

  function makeExpense({ name, amount, category, dateISO, recurring = "none", templateId = null }) {
    const id = Date.now() + Math.floor(Math.random()*9999);
    const dISO = dateISO || isoToday();
    const displayDate = new Date(dISO).toLocaleDateString();
    return { id, name, amount: Number(amount), category, dateISO: dISO, date: displayDate, recurring, templateId };
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, m => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m]));
  }

  // Recurring processing 
  function processRecurringTemplates() {
    if (!Array.isArray(recurringTemplates) || recurringTemplates.length === 0) return;
    const todayISO = isoToday();

    recurringTemplates.forEach(t => {
      const last = t.lastGeneratedISO || t.createdISO || null;
      let shouldGenerate = false;
      if (!last) shouldGenerate = true;
      else {
        const lastD = new Date(last);
        const todayD = new Date(todayISO);
        if (t.interval === "daily") {
          shouldGenerate = (todayD.setHours(0,0,0,0) > lastD.setHours(0,0,0,0));
        } else if (t.interval === "weekly") {
          const diff = Math.floor((todayD - lastD) / (1000*60*60*24));
          shouldGenerate = diff >= 7;
        } else if (t.interval === "monthly") {
          shouldGenerate = (todayD.getMonth() !== lastD.getMonth() || todayD.getFullYear() !== lastD.getFullYear());
        }
      }

      if (shouldGenerate) {
        const e = makeExpense({ name: t.name, amount: t.amount, category: t.category, dateISO: todayISO, recurring: t.interval, templateId: t.templateId });
        expenses.push(e);
        t.lastGeneratedISO = todayISO;
      }
    });

    saveAll();
  }

  // Table render 
  function renderTable(filter = "") {
    // clear
    expenseTableBody.innerHTML = "";

    const startISO = startDateInput.value || "";
    const endISO = endDateInput.value || "";
    const normalized = (filter || "").toLowerCase().trim();

    const list = expenses.filter(exp => {
      const matchesText = exp.name.toLowerCase().includes(normalized) || exp.category.toLowerCase().includes(normalized);
      const expISO = exp.dateISO || (new Date(exp.date).toISOString().split("T")[0]);
      const afterStart = !startISO || expISO >= startISO;
      const beforeEnd = !endISO || expISO <= endISO;
      return matchesText && afterStart && beforeEnd;
    }).sort((a,b)=> new Date(b.dateISO) - new Date(a.dateISO)); // newest first

    list.forEach(exp => {
      const tr = document.createElement("tr");
      tr.innerHTML = `
        <td>${escapeHtml(exp.name)}</td>
        <td>${formatCurrency(exp.amount)}</td>
        <td>${escapeHtml(exp.category)}</td>
        <td>${escapeHtml(exp.date)}</td>
        <td>${exp.recurring && exp.recurring !== "none" ? escapeHtml(exp.recurring) : "—"}</td>
        <td>
          <button class="edit-btn" data-id="${exp.id}">Edit</button>
          <button class="delete-btn" data-id="${exp.id}">Delete</button>
        </td>
      `;
      expenseTableBody.appendChild(tr);
    });

    // total
    const total = list.reduce((s,x)=> s + Number(x.amount), 0);
    totalAmountEl.textContent = formatCurrency(total);

    // budget progress
    const budgetVal = parseFloat(budgetInput.value || 0);
    if (!isNaN(budgetVal) && budgetVal > 0) {
      const pct = Math.min((total / budgetVal) * 100, 100);
      progressFill.style.width = pct + "%";
      progressFill.style.background = total > budgetVal ? "#ef4444" : "#2ebd7f";
      budgetStatus.textContent = total > budgetVal ? `⚠️ Over budget by ${formatCurrency(total - budgetVal)}` : `✅ ${pct.toFixed(1)}% of budget used`;
    } else {
      progressFill.style.width = "0%";
      budgetStatus.textContent = "No budget set";
    }

    updateCategoryChart();
    generateYearlyReport();

    saveAll();
  }

  
  function initCategoryChart() {
    const ctx = document.getElementById("expenseChart").getContext("2d");
    if (expenseChart) expenseChart.destroy();

    expenseChart = new Chart(ctx, {
      type: "pie",
      data: { labels: DEFAULT_CATEGORIES.slice(), datasets: [{ data: [0,0,0,0,0], backgroundColor: PIE_COLORS.slice(0,5) }] },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { position: "bottom", labels: { boxWidth: 12, padding: 8 } },
          tooltip: { callbacks: { label: ctx => `${ctx.label}: ${formatCurrency(ctx.raw)}` } }
        },
        animation: { duration: 350 }
      }
    });
  }

  function updateCategoryChart() {
    if (!expenseChart) { initCategoryChart(); }
    // compute totals for known categories (ensure consistent order)
    const totals = DEFAULT_CATEGORIES.map(cat => expenses.filter(e=> e.category === cat).reduce((s,x)=> s + Number(x.amount),0));
    expenseChart.data.labels = DEFAULT_CATEGORIES.slice();
    expenseChart.data.datasets[0].data = totals;
    expenseChart.update();
  }

  //Yearly report
  function generateYearlyReport() {
    const yearlyTotals = {};
    expenses.forEach(e => {
      const iso = e.dateISO || (new Date(e.date).toISOString().split("T")[0]);
      const year = iso.split("-")[0];
      yearlyTotals[year] = (yearlyTotals[year] || 0) + Number(e.amount);
    });

    yearlyReportGrid.innerHTML = "";
    const years = Object.keys(yearlyTotals).sort((a,b)=> b - a);
    if (years.length === 0) {
      yearlyReportGrid.innerHTML = '<div class="muted">No yearly data yet</div>';
      return;
    }
    years.forEach(y => {
      const div = document.createElement("div");
      div.className = "report-card";
      div.innerHTML = `<h3>${y}</h3><p>${formatCurrency(yearlyTotals[y])}</p>`;
      yearlyReportGrid.appendChild(div);
    });
  }

  // Add / Edit / Delete
  expenseForm.addEventListener("submit", e => {
    e.preventDefault();
    const name = document.getElementById("expenseName").value.trim();
    const amount = parseFloat(document.getElementById("expenseAmount").value);
    const category = document.getElementById("expenseCategory").value;
    const recurring = document.getElementById("expenseRecurring") ? document.getElementById("expenseRecurring").value : "none";

    if (!name || isNaN(amount) || !category) return;

    const exp = makeExpense({ name, amount, category, recurring });
    expenses.push(exp);

    if (recurring && recurring !== "none") {
      const template = { templateId: exp.id, name, amount:Number(amount), category, interval: recurring, createdISO: isoToday(), lastGeneratedISO: isoToday() };
      recurringTemplates.push(template);
    }

    expenseForm.reset();
    renderTable(searchInput.value || (localStorage.getItem("searchText") || ""));
  });

  // Delegated table actions
  expenseTableBody.addEventListener("click", e => {
    const btn = e.target.closest("button");
    if (!btn) return;
    const id = Number(btn.dataset.id);
    if (btn.classList.contains("edit-btn")) {
      const exp = expenses.find(x=> x.id === id);
      if (!exp) return;
      editingId = id;
      editName.value = exp.name;
      editAmount.value = exp.amount;
      editCategory.value = exp.category;
      editModal.setAttribute("aria-hidden", "false");
    }
    if (btn.classList.contains("delete-btn")) {
      if (!confirm("Delete this expense?")) return;
      expenses = expenses.filter(x=> x.id !== id);
      recurringTemplates = recurringTemplates.filter(t => t.templateId !== id);
      saveAll();
      renderTable(searchInput.value);
    }
  });

  // Save edits
  editForm.addEventListener("submit", e => {
    e.preventDefault();
    const exp = expenses.find(x=> x.id === editingId);
    if (!exp) return;
    exp.name = editName.value.trim();
    exp.amount = Number(editAmount.value);
    exp.category = editCategory.value;
    editModal.setAttribute("aria-hidden", "true");
    editingId = null;
    saveAll();
    renderTable(searchInput.value);
  });

  closeModal.addEventListener("click", () => { editModal.setAttribute("aria-hidden","true"); editingId = null; });
  if (cancelEdit) cancelEdit.addEventListener("click", () => { editModal.setAttribute("aria-hidden","true"); editingId = null; });
  window.addEventListener("click", e => { if (e.target === editModal) { editModal.setAttribute("aria-hidden","true"); editingId=null; } });

  //Filters & UI interactions
  searchInput.addEventListener("input", e => { localStorage.setItem("searchText", e.target.value); renderTable(e.target.value); });
  startDateInput.addEventListener("input", e => { localStorage.setItem("startDate", e.target.value); renderTable(searchInput.value); });
  endDateInput.addEventListener("input", e => { localStorage.setItem("endDate", e.target.value); renderTable(searchInput.value); });

  // Budget: save and apply
  const setBudgetInput = (val) => { if (budgetInput) budgetInput.value = val; };
  if (budgetInput) {
    budgetInput.addEventListener("input", e => {
      localStorage.setItem("budget", e.target.value);
      renderTable(searchInput.value);
    });
  }

  // Export CSV
  if (exportBtn) {
    exportBtn.addEventListener("click", () => {
      if (!expenses.length) { alert("No expenses to export."); return; }
      const header = ["Name","Amount","Category","Date","DateISO","Recurring","TemplateId"];
      const rows = expenses.map(e => [e.name, e.amount, e.category, e.date, e.dateISO || "", e.recurring || "none", e.templateId || ""]);
      let csv = header.join(",") + "\n" + rows.map(r => r.map(cell => `"${String(cell).replace(/"/g,'""')}"`).join(",")).join("\n");
      const uri = "data:text/csv;charset=utf-8," + encodeURIComponent(csv);
      const a = document.createElement("a"); a.href = uri; a.download = "expenses.csv"; document.body.appendChild(a); a.click(); a.remove();
    });
  }

  // Clear all
  clearAllBtn.addEventListener("click", () => {
    if (!confirm("Clear ALL expenses and recurring templates? This cannot be undone.")) return;
    expenses = []; recurringTemplates = [];
    saveAll();
    renderTable();
  });

  // Reports generator (text summary)
  if (generateReportBtn) {
    generateReportBtn.addEventListener("click", () => {
      if (!expenses.length) { reportOutput.innerHTML = "<p class='muted'>No data to report.</p>"; return; }
      const catTotals = {}; const monthTotals = {}; const yearTotals = {};
      expenses.forEach(e => {
        catTotals[e.category] = (catTotals[e.category]||0) + Number(e.amount);
        const iso = e.dateISO || (new Date(e.date).toISOString().split("T")[0]);
        const [y,m] = iso.split("-");
        const monthKey = `${m}/${y}`;
        monthTotals[monthKey] = (monthTotals[monthKey]||0) + Number(e.amount);
        yearTotals[y] = (yearTotals[y]||0) + Number(e.amount);
      });
      let html = "<h4>By Category</h4><ul>";
      Object.keys(catTotals).forEach(k => html += `<li>${k}: ${formatCurrency(catTotals[k])}</li>`);
      html += "</ul><h4>By Month</h4><ul>";
      Object.keys(monthTotals).sort().forEach(k => html += `<li>${k}: ${formatCurrency(monthTotals[k])}</li>`);
      html += "</ul><h4>By Year</h4><ul>";
      Object.keys(yearTotals).sort().forEach(k => html += `<li>${k}: ${formatCurrency(yearTotals[k])}</li>`);
      html += "</ul>";
      reportOutput.innerHTML = html;
      document.getElementById("reportCard").style.display = "block";
    });
  }

  // Currency selector
  if (currencySelector) {
    currencySelector.addEventListener("change", e => {
      currentCurrency = e.target.value;
      localStorage.setItem("currency", currentCurrency);
      renderTable(searchInput.value);
    });
  }

  // Dark mode persistence
  (function initDarkMode() {
    const saved = localStorage.getItem("darkMode");
    if (saved === "enabled") {
      document.body.classList.add("dark");
      darkModeToggle.textContent = "☀️ Light";
    } else {
      darkModeToggle.textContent = "🌙 Dark";
    }
    darkModeToggle.addEventListener("click", () => {
      const on = !document.body.classList.contains("dark");
      document.body.classList.toggle("dark", on);
      localStorage.setItem("darkMode", on ? "enabled" : "disabled");
      darkModeToggle.textContent = on ? "☀️ Light" : "🌙 Dark";
    });
  })();

  // Restore saved UI state
  (function restoreSaved() {
    const sd = localStorage.getItem("startDate"); if (sd) startDateInput.value = sd;
    const ed = localStorage.getItem("endDate"); if (ed) endDateInput.value = ed;
    const search = localStorage.getItem("searchText"); if (search) searchInput.value = search;
    const bud = localStorage.getItem("budget"); if (bud) setBudgetInput(bud);
    const cur = localStorage.getItem("currency"); if (cur) { currentCurrency = cur; if (currencySelector) currencySelector.value = cur; }
  })();

  // Kick off recurring process and initial render
  processRecurringTemplates();
  initCategoryChart();
  renderTable(searchInput.value || (localStorage.getItem("searchText") || ""));

}); // DOMContentLoaded
