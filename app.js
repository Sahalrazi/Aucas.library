const storageKeys = { members: "campusLibraryMembers", records: "campusLibraryRecords", departments: "campusLibraryDepartments", deleted: "campusLibraryDeleted", books: "campusLibraryBooks", deletedDepartments: "campusLibraryDeletedDepartments" };
const DEMO_MODE = true;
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
  page: "dashboard",
  deptFilter: "",
  yearFilter: "",
  search: "",
  pendingIssue: null,
  reportDept: "",
  reportPeriod: "all",
  reportStatus: "all",
  reportStart: "",
  reportEnd: ""
};

const root = document.getElementById("pageRoot");
const personModal = document.getElementById("personModal");
const personForm = document.getElementById("personForm");
const photoInput = document.getElementById("photoInput");
let photoData = "";
let photoSourceImage = null;
let photoPanX = 0;
let photoPanY = 0;
let saveQueue = Promise.resolve();
const privatePhotoUrls = new Map();
const privatePhotoRequests = new Map();
const privatePhotoObserver = "IntersectionObserver" in window
  ? new IntersectionObserver(entries => {
      entries.forEach(entry => {
        if (!entry.isIntersecting) return;
        const image = entry.target;
        privatePhotoObserver.unobserve(image);
        loadPrivatePhoto(image.dataset.privatePhoto).catch(error => showToast(`Photo could not be loaded: ${error.message}`));
      });
    }, { rootMargin: "180px" })
  : null;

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
  if (pathname?.startsWith("data:image/")) {
    privatePhotoUrls.set(pathname, pathname);
    document.querySelectorAll("img[data-private-photo]").forEach(image => {
      if (image.dataset.privatePhoto === pathname) image.src = pathname;
    });
    return Promise.resolve(pathname);
  }
  if (privatePhotoUrls.has(pathname)) return Promise.resolve(privatePhotoUrls.get(pathname));
  if (privatePhotoRequests.has(pathname)) return privatePhotoRequests.get(pathname);

  const request = (async () => {
    const token = sessionStorage.getItem("campusLibraryToken");
    const response = await fetch(`/api/photo?pathname=${encodeURIComponent(pathname)}`, {
      ...(DEMO_MODE ? {} : { headers: token ? { Authorization: `Bearer ${token}` } : {} }),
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
    } else if (privatePhotoObserver && image.dataset.photoObserved !== "true") {
      image.dataset.photoObserved = "true";
      privatePhotoObserver.observe(image);
    } else {
      loadPrivatePhoto(pathname).catch(error => showToast(`Photo could not be loaded: ${error.message}`));
    }
  });
}

async function saveData() {
  const snapshot = structuredClone(currentLibraryData());
  updateReminderCount();
  if (DEMO_MODE) {
    for (const member of [...snapshot.members, ...snapshot.deleted]) {
      if (member.photo?.startsWith("data:image/")) {
        try {
          member.photo = await uploadPhoto(member.photo);
        } catch (error) {
          showToast(`Photo saved locally only: ${error.message}`);
        }
      }
    }
    cacheLibraryData(snapshot);
    try {
      await apiRequest("/api/library", { method: "PUT", body: JSON.stringify({ data: snapshot }) });
    } catch (error) {
      showToast(`Saved on this device. Cloud sync unavailable: ${error.message}`);
    }
    return true;
  }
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
  if (DEMO_MODE) {
    try {
      const result = await apiRequest("/api/library");
      if (result.data) {
        state.members = result.data.members || cached.members;
        state.records = result.data.records || cached.records;
        state.departments = result.data.departments || cached.departments;
        state.deleted = result.data.deleted || cached.deleted;
        state.books = result.data.books || cached.books;
        state.deletedDepartments = result.data.deletedDepartments || cached.deletedDepartments;
        cacheLibraryData(currentLibraryData());
      } else {
        const hasCachedData = cached.members.length || cached.records.length || cached.deleted.length ||
          JSON.stringify(cached.departments) !== JSON.stringify(defaultLibraryData().departments) ||
          cached.books.length || cached.deletedDepartments.length;
        if (hasCachedData) {
          for (const member of [...cached.members, ...cached.deleted]) {
            if (member.photo?.startsWith("data:image/")) {
              try {
                member.photo = await uploadPhoto(member.photo);
              } catch (error) {
                showToast(`Photo saved locally only: ${error.message}`);
              }
            }
          }
          cacheLibraryData(cached);
          await saveData();
        } else {
          Object.assign(state, defaultLibraryData());
          cacheLibraryData(currentLibraryData());
        }
      }
    } catch (error) {
      showToast(`Opening demo data from this device: ${error.message}`);
    }
    return;
  }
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
  const members = state.members.filter(member =>
    !state.search || `${member.name} ${member.department || ""} ${member.position || ""} ${member.phone}`.toLowerCase().includes(state.search)
  );
  root.innerHTML = `
    <div class="page-header"><div><p class="eyebrow">AUCAS Library profiles</p><h1>Home</h1><p>Open a member profile to view details and complete book history.</p></div></div>
    <section class="profile-directory">
      ${members.length ? members.map(member => {
        const records = state.records.filter(record => record.memberId === member.id);
        const active = records.filter(record => !record.returned).length;
        const searchMatch = state.search && `${member.name} ${member.department || ""} ${member.position || ""} ${member.phone}`.toLowerCase().includes(state.search);
        return `<button type="button" class="profile-directory-card${searchMatch ? " search-match" : ""}" data-profile-member="${member.id}">
          ${avatar(member)}
          <strong>${escapeHtml(member.name)}</strong>
          <span>${escapeHtml(member.type === "teacher" ? (member.position || "Faculty") : `${member.department}${member.year ? ` · ${member.year}` : ""}`)}</span>
          <small>${records.length} books · ${active} issued</small>
        </button>`;
      }).join("") : `<div class="panel empty-state"><strong>No profiles found</strong>Add a student or teacher to begin.</div>`}
    </section>`;
}

