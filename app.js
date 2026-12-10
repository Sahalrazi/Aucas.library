const storageKeys = { members: "campusLibraryMembers", records: "campusLibraryRecords", departments: "campusLibraryDepartments", deleted: "campusLibraryDeleted" };
const state = {
  members: JSON.parse(localStorage.getItem(storageKeys.members) || "[]"),
  records: JSON.parse(localStorage.getItem(storageKeys.records) || "[]"),
  departments: JSON.parse(localStorage.getItem(storageKeys.departments) || '["BCA","BBA","BCOM","BSC","BA English","Other"]'),
  deleted: JSON.parse(localStorage.getItem(storageKeys.deleted) || "[]"),
  page: "home",
  deptFilter: "",
  search: "",
  pendingIssue: null,
  reportDate: "",
  reportDept: ""
};

const root = document.getElementById("pageRoot");
const personModal = document.getElementById("personModal");
const personForm = document.getElementById("personForm");
const photoInput = document.getElementById("photoInput");
let photoData = "";

function saveData() {
  try {
    localStorage.setItem(storageKeys.members, JSON.stringify(state.members));
    localStorage.setItem(storageKeys.records, JSON.stringify(state.records));
    localStorage.setItem(storageKeys.departments, JSON.stringify(state.departments));
    localStorage.setItem(storageKeys.deleted, JSON.stringify(state.deleted));
  } catch (error) {
    showToast("Storage is full. Remove large photos or export a backup.");
  }
  updateReminderCount();
}

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, char => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" }[char]));
}

function initials(name) {
  return name.split(" ").map(part => part[0]).join("").slice(0, 2).toUpperCase();
}

