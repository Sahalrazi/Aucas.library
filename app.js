const storageKeys = { members: "campusLibraryMembers", records: "campusLibraryRecords", departments: "campusLibraryDepartments", deleted: "campusLibraryDeleted", books: "campusLibraryBooks", deletedDepartments: "campusLibraryDeletedDepartments" };
const defaultLibraryData = () => ({ members: [], records: [], departments: ["BCA", "BBA", "BCOM", "BSC", "BA English", "Other"], deleted: [], books: [], deletedDepartments: [] });
function readLocalLibraryData() {
  try {
    return {
      members: JSON.parse(localStorage.getItem(storageKeys.members) || "[]"),
      records: JSON.parse(localStorage.getItem(storageKeys.records) || "[]"),
      departments: JSON.parse(localStorage.getItem(storageKeys.departments) || '["BCA","BBA","BCOM","BSC","BA English","Other"]'),
      deleted: JSON.parse(localStorage.getItem(storageKeys.deleted) || "[]"),
      books: JSON.parse(localStorage.getItem(storageKeys.books) || "[]"),
      deletedDepartments: JSON.parse(localStorage.getItem(storageKeys.deletedDepartments) || "[]")
    };
  } catch {
    return defaultLibraryData();
  }
}
const state = {
  ...readLocalLibraryData(),
  page: "home",
  deptFilter: "",
  search: "",
  pendingIssue: null,
  reportDate: "",
  reportDept: "",
  reportStatus: "all",
  reportPeriod: "all",
  reportStart: "",
  reportEnd: ""
};

const root = document.getElementById("pageRoot");
const personModal = document.getElementById("personModal");
const personForm = document.getElementById("personForm");
const photoInput = document.getElementById("photoInput");
let photoData = "";
let saveQueue = Promise.resolve();
const privatePhotoUrls = new Map();
const privatePhotoRequests = new Map();

function currentLibraryData() {
  return { members: state.members, records: state.records, departments: state.departments, deleted: state.deleted, books: state.books, deletedDepartments: state.deletedDepartments };
}

function cacheLibraryData(data) {
  try {
    localStorage.setItem(storageKeys.members, JSON.stringify(data.members));
    localStorage.setItem(storageKeys.records, JSON.stringify(data.records));
    localStorage.setItem(storageKeys.departments, JSON.stringify(data.departments));
    localStorage.setItem(storageKeys.deleted, JSON.stringify(data.deleted));
    localStorage.setItem(storageKeys.books, JSON.stringify(data.books));
    localStorage.setItem(storageKeys.deletedDepartments, JSON.stringify(data.deletedDepartments));
  } catch {
    showToast("Local cache is full; cloud save will still be attempted.");
  }
}