function renderDashboard() {
  let active = 0;
  let returned = 0;
  let overdue = 0;
  const memberById = new Map(state.members.map(member => [member.id, member]));
  const monthlyCounts = new Map();
  const departmentMap = new Map();
  state.records.forEach(record => {
    if (record.returned) returned++;
    else {
      active++;
      if (statusFor(record).className === "overdue") overdue++;
    }

    const issueMonth = record.issueDate?.slice(0, 7);
    if (issueMonth) {
      const counts = monthlyCounts.get(issueMonth) || { issued: 0, returned: 0 };
      counts.issued++;
      monthlyCounts.set(issueMonth, counts);
    }
    const returnMonth = record.returned ? record.returnedDate?.slice(0, 7) : "";
    if (returnMonth) {
      const counts = monthlyCounts.get(returnMonth) || { issued: 0, returned: 0 };
      counts.returned++;
      monthlyCounts.set(returnMonth, counts);
    }

    const member = memberById.get(record.memberId);
    if (member) departmentMap.set(member.department, (departmentMap.get(member.department) || 0) + 1);
  });
  const totalBooks = state.books.reduce((sum, book) => sum + Number(book.copies || 0), 0);
  const available = Math.max(0, totalBooks - active);
  const months = Array.from({ length: 12 }, (_, index) => {
    const date = new Date();
    date.setDate(1);
    date.setMonth(date.getMonth() - 11 + index);
    return date;
  });
  const monthKey = date => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
  const monthly = months.map(date => {
    const key = monthKey(date);
    const counts = monthlyCounts.get(key) || { issued: 0, returned: 0 };
    return {
      label: date.toLocaleDateString("en-IN", { month: "short" }).replace("Sept", "Sep"),
      issued: counts.issued,
      returned: counts.returned
    };
  });
  const monthlyMax = Math.max(...monthly.flatMap(item => [item.issued, item.returned]), 1);
  const departments = [...departmentMap.entries()].sort((a, b) => b[1] - a[1]);
  const departmentTotal = departments.reduce((sum, item) => sum + item[1], 0);
  const chartColors = ["#8b1233", "#c23c5b", "#e4788e", "#f0a8b5", "#f6cbd2", "#78576a"];
  let pieStart = 0;
  const pieStops = departments.map(([name, count], index) => {
    const start = pieStart;
    pieStart += departmentTotal ? count / departmentTotal * 100 : 0;
    return `${chartColors[index % chartColors.length]} ${start}% ${pieStart}%`;
  });
  const lineMonths = months.slice(-6);
  const trends = lineMonths.map(date => {
    const key = monthKey(date);
    return {
      label: date.toLocaleDateString("en-IN", { month: "short" }).replace("Sept", "Sep"),
      issued: (monthlyCounts.get(key) || { issued: 0 }).issued
    };
  });
  const trendSeries = departments.slice(0, 5).map(([department]) => ({
    department,
    values: lineMonths.map(date => {
      const key = monthKey(date);
      return state.records.reduce((count, record) => {
        if (!record.issueDate?.startsWith(key)) return count;
        const member = memberById.get(record.memberId);
        return count + (member?.department === department ? 1 : 0);
      }, 0);
    })
  }));
  const trendMax = Math.max(...trends.map(item => item.issued), ...trendSeries.flatMap(series => series.values), 1);
  const points = trends.map((item, index) => {
    const x = 30 + index * 88;
    const y = 132 - item.issued / trendMax * 100;
    return `${x},${y}`;
  }).join(" ");
  const areaPoints = `30,132 ${points} 470,132`;
  const trendPolylines = trendSeries.map((series, seriesIndex) => {
    const seriesPoints = series.values.map((value, index) => {
      const x = 30 + index * 88;
      const y = 132 - value / trendMax * 100;
      return `${x},${y}`;
    }).join(" ");
    return `<polyline class="trend-line trend-line-${seriesIndex}" style="stroke:${chartColors[seriesIndex % chartColors.length]}" points="${seriesPoints}"/>${series.values.map((value,index) => `<circle class="trend-point" style="stroke:${chartColors[seriesIndex % chartColors.length]}" cx="${30+index*88}" cy="${132-value/trendMax*100}" r="3"><title>${escapeHtml(series.department)}: ${value} issues</title></circle>`).join("")}`;
  }).join("");
  const recent = [...state.records].reverse().slice(0, 5);
  const studentCount = state.members.reduce((count, member) => count + (member.type === "student" ? 1 : 0), 0);
  root.innerHTML = `
    <div class="dashboard-welcome"><div><p class="eyebrow">AUCAS LIBRARY · OVERVIEW</p><h1>Dashboard</h1><p>Library activity and circulation at a glance.</p></div><div class="dashboard-date">${new Intl.DateTimeFormat("en-IN",{weekday:"long",day:"numeric",month:"long",year:"numeric"}).format(new Date())}</div></div>
    <section class="stats-grid dashboard-stats">
      <article class="stat-card"><div class="stat-card-top"><div class="stat-icon">${icon("users")}</div><span class="trend">Registered</span></div><strong>${state.members.length}</strong><span>Total Members <small>${studentCount} students</small></span></article>
      <button class="stat-card stat-card-button" data-open-book-catalog><div class="stat-card-top"><div class="stat-icon green">${icon("book")}</div><span class="trend">Manage catalog</span></div><strong>${totalBooks.toLocaleString("en-IN")}</strong><span>Books in Library <small>${available.toLocaleString("en-IN")} available</small></span></button>
      <article class="stat-card"><div class="stat-card-top"><div class="stat-icon orange">${icon("return")}</div><span class="trend">In circulation</span></div><strong>${active}</strong><span>Books Issued <small>${returned} returned</small></span></article>
      <article class="stat-card"><div class="stat-card-top"><div class="stat-icon red">${icon("warning")}</div><span class="trend">Needs follow-up</span></div><strong>${overdue}</strong><span>Overdue Books <small>Require attention</small></span></article>
    </section>
    <section class="dashboard-charts">
      <article class="panel dashboard-chart monthly-chart"><div class="panel-header"><h2>${icon("book")} Monthly Issue &amp; Return</h2><span class="chart-legend-inline"><i></i> Issued <i></i> Returned</span></div>
        <div class="monthly-bars">${monthly.map(item => `<div class="month-column" title="${item.issued} issued, ${item.returned} returned"><div class="month-bars"><span class="month-bar issued-bar" style="--bar:${Math.max(3,item.issued/monthlyMax*100)}%"></span><span class="month-bar returned-bar" style="--bar:${Math.max(3,item.returned/monthlyMax*100)}%"></span></div><small>${item.label}</small></div>`).join("")}</div>
      </article>
      <article class="panel dashboard-chart department-chart"><div class="panel-header"><h2>${icon("users")} Department Borrowing</h2></div>
        <div class="department-chart-content"><div class="department-donut" style="--pie:${pieStops.length ? `conic-gradient(${pieStops.join(",")})` : "conic-gradient(var(--line) 0 100%)"}"><div><strong>${departmentTotal}</strong><small>Issues</small></div></div><div class="department-legend">${departments.length ? departments.slice(0,5).map(([name,count],index)=>`<span><i style="--legend:${chartColors[index%chartColors.length]}"></i>${escapeHtml(name)}<strong>${departmentTotal ? Math.round(count/departmentTotal*100) : 0}%</strong></span>`).join("") : `<span class="chart-empty">Issue a book to see department activity.</span>`}</div></div>
      </article>
      <article class="panel dashboard-chart trend-chart"><div class="panel-header"><h2>${icon("return")} Borrowing Trends</h2><span class="chart-total">Last 6 months</span></div>
        <div class="trend-plot"><svg viewBox="0 0 500 165" role="img" aria-label="Monthly book issues by department over the last six months"><defs><linearGradient id="trendFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#b3244a" stop-opacity=".18"/><stop offset="100%" stop-color="#b3244a" stop-opacity="0"/></linearGradient></defs><path class="trend-gridline" d="M30 32H470M30 82H470M30 132H470"/><polygon class="trend-area" points="${areaPoints}"/>${trendPolylines || `<polyline class="trend-line" points="${points}"/>`}${trends.map((item,index)=>`<circle class="trend-point trend-total-point" cx="${30+index*88}" cy="${132-item.issued/trendMax*100}" r="3"><title>${item.issued} total issues</title></circle>`).join("")}</svg><div class="trend-labels">${trends.map(item=>`<span>${item.label}</span>`).join("")}</div></div>
      </article>
    </section>
    <section class="dashboard-lower">
      <article class="panel"><div class="panel-header"><h2>${icon("return")} Recent Transactions</h2><button data-page-link="records">View all →</button></div><div class="table-wrap">${renderTransactions(recent)}</div></article>
      <article class="panel"><div class="panel-header"><h2>${icon("plus")} Quick Actions</h2></div><div class="quick-actions dashboard-quick-actions">
        <button class="quick-action" data-open-person="student">${icon("users")}<strong>Add Student</strong></button>
        <button class="quick-action" data-open-person="teacher">${icon("users")}<strong>Add Teacher</strong></button>
        <button class="quick-action" data-open-book-catalog>${icon("book")}<strong>Add Book</strong></button>
        <button class="quick-action" data-page-link="books">${icon("return")}<strong>Issue Book</strong></button>
      </div></article>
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

function downloadDepartmentStudents() {
  const department = state.deptFilter;
  if (!department) {
    showToast("Select a department to export its students");
    return;
  }
  const students = state.members.filter(member => member.type === "student" && member.department === department);
  if (!students.length) {
    showToast(`No students found in ${department}`);
    return;
  }
  const quote = value => `"${String(value ?? "").replaceAll('"', '""')}"`;
  const rows = [
    ["Department", department],
    ["Student count", students.length],
    [],
    ["Name", "Year", "Phone"],
    ...students.map(member => [member.name, member.year || "", member.phone])
  ];
  const csv = `\uFEFF${rows.map(row => row.map(quote).join(",")).join("\r\n")}`;
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `AUCAS_${department.replace(/[^a-z0-9]+/gi, "-")}_Students.csv`;
  link.click();
  URL.revokeObjectURL(url);
  showToast(`${students.length} ${department} students exported`);
}