function avatar(member) {
  return member.photo
    ? `<div class="member-avatar"><img src="${member.photo}" alt=""></div>`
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

function seedData() {
  if (state.members.length || state.records.length) return;
  state.members = [
    { id: "m1", type:"student", name:"Sahal Rasheed", department:"BCA", year:"First Year", phone:"919876543210", photo:"" },
    { id: "m2", type:"student", name:"Afina Asal", department:"BBA", year:"Third Year", phone:"919876543211", photo:"" },
    { id: "m3", type:"student", name:"Anjana Kumar", department:"B.Com", year:"Second Year", phone:"919876543212", photo:"" },
    { id: "m4", type:"teacher", name:"Dr. Arun Menon", department:"BCA", year:"", phone:"919876543213", photo:"" }
  ];
  const today = new Date();
  const due = new Date(today); due.setDate(today.getDate() + 7);
  const past = new Date(today); past.setDate(today.getDate() - 3);
  state.records = [
    { id:"r1", memberId:"m1", book:"Database System Concepts", issueDate: today.toISOString().slice(0,10), dueDate:due.toISOString().slice(0,10), returned:false },
    { id:"r2", memberId:"m2", book:"Principles of Management", issueDate:past.toISOString().slice(0,10), dueDate:past.toISOString().slice(0,10), returned:false },
    { id:"r3", memberId:"m3", book:"Financial Accounting", issueDate:past.toISOString().slice(0,10), dueDate:due.toISOString().slice(0,10), returned:true, returnedDate:today.toISOString().slice(0,10) }
  ];
  saveData();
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
  root.innerHTML = `
    <div class="page-header"><div><h1>Dashboard</h1><p>Here is today's library overview.</p></div><button class="button primary" data-open-person="student">${icon("plus")} Add Student</button></div>
    <section class="stats-grid">
      <article class="stat-card"><div class="stat-card-top"><div class="stat-icon">${icon("users")}</div><span class="trend">Active members</span></div><strong>${state.members.length}</strong><span>Total Members</span></article>
      <article class="stat-card"><div class="stat-card-top"><div class="stat-icon green">${icon("book")}</div><span class="trend">Available</span></div><strong>${Math.max(0, 248 - activeCount)}</strong><span>Books in Library</span></article>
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
    <div class="page-header"><div><h1>${title}</h1><p>${isStudent && !state.deptFilter ? "Select a department to view members." : `${members.length} ${isStudent ? "students" : "teachers"} in the library system.`}</p></div><div class="header-actions"><button class="button secondary" id="openRecycleBin">Recycle Bin (${state.deleted.length})</button><button class="button secondary" id="addDepartment">+ Department</button><button class="button primary" data-open-person="${type}">${icon("plus")} Add ${isStudent ? "Student" : "Teacher"}</button></div></div>
    <div class="toolbar"><div class="filters"><select class="filter-select" id="departmentFilter"><option value="" ${!state.deptFilter ? "selected":""}>Select Department</option>${departments.map(dept => `<option ${state.deptFilter === dept ? "selected":""}>${escapeHtml(dept)}</option>`).join("")}</select></div></div>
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
          <label class="field full"><span>Book name</span><input name="book" required placeholder="Enter the book title" /></label>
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

function renderRecords() {
  let records = state.records.filter(record =>
    (!state.search || `${personName(record)} ${record.book}`.toLowerCase().includes(state.search)) &&
    (!state.reportDept || state.members.find(member => member.id === record.memberId)?.department === state.reportDept)
  );
  if (state.reportDate) {
    records = records.filter(record => record.issueDate === state.reportDate || record.returnedDate === state.reportDate);
  }
  records = records.slice().reverse();
  const issuedOnDate = state.reportDate ? records.filter(record => record.issueDate === state.reportDate).length : state.records.filter(record => !state.reportDept || state.members.find(member => member.id === record.memberId)?.department === state.reportDept).length;
  const returnedOnDate = state.reportDate ? records.filter(record => record.returned && record.returnedDate === state.reportDate).length : state.records.filter(record => record.returned && (!state.reportDept || state.members.find(member => member.id === record.memberId)?.department === state.reportDept)).length;
  const dueOnDate = state.reportDate ? records.filter(record => !record.returned && record.dueDate === state.reportDate).length : state.records.filter(record => !record.returned && (!state.reportDept || state.members.find(member => member.id === record.memberId)?.department === state.reportDept) && statusFor(record).className === "overdue").length;
  root.innerHTML = `
    <div class="page-header"><div><h1>Library Records</h1><p>Issued, returned and due book report.</p></div><button class="button primary" id="downloadReportPdf">${icon("book")} Download PDF</button></div>
    <section class="report-stats">
      <article><span>Books Issued</span><strong>${issuedOnDate}</strong><small>${state.reportDate ? formatDate(state.reportDate) : "All dates"}</small></article>
      <article><span>Books Returned</span><strong>${returnedOnDate}</strong><small>${state.reportDate ? formatDate(state.reportDate) : "All dates"}</small></article>
      <article><span>${state.reportDate ? "Due on Selected Date" : "Overdue Books"}</span><strong>${dueOnDate}</strong><small>${state.reportDate ? "Selected date" : "Needs follow-up"}</small></article>
    </section>
    <div class="toolbar report-toolbar"><div class="filters"><input class="filter-select" id="recordDateFilter" type="date" value="${escapeHtml(state.reportDate)}" title="Filter by issue or return date" /><select class="filter-select" id="recordStatusFilter"><option value="">All Records</option><option value="issued">Currently Issued</option><option value="due-today">Due Today</option><option value="overdue">Overdue</option><option value="returned">Returned</option></select><select class="filter-select" id="recordDepartmentFilter"><option value="">All Departments</option>${state.departments.map(dept => `<option ${state.reportDept === dept ? "selected" : ""}>${escapeHtml(dept)}</option>`).join("")}</select></div></div>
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
  pdf.text("AUCAS Library Report", pageWidth - 36, 58, { align: "right" });
  pdf.setFont("helvetica", "normal");
  pdf.setFontSize(9);
  pdf.setTextColor(110, 119, 137);
  pdf.text(state.reportDate ? `Date: ${formatDate(state.reportDate)}` : "Date: All records", pageWidth - 36, 76, { align: "right" });
  pdf.text(state.reportDept ? `Department: ${state.reportDept}` : "Department: All Departments", pageWidth - 36, 90, { align: "right" });

  let records = state.records.filter(record =>
    (!state.reportDept || state.members.find(member => member.id === record.memberId)?.department === state.reportDept) &&
    (!state.reportDate || record.issueDate === state.reportDate || record.returnedDate === state.reportDate)
  );
  const issued = state.reportDate ? records.filter(record => record.issueDate === state.reportDate).length : records.length;
  const returned = records.filter(record => record.returned && (!state.reportDate || record.returnedDate === state.reportDate)).length;
  const due = records.filter(record => !record.returned && (!state.reportDate || record.dueDate === state.reportDate)).length;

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

function render() {
  document.querySelectorAll("[data-page]").forEach(button => button.classList.toggle("active", button.dataset.page === state.page));
  document.querySelectorAll(".top-nav-item").forEach(button => button.classList.toggle("active", button.dataset.page === state.page));
  if (state.page === "home") renderHome();
  if (state.page === "dashboard") renderDashboard();
  if (state.page === "students") renderPeople("student");
  if (state.page === "teachers") renderPeople("teacher");
  if (state.page === "books") renderBooks();
  if (state.page === "records") renderRecords();
  if (state.page === "about") renderAbout();
  document.querySelector(".sidebar")?.classList.remove("open");
}

function openPersonModal(type) {
  personForm.reset();
  photoData = "";
  document.getElementById("photoPreview").innerHTML = `<svg viewBox="0 0 24 24"><path d="M20 21a8 8 0 0 0-16 0M12 13a5 5 0 1 0 0-10 5 5 0 0 0 0 10Z"/></svg>`;
  document.getElementById("personType").value = type;
  document.getElementById("personModalTitle").textContent = type === "student" ? "Add Student" : "Add Teacher";
  const departmentSelect = personForm.elements.department;
  departmentSelect.innerHTML = `<option value="">Select department</option>${state.departments.map(department => `<option>${escapeHtml(department)}</option>`).join("")}`;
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
  content.innerHTML = state.deleted.length
    ? `<div class="recycle-list">${state.deleted.map(member => `<div class="recycle-row">${avatar(member)}<div><strong>${escapeHtml(member.name)}</strong><small>${escapeHtml(member.department)} · ${escapeHtml(member.type)}</small></div><button class="small-button whatsapp" data-restore-member="${member.id}">Restore</button></div>`).join("")}</div>`
    : `<div class="empty-state"><strong>Recycle bin is empty</strong>Deleted members will appear here.</div>`;
  recycleModal.classList.add("open");
  recycleModal.setAttribute("aria-hidden", "false");
}

function closeRecycleBin() {
  const recycleModal = document.getElementById("recycleModal");
  recycleModal.classList.remove("open");
  recycleModal.setAttribute("aria-hidden", "true");
}

function openMemberDetails(member) {
  const detailModal = document.getElementById("detailModal");
  const content = document.getElementById("detailContent");
  const photo = member.photo
    ? `<div class="detail-photo"><img src="${member.photo}" alt="${escapeHtml(member.name)}"></div>`
    : `<div class="detail-photo">${escapeHtml(initials(member.name))}</div>`;
  content.innerHTML = `<div class="detail-profile">${photo}<div><h3>${escapeHtml(member.name)}</h3><p class="detail-role">${escapeHtml(member.type)} · ${escapeHtml(member.department)}</p><div class="detail-info"><div class="detail-row"><span>Department</span><strong>${escapeHtml(member.department)}</strong></div><div class="detail-row"><span>Year</span><strong>${escapeHtml(member.year || "Faculty")}</strong></div><div class="detail-row"><span>Phone</span><strong>+${escapeHtml(member.phone)}</strong></div></div><button class="button primary" style="width:100%;margin-top:18px" data-detail-whatsapp="${member.id}">Send WhatsApp Message</button></div></div>`;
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

personForm.addEventListener("submit", event => {
  event.preventDefault();
  const data = new FormData(personForm);
  const type = data.get("type");
  const member = {
    id: `m${Date.now()}`,
    type,
    name: data.get("name").trim(),
    department: data.get("department"),
    year: type === "student" ? data.get("year") : "",
    phone: data.get("phone").trim(),
    photo: photoData
  };
  state.members.push(member);
  saveData();
  closePersonModal();
  state.page = type === "student" ? "students" : "teachers";
  state.deptFilter = "";
  render();
  showToast(`${member.name} added successfully`);
});

document.addEventListener("click", event => {
  const pageButton = event.target.closest("[data-page]");
  if (pageButton) { state.page = pageButton.dataset.page; state.search = ""; state.deptFilter = ""; document.getElementById("globalSearch").value = ""; render(); }
  const pageLink = event.target.closest("[data-page-link]");
  if (pageLink) { state.page = pageLink.dataset.pageLink; state.search = ""; render(); }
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
      record.returned = true;
      record.returnedDate = new Date().toISOString().slice(0,10);
      saveData(); render(); showToast(`"${record.book}" marked as returned`);
    }
  }
  const returnAll = event.target.closest("[data-return-all]");
  if (returnAll) {
    const member = state.members.find(item => item.id === returnAll.dataset.returnAll);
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
      saveData();
      render();
      showToast(`${count} books marked as returned`);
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
      state.deleted.push({ ...member, deletedRecords: linkedRecords, deletedAt: new Date().toISOString() });
      state.members = state.members.filter(item => item.id !== member.id);
      state.records = state.records.filter(record => record.memberId !== member.id);
      saveData();
      render();
      showToast(`${member.name} deleted`);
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
      saveData();
      openRecycleBin();
      render();
      showToast(`${member.name} restored`);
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
  if (event.target.closest("#addDepartment")) {
    const department = prompt("Enter new department name:");
    if (department?.trim()) {
      const name = department.trim();
      if (!state.departments.some(item => item.toLowerCase() === name.toLowerCase())) {
        state.departments.push(name);
        saveData();
        render();
        showToast(`${name} department added`);
      } else showToast("Department already exists");
    }
  }
});

document.addEventListener("change", event => {
  if (event.target.id === "recordDateFilter") { state.reportDate = event.target.value; render(); }
  if (event.target.id === "recordDepartmentFilter") { state.reportDept = event.target.value; render(); }
  if (event.target.id === "departmentFilter") { state.deptFilter = event.target.value; render(); }
  if (event.target.id === "memberSelect") updateMemberPreview();
  if (event.target.id === "memberTypeFilter") {
    refreshIssueMembers();
  }
  if (event.target.id === "issueDepartment") {
    refreshIssueMembers();
  }
  if (event.target.id === "recordDepartmentFilter") {
    const department = event.target.value;
    let records = [...state.records].reverse();
    if (department) records = records.filter(record => state.members.find(member => member.id === record.memberId)?.department === department);
    document.querySelector(".panel .table-wrap").innerHTML = renderRecordTable(records);
  }
  if (event.target.id === "recordStatusFilter") {
    let records = [...state.records].reverse();
    const status = event.target.value;
    if (status) records = records.filter(record => status === "issued" ? !record.returned && statusFor(record).className === "issued" : status === "due-today" ? !record.returned && statusFor(record).className === "due-today" : status === "overdue" ? !record.returned && statusFor(record).className === "overdue" : record.returned);
    document.querySelector(".panel .table-wrap").innerHTML = renderRecordTable(records);
  }
});

document.getElementById("issueForm")?.addEventListener("submit", event => {});
document.addEventListener("submit", event => {
  if (event.target.id !== "issueForm") return;
  event.preventDefault();
  const data = new FormData(event.target);
  const record = { id:`r${Date.now()}`, memberId:data.get("memberId"), book:data.get("book").trim(), issueDate:data.get("issueDate"), dueDate:data.get("dueDate"), returned:false };
  if (record.dueDate < record.issueDate) { showToast("Return date must be after the issue date"); return; }
  state.records.push(record);
  saveData();
  const member = state.members.find(item => item.id === record.memberId);
  state.pendingIssue = record.id;
  event.target.reset();
  updateMemberPreview();
  showToast(`"${record.book}" issued and saved successfully`);
});

document.getElementById("globalSearch").addEventListener("input", event => {
  state.search = event.target.value.trim().toLower();
  if (["students","teachers","books","records"].includes(state.page)) render();
});

document.getElementById("themeToggle").addEventListener("click", () => {
  document.body.classList.toggle("dark");
  localStorage.setItem("campusLibraryTheme", document.body.classList.contains("dark") ? "dark" : "light");
});
document.getElementById("topThemeToggle").addEventListener("click", () => {
  document.body.classList.toggle("dark");
  localStorage.setItem("campusLibraryTheme", document.body.classList.contains("dark") ? "dark" : "light");
});
document.getElementById("themeToggle")?.addEventListener("click", () => {
  document.body.classList.toggle("dark");
  localStorage.setItem("campusLibraryTheme", document.body.classList.contains("dark") ? "dark" : "light");
});
document.getElementById("mobileMenu").addEventListener("click", () => document.querySelector(".top-nav").classList.toggle("open"));
document.getElementById("reminderButton").addEventListener("click", () => { state.page = "records"; render(); });
personModal.addEventListener("click", event => { if (event.target === personModal) closePersonModal(); });
document.getElementById("recycleModal").addEventListener("click", event => { if (event.target.id === "recycleModal") closeRecycleBin(); });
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

document.getElementById("credentialHint").addEventListener("click", () => {
  loginForm.elements.username.value = "aucas.in";
  loginForm.elements.password.value = "library@123";
  loginError.classList.remove("show");
  loginForm.elements.password.focus();
  showToast("Default credentials filled");
});

function unlockApp() {
  loginScreen.classList.add("hidden");
  appLocked.classList.add("unlocked");
  sessionStorage.setItem("campusLibraryAuthenticated", "true");
}

loginForm.addEventListener("submit", event => {
  event.preventDefault();
  const data = new FormData(loginForm);
  if (data.get("username") === "aucas.in" && data.get("password") === "library@123") {
    loginError.classList.remove("show");
    if (document.getElementById("rememberLogin").checked) {
      localStorage.setItem("aucasLibraryLogin", JSON.stringify({ username: data.get("username"), password: data.get("password") }));
    } else {
      localStorage.removeItem("aucasLibraryLogin");
    }
    unlockApp();
  } else {
    loginError.classList.add("show");
  }
});

document.getElementById("logoutButton").addEventListener("click", () => {
  sessionStorage.removeItem("campusLibraryAuthenticated");
  loginScreen.classList.remove("hidden");
  appLocked.classList.remove("unlocked");
  loginForm.reset();
  loginError.classList.remove("show");
});

if (localStorage.getItem("campusLibraryTheme") === "dark") document.body.classList.add("dark");
if (sessionStorage.getItem("campusLibraryAuthenticated") === "true") unlockApp();
const rememberedLogin = JSON.parse(localStorage.getItem("aucasLibraryLogin") || "null");
if (rememberedLogin) {
  loginForm.elements.username.value = rememberedLogin.username || "";
  loginForm.elements.password.value = rememberedLogin.password || "";
  document.getElementById("rememberLogin").checked = true;
}
seedData();
render();