async function apiRequest(path, options = {}) {
  const token = sessionStorage.getItem("campusLibraryToken");
  const response = await fetch(path, {
    ...options,
    headers: {
      ...(options.body ? { "Content-Type": "application/json" } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...options.headers
    },
    cache: "no-store"
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || `Request failed (${response.status})`);
  return result;
}

async function uploadPhoto(dataUrl) {
  const result = await apiRequest("/api/photo", { method: "POST", body: JSON.stringify({ photo: dataUrl }) });
  return result.pathname;
}

function loadPrivatePhoto(pathname) {
  if (privatePhotoUrls.has(pathname)) return Promise.resolve(privatePhotoUrls.get(pathname));
  if (privatePhotoRequests.has(pathname)) return privatePhotoRequests.get(pathname);

  const request = (async () => {
    const token = sessionStorage.getItem("campusLibraryToken");
    if (!token) throw new Error("Please sign in again to view photos.");
    const response = await fetch(`/api/photo?pathname=${encodeURIComponent(pathname)}`, {
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store"
    });
    if (!response.ok) {
      const result = await response.json().catch(() => ({}));
      throw new Error(result.error || `Photo request failed (${response.status})`);
    }
    const objectUrl = URL.createObjectURL(await response.blob());
    privatePhotoUrls.set(pathname, objectUrl);
    document.querySelectorAll("img[data-private-photo]").forEach(image => {
      if (image.dataset.privatePhoto === pathname) image.src = objectUrl;
    });
    return objectUrl;
  })().finally(() => privatePhotoRequests.delete(pathname));

  privatePhotoRequests.set(pathname, request);
  return request;
}

function hydratePrivatePhotos(container = document) {
  container.querySelectorAll("img[data-private-photo]").forEach(image => {
    const pathname = image.dataset.privatePhoto;
    const objectUrl = privatePhotoUrls.get(pathname);
    if (objectUrl) {
      image.src = objectUrl;
    } else {
      loadPrivatePhoto(pathname).catch(error => showToast(`Photo could not be loaded: ${error.message}`));
    }
  });
}

async function saveData() {
  const snapshot = structuredClone(currentLibraryData());
  updateReminderCount();
  saveQueue = saveQueue.catch(() => {}).then(async () => {
    await apiRequest("/api/library", { method: "PUT", body: JSON.stringify({ data: snapshot }) });
  });
  try {
    await saveQueue;
    cacheLibraryData(snapshot);
    return true;
  } catch (error) {
    showToast(`Cloud save failed: ${error.message}`);
    return false;
  }
}

async function loadCloudData() {
  const cached = currentLibraryData();
  const hasLibraryData = cached.members.length > 0 || cached.records.length > 0 || cached.deleted.length > 0;
  const hasCustomDepartments = JSON.stringify(cached.departments) !== JSON.stringify(defaultLibraryData().departments);
  const hadCachedData = hasLibraryData || hasCustomDepartments;
  const result = await apiRequest("/api/library");
  if (result.data) {
    state.members = result.data.members || [];
    state.records = result.data.records || [];
    state.departments = result.data.departments || defaultLibraryData().departments;
    state.deleted = result.data.deleted || [];
    state.books = result.data.books || [];
    state.deletedDepartments = result.data.deletedDepartments || [];
    cacheLibraryData(currentLibraryData());
    return;
  }
  if (!hadCachedData) {
    Object.assign(state, defaultLibraryData());
    return;
  }
  const initialData = cached;
  for (const member of [...initialData.members, ...initialData.deleted]) {
    if (member.photo?.startsWith("data:image/")) member.photo = await uploadPhoto(member.photo);
  }
  state.members = initialData.members;
  state.records = initialData.records;
  state.departments = initialData.departments;
  state.deleted = initialData.deleted;
  state.books = initialData.books || [];
  state.deletedDepartments = initialData.deletedDepartments || [];
  if (!await saveData()) throw new Error("Could not migrate local library data to the cloud.");
}

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, char => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" }[char]));
}

function initials(name) {
  return name.split(" ").map(part => part[0]).join("").slice(0, 2).toUpperCase();
}

function avatar(member) {
  return member.photo
    ? `<div class="member-avatar"><img data-private-photo="${escapeHtml(member.photo)}" alt=""></div>`
    : `<div class="member-avatar">${escapeHtml(initials(member.name))}</div>`;
}

function formatDate(date) {
  if (!date) return "-";
  return new Intl.DateTimeFormat("en-IN", { day: "2-digit", month: "short", year: "numeric" }).format(new Date(`${date}T00:00:00`));
}

function statusFor(record) {
  if (record.returned) return { label: "Returned", className: "returned" };
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const due = new Date(`${record.dueDate}T00:00:00`);
  if (due < today) return { label: "Overdue", className: "overdue" };
  if (due.getTime() === today.getTime()) return { label: "Due Today", className: "due-today" };
  return { label: "Issued", className: "issued" };
}

function personName(record) {
  return state.members.find(member => member.id === record.memberId)?.name || "Unknown member";
}

function icon(name) {
  const icons = {
    users:'<svg viewBox="0 0 24 24"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm7-2 2 2 4-4"/></svg>',
    book:'<svg viewBox="0 0 24 24"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20V4H6.5A2.5 2.5 0 0 0 4 6.5v13Zm0 0A2.5 2.5 0 0 0 6.5 22H20v-5M8 4v13"/></svg>',
    return:'<svg viewBox="0 0 24 24"><path d="M9 14 4 9l5-5M4 9h10a6 6 0 0 1 6 6v4"/></svg>',
    warning:'<svg viewBox="0 0 24 24"><path d="M12 9v4M12 17v.1M10.3 3.6 2.6 17a2 2 0 0 0 1.7 3h15.4a2 2 0 0 0 1.7-3L13.7 3.6a2 2 0 0 0-3.4 0Z"/></svg>',
    plus:'<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>'
  };
  return icons[name] || "";
}

function renderHome() {
  const activeCount = state.records.filter(record => !record.returned).length;
  const overdueCount = state.records.filter(record => !record.returned && statusFor(record).className === "overdue").length;
  const recent = [...state.records].reverse().slice(0, 5);
  const totalBooks = state.books.reduce((sum, book) => sum + Number(book.copies || 0), 0);
  const availableBooks = Math.max(0, totalBooks - activeCount);
  root.innerHTML = `
    <div class="page-header"><div><h1>Dashboard</h1><p>Here is today's library overview.</p></div><button class="button primary" data-open-person="student">${icon("plus")} Add Student</button></div>
    <section class="stats-grid">
      <article class="stat-card"><div class="stat-card-top"><div class="stat-icon">${icon("users")}</div><span class="trend">Active members</span></div><strong>${state.members.length}</strong><span>Total Members</span></article>
      <button class="stat-card stat-card-button" data-open-book-catalog><div class="stat-card-top"><div class="stat-icon green">${icon("book")}</div><span class="trend">Manage catalog</span></div><strong>${availableBooks}</strong><span>${totalBooks} Books in Library</span></button>
      <article class="stat-card"><div class="stat-card-top"><div class="stat-icon orange">${icon("return")}</div><span class="trend">In circulation</span></div><strong>${activeCount}</strong><span>Books Issued</span></article>
      <article class="stat-card"><div class="stat-card-top"><div class="stat-icon red">${icon("warning")}</div><span class="trend">Needs follow-up</span></div><strong>${overdueCount}</strong><span>Overdue Books</span></article>
    </section>
    <section class="dashboard-grid">
      <article class="panel"><div class="panel-header"><h2>Recent Transactions</h2><button data-page-link="records">View all</button></div><div class="table-wrap">${renderTransactions(recent)}</div></article>
      <article class="panel"><div class="panel-header"><h2>Quick Actions</h2></div><div class="quick-actions">
        <button class="quick-action" data-open-person="student">${icon("users")}<strong>Add Student</strong></button>
        <button class="quick-action" data-open-person="teacher">${icon("users")}<strong>Add Teacher</strong></button>
        <button class="quick-action" data-page-link="books">${icon("book")}<strong>Issue Book</strong></button>
        <button class="quick-action" data-page-link="records">${icon("return")}<strong>View Reports</strong></button>
      </div></article>
    </section>`;
}

function renderDashboard() {
  const deptCounts = state.departments.map(department => ({
    department,
    count: state.members.filter(member => member.type === "student" && member.department === department).length
  })).filter(item => item.count > 0);
  const active = state.records.filter(record => !record.returned).length;
  const returned = state.records.filter(record => record.returned).length;
  const overdue = state.records.filter(record => !record.returned && statusFor(record).className === "overdue").length;
  const max = Math.max(...deptCounts.map(item => item.count), 1);
  const recent = [...state.records].reverse().slice(0, 5);
  const issuedSeries = Array.from({ length: 7 }, (_, index) => {
    const date = new Date();
    date.setDate(date.getDate() - (6 - index));
    const key = date.toISOString().slice(0, 10);
    return state.records.filter(record => record.issueDate === key).length;
  });
  const lineMax = Math.max(...issuedSeries, 1);
  const points = issuedSeries.map((value, index) => {
    const x = 42 + index * 72;
    const y = 180 - (value / lineMax) * 140;
    return `${x},${y}`;
  }).join(" ");
  const areaPoints = `42,180 ${points} 474,180`;
  root.innerHTML = `
    <div class="page-header"><div><h1>Analytics Dashboard</h1><p>Library performance and department activity.</p></div><span class="live-chip"><i></i> Live overview</span></div>
    <section class="stats-grid">
      <article class="stat-card"><div class="stat-card-top"><div class="stat-icon">${icon("users")}</div><span class="trend">Registered</span></div><strong>${state.members.length}</strong><span>Total Members</span></article>
      <article class="stat-card"><div class="stat-card-top"><div class="stat-icon orange">${icon("book")}</div><span class="trend">In circulation</span></div><strong>${active}</strong><span>Active Issues</span></article>
      <article class="stat-card"><div class="stat-card-top"><div class="stat-icon green">${icon("return")}</div><span class="trend">Completed</span></div><strong>${returned}</strong><span>Returned Books</span></article>
      <article class="stat-card"><div class="stat-card-top"><div class="stat-icon red">${icon("warning")}</div><span class="trend">Attention</span></div><strong>${overdue}</strong><span>Overdue Books</span></article>
    </section>
    <section class="analytics-grid">
      <article class="panel chart-panel"><div class="panel-header"><h2>Students by Department</h2><span class="chart-total">${deptCounts.reduce((sum, item) => sum + item.count, 0)} students</span></div><div class="bar-chart">${deptCounts.map(item => `<div class="bar-row"><span>${escapeHtml(item.department)}</span><div class="bar-track"><div class="bar-fill" style="width:${Math.max(12, item.count / max * 100)}%"></div></div><strong>${item.count}</strong></div>`).join("")}</div></article>
      <article class="panel chart-panel"><div class="panel-header"><h2>Book Status</h2></div><div class="donut-wrap"><div class="donut" style="--active:${active};--returned:${returned};--overdue:${overdue}"><div><strong>${state.records.length}</strong><span>Total</span></div></div><div class="chart-legend"><span><i class="legend-active"></i>Issued <strong>${active}</strong></span><span><i class="legend-returned"></i>Returned <strong>${returned}</strong></span><span><i class="legend-overdue"></i>Overdue <strong>${overdue}</strong></span></div></div></article>
    </section>
    <section class="dashboard-grid dashboard-analytics-bottom">
      <article class="panel line-chart-panel"><div class="panel-header"><h2>Issue Activity</h2><span class="chart-total">Last 7 days</span></div><div class="line-chart"><svg viewBox="0 0 516 210" role="img" aria-label="Issued books over the last seven days"><defs><linearGradient id="lineFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#5b69d9" stop-opacity=".28"/><stop offset="100%" stop-color="#5b69d9" stop-opacity="0"/></linearGradient></defs><g class="line-grid"><path d="M42 40H474M42 86H474M42 132H474M42 180H474"/></g><polygon class="line-area" points="${areaPoints}" fill="url(#lineFill)"/><polyline class="line-path" points="${points}" fill="none" stroke="#5b69d9" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>${issuedSeries.map((value,index) => { const x=42+index*72; const y=180-(value/lineMax)*140; return `<circle class="line-point" cx="${x}" cy="${y}" r="5"><title>${value} books</title></circle>`; }).join("")}</svg><div class="line-labels">${issuedSeries.map((_,index)=>{const date=new Date();date.setDate(date.getDate()-(6-index));return `<span>${date.toLocaleDateString("en-IN",{weekday:"short"})}</span>`;}).join("")}</div></div></article>
      <article class="panel"><div class="panel-header"><h2>Recent Transactions</h2><button data-page-link="records">View all</button></div><div class="table-wrap">${renderTransactions(recent)}</div></article>
    </section>`;
}

function renderTransactions(records) {
  if (!records.length) return `<div class="empty-state"><strong>No transactions yet</strong>Issued books will appear here.</div>`;
  return `<table><thead><tr><th>Member</th><th>Book</th><th>Issued</th><th>Due date</th><th>Status</th></tr></thead><tbody>${records.map(record => {
    const member = state.members.find(item => item.id === record.memberId);
    if (!member) return "";
    const status = statusFor(record);
    return `<tr><td><div class="member-cell">${avatar(member)}<div><strong>${escapeHtml(member.name)}</strong><small>${escapeHtml(member.department)} · ${escapeHtml(member.type)}</small></div></div></td><td>${escapeHtml(record.book)}</td><td>${formatDate(record.issueDate)}</td><td>${formatDate(record.dueDate)}</td><td><span class="status ${status.className}">${status.label}</span></td></tr>`;
  }).join("")}</tbody></table>`;
}

function renderPeople(type) {
  const isStudent = type === "student";
  const title = isStudent ? "Students" : "Teachers";
  const members = state.members.filter(member => member.type === type).filter(member =>
    (isStudent ? Boolean(state.deptFilter) && member.department === state.deptFilter : !state.deptFilter || member.department === state.deptFilter) &&
    (!state.search || `${member.name} ${member.department} ${member.phone}`.toLowerCase().includes(state.search))
  );
  const departments = state.departments;
  root.innerHTML = `
    <div class="page-header"><div><h1>${title}</h1><p>${isStudent && !state.deptFilter ? "Select a department to view members." : `${members.length} ${isStudent ? "students" : "teachers"} in the library system.`}</p></div><div class="header-actions"><button class="button secondary" id="openRecycleBin">Recycle Bin (${state.deleted.length})</button><button class="button primary" data-open-person="${type}">${icon("plus")} Add ${isStudent ? "Student" : "Teacher"}</button></div></div>
    <div class="toolbar"><div class="filters"><select class="filter-select" id="departmentFilter"><option value="" ${!state.deptFilter ? "selected":""}>Select Department</option>${departments.map(dept => `<option ${state.deptFilter === dept ? "selected":""}>${escapeHtml(dept)}</option>`).join("")}</select><button type="button" class="button secondary manage-departments" id="manageDepartments">+ Add Department</button></div></div>
    ${members.length ? `<div class="person-grid">${members.map(member => `
      <article class="person-card">${avatar(member)}<h3>${escapeHtml(member.name)}</h3><p>${escapeHtml(member.department)}${member.year ? ` · ${escapeHtml(member.year)}` : ""}</p><div class="person-phone">+${escapeHtml(member.phone)}</div><div class="card-actions"><button class="small-button" data-view-member="${member.id}">View details</button><button class="small-button whatsapp" data-whatsapp="${member.id}">WhatsApp</button><button class="small-button danger-text" data-delete-member="${member.id}">Delete</button></div></article>
    `).join("")}</div>` : `<div class="panel empty-state"><strong>${isStudent && !state.deptFilter ? "Select a department" : "No members found"}</strong>${isStudent && !state.deptFilter ? "Choose BCA, BBA or another department to view students." : `Add a ${isStudent ? "student" : "teacher"} or change the department filter.`}</div>`}`;
}

function renderBooks() {
  const memberType = document.getElementById("memberTypeFilter")?.value || "";
  root.innerHTML = `
    <div class="page-header"><div><h1>Issue a Book</h1><p>Assign a book and set the return date.</p></div></div>
    <section class="issue-layout">
      <form class="panel issue-form" id="issueForm">
        <h2>Issue details</h2>
        <div class="form-grid">
          <label class="field full"><span>Member type</span><select id="memberTypeFilter"><option value="">All members</option><option value="student" ${memberType === "student" ? "selected" : ""}>Student</option><option value="teacher" ${memberType === "teacher" ? "selected" : ""}>Teacher</option></select></label>
          <label class="field full"><span>Department</span><select id="issueDepartment"><option value="">Select department</option>${state.departments.map(dept => `<option>${escapeHtml(dept)}</option>`).join("")}</select></label>
          <label class="field full"><span>Select member</span><select name="memberId" id="memberSelect" required><option value="">Choose department first</option></select></label>
          <label class="field full"><span>Book name</span><input name="book" list="catalogBooks" required placeholder="Enter the book title" /><datalist id="catalogBooks">${state.books.map(book => `<option value="${escapeHtml(book.name)}"></option>`).join("")}</datalist></label>
          <label class="field"><span>Issued date</span><input name="issueDate" type="date" required /></label>
          <label class="field"><span>Return date</span><input name="dueDate" type="date" required /></label>
        </div>
        <div class="modal-actions"><button type="reset" class="button secondary">Clear</button><button type="submit" class="button primary">Issue Book</button></div>
      </form>
      <aside class="panel member-preview" id="memberPreview"><div class="empty-state"><strong>Select a member</strong>Their details will appear here.</div></aside>
    </section>`;
  const today = new Date().toISOString().slice(0,10);
  const due = new Date(); due.setDate(due.getDate() + 14);
  document.querySelector('[name="issueDate"]').value = today;
  document.querySelector('[name="dueDate"]').value = due.toISOString().slice(0,10);
}

function updateMemberPreview() {
  const select = document.getElementById("memberSelect");
  const preview = document.getElementById("memberPreview");
  if (!select || !preview) return;
  const member = state.members.find(item => item.id === select.value);
  if (!member) { preview.innerHTML = `<div class="empty-state"><strong>Select a member</strong>Their details will appear here.</div>`; return; }
  const pendingRecord = state.pendingIssue ? state.records.find(record => record.id === state.pendingIssue) : null;
  const whatsappButton = pendingRecord
    ? `<button class="button primary" style="width:100%;margin-top:16px" data-send-issued-whatsapp="${pendingRecord.id}">Send to WhatsApp</button>`
    : `<button class="button secondary" style="width:100%;margin-top:16px" data-preview-whatsapp="${member.id}">Send WhatsApp Message</button>`;
  preview.innerHTML = `${avatar(member)}<h3>${escapeHtml(member.name)}</h3><p>${escapeHtml(member.type)} · ${escapeHtml(member.department)}</p><div class="preview-info"><div class="preview-row"><span>Phone</span><strong>+${escapeHtml(member.phone)}</strong></div><div class="preview-row"><span>Department</span><strong>${escapeHtml(member.department)}</strong></div><div class="preview-row"><span>Year</span><strong>${escapeHtml(member.year || "Faculty")}</strong></div></div>${whatsappButton}`;
}

function refreshIssueMembers() {
  const type = document.getElementById("memberTypeFilter")?.value || "";
  const department = document.getElementById("issueDepartment")?.value || "";
  const select = document.getElementById("memberSelect");
  if (!select) return;
  const options = state.members.filter(member =>
    (!type || member.type === type) &&
    (!department || member.department === department)
  );
  select.innerHTML = `<option value="">Choose a member</option>${options.map(member => `<option value="${member.id}">${escapeHtml(member.name)} — ${escapeHtml(member.year || "Faculty")}</option>`).join("")}`;
  updateMemberPreview();
}

function reportDateRange() {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const format = date => date.toISOString().slice(0, 10);
  if (state.reportPeriod === "today") return { start: format(today), end: format(today) };
  if (state.reportPeriod === "week") {
    const start = new Date(today);
    start.setDate(today.getDate() - ((today.getDay() + 6) % 7));
    return { start: format(start), end: format(today) };
  }
  if (state.reportPeriod === "month") {
    const start = new Date(today.getFullYear(), today.getMonth(), 1);
    return { start: format(start), end: format(today) };
  }
  if (state.reportPeriod === "custom") {
    return { start: state.reportStart, end: state.reportEnd };
  }
  return { start: "", end: "" };
}

function recordInReportPeriod(record, status = state.reportStatus) {
  const range = reportDateRange();
  if (range.start && (!range.end || range.start > range.end)) return false;
  if (!range.start) return true;
  let date = record.issueDate;
  if (status === "returned") date = record.returnedDate;
  if (status === "all") {
    const dates = [record.issueDate, record.returnedDate].filter(Boolean);
    return dates.some(item => !range.end ? item >= range.start : item >= range.start && item <= range.end);
  }
  if (!date) return false;
  return range.end ? date >= range.start && date <= range.end : date >= range.start;
}

function filteredReportRecords() {
  return state.records.filter(record => {
    const member = state.members.find(item => item.id === record.memberId);
    if (!member) return false;
    if (state.reportDept && member.department !== state.reportDept) return false;
    if (state.reportStatus === "returned" && !record.returned) return false;
    if (!recordInReportPeriod(record)) return false;
    return true;
  }).slice().reverse();
}

function renderRecords() {
  let records = filteredReportRecords().filter(record =>
    !state.search || `${personName(record)} ${record.book}`.toLowerCase().includes(state.search)
  );
  if (state.reportStatus === "issued") records = records.filter(record => Boolean(record.issueDate));
  if (state.reportStatus === "returned") records = records.filter(record => record.returned);
  const issuedCount = state.records.filter(record =>
    (!state.reportDept || state.members.find(member => member.id === record.memberId)?.department === state.reportDept) &&
    recordInReportPeriod(record, "issued")
  ).length;
  const returnedCount = state.records.filter(record =>
    record.returned &&
    (!state.reportDept || state.members.find(member => member.id === record.memberId)?.department === state.reportDept) &&
    recordInReportPeriod(record, "returned")
  ).length;
  const overdueCount = state.records.filter(record =>
    !record.returned &&
    (!state.reportDept || state.members.find(member => member.id === record.memberId)?.department === state.reportDept) &&
    statusFor(record).className === "overdue"
  ).length;
  root.innerHTML = `
    <div class="page-header"><div><h1>Library Records</h1><p>Issued, returned and due book report.</p></div><button class="button primary" id="downloadReportPdf">${icon("book")} Download PDF</button></div>
    <section class="report-stats">
      <article><span>Books Issued</span><strong>${issuedCount}</strong><small>Selected period</small></article>
      <article><span>Books Returned</span><strong>${returnedCount}</strong><small>Selected period</small></article>
      <article><span>Overdue Books</span><strong>${overdueCount}</strong><small>Needs follow-up</small></article>
    </section>
    <div class="toolbar report-toolbar"><div class="filters">
      <select class="filter-select" id="recordPeriodFilter"><option value="all" ${state.reportPeriod === "all" ? "selected" : ""}>All Time</option><option value="today" ${state.reportPeriod === "today" ? "selected" : ""}>Today</option><option value="week" ${state.reportPeriod === "week" ? "selected" : ""}>This Week</option><option value="month" ${state.reportPeriod === "month" ? "selected" : ""}>This Month</option><option value="custom" ${state.reportPeriod === "custom" ? "selected" : ""}>Custom Range</option></select>
      ${state.reportPeriod === "custom" ? `<input class="filter-select" id="reportStartDate" type="date" value="${escapeHtml(state.reportStart)}" aria-label="Start date" /><input class="filter-select" id="reportEndDate" type="date" value="${escapeHtml(state.reportEnd)}" aria-label="End date" />` : ""}
      <select class="filter-select" id="recordStatusFilter"><option value="all" ${state.reportStatus === "all" ? "selected" : ""}>All Records</option><option value="issued" ${state.reportStatus === "issued" ? "selected" : ""}>Issued</option><option value="returned" ${state.reportStatus === "returned" ? "selected" : ""}>Returned</option></select>
      <select class="filter-select" id="recordDepartmentFilter"><option value="">All Departments</option>${state.departments.map(dept => `<option ${state.reportDept === dept ? "selected" : ""}>${escapeHtml(dept)}</option>`).join("")}</select>
    </div></div>
    <article class="panel"><div class="table-wrap">${renderRecordTable(records)}</div></article>`;
}

function renderRecordTable(records) {
  if (!records.length) return `<div class="empty-state"><strong>No records found</strong>Try another search or status.</div>`;
  return `<table><thead><tr><th>Member</th><th>Book</th><th>Issue date</th><th>Due date</th><th>Status</th><th>Action</th><th>Reminder</th></tr></thead><tbody>${records.map(record => {
    const member = state.members.find(item => item.id === record.memberId);
    if (!member) return "";
    const status = statusFor(record);
    const reminderButton = record.returned
      ? `<span class="reminder-none">Completed</span>`
      : status.className === "due-today"
        ? `<button class="reminder-button due-now" data-remind="${record.id}">Due Today</button>`
        : status.className === "overdue"
          ? `<button class="reminder-button overdue" data-remind="${record.id}">Overdue Reminder</button>`
          : `<button class="reminder-button" data-remind="${record.id}">WhatsApp</button>`;
    const activeMemberBooks = state.records.filter(item => item.memberId === member.id && !item.returned).length;
    const action = record.returned
      ? ""
      : activeMemberBooks > 1
        ? `<button class="small-button" data-return="${record.id}">Return this book</button><button class="small-button" data-return-all="${member.id}">Return all</button>`
        : `<button class="small-button" data-return="${record.id}">Mark returned</button>`;
    return `<tr><td><div class="member-cell">${avatar(member)}<div><strong>${escapeHtml(member.name)}</strong><small>${escapeHtml(member.phone)}</small></div></div></td><td>${escapeHtml(record.book)}</td><td>${formatDate(record.issueDate)}</td><td>${formatDate(record.dueDate)}</td><td><span class="status ${status.className}">${status.label}</span></td><td>${action}</td><td>${reminderButton}</td></tr>`;
  }).join("")}</tbody></table>`;
}

async function downloadReportPdf() {
  if (!window.jspdf) { showToast("PDF library could not be loaded"); return; }
  const { jsPDF } = window.jspdf;
  const pdf = new jsPDF({ unit: "pt", format: "a4" });
  const pageWidth = pdf.internal.pageSize.getWidth();

  try {
    const response = await fetch("assets/aucas-library-logo-transparent.png");
    const blob = await response.blob();
    const base64 = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
    pdf.addImage(base64, "PNG", 36, 28, 180, 68);
  } catch (_) {}

  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(18);
  pdf.setTextColor(23, 32, 51);
  pdf.text(reportType, pageWidth - 36, 58, { align: "right" });
  pdf.setFont("helvetica", "normal");
  pdf.setFontSize(9);
  pdf.setTextColor(110, 119, 137);
  pdf.text(`Period: ${periodLabel}`, pageWidth - 36, 76, { align: "right" });
  pdf.text(state.reportDept ? `Department: ${state.reportDept}` : "Department: All Departments", pageWidth - 36, 90, { align: "right" });

  let records = filteredReportRecords();
  if (state.reportStatus === "issued") records = records.filter(record => Boolean(record.issueDate));
  if (state.reportStatus === "returned") records = records.filter(record => record.returned);
  const range = reportDateRange();
  const periodLabel = state.reportPeriod === "all" ? "All dates" : state.reportPeriod === "custom"
    ? `${range.start ? formatDate(range.start) : "Start"} - ${range.end ? formatDate(range.end) : "End"}`
    : state.reportPeriod === "today" ? "Today" : state.reportPeriod === "week" ? "This week" : "This month";
  const reportType = state.reportStatus === "issued" ? "Issued Books Report" : state.reportStatus === "returned" ? "Returned Books Report" : "Library Records Report";
  const issued = records.filter(record => Boolean(record.issueDate)).length;
  const returned = records.filter(record => record.returned).length;
  const due = records.filter(record => !record.returned).length;

  pdf.setDrawColor(231, 235, 242);
  pdf.roundedRect(36, 112, pageWidth - 72, 58, 8, 8, "S");
  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(14);
  pdf.setTextColor(91, 105, 217);
  pdf.text(String(issued), 78, 145);
  pdf.text(String(returned), pageWidth / 2 - 8, 145);
  pdf.text(String(due), pageWidth - 78, 145);
  pdf.setFont("helvetica", "normal");
  pdf.setFontSize(8);
  pdf.setTextColor(110, 119, 137);
  pdf.text("BOOKS ISSUED", 78, 158);
  pdf.text("BOOKS RETURNED", pageWidth / 2 - 8, 158);
  pdf.text("BOOKS DUE", pageWidth - 78, 158);

  const startY = 192;
  pdf.setFillColor(245, 247, 251);
  pdf.rect(36, startY, pageWidth - 72, 26, "F");
  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(8);
  pdf.setTextColor(90, 99, 119);
  pdf.text("MEMBER", 46, startY + 17);
  pdf.text("BOOK", 190, startY + 17);
  pdf.text("ISSUE", 360, startY + 17);
  pdf.text("RETURN", 435, startY + 17);
  pdf.text("STATUS", 505, startY + 17);

  let y = startY + 42;
  pdf.setFont("helvetica", "normal");
  pdf.setFontSize(8);
  records.forEach(record => {
    if (y > 760) {
      pdf.addPage();
      y = 36;
    }
    const member = state.members.find(item => item.id === record.memberId);
    if (!member) return;
    const status = statusFor(record).label;
    pdf.setTextColor(23, 32, 51);
    pdf.text(member.name.slice(0, 24), 46, y);
    pdf.text(record.book.slice(0, 24), 190, y);
    pdf.text(formatDate(record.issueDate), 360, y);
    pdf.text(formatDate(record.dueDate), 435, y);
    pdf.setTextColor(status === "Overdue" ? 217 : 91, status === "Overdue" ? 95 : 105, status === "Overdue" ? 99 : 217);
    pdf.text(status, 505, y);
    pdf.setDrawColor(235, 239, 245);
    pdf.line(36, y + 10, pageWidth - 36, y + 10);
    y += 28;
  });
  pdf.save(`AUCAS_Library_Report_${state.reportDate || "All"}${state.reportDept ? `_${state.reportDept}` : ""}.pdf`);
  showToast("PDF report downloaded");
}

function renderAbout() {
  root.innerHTML = `<div class="page-header"><div><h1>About Us</h1><p>Campus Library Management System</p></div></div><article class="panel about-card"><h2>Smart, simple library operations</h2><p>Campus Library helps colleges manage student and teacher memberships, issue books, track due dates, and send timely WhatsApp reminders from one easy dashboard.</p><div class="feature-list"><div class="feature"><strong>Member Management</strong><span>Add departments, years, photos, and phone numbers.</span></div><div class="feature"><strong>Book Tracking</strong><span>Issue, return, and monitor every circulation record.</span></div><div class="feature"><strong>Smart Reminders</strong><span>Send direct WhatsApp messages for due and overdue books.</span></div></div></article>`;
}

function renderDepartments() {
  const departmentCards = state.departments.map((department, index) => {
    const studentCount = state.members.filter(member => member.type === "student" && member.department === department).length;
    const teacherCount = state.members.filter(member => member.type === "teacher" && member.department === department).length;
    return `<article class="department-card">
      <div class="department-card-top">
        <div class="department-icon">${escapeHtml(department).slice(0, 2).toUpperCase()}</div>
        <button class="department-delete" data-delete-department="${escapeHtml(department)}" aria-label="Delete ${escapeHtml(department)}" title="Delete department">
          <svg viewBox="0 0 24 24"><path d="M4 7h16M9 7V4h6v3m-8 0 1 13h8l1-13M10 11v5M14 11v5"/></svg>
        </button>
      </div>
      <h2>${escapeHtml(department)}</h2>
      <p>Department ${String(index + 1).padStart(2, "0")}</p>
      <div class="department-counts"><span><strong>${studentCount}</strong> Students</span><span><strong>${teacherCount}</strong> Teachers</span></div>
    </article>`;
  }).join("");

  root.innerHTML = `
    <div class="page-header"><div><h1>Departments</h1><p>Add and manage departments used across the library.</p></div></div>
    <section class="department-layout">
      <form class="panel department-form" id="departmentForm">
        <div class="department-form-heading"><span class="department-form-icon">+</span><div><h2>Add department</h2><p>Create a department for members.</p></div></div>
        <label class="field"><span>Department name</span><input name="department" required maxlength="40" placeholder="Example: BCA" /></label>
        <button type="submit" class="button primary">Add Department</button>
      </form>
      <div class="department-grid">${departmentCards}</div>
    </section>`;
}

function render() {
  document.querySelectorAll("[data-page]").forEach(button => button.classList.toggle("active", button.dataset.page === state.page));
  document.querySelectorAll(".top-nav-item").forEach(button => button.classList.toggle("active", button.dataset.page === state.page));
  if (state.page === "home") renderHome();
  if (state.page === "dashboard") renderDashboard();
  if (state.page === "students") renderPeople("student");
  if (state.page === "teachers") renderPeople("teacher");
  if (state.page === "departments") renderDepartments();
  if (state.page === "books") renderBooks();
  if (state.page === "records") renderRecords();
  if (state.page === "about") renderAbout();
  document.querySelector(".sidebar")?.classList.remove("open");
  hydratePrivatePhotos();
}

function openPersonModal(type) {
  personForm.reset();
  photoData = "";
  document.getElementById("photoPreview").innerHTML = `<svg viewBox="0 0 24 24"><path d="M20 21a8 8 0 0 0-16 0M12 13a5 5 0 1 0 0-10 5 5 0 0 0 0 10Z"/></svg>`;
  document.getElementById("personType").value = type;
  document.getElementById("personModalTitle").textContent = type === "student" ? "Add Student" : "Add Teacher";
  const departmentSelect = personForm.elements.department;
  departmentSelect.innerHTML = `<option value="">Select department</option>${state.departments.map(department => `<option>${escapeHtml(department)}</option>`).join("")}`;
  if (type === "student" && state.deptFilter) departmentSelect.value = state.deptFilter;
  document.querySelector(".student-year").style.display = type === "student" ? "flex" : "none";
  personModal.classList.add("open");
  personModal.setAttribute("aria-hidden", "false");
  personForm.elements.name.focus();
}

function closePersonModal() {
  personModal.classList.remove("open");
  personModal.setAttribute("aria-hidden", "true");
}

function openRecycleBin() {
  const recycleModal = document.getElementById("recycleModal");
  const content = document.getElementById("recycleContent");
  const memberRows = state.deleted.map(member =>
    `<div class="recycle-row">${avatar(member)}<div><strong>${escapeHtml(member.name)}</strong><small>${escapeHtml(member.department)} · ${escapeHtml(member.type)}</small></div><button class="small-button whatsapp" data-restore-member="${member.id}">Restore</button></div>`
  ).join("");
  const departmentRows = state.deletedDepartments.map(department =>
    `<div class="recycle-row department-recycle-row"><div class="department-icon">${escapeHtml(department).slice(0, 2).toUpperCase()}</div><div><strong>${escapeHtml(department)}</strong><small>Department</small></div><button class="small-button whatsapp" data-restore-department="${escapeHtml(department)}">Restore</button></div>`
  ).join("");
  content.innerHTML = `<div class="recycle-section"><h3>Members</h3>${memberRows || `<div class="empty-state compact"><strong>No deleted members</strong></div>`}</div><div class="recycle-section"><h3>Departments</h3>${departmentRows || `<div class="empty-state compact"><strong>No deleted departments</strong></div>`}</div>`;
  hydratePrivatePhotos(content);
  recycleModal.classList.add("open");
  recycleModal.setAttribute("aria-hidden", "false");
}

function closeRecycleBin() {
  const recycleModal = document.getElementById("recycleModal");
  recycleModal.classList.remove("open");
  recycleModal.setAttribute("aria-hidden", "true");
}

function openDepartmentModal() {
  const modal = document.getElementById("departmentModal");
  const list = document.getElementById("departmentModalList");
  list.innerHTML = state.departments.length
    ? state.departments.map(department => {
        const count = state.members.filter(member => member.department === department).length;
        return `<div class="department-modal-row"><div><strong>${escapeHtml(department)}</strong><small>${count} member${count === 1 ? "" : "s"}</small></div><button type="button" class="department-delete" data-delete-department="${escapeHtml(department)}" aria-label="Delete ${escapeHtml(department)}"><svg viewBox="0 0 24 24"><path d="M4 7h16M9 7V4h6v3m-8 0 1 13h8l1-13M10 11v5M14 11v5"/></svg></button></div>`;
      }).join("")
    : `<div class="empty-state compact"><strong>No departments</strong>Add one below.</div>`;
  modal.classList.add("open");
  modal.setAttribute("aria-hidden", "false");
  document.querySelector("#departmentModal input[name='department']").focus();
}

function closeDepartmentModal() {
  const modal = document.getElementById("departmentModal");
  modal.classList.remove("open");
  modal.setAttribute("aria-hidden", "true");
}

function openBookModal() {
  const modal = document.getElementById("bookModal");
  renderBookModalList();
  modal.classList.add("open");
  modal.setAttribute("aria-hidden", "false");
  document.querySelector("#bookModal input[name='bookName']").focus();
}

function closeBookModal() {
  const modal = document.getElementById("bookModal");
  modal.classList.remove("open");
  modal.setAttribute("aria-hidden", "true");
}

function renderBookModalList() {
  const list = document.getElementById("bookModalList");
  list.innerHTML = state.books.length
    ? state.books.map(book => {
        const issued = state.records.filter(record => !record.returned && record.book.toLowerCase() === book.name.toLowerCase()).length;
        return `<div class="book-modal-row"><div class="book-modal-icon">${icon("book")}</div><div class="book-modal-name"><strong>${escapeHtml(book.name)}</strong><small>${Math.max(0, Number(book.copies) - issued)} available · ${book.copies} total</small></div><button type="button" class="department-delete" data-delete-book="${escapeHtml(book.id)}" aria-label="Delete ${escapeHtml(book.name)}"><svg viewBox="0 0 24 24"><path d="M4 7h16M9 7V4h6v3m-8 0 1 13h8l1-13M10 11v5M14 11v5"/></svg></button></div>`;
      }).join("")
    : `<div class="empty-state compact"><strong>No books in the catalog</strong>Add a title above.</div>`;
}

function openMemberDetails(member) {
  const detailModal = document.getElementById("detailModal");
  const content = document.getElementById("detailContent");
  const photo = member.photo
    ? `<div class="detail-photo"><img data-private-photo="${escapeHtml(member.photo)}" alt="${escapeHtml(member.name)}"></div>`
    : `<div class="detail-photo">${escapeHtml(initials(member.name))}</div>`;
  content.innerHTML = `<div class="detail-profile">${photo}<div><h3>${escapeHtml(member.name)}</h3><p class="detail-role">${escapeHtml(member.type)} · ${escapeHtml(member.department)}</p><div class="detail-info"><div class="detail-row"><span>Department</span><strong>${escapeHtml(member.department)}</strong></div><div class="detail-row"><span>Year</span><strong>${escapeHtml(member.year || "Faculty")}</strong></div><div class="detail-row"><span>Phone</span><strong>+${escapeHtml(member.phone)}</strong></div></div><button class="button primary" style="width:100%;margin-top:18px" data-detail-whatsapp="${member.id}">Send WhatsApp Message</button></div></div>`;
  hydratePrivatePhotos(content);
  detailModal.classList.add("open");
  detailModal.setAttribute("aria-hidden", "false");
}

function closeMemberDetails() {
  const detailModal = document.getElementById("detailModal");
  detailModal.classList.remove("open");
  detailModal.setAttribute("aria-hidden", "true");
}

function showToast(message) {
  const toast = document.getElementById("toast");
  toast.textContent = message;
  toast.classList.add("show");
  clearTimeout(showToast.timer);
  showToast.timer = setTimeout(() => toast.classList.remove("show"), 2600);
}

function updateReminderCount() {
  const count = state.records.filter(record => !record.returned && ["overdue","issued"].includes(statusFor(record).className)).length;
  document.getElementById("reminderCount").textContent = count;
}

function whatsappUrl(member, record) {
  let phone = member.phone.replace(/\D/g, "");
  if (phone.length === 10) phone = `91${phone}`;
  const status = record ? statusFor(record) : null;
  const reminderText = status?.className === "due-today"
    ? `Today is the return date for your library book "${record.book}". Please return it to AUCAS Library today.`
    : status?.className === "overdue"
      ? `This is a reminder that your library book "${record.book}" was due on ${formatDate(record.dueDate)}. Please return it to AUCAS Library as soon as possible.`
      : `Your library book "${record.book}" is due on ${formatDate(record.dueDate)}. Please return it to AUCAS Library.`;
  const message = record
    ? `Hello ${member.name}, ${reminderText}`
    : `Hello ${member.name}, this is a reminder from AUCAS Library regarding your borrowed books.`;
  return `https://wa.me/${phone}?text=${encodeURIComponent(message)}`;
}

photoInput.addEventListener("change", event => {
  const file = event.target.files[0];
  if (!file) return;
  if (file.size > 2 * 1024 * 1024) { showToast("Please choose an image under 2 MB"); return; }
  const reader = new FileReader();
  reader.onload = () => {
    photoData = reader.result;
    document.getElementById("photoPreview").innerHTML = `<img src="${photoData}" alt="Preview">`;
  };
  reader.readAsDataURL(file);
});

personForm.addEventListener("submit", async event => {
  event.preventDefault();
  const data = new FormData(personForm);
  const type = data.get("type");
  let photo = photoData;
  if (photoData.startsWith("data:image/")) {
    try {
      photo = await uploadPhoto(photoData);
    } catch (error) {
      showToast(`Photo upload failed: ${error.message}`);
      return;
    }
  }
  const member = {
    id: `m${Date.now()}`,
    type,
    name: data.get("name").trim(),
    department: data.get("department"),
    year: type === "student" ? data.get("year") : "",
    phone: data.get("phone").trim(),
    photo
  };
  state.members.push(member);
  if (!await saveData()) {
    state.members = state.members.filter(item => item.id !== member.id);
    return;
  }
  closePersonModal();
  state.page = type === "student" ? "students" : "teachers";
  state.deptFilter = type === "student" ? member.department : "";
  render();
  showToast(`${member.name} added successfully`);
});

function closeMobileNavigation() {
  document.querySelector(".sidebar").classList.remove("open");
  document.getElementById("navBackdrop").classList.remove("open");
  document.getElementById("mobileMenu").setAttribute("aria-expanded", "false");
  document.getElementById("mobileMenu").setAttribute("aria-label", "Open navigation");
}

document.addEventListener("click", async event => {
  const pageButton = event.target.closest("[data-page]");
  if (pageButton) { state.page = pageButton.dataset.page; state.search = ""; state.deptFilter = ""; document.getElementById("globalSearch").value = ""; closeMobileNavigation(); render(); }
  if (event.target.closest("#settingsButton")) openSettings();
  if (event.target.closest("[data-close-settings]")) closeSettings();
  const themeButton = event.target.closest("[data-theme]");
  if (themeButton) setLibraryTheme(themeButton.dataset.theme);
  if (event.target.closest("[data-open-book-catalog]")) openBookModal();
  if (event.target.closest("#manageDepartments")) openDepartmentModal();
  if (event.target.closest("[data-close-department]")) closeDepartmentModal();
  if (event.target.closest("[data-close-book]")) closeBookModal();
  if (event.target.closest("#manageDepartments")) {
    state.page = "departments";
    state.search = "";
    state.deptFilter = "";
    render();
  }
  const pageLink = event.target.closest("[data-page-link]");
  if (pageLink) { state.page = pageLink.dataset.pageLink; state.search = ""; closeMobileNavigation(); render(); }
  const openPerson = event.target.closest("[data-open-person]");
  if (openPerson) openPersonModal(openPerson.dataset.openPerson);
  if (event.target.closest("[data-close-modal]")) closePersonModal();

  const viewMember = event.target.closest("[data-view-member]");
  if (viewMember) {
    const member = state.members.find(item => item.id === viewMember.dataset.viewMember);
    if (member) openMemberDetails(member);
  }
  if (event.target.closest("[data-close-detail]")) closeMemberDetails();
  const detailWhatsapp = event.target.closest("[data-detail-whatsapp]");
  if (detailWhatsapp) {
    const member = state.members.find(item => item.id === detailWhatsapp.dataset.detailWhatsapp);
    if (member) window.open(whatsappUrl(member), "_blank", "noopener,noreferrer");
  }
  const whatsapp = event.target.closest("[data-whatsapp]");
  if (whatsapp) {
    const member = state.members.find(item => item.id === whatsapp.dataset.whatsapp);
    if (member) window.open(whatsappUrl(member), "_blank", "noopener,noreferrer");
  }
  const returnButton = event.target.closest("[data-return]");
  if (returnButton) {
    const record = state.records.find(item => item.id === returnButton.dataset.return);
    if (record) {
      const previous = { returned: record.returned, returnedDate: record.returnedDate };
      record.returned = true;
      record.returnedDate = new Date().toISOString().slice(0,10);
      if (await saveData()) {
        render();
        showToast(`"${record.book}" marked as returned`);
      } else Object.assign(record, previous);
    }
  }
  const returnAll = event.target.closest("[data-return-all]");
  if (returnAll) {
    const member = state.members.find(item => item.id === returnAll.dataset.returnAll);
    const previous = state.records.filter(record => record.memberId === member?.id && !record.returned)
      .map(record => ({ record, returned: record.returned, returnedDate: record.returnedDate }));
    const today = new Date().toISOString().slice(0,10);
    let count = 0;
    state.records.forEach(record => {
      if (record.memberId === member?.id && !record.returned) {
        record.returned = true;
        record.returnedDate = today;
        count++;
      }
    });
    if (count) {
      if (await saveData()) {
        render();
        showToast(`${count} books marked as returned`);
      } else previous.forEach(item => Object.assign(item.record, { returned: item.returned, returnedDate: item.returnedDate }));
    }
  }
  const remindButton = event.target.closest("[data-remind]");
  if (remindButton) {
    const record = state.records.find(item => item.id === remindButton.dataset.remind);
    const member = record && state.members.find(item => item.id === record.memberId);
    if (member && record) window.open(whatsappUrl(member, record), "_blank", "noopener,noreferrer");
  }
  const deleteMember = event.target.closest("[data-delete-member]");
  if (deleteMember) {
    const member = state.members.find(item => item.id === deleteMember.dataset.deleteMember);
    if (member && confirm(`Delete ${member.name}?`)) {
      const linkedRecords = state.records.filter(record => record.memberId === member.id);
      const deletedEntry = { ...member, deletedRecords: linkedRecords, deletedAt: new Date().toISOString() };
      state.deleted.push(deletedEntry);
      state.members = state.members.filter(item => item.id !== member.id);
      state.records = state.records.filter(record => record.memberId !== member.id);
      if (await saveData()) {
        render();
        showToast(`${member.name} deleted`);
      } else {
        state.members.push(member);
        state.records.push(...linkedRecords);
        state.deleted = state.deleted.filter(item => item !== deletedEntry);
      }
    }
  }
  if (event.target.closest("#openRecycleBin")) openRecycleBin();
  if (event.target.closest("#downloadReportPdf")) downloadReportPdf();
  if (event.target.closest("[data-close-recycle]")) closeRecycleBin();
  const restoreMember = event.target.closest("[data-restore-member]");
  if (restoreMember) {
    const deleted = state.deleted.find(item => item.id === restoreMember.dataset.restoreMember);
    if (deleted) {
      const { deletedRecords, deletedAt, ...member } = deleted;
      state.members.push(member);
      if (deletedRecords?.length) state.records.push(...deletedRecords);
      state.deleted = state.deleted.filter(item => item.id !== deleted.id);
      if (await saveData()) {
        openRecycleBin();
        render();
        showToast(`${member.name} restored`);
      } else {
        state.members = state.members.filter(item => item.id !== member.id);
        state.records = state.records.filter(record => !deletedRecords?.some(item => item.id === record.id));
        state.deleted.push(deleted);
      }
    }
  }
  const restoreDepartment = event.target.closest("[data-restore-department]");
  if (restoreDepartment) {
    const name = restoreDepartment.dataset.restoreDepartment;
    if (!state.departments.some(item => item.toLowerCase() === name.toLowerCase())) {
      state.departments.push(name);
      state.deletedDepartments = state.deletedDepartments.filter(item => item !== name);
      if (await saveData()) {
        openRecycleBin();
        render();
        showToast(`${name} department restored`);
      } else {
        state.departments = state.departments.filter(item => item !== name);
        state.deletedDepartments.push(name);
      }
    }
  }
  const deleteBook = event.target.closest("[data-delete-book]");
  if (deleteBook) {
    const book = state.books.find(item => item.id === deleteBook.dataset.deleteBook);
    if (book && confirm(`Delete "${book.name}" from the catalog? Existing issue records will remain.`)) {
      const previousBooks = [...state.books];
      state.books = state.books.filter(item => item.id !== book.id);
      if (await saveData()) {
        renderBookModalList();
        render();
        showToast(`${book.name} removed from catalog`);
      } else state.books = previousBooks;
    }
  }
  const previewWhatsapp = event.target.closest("[data-preview-whatsapp]");
  if (previewWhatsapp) {
    const member = state.members.find(item => item.id === previewWhatsapp.dataset.previewWhatsapp);
    if (member) window.open(whatsappUrl(member), "_blank", "noopener,noreferrer");
  }
  const sendIssuedWhatsapp = event.target.closest("[data-send-issued-whatsapp]");
  if (sendIssuedWhatsapp) {
    const record = state.records.find(item => item.id === sendIssuedWhatsapp.dataset.sendIssuedWhatsapp);
    const member = record && state.members.find(item => item.id === record.memberId);
    if (record && member) {
      let phone = member.phone.replace(/\D/g, "");
      if (phone.length === 10) phone = `91${phone}`;
      const message = `Hello ${member.name}, your book "${record.book}" has been issued on ${formatDate(record.issueDate)}. Please return it to AUCAS Library on or before ${formatDate(record.dueDate)}. Thank you - AUCAS Library.`;
      window.open(`https://wa.me/${phone}?text=${encodeURIComponent(message)}`, "_blank", "noopener,noreferrer");
    }
  }
  const deleteDepartment = event.target.closest("[data-delete-department]");
  if (deleteDepartment) {
    const name = deleteDepartment.dataset.deleteDepartment;
    if (!confirm(`Delete ${name}? Assigned members will move to Other.`)) return;
    const previousDepartments = [...state.departments];
    const previousDeletedDepartments = [...state.deletedDepartments];
    const previousMembers = state.members.map(member => ({ ...member }));
    state.departments = state.departments.filter(item => item !== name);
    if (!state.departments.includes("Other")) state.departments.push("Other");
    state.members.forEach(member => {
      if (member.department === name) member.department = "Other";
    });
    if (!state.deletedDepartments.includes(name)) state.deletedDepartments.push(name);
    if (state.deptFilter === name) state.deptFilter = "";
    if (!await saveData()) {
      state.departments = previousDepartments;
      state.deletedDepartments = previousDeletedDepartments;
      state.members = previousMembers;
      showToast("Department could not be deleted");
      return;
    }
    openDepartmentModal();
    if (state.page === "students" || state.page === "teachers") render();
    showToast(`${name} department deleted`);
  }
});

document.addEventListener("change", event => {
  if (event.target.id === "recordPeriodFilter") { state.reportPeriod = event.target.value; render(); }
  if (event.target.id === "reportStartDate") { state.reportStart = event.target.value; render(); }
  if (event.target.id === "reportEndDate") { state.reportEnd = event.target.value; render(); }
  if (event.target.id === "recordDepartmentFilter") { state.reportDept = event.target.value; render(); }
  if (event.target.id === "recordStatusFilter") { state.reportStatus = event.target.value; render(); }
  if (event.target.id === "departmentFilter") { state.deptFilter = event.target.value; render(); }
  if (event.target.id === "memberSelect") updateMemberPreview();
  if (event.target.id === "memberTypeFilter") {
    refreshIssueMembers();
  }
  if (event.target.id === "issueDepartment") {
    refreshIssueMembers();
  }
});

document.getElementById("issueForm")?.addEventListener("submit", event => {});
document.addEventListener("submit", async event => {
  if (event.target.id === "departmentForm") {
    event.preventDefault();
    const name = new FormData(event.target).get("department").trim();
    if (!name) return;
    if (state.departments.some(item => item.toLowerCase() === name.toLowerCase())) {
      showToast("Department already exists");
      return;
    }
    state.departments.push(name);
    if (!await saveData()) {
      state.departments = state.departments.filter(item => item !== name);
      return;
    }
    event.target.reset();
    openDepartmentModal();
    render();
    showToast(`${name} department added`);
    return;
  }
  if (event.target.id === "bookForm") {
    event.preventDefault();
    const data = new FormData(event.target);
    const name = data.get("bookName").trim();
    const copies = Number(data.get("copies"));
    if (!name || copies < 1) return;
    const existing = state.books.find(book => book.name.toLowerCase() === name.toLowerCase());
    if (existing) {
      existing.copies = Number(existing.copies) + copies;
    } else {
      state.books.push({ id: `b${Date.now()}`, name, copies });
    }
    if (!await saveData()) {
      if (existing) existing.copies = Number(existing.copies) - copies;
      else state.books = state.books.filter(book => !book.id.startsWith("b") || book.name !== name);
      return;
    }
    event.target.reset();
    event.target.elements.copies.value = "1";
    renderBookModalList();
    render();
    showToast(`${name} added to the catalog`);
    return;
  }
  if (event.target.id !== "issueForm") return;
  event.preventDefault();
  const data = new FormData(event.target);
  const record = { id:`r${Date.now()}`, memberId:data.get("memberId"), book:data.get("book").trim(), issueDate:data.get("issueDate"), dueDate:data.get("dueDate"), returned:false };
  if (record.dueDate < record.issueDate) { showToast("Return date must be after the issue date"); return; }
  state.records.push(record);
  if (!await saveData()) {
    state.records = state.records.filter(item => item.id !== record.id);
    return;
  }
  const member = state.members.find(item => item.id === record.memberId);
  state.pendingIssue = record.id;
  event.target.reset();
  updateMemberPreview();
  showToast(`"${record.book}" issued and saved successfully`);
});

function setLibraryTheme(theme) {
  document.body.classList.toggle("dark", theme === "dark");
  document.body.classList.toggle("sage", theme === "sage");
  localStorage.setItem("campusLibraryTheme", theme);
  document.querySelectorAll("[data-theme]").forEach(button => button.classList.toggle("active", button.dataset.theme === theme));
}

function openSettings() {
  const modal = document.getElementById("settingsModal");
  modal.classList.add("open");
  modal.setAttribute("aria-hidden", "false");
  const theme = localStorage.getItem("campusLibraryTheme") || "light";
  document.querySelectorAll("[data-theme]").forEach(button => button.classList.toggle("active", button.dataset.theme === theme));
}

function closeSettings() {
  const modal = document.getElementById("settingsModal");
  modal.classList.remove("open");
  modal.setAttribute("aria-hidden", "true");
}

document.getElementById("globalSearch").addEventListener("input", event => {
  state.search = event.target.value.trim().toLower();
  if (["students","teachers","books","records"].includes(state.page)) render();
});

document.getElementById("themeToggle").addEventListener("click", () => {
  setLibraryTheme(document.body.classList.contains("dark") ? "light" : "dark");
});
document.getElementById("topThemeToggle").addEventListener("click", () => {
  setLibraryTheme(document.body.classList.contains("dark") ? "light" : "dark");
});
document.getElementById("themeToggle")?.addEventListener("click", () => {
  setLibraryTheme(document.body.classList.contains("dark") ? "light" : "dark");
});
document.getElementById("mobileMenu").addEventListener("click", () => {
  const isOpen = document.querySelector(".sidebar").classList.toggle("open");
  document.getElementById("navBackdrop").classList.toggle("open", isOpen);
  document.getElementById("mobileMenu").setAttribute("aria-expanded", String(isOpen));
  document.getElementById("mobileMenu").setAttribute("aria-label", isOpen ? "Close navigation" : "Open navigation");
});
document.getElementById("navBackdrop").addEventListener("click", closeMobileNavigation);
document.addEventListener("keydown", event => {
  if (event.key === "Escape") closeMobileNavigation();
});
document.getElementById("reminderButton").addEventListener("click", () => { state.page = "records"; render(); });
personModal.addEventListener("click", event => { if (event.target === personModal) closePersonModal(); });
document.getElementById("recycleModal").addEventListener("click", event => { if (event.target.id === "recycleModal") closeRecycleBin(); });
document.getElementById("departmentModal").addEventListener("click", event => { if (event.target.id === "departmentModal") closeDepartmentModal(); });
document.getElementById("bookModal").addEventListener("click", event => { if (event.target.id === "bookModal") closeBookModal(); });
document.getElementById("settingsModal").addEventListener("click", event => { if (event.target.id === "settingsModal") closeSettings(); });
document.getElementById("detailModal").addEventListener("click", event => { if (event.target.id === "detailModal") closeMemberDetails(); });

const loginScreen = document.getElementById("loginScreen");
const appLocked = document.getElementById("appLocked");
const loginForm = document.getElementById("loginForm");
const loginError = document.getElementById("loginError");
const passwordInput = document.getElementById("loginPassword");
const passwordToggle = document.getElementById("passwordToggle");

passwordToggle.addEventListener("click", () => {
  const showing = passwordInput.type === "text";
  passwordInput.type = showing ? "password" : "text";
  passwordToggle.classList.toggle("showing", !showing);
  passwordToggle.setAttribute("aria-label", showing ? "Show password" : "Hide password");
});

function unlockApp() {
  loginScreen.classList.add("hidden");
  appLocked.classList.add("unlocked");
}

loginForm.addEventListener("submit", async event => {
  event.preventDefault();
  const data = new FormData(loginForm);
  const submitButton = loginForm.querySelector('button[type="submit"]');
  submitButton.disabled = true;
  loginError.classList.remove("show");
  try {
    const result = await apiRequest("/api/login", {
      method: "POST",
      body: JSON.stringify({ username: data.get("username"), password: data.get("password") })
    });
    sessionStorage.setItem("campusLibraryToken", result.token);
    await loadCloudData();
    if (document.getElementById("rememberLogin").checked) {
      localStorage.setItem("aucasLibraryUsername", String(data.get("username")));
    } else {
      localStorage.removeItem("aucasLibraryUsername");
    }
    render();
    unlockApp();
  } catch (error) {
    sessionStorage.removeItem("campusLibraryToken");
    loginError.textContent = error.message || "Sign in failed. Check your connection and configuration.";
    loginError.classList.add("show");
  } finally {
    submitButton.disabled = false;
  }
});

document.getElementById("logoutButton").addEventListener("click", () => {
  sessionStorage.removeItem("campusLibraryToken");
  loginScreen.classList.remove("hidden");
  appLocked.classList.remove("unlocked");
  loginForm.reset();
  loginError.classList.remove("show");
});

const savedTheme = localStorage.getItem("campusLibraryTheme") || "light";
setLibraryTheme(savedTheme);
const rememberedUsername = localStorage.getItem("aucasLibraryUsername");
if (rememberedUsername) {
  loginForm.elements.username.value = rememberedUsername;
  document.getElementById("rememberLogin").checked = true;
}
render();
if (sessionStorage.getItem("campusLibraryToken")) {
  loadCloudData().then(() => {
    render();
    unlockApp();
  }).catch(error => {
    sessionStorage.removeItem("campusLibraryToken");
    loginError.textContent = error.message || "Could not load cloud data. Please sign in again.";
    loginError.classList.add("show");
  });
}