function renderPeople(type) {
  const isStudent = type === "student";
  const title = isStudent ? "Students" : "Teachers";
  const members = state.members.filter(member => member.type === type).filter(member =>
    (isStudent ? Boolean(state.deptFilter) && member.department === state.deptFilter : !state.deptFilter || member.department === state.deptFilter) &&
    (!isStudent || !state.yearFilter || member.year === state.yearFilter) &&
    (!state.search || `${member.name} ${member.department || ""} ${member.position || ""} ${member.phone}`.toLowerCase().includes(state.search))
  );
  const departments = state.departments;
  root.innerHTML = `
    <div class="page-header"><div><h1>${title}</h1><p>${isStudent && !state.deptFilter ? "Select a department to view members." : `${members.length} ${isStudent ? "students" : "teachers"} in the library system.`}</p></div><div class="header-actions">${isStudent && state.deptFilter ? `<button class="button secondary" id="exportDepartmentStudents">Export student list</button>` : ""}<button class="button secondary" id="openRecycleBin">Recycle Bin (${state.deleted.length})</button><button class="button primary" data-open-person="${type}">${icon("plus")} Add ${isStudent ? "Student" : "Teacher"}</button></div></div>
    <div class="toolbar"><div class="filters"><select class="filter-select" id="departmentFilter"><option value="" ${!state.deptFilter ? "selected":""}>Select Department</option>${departments.map(dept => `<option ${state.deptFilter === dept ? "selected":""}>${escapeHtml(dept)}</option>`).join("")}</select>${isStudent ? `<select class="filter-select" id="yearFilter"><option value="">All Years</option><option ${state.yearFilter === "First Year" ? "selected" : ""}>First Year</option><option ${state.yearFilter === "Second Year" ? "selected" : ""}>Second Year</option><option ${state.yearFilter === "Third Year" ? "selected" : ""}>Third Year</option></select>` : ""}<button type="button" class="button secondary manage-departments" id="manageDepartments">+ Add Department</button></div></div>
    ${members.length ? `<div class="person-grid">${members.map(member => `
      <article class="person-card">${avatar(member)}<h3>${escapeHtml(member.name)}</h3><p>${escapeHtml(isStudent ? `${member.department}${member.year ? ` · ${member.year}` : ""}` : (member.position || "Faculty"))}</p><div class="person-phone">+${escapeHtml(member.phone)}</div><div class="card-actions"><button class="small-button" data-view-member="${member.id}">View details</button><button class="small-button" data-edit-member="${member.id}">Edit</button><button class="small-button whatsapp" data-whatsapp="${member.id}">WhatsApp</button><button class="small-button danger-text" data-delete-member="${member.id}">Delete</button></div></article>
    `).join("")}</div>` : `<div class="panel empty-state"><strong>${isStudent && !state.deptFilter ? "Select a department" : "No members found"}</strong>${isStudent && !state.deptFilter ? "Choose BCA, BBA or another department to view students." : `Add a ${isStudent ? "student" : "teacher"} or change the department filter.`}</div>`}`;
}

function renderBooks() {
  const memberType = document.getElementById("memberTypeFilter")?.value || "";
  root.innerHTML = `
    <div class="page-header"><div><h1>Issue a Book</h1><p>Assign a book and set the return date.</p></div></div>
    <section class="issue-layout">
      <form class="panel issue-form" id="issueForm">
        <h2>Issue details</h2>
        <div class="issue-success" id="issueSuccess" role="status" hidden></div>
        <div class="form-grid">
          <label class="field full"><span>Member type</span><select id="memberTypeFilter"><option value="">All members</option><option value="student" ${memberType === "student" ? "selected" : ""}>Student</option><option value="teacher" ${memberType === "teacher" ? "selected" : ""}>Teacher</option></select></label>
          <label class="field full" id="issueDepartmentField"><span>Department</span><select id="issueDepartment"><option value="">All departments</option>${state.departments.map(dept => `<option>${escapeHtml(dept)}</option>`).join("")}</select></label>
          <label class="field full" id="issueYearField"><span>Student year</span><select id="issueYear"><option value="">All years</option><option>First Year</option><option>Second Year</option><option>Third Year</option></select></label>
          <label class="field full" id="issuePositionField" hidden><span>Position</span><select id="issuePosition"><option value="">All positions</option><option>Principal</option><option>Vice Principal</option><option>HOD</option><option>Assistant Professor</option><option>Office Staff</option></select></label>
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
  refreshIssueMembers();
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
  const year = document.getElementById("issueYear")?.value || "";
  const position = document.getElementById("issuePosition")?.value || "";
  const select = document.getElementById("memberSelect");
  if (!select) return;
  const departmentField = document.getElementById("issueDepartmentField");
  const yearField = document.getElementById("issueYearField");
  const positionField = document.getElementById("issuePositionField");
  if (departmentField) departmentField.hidden = type === "teacher";
  if (yearField) yearField.hidden = type === "teacher";
  if (positionField) positionField.hidden = type !== "teacher" && type !== "";
  const options = state.members.filter(member => {
    if (type && member.type !== type) return false;
    if (member.type === "teacher") {
      return !position || member.position === position;
    }
    if (position) return false;
    return (!department || member.department === department) &&
      (!year || member.year === year);
  });
  select.innerHTML = `<option value="">Choose a member</option>${options.map(member => `<option value="${member.id}">${escapeHtml(member.name)} — ${escapeHtml(member.year || "Faculty")}</option>`).join("")}`;
  updateMemberPreview();
}

function localDateKey(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function reportDateRange() {
  const today = new Date();
  const end = localDateKey(today);
  if (state.reportPeriod === "today") return { start: end, end };
  if (state.reportPeriod === "week") {
    const start = new Date(today);
    start.setDate(today.getDate() - ((today.getDay() + 6) % 7));
    return { start: localDateKey(start), end };
  }
  if (state.reportPeriod === "month") {
    return { start: localDateKey(new Date(today.getFullYear(), today.getMonth(), 1)), end };
  }
  if (state.reportPeriod === "custom") return { start: state.reportStart, end: state.reportEnd };
  return { start: "", end: "" };
}

function reportRecordMatches(record, status = state.reportStatus) {
  const member = state.members.find(item => item.id === record.memberId);
  if (!member || (state.reportDept && member.department !== state.reportDept)) return false;
  if (status === "returned" && !record.returned) return false;
  if (status === "overdue" && (record.returned || statusFor(record).className !== "overdue")) return false;
  const { start, end } = reportDateRange();
  if (!start && !end) return true;
  if (!start || (end && start > end)) return false;
  const dates = status === "returned"
    ? [record.returnedDate]
    : status === "issued" || status === "overdue"
      ? [record.issueDate]
      : [record.issueDate, record.returned ? record.returnedDate : ""];
  return dates.some(date => date && date >= start && (!end || date <= end));
}

function filteredReportRecords(status = state.reportStatus) {
  return state.records.filter(record =>
    reportRecordMatches(record, status) &&
    (!state.search || `${personName(record)} ${record.book}`.toLowerCase().includes(state.search))
  ).slice().reverse();
}

function renderRecords() {
  const records = filteredReportRecords();
  const issuedCount = filteredReportRecords("issued").length;
  const returnedCount = filteredReportRecords("returned").length;
  const overdueCount = filteredReportRecords("overdue").length;
  const range = reportDateRange();
  const periodLabel = state.reportPeriod === "all" ? "All dates"
    : state.reportPeriod === "today" ? "Today"
      : state.reportPeriod === "week" ? "This week"
        : state.reportPeriod === "month" ? "This month"
          : `${range.start ? formatDate(range.start) : "Start"} – ${range.end ? formatDate(range.end) : "End"}`;
  root.innerHTML = `
    <div class="page-header"><div><h1>Library Reports</h1><p>Filter circulation by date, status, and department, then export a report.</p></div><button class="button primary" id="downloadReportPdf">${icon("book")} Download PDF</button></div>
    <section class="report-stats">
      <article><span>Books Issued</span><strong>${issuedCount}</strong><small>${periodLabel}</small></article>
      <article><span>Books Returned</span><strong>${returnedCount}</strong><small>${periodLabel}</small></article>
      <article><span>Overdue Books</span><strong>${overdueCount}</strong><small>Needs follow-up</small></article>
    </section>
    <div class="toolbar report-toolbar"><div class="filters">
      <select class="filter-select" id="recordPeriodFilter"><option value="all" ${state.reportPeriod === "all" ? "selected" : ""}>All time</option><option value="today" ${state.reportPeriod === "today" ? "selected" : ""}>Today</option><option value="week" ${state.reportPeriod === "week" ? "selected" : ""}>This week</option><option value="month" ${state.reportPeriod === "month" ? "selected" : ""}>This month</option><option value="custom" ${state.reportPeriod === "custom" ? "selected" : ""}>Custom range</option></select>
      ${state.reportPeriod === "custom" ? `<label class="date-filter"><span>From</span><input class="filter-select" id="reportStartDate" type="date" value="${escapeHtml(state.reportStart)}" /></label><label class="date-filter"><span>To</span><input class="filter-select" id="reportEndDate" type="date" value="${escapeHtml(state.reportEnd)}" /></label>` : ""}
      <select class="filter-select" id="recordStatusFilter"><option value="all" ${state.reportStatus === "all" ? "selected" : ""}>All records</option><option value="issued" ${state.reportStatus === "issued" ? "selected" : ""}>Issued</option><option value="returned" ${state.reportStatus === "returned" ? "selected" : ""}>Returned</option><option value="overdue" ${state.reportStatus === "overdue" ? "selected" : ""}>Overdue</option></select>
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
  pdf.text("AUCAS Library Report", pageWidth - 36, 58, { align: "right" });
  pdf.setFont("helvetica", "normal");
  pdf.setFontSize(9);
  pdf.setTextColor(110, 119, 137);
  const { start, end } = reportDateRange();
  const periodLabel = state.reportPeriod === "all" ? "All dates"
    : state.reportPeriod === "today" ? "Today"
      : state.reportPeriod === "week" ? "This week"
        : state.reportPeriod === "month" ? "This month"
          : `${start ? formatDate(start) : "Start"} - ${end ? formatDate(end) : "End"}`;
  const statusLabel = state.reportStatus[0].toUpperCase() + state.reportStatus.slice(1);
  pdf.text(`Period: ${periodLabel} · ${statusLabel}`, pageWidth - 36, 76, { align: "right" });
  pdf.text(state.reportDept ? `Department: ${state.reportDept}` : "Department: All Departments", pageWidth - 36, 90, { align: "right" });

  const records = filteredReportRecords();
  const issued = filteredReportRecords("issued").length;
  const returned = filteredReportRecords("returned").length;
  const due = filteredReportRecords("overdue").length;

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
  pdf.save(`AUCAS_Library_${state.reportStatus}_${state.reportPeriod}${state.reportDept ? `_${state.reportDept.replace(/[^a-z0-9]+/gi, "-")}` : ""}.pdf`);
  showToast("PDF report downloaded");
}

function renderAbout() {
  root.innerHTML = `<div class="page-header"><div><h1>About Us</h1><p>Campus Library Management System</p></div></div><article class="panel about-card"><h2>Smart, simple library operations</h2><p>Campus Library helps colleges manage student and teacher memberships, issue books, track due dates, and send timely WhatsApp reminders from one easy dashboard.</p><div class="feature-list"><div class="feature"><strong>Member Management</strong><span>Add departments, years, photos, and phone numbers.</span></div><div class="feature"><strong>Book Tracking</strong><span>Issue, return, and monitor every circulation record.</span></div><div class="feature"><strong>Smart Reminders</strong><span>Send direct WhatsApp messages for due and overdue books.</span></div></div></article>`;
}

function renderSettings() {
  const selectedTheme = localStorage.getItem("campusLibraryColorTheme") || "plum";
  const isDark = document.body.classList.contains("dark");
  root.innerHTML = `
    <div class="page-header"><div><p class="eyebrow">Preferences</p><h1>Settings</h1><p>Personalize your library workspace.</p></div></div>
    <section class="settings-layout">
      <article class="panel settings-panel">
        <div class="settings-heading"><span class="settings-symbol">${icon("book")}</span><div><h2>Appearance</h2><p>Choose the colour style for your dashboard.</p></div></div>
        <div class="theme-grid">
          <button type="button" class="theme-card ${selectedTheme === "burgundy" ? "active" : ""}" data-color-theme="burgundy"><span class="theme-preview theme-preview-burgundy"></span><strong>Library Burgundy</strong></button>
          <button type="button" class="theme-card ${selectedTheme === "blue" ? "active" : ""}" data-color-theme="blue"><span class="theme-preview theme-preview-blue"></span><strong>Classic Blue</strong></button>
          <button type="button" class="theme-card ${selectedTheme === "sage" ? "active" : ""}" data-color-theme="sage"><span class="theme-preview theme-preview-sage"></span><strong>Library Sage</strong></button>
          <button type="button" class="theme-card ${selectedTheme === "navy" ? "active" : ""}" data-color-theme="navy"><span class="theme-preview theme-preview-navy"></span><strong>Midnight Navy</strong></button>
          <button type="button" class="theme-card ${selectedTheme === "emerald" ? "active" : ""}" data-color-theme="emerald"><span class="theme-preview theme-preview-emerald"></span><strong>Emerald Library</strong></button>
          <button type="button" class="theme-card ${selectedTheme === "plum" ? "active" : ""}" data-color-theme="plum"><span class="theme-preview theme-preview-plum"></span><strong>Modern Plum</strong></button>
        </div>
      </article>
      <article class="panel settings-panel">
        <div class="settings-heading"><span class="settings-symbol">${isDark ? "☾" : "☼"}</span><div><h2>Dark mode</h2><p>The top navigation stays light so the AUCAS logo remains clear.</p></div></div>
        <button type="button" class="setting-toggle ${isDark ? "enabled" : ""}" data-toggle-dark aria-pressed="${isDark}"><span>${isDark ? "Dark mode is on" : "Dark mode is off"}</span><i></i></button>
      </article>
      <article class="panel settings-panel settings-data">
        <div class="settings-heading"><span class="settings-symbol">${icon("users")}</span><div><h2>Library data</h2><p>Demo records are saved on this device and synchronized with the shared demo database.</p></div></div>
      </article>
    </section>`;
}

function setColorTheme(theme) {
  const validThemes = ["burgundy", "blue", "sage", "navy", "emerald", "plum"];
  if (!validThemes.includes(theme)) return;
  document.body.classList.remove("theme-blue", "theme-sage", "theme-navy", "theme-emerald", "theme-plum");
  if (theme !== "burgundy") document.body.classList.add(`theme-${theme}`);
  localStorage.setItem("campusLibraryColorTheme", theme);
  if (state.page === "settings") renderSettings();
}

function toggleDarkMode() {
  document.body.classList.toggle("dark");
  localStorage.setItem("campusLibraryTheme", document.body.classList.contains("dark") ? "dark" : "light");
  if (state.page === "settings") renderSettings();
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
  if (state.page === "settings") renderSettings();
  if (state.page === "about") renderAbout();
  document.querySelector(".sidebar")?.classList.remove("open");
  hydratePrivatePhotos();
}

let editingMemberId = null;

function openPersonModal(type, member = null) {
  personForm.reset();
  photoData = "";
  photoSourceImage = null;
  photoPanX = 0;
  photoPanY = 0;
  document.getElementById("photoAdjust").hidden = true;
  editingMemberId = member?.id || null;
  personForm.elements.type.value = member?.type || type;
  document.getElementById("photoPreview").innerHTML = `<svg viewBox="0 0 24 24"><path d="M20 21a8 8 0 0 0-16 0M12 13a5 5 0 1 0 0-10 5 5 0 0 0 0 10Z"/></svg>`;
  document.getElementById("personType").value = member?.type || type;
  document.getElementById("personModalTitle").textContent = member ? `Edit ${member.type === "student" ? "Student" : "Teacher"}` : (type === "student" ? "Add Student" : "Add Teacher");
  const departmentSelect = personForm.elements.department;
  departmentSelect.innerHTML = `<option value="">Select department</option>${state.departments.map(department => `<option>${escapeHtml(department)}</option>`).join("")}`;
  const positionSelect = personForm.elements.position;
  const memberDepartment = document.querySelector(".member-department");
  const teacherPosition = document.querySelector(".teacher-position");
  const isTeacher = (member?.type || type) === "teacher";
  memberDepartment.style.display = isTeacher ? "none" : "flex";
  departmentSelect.required = !isTeacher;
  teacherPosition.style.display = isTeacher ? "flex" : "none";
  if (positionSelect) positionSelect.required = isTeacher;
  if (member) {
    personForm.elements.name.value = member.name;
    departmentSelect.value = member.department || "";
    personForm.elements.year.value = member.year || "";
    if (positionSelect) positionSelect.value = member.position || "";
    personForm.elements.phone.value = member.phone;
    if (member.photo) {
      photoData = member.photo;
      document.getElementById("photoPreview").innerHTML = `<img src="${escapeHtml(member.photo)}" alt="${escapeHtml(member.name)}">`;
    }
  } else if (type === "student" && state.deptFilter) {
    departmentSelect.value = state.deptFilter;
  }
  document.querySelector(".student-year").style.display = (member?.type || type) === "student" ? "flex" : "none";
  personModal.classList.add("open");
  personModal.setAttribute("aria-hidden", "false");
  personForm.elements.name.focus();
}

function closePersonModal() {
  personModal.classList.remove("open");
  personModal.setAttribute("aria-hidden", "true");
  editingMemberId = null;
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
  content.innerHTML = `<div class="recycle-actions"><button type="button" class="button danger" data-empty-recycle ${(state.deleted.length || state.deletedDepartments.length) ? "" : "disabled"}>Clear Recycle Bin</button></div><div class="recycle-section"><h3>Members</h3>${memberRows || `<div class="empty-state compact"><strong>No deleted members</strong></div>`}</div><div class="recycle-section"><h3>Departments</h3>${departmentRows || `<div class="empty-state compact"><strong>No deleted departments</strong></div>`}</div>`;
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
  const records = state.records.filter(record => record.memberId === member.id).slice().reverse();
  const historyRows = records.length
    ? records.map(record => `<tr><td>${escapeHtml(record.book)}</td><td>${formatDate(record.issueDate)}</td><td>${formatDate(record.dueDate)}</td><td>${record.returned ? `Returned ${formatDate(record.returnedDate)}` : escapeHtml(statusFor(record).label)}</td></tr>`).join("")
    : `<tr><td colspan="4" class="chart-empty">No books have been issued.</td></tr>`;
  const memberRole = member.type === "teacher"
    ? `${member.position || "Faculty"}${member.department ? ` · ${member.department}` : ""}`
    : `${member.department}${member.year ? ` · ${member.year}` : ""}`;
  content.innerHTML = `
    <div class="detail-profile">${photo}<div><h3>${escapeHtml(member.name)}</h3><p class="detail-role">${escapeHtml(memberRole)}</p><div class="detail-info">
      ${member.department ? `<div class="detail-row"><span>Department</span><strong>${escapeHtml(member.department)}</strong></div>` : ""}
      ${member.year ? `<div class="detail-row"><span>Year</span><strong>${escapeHtml(member.year)}</strong></div>` : ""}
      ${member.position ? `<div class="detail-row"><span>Position</span><strong>${escapeHtml(member.position)}</strong></div>` : ""}
      <div class="detail-row"><span>Phone</span><strong>+${escapeHtml(member.phone)}</strong></div>
    </div><div class="detail-actions"><label class="print-status"><span>Download history</span><select id="memberPrintStatus"><option value="all">All records</option><option value="issued">Issued only</option><option value="returned">Returned only</option></select></label><button class="button secondary" data-print-member="${member.id}" data-print-status="all">Download PDF</button><button class="button primary" data-detail-whatsapp="${member.id}">WhatsApp</button></div></div></div>
    <div class="member-history"><div class="panel-header"><h2>Book history</h2><span>${records.length} record${records.length === 1 ? "" : "s"}</span></div><div class="table-wrap"><table><thead><tr><th>Book</th><th>Issued</th><th>Due</th><th>Status</th></tr></thead><tbody>${historyRows}</tbody></table></div></div>`;
  hydratePrivatePhotos(content);
  detailModal.classList.add("open");
  detailModal.setAttribute("aria-hidden", "false");
}

async function imageUrlToDataUrl(source) {
  if (!source) return "";
  if (source.startsWith("data:image/")) return source;
  try {
    const response = await fetch(source);
    const blob = await response.blob();
    return await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
  } catch { return ""; }
}

async function printMemberProfile(memberId, statusFilter = "all") {
  const member = state.members.find(item => item.id === memberId);
  if (!member) return;
  if (!window.jspdf) { showToast("PDF library could not be loaded"); return; }
  const { jsPDF } = window.jspdf;
  const pdf = new jsPDF({ unit:"pt", format:"a4" });
  const pageWidth = pdf.internal.pageSize.getWidth();
  let photoSrc = "";
  if (member.photo) {
    if (member.photo.startsWith("data:image/")) photoSrc = member.photo;
    else {
      try {
        const objectUrl = await loadPrivatePhoto(member.photo);
        photoSrc = await imageUrlToDataUrl(objectUrl);
      } catch { photoSrc = ""; }
    }
  }
  try {
    const logoResponse = await fetch("assets/aucas-library-logo-transparent.png");
    const logoBlob = await logoResponse.blob();
    const logoData = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = reject;
      reader.readAsDataURL(logoBlob);
    });
    pdf.addImage(logoData, "PNG", 36, 24, 170, 64);
  } catch (_) {}
  let records = state.records.filter(record => record.memberId === memberId).slice().reverse();
  if (statusFilter === "issued") records = records.filter(record => !record.returned);
  if (statusFilter === "returned") records = records.filter(record => record.returned);
  const role = member.type === "teacher"
    ? `${member.position || "Faculty"}${member.department ? ` · ${member.department}` : ""}`
    : `${member.department || ""}${member.year ? ` · ${member.year}` : ""}`;
  const statusTitle = statusFilter === "issued" ? "Issued only" : statusFilter === "returned" ? "Returned only" : "All records";
  pdf.setFont("helvetica","bold"); pdf.setFontSize(20); pdf.setTextColor(148,19,49);
  pdf.text(member.name, 36, 112);
  pdf.setFont("helvetica","normal"); pdf.setFontSize(11); pdf.setTextColor(90,99,119);
  pdf.text(role || member.type, 36, 130);
  pdf.setFillColor(248,245,246); pdf.roundedRect(pageWidth - 146, 100, 110, 110, 8, 8, "F");
  if (photoSrc) {
    try { pdf.addImage(photoSrc, photoSrc.startsWith("data:image/png") ? "PNG" : "JPEG", pageWidth - 141, 105, 100, 100); } catch (_) {}
  }
  pdf.setFont("helvetica","bold"); pdf.setFontSize(10); pdf.setTextColor(148,19,49);
  pdf.text("Member details", 36, 158);
  pdf.setFont("helvetica","normal"); pdf.setFontSize(9); pdf.setTextColor(45,55,72);
  let detailY = 178;
  if (member.department) { pdf.text(`Department: ${member.department}`,36,detailY); detailY += 16; }
  if (member.year) { pdf.text(`Year: ${member.year}`,36,detailY); detailY += 16; }
  if (member.position) { pdf.text(`Position: ${member.position}`,36,detailY); detailY += 16; }
  pdf.text(`Phone: +${member.phone}`,36,detailY);
  pdf.setFont("helvetica","bold"); pdf.setFontSize(12); pdf.setTextColor(148,19,49);
  pdf.text(`Book history · ${statusTitle}`,36,242);
  let y = 268;
  pdf.setFillColor(148,19,49); pdf.rect(36,y-16,pageWidth-72,22,"F");
  pdf.setTextColor(255,255,255); pdf.setFontSize(8);
  pdf.text("BOOK",46,y-1); pdf.text("ISSUE DATE",260,y-1); pdf.text("RETURN DATE",375,y-1); pdf.text("STATUS",490,y-1);
  y += 14;
  pdf.setTextColor(45,55,72); pdf.setFont("helvetica","normal");
  if (!records.length) {
    pdf.text("No matching records.",46,y);
  } else {
    records.forEach(record => {
      if (y > 780) { pdf.addPage(); y=50; }
      pdf.text(String(record.book).slice(0,28),46,y);
      pdf.text(formatDate(record.issueDate),260,y);
      pdf.text(formatDate(record.dueDate),375,y);
      pdf.text(record.returned ? "Returned" : statusFor(record).label,490,y);
      pdf.setDrawColor(235,239,245); pdf.line(36,y+8,pageWidth-36,y+8); y += 28;
    });
  }
  pdf.save(`AUCAS_${member.name.replace(/[^a-z0-9]+/gi,"-")}_${statusFilter}.pdf`);
  showToast("Member PDF downloaded");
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

function applyPhotoCrop() {
  if (!photoSourceImage) return;
  const canvas = document.createElement("canvas");
  canvas.width = 500;
  canvas.height = 500;
  const context = canvas.getContext("2d");
  const zoom = Number(document.getElementById("photoZoom")?.value || 1);
  const sourceSize = Math.min(photoSourceImage.naturalWidth, photoSourceImage.naturalHeight) / zoom;
  const centeredX = (photoSourceImage.naturalWidth - sourceSize) / 2;
  const centeredY = (photoSourceImage.naturalHeight - sourceSize) / 2;
  const panLimitX = Math.max(0, (photoSourceImage.naturalWidth - sourceSize) / 2);
  const panLimitY = Math.max(0, (photoSourceImage.naturalHeight - sourceSize) / 2);
  const sourceX = Math.max(0, Math.min(photoSourceImage.naturalWidth - sourceSize, centeredX + photoPanX * panLimitX));
  const sourceY = Math.max(0, Math.min(photoSourceImage.naturalHeight - sourceSize, centeredY + photoPanY * panLimitY));
  context.drawImage(photoSourceImage, sourceX, sourceY, sourceSize, sourceSize, 0, 0, 500, 500);
  photoData = canvas.toDataURL("image/jpeg", 0.88);
  document.getElementById("photoPreview").innerHTML = `<img src="${photoData}" alt="Photo preview">`;
}

function openPhotoCropEditor() {
  if (!photoSourceImage) return;
  const modal = document.getElementById("cropModal");
  document.getElementById("cropZoom").value = document.getElementById("photoZoom").value;
  modal.classList.add("open");
  modal.setAttribute("aria-hidden","false");
  drawCropEditor();
}

function drawCropEditor() {
  if (!photoSourceImage) return;
  const canvas = document.getElementById("cropCanvas");
  const context = canvas.getContext("2d");
  const zoom = Number(document.getElementById("cropZoom").value);
  const sourceSize = Math.min(photoSourceImage.naturalWidth, photoSourceImage.naturalHeight) / zoom;
  const centeredX = (photoSourceImage.naturalWidth - sourceSize) / 2;
  const centeredY = (photoSourceImage.naturalHeight - sourceSize) / 2;
  const panLimitX = Math.max(0, (photoSourceImage.naturalWidth - sourceSize) / 2);
  const panLimitY = Math.max(0, (photoSourceImage.naturalHeight - sourceSize) / 2);
  const sourceX = Math.max(0, Math.min(photoSourceImage.naturalWidth-sourceSize, centeredX+photoPanX*panLimitX));
  const sourceY = Math.max(0, Math.min(photoSourceImage.naturalHeight-sourceSize, centeredY+photoPanY*panLimitY));
  context.clearRect(0,0,500,500);
  context.drawImage(photoSourceImage, sourceX, sourceY, sourceSize, sourceSize, 0, 0, 500, 500);
}

photoInput.addEventListener("change", event => {
  const file = event.target.files[0];
  if (!file) return;
  if (file.size > 2 * 1024 * 1024) { showToast("Please choose an image under 2 MB"); return; }
  const reader = new FileReader();
  reader.onload = () => {
    const image = new Image();
    image.onload = () => {
      photoSourceImage = image;
      document.getElementById("photoAdjust").hidden = false;
      document.getElementById("photoZoom").value = "1";
      applyPhotoCrop();
    };
    image.src = reader.result;
  };
  reader.readAsDataURL(file);
});

document.getElementById("photoZoom").addEventListener("input", applyPhotoCrop);
document.getElementById("cropZoom").addEventListener("input", () => {
  document.getElementById("photoZoom").value = document.getElementById("cropZoom").value;
  applyPhotoCrop();
  drawCropEditor();
});
document.getElementById("applyCrop").addEventListener("click", () => {
  applyPhotoCrop();
  document.getElementById("cropModal").classList.remove("open");
  document.getElementById("cropModal").setAttribute("aria-hidden","true");
});
const cropCanvas = document.getElementById("cropCanvas");
let cropDragStart = null;
cropCanvas.addEventListener("pointerdown", event => {
  cropCanvas.setPointerCapture?.(event.pointerId);
  cropDragStart = { x:event.clientX, y:event.clientY, panX:photoPanX, panY:photoPanY };
});
cropCanvas.addEventListener("pointermove", event => {
  if (!cropDragStart) return;
  photoPanX = Math.max(-1, Math.min(1, cropDragStart.panX+(event.clientX-cropDragStart.x)/250));
  photoPanY = Math.max(-1, Math.min(1, cropDragStart.panY+(event.clientY-cropDragStart.y)/250));
  drawCropEditor();
});
cropCanvas.addEventListener("pointerup", event => {
  cropCanvas.releasePointerCapture?.(event.pointerId);
  cropDragStart = null;
});
const photoPreview = document.getElementById("photoPreview");
let photoDragStart = null;
photoPreview.addEventListener("dblclick", openPhotoCropEditor);
photoPreview.addEventListener("pointerdown", event => {
  if (!photoSourceImage) return;
  photoPreview.setPointerCapture?.(event.pointerId);
  photoDragStart = { x: event.clientX, y: event.clientY, panX: photoPanX, panY: photoPanY };
  photoPreview.classList.add("dragging");
});
photoPreview.addEventListener("pointermove", event => {
  if (!photoDragStart || !photoSourceImage) return;
  const rect = photoPreview.getBoundingClientRect();
  photoPanX = Math.max(-1, Math.min(1, photoDragStart.panX + (event.clientX - photoDragStart.x) / Math.max(rect.width, 1)));
  photoPanY = Math.max(-1, Math.min(1, photoDragStart.panY + (event.clientY - photoDragStart.y) / Math.max(rect.height, 1)));
  applyPhotoCrop();
});
photoPreview.addEventListener("pointerup", event => {
  photoPreview.releasePointerCapture?.(event.pointerId);
  photoDragStart = null;
  photoPreview.classList.remove("dragging");
});
photoPreview.addEventListener("pointercancel", () => {
  photoDragStart = null;
  photoPreview.classList.remove("dragging");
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
      if (DEMO_MODE) {
        photo = photoData;
        showToast(`Photo saved locally. Cloud photo sync unavailable: ${error.message}`);
      } else {
        showToast(`Photo upload failed: ${error.message}`);
        return;
      }
    }
  }
  let member;
  let previous = null;
  if (editingMemberId) {
    member = state.members.find(item => item.id === editingMemberId);
    if (!member) { closePersonModal(); return; }
    previous = structuredClone(member);
    Object.assign(member, {
      type,
      name: data.get("name").trim(),
      department: type === "student" ? data.get("department") : "",
      year: type === "student" ? data.get("year") : "",
      position: type === "teacher" ? data.get("position") : "",
      phone: data.get("phone").trim(),
      photo
    });
  } else {
    member = {
      id: `m${Date.now()}`,
      type,
      name: data.get("name").trim(),
      department: type === "student" ? data.get("department") : "",
      year: type === "student" ? data.get("year") : "",
      position: type === "teacher" ? data.get("position") : "",
      phone: data.get("phone").trim(),
      photo
    };
    state.members.push(member);
  }
  if (!await saveData()) {
    if (editingMemberId) {
      Object.assign(member, previous);
    } else {
      state.members = state.members.filter(item => item.id !== member.id);
    }
    return;
  }
  closePersonModal();
  state.page = type === "student" ? "students" : "teachers";
  state.deptFilter = type === "student" ? member.department : "";
  render();
  showToast(`${member.name} ${editingMemberId ? "updated" : "added"} successfully`);
  editingMemberId = null;
});

function closeMobileNavigation() {
  document.querySelector(".sidebar").classList.remove("open");
  document.getElementById("navBackdrop").classList.remove("open");
  document.getElementById("mobileMenu").setAttribute("aria-expanded", "false");
  document.getElementById("mobileMenu").setAttribute("aria-label", "Open navigation");
}

document.addEventListener("click", async event => {
  if (event.target.closest("[data-close-crop]")) {
    document.getElementById("cropModal").classList.remove("open");
    document.getElementById("cropModal").setAttribute("aria-hidden","true");
  }
  const emptyRecycle = event.target.closest("[data-empty-recycle]");
  if (emptyRecycle) {
    if (!confirm("Permanently clear all items in the Recycle Bin? This cannot be undone.")) return;
    state.deleted = [];
    state.deletedDepartments = [];
    if (await saveData()) {
      openRecycleBin();
      render();
      showToast("Recycle Bin cleared permanently");
    }
  }
  const profileMember = event.target.closest("[data-profile-member]");
  if (profileMember) {
    const member = state.members.find(item => item.id === profileMember.dataset.profileMember);
    if (member) openMemberDetails(member);
  }
  const printMember = event.target.closest("[data-print-member]");
  if (printMember) {
    const status = document.getElementById("memberPrintStatus")?.value || "all";
    await printMemberProfile(printMember.dataset.printMember, status);
  }
  const pageButton = event.target.closest("[data-page]");
  if (pageButton) { state.page = pageButton.dataset.page; state.search = ""; state.deptFilter = ""; document.getElementById("globalSearch").value = ""; closeMobileNavigation(); render(); }
  if (event.target.closest("#settingsButton")) {
    state.page = "settings";
    render();
  }
  const colorThemeButton = event.target.closest("[data-color-theme]");
  if (colorThemeButton) setColorTheme(colorThemeButton.dataset.colorTheme);
  if (event.target.closest("[data-toggle-dark]")) toggleDarkMode();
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
  const editMember = event.target.closest("[data-edit-member]");
  if (editMember) {
    const member = state.members.find(item => item.id === editMember.dataset.editMember);
    if (member) openPersonModal(member.type, member);
  }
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
  if (event.target.closest("#exportDepartmentStudents")) downloadDepartmentStudents();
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
  if (event.target.id === "recordPeriodFilter") {
    state.reportPeriod = event.target.value;
    render();
  }
  if (event.target.id === "reportStartDate") { state.reportStart = event.target.value; render(); }
  if (event.target.id === "reportEndDate") { state.reportEnd = event.target.value; render(); }
  if (event.target.id === "recordStatusFilter") { state.reportStatus = event.target.value; render(); }
  if (event.target.id === "recordDepartmentFilter") { state.reportDept = event.target.value; render(); }
  if (event.target.id === "departmentFilter") { state.deptFilter = event.target.value; render(); }
  if (event.target.id === "yearFilter") { state.yearFilter = event.target.value; render(); }
  if (event.target.id === "memberSelect") updateMemberPreview();
  if (event.target.id === "memberTypeFilter") {
    refreshIssueMembers();
  }
  if (event.target.id === "issueDepartment") {
    refreshIssueMembers();
  }
  if (event.target.id === "issueYear") {
    refreshIssueMembers();
  }
  if (event.target.id === "issuePosition") {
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
  const duplicate = state.records.some(item =>
    item.memberId === record.memberId &&
    item.book.trim().toLowerCase() === record.book.toLowerCase() &&
    item.issueDate === record.issueDate &&
    item.dueDate === record.dueDate &&
    !item.returned
  );
  if (duplicate) {
    showToast("This book is already issued to this member for the selected dates.");
    const member = state.members.find(item => item.id === record.memberId);
    if (member) {
      window.alert(`"${record.book}" is already issued to ${member.name}. No duplicate record was added.`);
    }
    return;
  }
  const submitButton = event.target.querySelector('button[type="submit"]');
  submitButton.disabled = true;
  state.records.push(record);
  if (!await saveData()) {
    state.records = state.records.filter(item => item.id !== record.id);
    submitButton.disabled = false;
    return;
  }
  const member = state.members.find(item => item.id === record.memberId);
  state.pendingIssue = record.id;
  event.target.reset();
  submitButton.disabled = false;
  const memberSelect = document.getElementById("memberSelect");
  if (memberSelect) {
    memberSelect.value = record.memberId;
  }
  updateMemberPreview();
  const success = document.getElementById("issueSuccess");
  if (success) {
    success.textContent = `✓ "${record.book}" was issued successfully to ${member?.name || "the selected member"}.`;
    success.hidden = false;
  }
  showToast(`"${record.book}" issued successfully to ${member?.name || "member"}`);
});

const globalSearchInput = document.getElementById("globalSearch");
globalSearchInput.addEventListener("input", event => {
  state.search = event.target.value.trim().toLower();
  if (["home","students","teachers","books","records"].includes(state.page)) render();
  if (state.page === "home" && state.search) {
    requestAnimationFrame(() => {
      const firstMatch = document.querySelector(".profile-directory-card.search-match");
      firstMatch?.scrollIntoView({ block:"nearest", behavior:"smooth" });
    });
  }
});

globalSearchInput.addEventListener("keydown", event => {
  if (event.key !== "Enter" || !state.search) return;
  const matches = state.members.filter(member =>
    `${member.name} ${member.department || ""} ${member.position || ""} ${member.phone}`.toLowerCase().includes(state.search)
  );
  if (!matches.length) return;
  state.page = "home";
  render();
  openMemberDetails(matches[0]);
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
document.getElementById("detailModal").addEventListener("click", event => { if (event.target.id === "detailModal") closeMemberDetails(); });

const loginScreen = document.getElementById("loginScreen");
const appLocked = document.getElementById("appLocked");
const loginForm = document.getElementById("loginForm");
const loginError = document.getElementById("loginError");
const passwordInput = document.getElementById("loginPassword");
const passwordToggle = document.getElementById("passwordToggle");

function showAuthError(element, error) {
  element.textContent = error.message || "The request could not be completed. Please try again.";
  element.classList.add("show");
}

async function completeLogin(result) {
  sessionStorage.setItem("campusLibraryToken", result.token);
  await loadCloudData();
  loginForm.reset();
  render();
  unlockApp();
}

passwordToggle.addEventListener("click", () => {
  const showing = passwordInput.type === "text";
  passwordInput.type = showing ? "password" : "text";
  passwordToggle.classList.toggle("showing", !showing);
  passwordToggle.setAttribute("aria-label", showing ? "Show access code" : "Hide access code");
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
      body: JSON.stringify({ accessCode: data.get("accessCode") })
    });
    await completeLogin(result);
  } catch (error) {
    sessionStorage.removeItem("campusLibraryToken");
    showAuthError(loginError, error);
  } finally {
    submitButton.disabled = false;
  }
});

document.getElementById("logoutButton").addEventListener("click", () => {
  if (DEMO_MODE) {
    showToast("Demo mode is open. No sign-in is required.");
    return;
  }
  sessionStorage.removeItem("campusLibraryToken");
  loginScreen.classList.remove("hidden");
  appLocked.classList.remove("unlocked");
  loginForm.reset();
  loginError.classList.remove("show");
});

if (localStorage.getItem("campusLibraryTheme") === "dark") document.body.classList.add("dark");
setColorTheme(localStorage.getItem("campusLibraryColorTheme") || "plum");
render();
if (DEMO_MODE) {
  loginScreen.classList.add("hidden");
  appLocked.classList.add("unlocked");
  loadCloudData().finally(() => render());
} else if (sessionStorage.getItem("campusLibraryToken")) {
  loadCloudData().then(() => {
    render();
    unlockApp();
  }).catch(error => {
    sessionStorage.removeItem("campusLibraryToken");
    loginError.textContent = error.message || "Could not load cloud data. Please sign in again.";
    loginError.classList.add("show");
  });
}
