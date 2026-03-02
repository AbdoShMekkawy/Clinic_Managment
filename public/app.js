let currentLang = "ar";
let translations = {};

// --- Loading Spinner Logic ---
function showLoading() {
  let overlay = document.getElementById("global-spinner");
  if (!overlay) {
    overlay = document.createElement("div");
    overlay.id = "global-spinner";
    overlay.className = "spinner-overlay";
    overlay.innerHTML = '<div class="spinner"></div>';
    document.body.appendChild(overlay);
  }
  overlay.style.display = "flex";
}

function hideLoading() {
  const overlay = document.getElementById("global-spinner");
  if (overlay) overlay.style.display = "none";
}

async function backupData() {
  showLoading();
  try {
    const res = await fetch("/api/backup");
    if (!res.ok) throw new Error("Backup failed");
    const blob = await res.blob();
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `audiocare_backup_${new Date().toISOString().split("T")[0]}.sqlite`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.URL.revokeObjectURL(url);
  } catch (e) {
    console.error(e);
    alert(t("error_loading") || "An error occurred");
  } finally {
    hideLoading();
  }
}

// --- Real-time Sync (Socket.io) ---
const socket = io();

socket.on("connect", () => {
  console.log(`[Socket.io] Connected with id: ${socket.id}`);
});

socket.on("disconnect", () => {
  console.log("[Socket.io] Disconnected.");
});

socket.on("patient_added", (p) => {
  console.log("[Socket.io] Patient added:", p);
  const tbody = document.getElementById("patientsTableBody");
  if (tbody) {
    // Just refresh the view for now if we are on the patients page,
    // to ensure all the action buttons and event bindings are correctly generated.
    // Wait, the plan says: "Create targeted DOM update logic for each event to prevent full page re-renders."
    // Let's implement row insertion instead.
    const newIndex = tbody.querySelectorAll("tr").length;
    const temp = document.createElement("table");
    temp.innerHTML = `<tbody>${generatePatientRowHTML(p, newIndex)}</tbody>`;
    const newRow = temp.querySelector("tr");
    if (newRow) tbody.appendChild(newRow);
    filterPatients();
  }
});

socket.on("patient_updated", (p) => {
  console.log("[Socket.io] Patient updated:", p);
  const row = document.getElementById(`patient-row-${p.id}`);
  const safeName = p.name.replace(/'/g, "\\'").replace(/"/g, "&quot;");
  const safeRefDoc = (p.referring_doctor || "-").replace(/'/g, "\\'").replace(/"/g, "&quot;");
  const safeAddress = (p.address || "").replace(/'/g, "\\'").replace(/"/g, "&quot;");
  const safePhone = (p.phone || "").replace(/'/g, "\\'").replace(/"/g, "&quot;");
  const refDoc = p.referring_doctor || "-";

  if (row) {
    row.dataset.age = p.age || "";
    row.dataset.phone = p.phone || "";
    row.dataset.address = p.address || "";
    row.dataset.referringDoctor = refDoc.replace(/"/g, '&quot;');
    
    row.querySelector(".patient-name").innerText = p.name;
    row.querySelector(".referring-doctor").innerText = refDoc;
    
    // Update edit button onclick
    const editBtn = row.querySelector(`.edit-btn-${p.id}`);
    if (editBtn) {
        editBtn.setAttribute("onclick", `openEditPatientModal(${p.id}, '${safeName}', '${p.age || ""}', '${safePhone}', '${safeAddress}', '${safeRefDoc}')`);
    }

    // Update medical history cell onclick
    const mhCell = row.querySelector(`[onclick*="showMedicalHistoryModal(${p.id}"]`);
    if (mhCell) {
        mhCell.setAttribute("onclick", `showMedicalHistoryModal(${p.id}, '${safeName}')`);
    }

    // Update procedure cell onclick
    const procCell = row.querySelector(`[onclick*="viewPatient(${p.id}"]`);
    if (procCell) {
        procCell.setAttribute("onclick", `viewPatient(${p.id}, '${safeName}')`);
    }

    // Update reports/diagnosis cell onclick
    const reportCell = row.querySelector(`[onclick*="showReportsModal(${p.id}"]`);
    if (reportCell) {
        reportCell.setAttribute("onclick", `showReportsModal(${p.id}, '${safeName}', ${p.age || "''"}, '${safeRefDoc}')`);
    }
  }

  // --- Update currently open modals ---

  // 1. Medical History modal header
  const mhModal = document.querySelector(".medical-history-modal");
  if (mhModal) {
    const mhPatientId = mhModal.querySelector("#mhPatientId");
    if (mhPatientId && parseInt(mhPatientId.value) === p.id) {
      const mhH2 = mhModal.querySelector("h2");
      if (mhH2) mhH2.innerText = `${t("medical_history")} - ${p.name}`;
    }
  }

  // 2. Procedure modal header + Reports button
  const procModal = document.querySelector(".main-proc-modal");
  if (procModal) {
    const procH2 = procModal.querySelector("h2");
    // Check if this modal belongs to this patient by looking for the procedures table
    const procTbody = procModal.querySelector(`#proceduresTableBody-${p.id}`);
    if (procTbody) {
      if (procH2) procH2.innerText = p.name;
      // Update the Reports button onclick
      const reportsBtn = procModal.querySelector(`[onclick*="showReportsModal(${p.id}"]`);
      if (reportsBtn) {
        reportsBtn.setAttribute("onclick", `showReportsModal(${p.id}, '${safeName}', document.querySelector('#patient-row-${p.id}')?.dataset.age || '', document.querySelector('#patient-row-${p.id} .referring-doctor')?.innerText || '')`);
      }
      // Update delete procedure button onclicks with new name
      procModal.querySelectorAll(`[onclick*="deleteProcedure("]`).forEach(btn => {
        const match = btn.getAttribute("onclick").match(/deleteProcedure\((\d+),\s*(\d+)/);
        if (match && parseInt(match[2]) === p.id) {
          btn.setAttribute("onclick", `deleteProcedure(${match[1]}, ${p.id}, '${safeName}')`);
        }
      });
    }
  }

  // 3. Reports modal header + all report item buttons
  const reportModal = document.querySelector(".main-report-modal");
  if (reportModal) {
    const repList = reportModal.querySelector(`#reportsList-${p.id}`);
    if (repList) {
      // Update header
      const repH2 = reportModal.querySelector("h2");
      if (repH2) repH2.innerText = `${t("reports")} - ${p.name}`;

      // Update Save Report button
      const saveBtn = reportModal.querySelector(`[onclick*="saveReport(${p.id}"]`);
      if (saveBtn) {
        saveBtn.setAttribute("onclick", `saveReport(${p.id}, '${safeName}', '${p.age || ""}', '${safeRefDoc}')`);
      }

      // Update all report item buttons (edit, print, delete)
      repList.querySelectorAll(".report-item").forEach(item => {
        // Edit button
        const editBtn = item.querySelector(`[onclick*="openEditReportModal("]`);
        if (editBtn) {
          const match = editBtn.getAttribute("onclick").match(/openEditReportModal\((\d+),\s*(\d+)/);
          if (match) {
            const reportId = match[1];
            // Extract current diagnosis and content from the onclick
            const currentOnclick = editBtn.getAttribute("onclick");
            const diagMatch = currentOnclick.match(/openEditReportModal\(\d+,\s*\d+,\s*'[^']*',\s*'([^']*)'/);
            const contentMatch = currentOnclick.match(/openEditReportModal\(\d+,\s*\d+,\s*'[^']*',\s*'[^']*',\s*'([^']*)'/);
            const diag = diagMatch ? diagMatch[1] : "";
            const cont = contentMatch ? contentMatch[1] : "";
            editBtn.setAttribute("onclick", `openEditReportModal(${reportId}, ${p.id}, '${safeName}', '${diag}', '${cont}', '${p.age || ""}', '${safeRefDoc}')`);
          }
        }
        // Print button
        const printBtn = item.querySelector(`[onclick*="printReport("]`);
        if (printBtn) {
          const match = printBtn.getAttribute("onclick").match(/printReport\((\d+),\s*'([^']*)',\s*'([^']*)',\s*'([^']*)',\s*'([^']*)'/);
          if (match) {
            printBtn.setAttribute("onclick", `printReport(${p.id}, '${p.name}', '${match[3]}', '${match[4]}', '${match[5]}', '${p.age || ""}', '${safeRefDoc}')`);
          }
        }
        // Delete button
        const delBtn = item.querySelector(`[onclick*="deleteReport("]`);
        if (delBtn) {
          const match = delBtn.getAttribute("onclick").match(/deleteReport\((\d+),\s*(\d+)/);
          if (match) {
            delBtn.setAttribute("onclick", `deleteReport(${match[1]}, ${p.id}, '${safeName}', '${p.age || ""}', '${safeRefDoc}')`);
          }
        }
      });
    }
  }

  // 4. Edit Report modal Save button
  const editReportModal = document.querySelector(".edit-report-modal");
  if (editReportModal) {
    const saveBtn = editReportModal.querySelector(`[onclick*="updateReport("]`);
    if (saveBtn) {
      const match = saveBtn.getAttribute("onclick").match(/updateReport\((\d+),\s*(\d+)/);
      if (match && parseInt(match[2]) === p.id) {
        saveBtn.setAttribute("onclick", `updateReport(${match[1]}, ${p.id}, '${safeName}', ${p.age || "''"}, '${safeRefDoc}')`);
      }
    }
  }
});

socket.on("patient_deleted", (payload) => {
  console.log("[Socket.io] Patient deleted:", payload);
  const row = document.getElementById(`patient-row-${payload.id}`);
  if (row) {
    row.remove();
  }
});

socket.on("procedure_added", (p) => {
  console.log("[Socket.io] Procedure added:", p);
  // If the patient modal is open for this patient:
  const procTbody = document.getElementById(
    `proceduresTableBody-${p.patient_id}`,
  );
  if (procTbody) {
    const safeName = document
      .querySelector(".main-proc-modal h2")
      .innerText.replace(/'/g, "\\'");
    const tr = document.createElement("tr");
    tr.id = `procedure-row-${p.id}`;
    tr.innerHTML = `
            <td>${translateProc(p.procedure_name)}</td>
            <td>${new Date(p.date).toLocaleDateString("en-GB")}</td>
            <td>
                <div style="display: flex; gap: 0.5rem;">
                    <button class="btn" style="background: #fdf2f2; color: #dc2626; padding: 0.25rem 0.5rem; font-size: 0.75rem;" onclick="deleteProcedure(${p.id}, ${p.patient_id}, '${safeName}')">${t("delete")}</button>
                </div>
            </td>
        `;
    procTbody.insertBefore(tr, procTbody.firstChild);
  }
  // Also update the main patients table if it's visible
  const pRow = document.getElementById(`patient-row-${p.patient_id}`);
  if (pRow) {
    const procSpan = pRow.querySelector(".procedure-span");
    if (procSpan && p.latest_procedure) procSpan.innerText = translateProc(p.latest_procedure);
  }
});

socket.on("procedure_deleted", (payload) => {
  console.log("[Socket.io] Procedure deleted:", payload);
  const tr = document.getElementById(`procedure-row-${payload.id}`);
  if (tr) tr.remove();

  // Trigger update on patient row to clear procedure span if applicable
  const pRow = document.getElementById(`patient-row-${payload.patient_id}`);
  if (pRow) {
    const procSpan = pRow.querySelector(".procedure-span");
    if (procSpan && payload.latest_procedure !== undefined) {
      procSpan.innerText = translateProc(payload.latest_procedure);
    }
  }
});
socket.on("report_added", (r) => {
  console.log("[Socket.io] Report added:", r);
  const repList = document.getElementById(`reportsList-${r.patient_id}`);
  if (repList) {
    // Find patient context from the modal header
    const modalHeader = document.querySelector(".main-report-modal h2");
    const patientName = modalHeader
      ? modalHeader.innerText.split(" - ")[1]
      : "";
    const safeName = patientName ? patientName.replace(/'/g, "\\'") : "";
    const safeDiag = (r.diagnosis || "")
      .replace(/\\/g, "\\\\")
      .replace(/'/g, "\\'")
      .replace(/"/g, "&quot;")
      .replace(/\n/g, "\\n");
    const safeContent = (r.report_content || "")
      .replace(/\\/g, "\\\\")
      .replace(/'/g, "\\'")
      .replace(/"/g, "&quot;")
      .replace(/\n/g, "\\n");

    let patientAge = "";
    let patientRefDoc = "";
    const pRow = document.getElementById(`patient-row-${r.patient_id}`);
    if (pRow) {
      patientAge = pRow.dataset.age || "";
      patientRefDoc = pRow.dataset.referringDoctor || "";
    }
    const safeRefDoc = patientRefDoc.replace(/'/g, "\\'");

    const li = document.createElement("div");
    li.className = "report-item";
    li.id = `report-item-${r.id}`;
    li.innerHTML = `
            <div>
                <strong style="color: var(--primary)">${r.diagnosis || "-"}</strong>
                <div style="font-size: 0.75rem; color: var(--text-muted)">${new Date(r.date).toLocaleDateString("en-GB")}</div>
            </div>
            <div style="display: flex; gap: 0.5rem;">
                <button class="btn" style="background: #e0e7ff; color: #3730a3;" onclick="openEditReportModal(${r.id}, ${r.patient_id}, '${safeName}', '${safeDiag}', '${safeContent}', '${patientAge}', '${safeRefDoc}')">${t("edit") || "Edit"}</button>
                <button class="btn" style="background: #f1f5f9;" onclick="printReport(${r.patient_id}, '${safeName}', '${encodeURIComponent(r.diagnosis || "")}', '${encodeURIComponent(r.report_content || "")}', '${r.date}', '${patientAge}', '${safeRefDoc}')">${t("print") || "Print"}</button>
                <button class="btn" style="background: #fdf2f2; color: #dc2626;" onclick="deleteReport(${r.id}, ${r.patient_id}, '${safeName}', '${patientAge}', '${safeRefDoc}')">${t("delete") || "Delete"}</button>
            </div>
        `;
    repList.insertBefore(li, repList.firstChild);
  }
  // Update main table if necessary
  const pRow = document.getElementById(`patient-row-${r.patient_id}`);
  if (pRow) {
    const diagSpan = pRow.querySelector(".patient-diag");
    if (diagSpan) diagSpan.innerText = r.diagnosis || "-";
    if (localStorage.getItem("role") === "secretary") {
      const delBtn = pRow.querySelector(`.delete-btn-${r.patient_id}`);
      const editBtn = pRow.querySelector(`.edit-btn-${r.patient_id}`);
      if (delBtn) delBtn.style.display = r.has_records ? "none" : "flex";
      if (editBtn) editBtn.style.display = r.has_records ? "none" : "flex";
    }
  }
});

socket.on("report_updated", (r) => {
  console.log("[Socket.io] Report updated:", r);
  const li = document.getElementById(`report-item-${r.id}`);
  if (li) {
    li.querySelector("strong").innerText = r.diagnosis || "-";
  }
  const pRow = document.getElementById(`patient-row-${r.patient_id}`);
  if (pRow) {
    const diagSpan = pRow.querySelector(".patient-diag");
    if (diagSpan) diagSpan.innerText = r.diagnosis || "-";
  }
});

socket.on("report_deleted", (payload) => {
  console.log("[Socket.io] Report deleted:", payload);
  const li = document.getElementById(`report-item-${payload.id}`);
  if (li) li.remove();

  // Trigger update on patient row to clear diagnosis if applicable
  const pRow = document.getElementById(`patient-row-${payload.patient_id}`);
  if (pRow) {
    const diagSpan = pRow.querySelector(".patient-diag");
    if (diagSpan && payload.latest_diagnosis !== undefined) {
      diagSpan.innerText = payload.latest_diagnosis;
    }
    if (localStorage.getItem("role") === "secretary") {
      const delBtn = pRow.querySelector(`.delete-btn-${payload.patient_id}`);
      const editBtn = pRow.querySelector(`.edit-btn-${payload.patient_id}`);
      if (delBtn) delBtn.style.display = payload.has_records ? "none" : "flex";
      if (editBtn)
        editBtn.style.display = payload.has_records ? "none" : "flex";
    }
  }
});

socket.on("audiogram_added", (a) => {
  console.log("[Socket.io] Audiogram added:", a);
  const audioList = document.getElementById(`audiogramList-${a.patient_id}`);
  if (audioList) {
    const noAudioMsg = audioList.querySelector("#noAudiogramsText");
    if (noAudioMsg) noAudioMsg.remove();

    const item = document.createElement("div");
    item.className = "saved-audiogram-item";
    item.id = `audiogram-item-${a.id}`;
    item.onclick = function () {
      loadAudiogramIntoChart(a.id, encodeURIComponent(a.audiogram_data));
    };
    item.innerHTML = `
            <span>${new Date(a.date).toLocaleDateString("en-GB")}</span>
            ${localStorage.getItem("role") !== "secretary" ? `<button class="btn" style="background: #fdf2f2; color: #dc2626; padding: 0.25rem 0.5rem; font-size: 0.75rem;" onclick="event.stopPropagation(); deleteAudiogram(${a.id}, ${a.patient_id})">${t("delete") || "Delete"}</button>` : ""}
        `;
    audioList.insertBefore(item, audioList.firstChild);
  }
  const pRow = document.getElementById(`patient-row-${a.patient_id}`);
  if (pRow) {
    if (localStorage.getItem("role") === "secretary") {
      const delBtn = pRow.querySelector(`.delete-btn-${a.patient_id}`);
      const editBtn = pRow.querySelector(`.edit-btn-${a.patient_id}`);
      if (delBtn) delBtn.style.display = a.has_records ? "none" : "flex";
      if (editBtn) editBtn.style.display = a.has_records ? "none" : "flex";
    }
  }
});

socket.on("audiogram_deleted", (payload) => {
  console.log("[Socket.io] Audiogram deleted:", payload);
  const li = document.getElementById(`audiogram-item-${payload.id}`);
  if (li) li.remove();
  const pRow = document.getElementById(`patient-row-${payload.patient_id}`);
  if (pRow) {
    if (localStorage.getItem("role") === "secretary") {
      const delBtn = pRow.querySelector(`.delete-btn-${payload.patient_id}`);
      const editBtn = pRow.querySelector(`.edit-btn-${payload.patient_id}`);
      if (delBtn) delBtn.style.display = payload.has_records ? "none" : "flex";
      if (editBtn)
        editBtn.style.display = payload.has_records ? "none" : "flex";
    }
  }
});

socket.on("medical_history_updated", (data) => {
  console.log("[Socket.io] Medical history updated:", data);
  // Update the medical history modal fields if it's open for this patient
  const modalPatientId = document.getElementById("mhPatientId");
  if (modalPatientId && parseInt(modalPatientId.value) === data.patient_id) {
    const ph = document.getElementById("mhPresentHistory");
    const pah = document.getElementById("mhPastHistory");
    const fh = document.getElementById("mhFamilyHistory");
    const med = document.getElementById("mhMedications");
    if (ph) ph.value = data.present_history || "";
    if (pah) pah.value = data.past_history || "";
    if (fh) fh.value = data.family_history || "";
    if (med) med.value = data.medications || "";
  }
  // Hide/show edit and delete buttons for secretary
  const pRow = document.getElementById(`patient-row-${data.patient_id}`);
  if (pRow) {
    if (localStorage.getItem("role") === "secretary") {
      const delBtn = pRow.querySelector(`.delete-btn-${data.patient_id}`);
      const editBtn = pRow.querySelector(`.edit-btn-${data.patient_id}`);
      if (delBtn) delBtn.style.display = data.has_records ? "none" : "flex";
      if (editBtn) editBtn.style.display = data.has_records ? "none" : "flex";
    }
  }
});

// Avoid executing refreshView manually during CRUD operations unless necessary
function refreshView() {
  console.warn(
    "refreshView called, doing nothing to avoid full page reload. UI might be slightly out of sync if targeted DOM update failed.",
  );
}

// Override fetch to include client ID on mutations
// Override fetch to include client ID and Auth Token
const _originalFetch = window.fetch;
window.fetch = async function (url, options = {}) {
  options.headers = options.headers || {};
  options.cache = "no-store"; // Ensure we never fetch stale data

  // Add Socket.IO ID
  if (
    options.method &&
    ["POST", "PUT", "DELETE"].includes(options.method.toUpperCase())
  ) {
    if (options.headers instanceof Headers) {
      options.headers.set("x-socket-id", socket.id);
    } else {
      options.headers["x-socket-id"] = socket.id;
    }
  }

  // Add Auth Token
  const token = localStorage.getItem("token");
  if (token) {
    if (options.headers instanceof Headers) {
      options.headers.set("Authorization", `Bearer ${token}`);
    } else {
      options.headers["Authorization"] = `Bearer ${token}`;
    }
  }

  const response = await _originalFetch.call(this, url, options);

  // Auto-logout on 401 Unauthorized (unless it's the login endpoint)
  if (response.status === 401 && !url.includes("/api/login")) {
    logout(false);
  }
  return response;
};

// --- Authentication ---
async function login() {
  const usernameInput = document.getElementById("loginUsername").value;
  const passwordInput = document.getElementById("loginPassword").value;
  const errorEl = document.getElementById("loginError");

  try {
    const res = await fetch("/api/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        username: usernameInput,
        password: passwordInput,
      }),
    });

    const data = await res.json();
    if (res.ok) {
      localStorage.setItem("token", data.token);
      localStorage.setItem("role", data.role);
      localStorage.setItem("username", data.username);
      errorEl.style.display = "none";
      document.getElementById("loginPassword").value = "";
      initApp();
    } else {
      errorEl.innerText = data.error || "Login failed";
      errorEl.style.display = "block";
    }
  } catch (e) {
    errorEl.innerText = "Network error during login";
    errorEl.style.display = "block";
  }
}

async function logout(callApi = true) {
  if (callApi && localStorage.getItem("token")) {
    try {
      await fetch("/api/logout", { method: "POST" });
    } catch (e) {}
  }
  localStorage.removeItem("token");
  localStorage.removeItem("role");
  localStorage.removeItem("username");
  document.getElementById("app-container").style.display = "none";
  document.getElementById("login-container").style.display = "flex";
}

// --- Initialization ---
async function init() {
  const response = await fetch("i18n.json");
  translations = await response.json();
  setLanguage(currentLang, false);

  if (localStorage.getItem("token")) {
    initApp();
  } else {
    document.getElementById("app-container").style.display = "none";
    document.getElementById("login-container").style.display = "flex";
  }
}

function initApp() {
  document.getElementById("login-container").style.display = "none";
  document.getElementById("app-container").style.display = "flex";

  const role = localStorage.getItem("role");
  const langToggle = document.getElementById("langToggleContainer");

  if (role === "secretary") {
    document.getElementById("nav-dashboard").style.display = "none";
    if (langToggle) langToggle.style.display = "none";
    setLanguage("ar", false);
    navigate("patients");
  } else {
    document.getElementById("nav-dashboard").style.display = "flex";
    if (langToggle) langToggle.style.display = "flex";
    navigate("dashboard");
  }

  setupNavigation();
}

// --- i18n Logic ---
function setLanguage(lang, shouldRefresh = true) {
  currentLang = lang;
  document.documentElement.lang = lang;
  document.documentElement.dir = lang === "ar" ? "rtl" : "ltr";

  // Update active lang button
  document.querySelectorAll(".lang-btn").forEach((btn) => {
    btn.classList.toggle("active", btn.innerText.toLowerCase() === lang);
  });

  translatePage();
  if (shouldRefresh) refreshView();
}

function t(key) {
  return translations[currentLang][key] || key;
}

// Translate a procedure key or comma-separated list of procedure keys
function translateProc(procStr) {
  if (!procStr || procStr === '-') return procStr;
  return procStr.split(', ').map(k => {
    const translated = translations[currentLang][k];
    return translated && translated !== k ? translated : k;
  }).join(', ');
}

function translatePage() {
  document.getElementById("nav-dashboard").innerText = t("dashboard");
  document.getElementById("nav-patients").innerText = t("patients");
}

// --- Routing ---
function setupNavigation() {
  document.querySelectorAll(".nav-item").forEach((item) => {
    item.addEventListener("click", (e) => {
      const page = e.target.dataset.page;
      navigate(page);
    });
  });
}

function navigate(page) {
  document.querySelectorAll(".nav-item").forEach((item) => {
    item.classList.toggle("active", item.dataset.page === page);
  });

  document.getElementById("page-title").innerText = t(page);
  renderPage(page);
}

function refreshView() {
  const activeItem = document.querySelector(".nav-item.active");
  if (activeItem) navigate(activeItem.dataset.page);
}

// --- Custom Confirmation Dialog ---
function showConfirm(message, onConfirm) {
  const modal = document.createElement("div");
  modal.className = "modal-overlay";
  modal.style =
    "position: fixed; inset: 0; background: rgba(0,0,0,0.5); display: flex; align-items: center; justify-content: center; z-index: 2000;";
  modal.innerHTML = `
        <div class="card" style="width: 400px; text-align: center;">
            <p style="font-size: 1.1rem; margin-bottom: 2rem;">${message}</p>
            <div style="display: flex; gap: 1rem; justify-content: center;">
                <button class="btn btn-primary" id="confirmYes">${t("delete")}</button>
                <button class="btn" id="confirmNo">${t("cancel")}</button>
            </div>
        </div>
    `;
  document.body.appendChild(modal);

  document.getElementById("confirmYes").onclick = () => {
    modal.remove();
    onConfirm();
  };
  document.getElementById("confirmNo").onclick = () => {
    modal.remove();
  };

  modal.addEventListener("click", (e) => {
    if (e.target === modal) modal.remove();
  });
}

// --- Page Rendering ---
async function renderPage(page) {
  const container = document.getElementById("view-container");
  const actions = document.getElementById("header-actions");
  actions.innerHTML = "";

  if (page === "dashboard") {
    renderDashboard(container);
  } else if (page === "patients") {
    renderPatients(container, actions);
  }
}

async function renderDashboard(container) {
  showLoading();
  try {
    const response = await fetch("/api/stats");
    const stats = await response.json();

    container.innerHTML = `
            <div style="margin-bottom: 2rem; display: flex; justify-content: space-between; align-items: center;">
                <div>
                    <h2 style="margin-bottom: 0.5rem;">${t("dashboard")}</h2>
                    <p style="color: var(--text-muted)">Welcome, Dr. Abdulla. Here is an overview of the clinic's records.</p>
                </div>
                <div>
                    <button class="btn btn-primary" onclick="backupData()">${t("backup_data")}</button>
                </div>
            </div>
            
            <div class="stats-grid">
                <div class="card" style="border-top: 4px solid var(--primary); text-align: center;">
                    <h3 style="color: var(--text-muted); font-size: 1rem; margin-bottom: 0.5rem;">${t("total_patients")}</h3>
                    <p style="font-size: 2.5rem; font-weight: 800; color: var(--text-main); margin: 0;">${stats.patients || 0}</p>
                </div>
                
                <div class="card" style="border-top: 4px solid var(--success); text-align: center;">
                    <h3 style="color: var(--text-muted); font-size: 1rem; margin-bottom: 0.5rem;">${t("total_procedures")}</h3>
                    <p style="font-size: 2.5rem; font-weight: 800; color: var(--text-main); margin: 0;">${stats.procedures || 0}</p>
                </div>
                
                <div class="card" style="border-top: 4px solid var(--accent); text-align: center;">
                    <h3 style="color: var(--text-muted); font-size: 1rem; margin-bottom: 0.5rem;">${t("total_reports")}</h3>
                    <p style="font-size: 2.5rem; font-weight: 800; color: var(--text-main); margin: 0;">${stats.reports || 0}</p>
                </div>
                
                <div class="card" style="border-top: 4px solid #8b5cf6; text-align: center;">
                    <h3 style="color: var(--text-muted); font-size: 1rem; margin-bottom: 0.5rem;">${t("total_audiograms")}</h3>
                    <p style="font-size: 2.5rem; font-weight: 800; color: var(--text-main); margin: 0;">${stats.audiograms || 0}</p>
                </div>
            </div>
        `;
  } catch (e) {
    console.error("Failed to load stats", e);
    container.innerHTML = `<div class="card"><p style="color: var(--danger)">Error loading statistics.</p></div>`;
  } finally {
    hideLoading();
  }
}

function generatePatientRowHTML(p, index) {
  const safeName = p.name.replace(/'/g, "\\'");
  const refDoc = p.referring_doctor || "-";
  // When updating from socket, we might not have latest_procedure or first_diagnosis yet.
  // If not provided, fallback to the current text content of the row if it exists.
  let latestProc =
    p.latest_procedure !== undefined ? translateProc(p.latest_procedure) || "" : "";
  let firstDiag =
    p.first_diagnosis !== undefined ? p.first_diagnosis || "-" : "-";

  const existingRow = document.getElementById(`patient-row-${p.id}`);
  if (existingRow && p.latest_procedure === undefined) {
    const procSpan = existingRow.querySelector(".procedure-span");
    if (procSpan) latestProc = procSpan.innerText.trim();
  }
  if (existingRow && p.first_diagnosis === undefined) {
    const diagSpan = existingRow.querySelector(".patient-diag");
    if (diagSpan) firstDiag = diagSpan.innerText.trim();
  }

  const isToday =
    new Date(p.created_at).setHours(0, 0, 0, 0) ===
    new Date().setHours(0, 0, 0, 0);
  const safeAddress = (p.address || "").replace(/'/g, "\\'");
  const examDate = p.created_at ? new Date(p.created_at).toLocaleDateString("en-GB") : "";
  return `
    <tr class="patient-row" data-is-today="${isToday}" id="patient-row-${p.id}"
        data-age="${p.age || ''}"
        data-phone="${p.phone || ''}"
        data-address="${(p.address || '').replace(/"/g, '&quot;')}"
        data-exam-date="${examDate}"
        data-referring-doctor="${refDoc.replace(/"/g, '&quot;')}">
        <td style="color: var(--text-muted); font-size: 0.9rem; font-weight: 600;">#${index + 1}</td>
        <td class="patient-info-cell">
            <div style="display: flex; align-items: center; gap: 0.5rem;">
                <span style="font-weight: 600" class="patient-name">${p.name}</span>
                <button class="btn patient-info-btn" onclick="event.stopPropagation(); showPatientInfoPopup(${p.id}, this)" title="${t("patient_info")}" style="background: #f0f9ff; color: #0284c7; border: 1px solid #bae6fd; padding: 0.15rem 0.4rem; font-size: 0.7rem; border-radius: 4px; cursor: pointer; line-height: 1; display: inline-flex; align-items: center; gap: 0.2rem;">
                    <svg fill="none" stroke="currentColor" viewBox="0 0 24 24" style="width: 12px; height: 12px;"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"></path></svg>
                </button>
            </div>
        </td>
        <td class="examination-date">${examDate}</td>
        <td class="referring-doctor">${refDoc}</td>
        ${localStorage.getItem("role") !== "secretary" ? `
        <td style="cursor: pointer;" onclick="showMedicalHistoryModal(${p.id}, '${safeName}')" title="${t("medical_history")}">
            <span class="medical-history-badge-${p.id}" style="background: #fef3c7; color: #92400e; padding: 0.25rem 0.5rem; border-radius: 4px; font-size: 0.85rem; display: block; text-align: center; font-weight: 500;">
                ${t("medical_history")}
            </span>
        </td>
        ` : ""}
        <td style="cursor: pointer;" onclick="viewPatient(${p.id}, '${safeName}')" title="${t("procedure")}">
            <span class="procedure-span" style="background: #e0e7ff; color: #3730a3; padding: 0.25rem 0.5rem; border-radius: 4px; font-size: 0.85rem; display: block; text-align: center; font-weight: 500;">
                ${latestProc}
            </span>
        </td>
        ${
          localStorage.getItem("role") !== "secretary"
            ? `
        <td style="cursor: pointer;" onclick="showReportsModal(${p.id}, '${safeName}', ${p.age || "''"}, '${refDoc.replace(/'/g, "\\'")}')" title="${t("reports")}">
            <span class="patient-diag" style="background: #fce7f3; color: #9d174d; padding: 0.25rem 0.5rem; border-radius: 4px; font-size: 0.85rem; display: block; text-align: center; font-weight: 500;">
                ${firstDiag}
            </span>
        </td>
        `
            : ""
        }
        <td>
            <div style="display: flex; gap: 0.5rem; justify-content: flex-end;">
                <button class="btn edit-btn-${p.id}" style="${localStorage.getItem("role") === "secretary" && p.has_records ? "display: none;" : "display: flex;"} background: #e0e7ff; color: #3730a3; padding: 0.4rem; font-size: 0.85rem; border-radius: 6px; width: 32px; height: 32px; align-items: center; justify-content: center; border: none; cursor: pointer; outline: none; box-shadow: 0 1px 2px rgba(0,0,0,0.05);" onclick="openEditPatientModal(${p.id}, '${safeName}', '${p.age || ""}', '${(p.phone || "").replace(/'/g, "\\'")}', '${safeAddress}', '${refDoc.replace(/'/g, "\\'")}')" title="${t("edit") || "Edit"}">
                    <svg fill="none" stroke="currentColor" viewBox="0 0 24 24" style="width: 16px; height: 16px;"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z"></path></svg>
                </button>
                <button class="btn delete-btn-${p.id}" style="${localStorage.getItem("role") === "secretary" && p.has_records ? "display: none;" : "display: flex;"} background: #fdf2f2; color: #dc2626; padding: 0.4rem; font-size: 0.85rem; border-radius: 6px; width: 32px; height: 32px; align-items: center; justify-content: center; border: none; cursor: pointer; outline: none; box-shadow: 0 1px 2px rgba(0,0,0,0.05);" onclick="deletePatient(${p.id})" title="${t("delete")}">
                    <svg fill="none" stroke="currentColor" viewBox="0 0 24 24" style="width: 16px; height: 16px;"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"></path></svg>
                </button>
            </div>
        </td>
    </tr>
    `;
}

async function renderPatients(container, actions) {
  showLoading();
  actions.innerHTML = `
        <button class="btn btn-primary" onclick="showAddPatientModal()">${t("add_patient")}</button>
    `;

  try {
    const res = await fetch("/api/patients");
    const patients = await res.json();

    container.innerHTML = `
        <div class="card">
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 1.5rem; flex-wrap: wrap; gap: 1rem;">
                <h2 style="margin: 0;">${t("patients") || "Patients"}</h2>
                <div style="display: flex; align-items: center; gap: 1rem;">
                    <div style="font-weight: 600; color: var(--primary);">
                        ${new Date().toLocaleDateString(currentLang === "ar" ? "ar-EG" : "en-US", { weekday: "long", year: "numeric", month: "long", day: "numeric" })}
                    </div>
                    <select id="dateFilter" style="width: auto; margin-bottom: 0;" onchange="filterPatients()">
                        <option value="today" selected>${t("todays_patients") || "Today's Patients"}</option>
                        <option value="all">${t("show_all") || "Show All"}</option>
                    </select>
                </div>
            </div>
            
            <div style="display: flex; gap: 0.5rem; margin-bottom: 1rem; flex-wrap: wrap;">
                <input type="text" placeholder="${t("search")}" id="patientSearch" oninput="filterPatients()" style="margin-bottom: 0; flex: 1; min-width: 200px;">
                <select id="searchType" style="width: auto; margin-bottom: 0;">
                    <option value="name">${t("name")}</option>
                    <option value="phone">${t("phone")}</option>
                    <option value="doctor">${t("referring_doctor")}</option>
                    ${localStorage.getItem("role") !== "secretary" ? `<option value="diagnosis">${t("diagnosis")}</option>` : ""}
                </select>
            </div>

            <div style="overflow-x: auto;">
                <table style="min-width: 600px;">
                    <thead>
                        <tr>
                            <th style="width: 50px;">#</th>
                            <th>${t("patient_info")}</th>
                            <th>${t("examination_date")}</th>
                            <th>${t("referring_doctor")}</th>
                            ${localStorage.getItem("role") !== "secretary" ? `<th>${t("medical_history")}</th>` : ""}
                            <th>${t("procedure")}</th>
                            ${localStorage.getItem("role") !== "secretary" ? `<th>${t("diagnosis")}</th>` : ""}
                            <th></th>
                        </tr>
                    </thead>
                    <tbody id="patientsTableBody">
                        ${patients.map((p, index) => generatePatientRowHTML(p, index)).join("")}
                    </tbody>
                </table>
            </div>
        </div>
    `;

    // Apply the default filter right after rendering
    filterPatients();
  } finally {
    hideLoading();
  }
}

function filterPatients() {
  const searchTerm = document
    .getElementById("patientSearch")
    .value.toLowerCase();
  const searchType = document.getElementById("searchType").value;
  const rows = document.querySelectorAll("#patientsTableBody tr");

  rows.forEach((row) => {
    let textToSearch = "";
    if (searchType === "name")
      textToSearch =
        row.querySelector(".patient-name")?.innerText.toLowerCase() || "";
    if (searchType === "phone")
      textToSearch =
        row.dataset.phone?.toLowerCase() || "";
    if (searchType === "doctor")
      textToSearch =
        row.querySelector(".referring-doctor")?.innerText.toLowerCase() || "";
    if (searchType === "diagnosis")
      textToSearch =
        row.querySelector(".patient-diag")?.innerText.toLowerCase() || "";

    if (textToSearch.includes(searchTerm)) {
      // Respect the "today only" toggle if it's active
      const showTodayOnly =
        document.getElementById("dateFilter")?.value === "today";
      if (showTodayOnly) {
        if (row.getAttribute("data-is-today") === "true") {
          row.style.display = "";
        } else {
          row.style.display = "none";
        }
      } else {
        row.style.display = "";
      }
    } else {
      row.style.display = "none";
    }
  });
}

// --- Modals ---
function addProcedureInput(btn) {
  const container = document.getElementById("mProceduresContainer");
  const div = document.createElement("div");
  div.style = "display: flex; gap: 0.5rem; margin-bottom: 0.5rem;";
  div.className = "procedure-input-group";
  div.innerHTML = `
        <input type="text" class="mProcedure" placeholder="${t("procedure") || "Procedure"}" style="margin-bottom: 0; flex: 1;">
        <button class="btn" onclick="this.parentElement.remove()" style="padding: 0 0.75rem; background: #fee2e2; color: #b91c1c; border: none;">-</button>
    `;
  container.appendChild(div);
}

function showPatientInfoPopup(patientId, btnElement) {
  // Remove any existing popup
  document.querySelectorAll(".patient-info-popup").forEach((p) => p.remove());

  const row = document.getElementById(`patient-row-${patientId}`);
  if (!row) return;

  const name = row.querySelector(".patient-name")?.innerText || "";
  const age = row.dataset.age || "-";
  const phone = row.dataset.phone || "-";
  const address = row.dataset.address || "-";
  const examDate = row.dataset.examDate || "-";

  const popup = document.createElement("div");
  popup.className = "patient-info-popup";
  popup.innerHTML = `
    <div class="patient-info-popup-card">
      <h3 style="margin: 0 0 0.75rem 0; font-size: 1.05rem; color: var(--primary); border-bottom: 1px solid var(--border); padding-bottom: 0.5rem;">${name}</h3>
      <div style="display: grid; grid-template-columns: auto 1fr; gap: 0.4rem 1rem; font-size: 0.9rem;">
        <span style="font-weight: 600; color: var(--text-muted);">${t("age")}:</span>
        <span>${age}</span>
        <span style="font-weight: 600; color: var(--text-muted);">${t("address")}:</span>
        <span>${address}</span>
        <span style="font-weight: 600; color: var(--text-muted);">${t("phone")}:</span>
        <span dir="ltr">${phone}</span>
        <span style="font-weight: 600; color: var(--text-muted);">${t("examination_date")}:</span>
        <span>${examDate}</span>
      </div>
    </div>
  `;
  document.body.appendChild(popup);

  // Position near the button
  const btnRect = btnElement.getBoundingClientRect();
  const popupCard = popup.querySelector(".patient-info-popup-card");
  popup.style.position = "fixed";
  popup.style.inset = "0";
  popup.style.zIndex = "1500";

  // After rendering, position the card
  requestAnimationFrame(() => {
    const cardRect = popupCard.getBoundingClientRect();
    let top = btnRect.bottom + 8;
    let left = btnRect.left;

    // Keep within viewport
    if (top + cardRect.height > window.innerHeight) {
      top = btnRect.top - cardRect.height - 8;
    }
    if (left + cardRect.width > window.innerWidth) {
      left = window.innerWidth - cardRect.width - 16;
    }
    if (left < 8) left = 8;

    popupCard.style.top = top + "px";
    popupCard.style.left = left + "px";
  });

  // Close on click outside
  popup.addEventListener("click", (e) => {
    if (e.target === popup) popup.remove();
  });
}

function showAddPatientModal() {
  const modal = document.createElement("div");
  modal.className = "modal-overlay add-patient-modal";
  modal.style =
    "position: fixed; inset: 0; background: rgba(0,0,0,0.5); display: flex; align-items: center; justify-content: center; z-index: 2000;";
  modal.innerHTML = `
        <div class="card" style="width: 400px; max-height: 90vh; overflow-y: auto;">
            <h2>${t("add_patient")}</h2>
            <input type="text" id="mName" placeholder="${t("name")}">
            <input type="number" id="mAge" placeholder="${t("age")}">
            <input type="text" id="mAddress" placeholder="${t("address")}">
            <input type="text" id="mPhone" placeholder="${t("phone")}">
            <div style="position: relative;">
                <input type="text" id="mRefDoc" value="أ.د/ " style="margin-bottom: 0;">
                <span id="mRefDocPlaceholder" style="position: absolute; right: 3.2rem; top: 50%; transform: translateY(-50%); color: #9ca3af; pointer-events: none; font-size: 0.95rem;">${t("referring_doctor")}</span>
            </div>
            <div style="display: flex; gap: 1rem; margin-top: 1rem;">
                <button class="btn btn-primary" onclick="savePatient()">${t("save")}</button>
                <button class="btn" onclick="this.closest('.add-patient-modal').remove()">${t("cancel")}</button>
            </div>
        </div>
    `;
  document.body.appendChild(modal);

  // Enforce fixed "أ.د/ " prefix on referring doctor input
  const addRefDocInput = document.getElementById("mRefDoc");
  const addRefDocPlaceholder = document.getElementById("mRefDocPlaceholder");
  function updateAddPlaceholder() {
    const prefix = "أ.د/ ";
    addRefDocPlaceholder.style.display = (addRefDocInput.value.trim() === prefix.trim() && document.activeElement !== addRefDocInput) ? "" : "none";
  }
  addRefDocInput.addEventListener("input", function() {
    const prefix = "أ.د/ ";
    if (!this.value.startsWith(prefix)) {
      this.value = prefix;
      this.setSelectionRange(this.value.length, this.value.length);
    }
    updateAddPlaceholder();
  });
  addRefDocInput.addEventListener("focus", function() {
    addRefDocPlaceholder.style.display = "none";
    const prefix = "أ.د/ ";
    if (this.selectionStart < prefix.length) {
      this.setSelectionRange(prefix.length, prefix.length);
    }
  });
  addRefDocInput.addEventListener("blur", function() {
    updateAddPlaceholder();
  });
  addRefDocInput.addEventListener("keydown", function(e) {
    const prefix = "أ.د/ ";
    const selStart = this.selectionStart;
    const selEnd = this.selectionEnd;
    if (e.key === "Backspace" && selStart <= prefix.length && selEnd <= prefix.length) {
      e.preventDefault();
    }
    if (e.key === "Delete" && selStart < prefix.length) {
      e.preventDefault();
    }
  });
  addRefDocInput.addEventListener("click", function() {
    const prefix = "أ.د/ ";
    if (this.selectionStart < prefix.length) {
      this.setSelectionRange(prefix.length, prefix.length);
    }
  });
  updateAddPlaceholder();

  modal.addEventListener("click", (e) => {
    if (e.target === modal) modal.remove();
  });
}

async function savePatient() {
  const name = document.getElementById("mName").value;
  const age = document.getElementById("mAge").value;
  const phone = document.getElementById("mPhone").value;
  const address = document.getElementById("mAddress").value;
  const referring_doctor = document.getElementById("mRefDoc").value;

  try {
    const res = await fetch("/api/patients", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, age, phone, address, referring_doctor }),
    });

    if (!res.ok) {
      const data = await res.json();
      throw new Error(data.error || "Failed to save patient");
    }

    document.querySelectorAll(".add-patient-modal").forEach((m) => m.remove());
    refreshView();
  } catch (e) {
    console.error(e);
    alert(e.message);
  }
}

function openEditPatientModal(id, name, age, phone, address, refDoc) {
  const modal = document.createElement("div");
  modal.className = "modal-overlay edit-patient-modal";
  modal.style =
    "position: fixed; inset: 0; background: rgba(0,0,0,0.5); display: flex; align-items: center; justify-content: center; z-index: 2000;";

  // Safely unescape the string arguments
  const safeName = name.replace(/&quot;/g, '"');
  const safeRefDoc = (refDoc === "-" ? "" : refDoc).replace(/&quot;/g, '"');
  const safeAddress = (address || "").replace(/&quot;/g, '"');

  // Ensure the referring doctor value has the prefix
  const prefix = "أ.د/ ";
  let refDocValue = safeRefDoc;
  if (!refDocValue.startsWith(prefix)) {
    refDocValue = prefix + refDocValue;
  }

  modal.innerHTML = `
        <div class="card" style="width: 400px;" id="editPatientModalCard">
            <h2>${t("edit") || "Edit"} ${t("patients")}</h2>
            <input type="hidden" id="editPId" value="${id}">
            <input type="text" id="editPName" placeholder="${t("name")}" value="${safeName.replace(/"/g, "&quot;")}">
            <input type="number" id="editPAge" placeholder="${t("age")}" value="${age}">
            <input type="text" id="editPAddress" placeholder="${t("address")}" value="${safeAddress.replace(/"/g, "&quot;")}">
            <input type="text" id="editPPhone" placeholder="${t("phone")}" value="${phone}">
            <div style="position: relative;">
                <input type="text" id="editPRefDoc" value="${refDocValue.replace(/"/g, "&quot;")}" style="margin-bottom: 0;">
                <span id="editPRefDocPlaceholder" style="position: absolute; right: 3.2rem; top: 50%; transform: translateY(-50%); color: #9ca3af; pointer-events: none; font-size: 0.95rem;">${t("referring_doctor")}</span>
            </div>
            <div style="display: flex; gap: 1rem; margin-top: 1rem;">
                <button class="btn btn-primary" onclick="updatePatient()">${t("save")}</button>
                <button class="btn" onclick="this.closest('.edit-patient-modal').remove()">${t("cancel")}</button>
            </div>
        </div>
    `;
  document.body.appendChild(modal);

  // Enforce fixed "أ.د/ " prefix on referring doctor input
  const editRefDocInput = document.getElementById("editPRefDoc");
  const editRefDocPlaceholder = document.getElementById("editPRefDocPlaceholder");
  function updateEditPlaceholder() {
    const prefix = "أ.د/ ";
    editRefDocPlaceholder.style.display = (editRefDocInput.value.trim() === prefix.trim() && document.activeElement !== editRefDocInput) ? "" : "none";
  }
  editRefDocInput.addEventListener("input", function() {
    const prefix = "أ.د/ ";
    if (!this.value.startsWith(prefix)) {
      this.value = prefix;
      this.setSelectionRange(this.value.length, this.value.length);
    }
    updateEditPlaceholder();
  });
  editRefDocInput.addEventListener("focus", function() {
    editRefDocPlaceholder.style.display = "none";
    const prefix = "أ.د/ ";
    if (this.selectionStart < prefix.length) {
      this.setSelectionRange(prefix.length, prefix.length);
    }
  });
  editRefDocInput.addEventListener("blur", function() {
    updateEditPlaceholder();
  });
  editRefDocInput.addEventListener("keydown", function(e) {
    const prefix = "أ.د/ ";
    const selStart = this.selectionStart;
    const selEnd = this.selectionEnd;
    if (e.key === "Backspace" && selStart <= prefix.length && selEnd <= prefix.length) {
      e.preventDefault();
    }
    if (e.key === "Delete" && selStart < prefix.length) {
      e.preventDefault();
    }
  });
  editRefDocInput.addEventListener("click", function() {
    const prefix = "أ.د/ ";
    if (this.selectionStart < prefix.length) {
      this.setSelectionRange(prefix.length, prefix.length);
    }
  });
  updateEditPlaceholder();

  modal.addEventListener("click", (e) => {
    if (e.target === modal) modal.remove();
  });
}

async function updatePatient() {
  const id = document.getElementById("editPId").value;
  const name = document.getElementById("editPName").value;
  const age = document.getElementById("editPAge").value;
  const phone = document.getElementById("editPPhone").value;
  const address = document.getElementById("editPAddress").value;
  const referring_doctor = document.getElementById("editPRefDoc").value;

  try {
    const res = await fetch(`/api/patients/${id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, age, phone, address, referring_doctor }),
    });

    if (!res.ok) {
      const data = await res.json();
      throw new Error(data.error || "Failed to update patient");
    }

    document.querySelectorAll(".edit-patient-modal").forEach((m) => m.remove());
    // refreshView();
  } catch (e) {
    console.error(e);
    alert(e.message);
  }
}

async function viewPatient(id, name) {
  console.log("viewPatient called for:", id, name);
  const modal = document.createElement("div");
  modal.className = "modal-overlay main-proc-modal";
  modal.style =
    "position: fixed; inset: 0; background: rgba(0,0,0,0.5); display: flex; align-items: center; justify-content: center; z-index: 1000;";

  try {
    const resP = await fetch(`/api/procedures/${id}`);
    if (!resP.ok) throw new Error("Failed to fetch procedures");
    const procedures = await resP.json();

    const safeName = name.replace(/'/g, "\\'");
    modal.innerHTML = `
                <div class="card" style="width: 700px; max-height: 90vh; overflow-y: auto;">
                <div style="display: flex; justify-content: space-between; align-items: flex-start;">
                    <h2>${name}</h2>
                    <div style="display: flex; gap: 0.5rem;">
                        ${
                          localStorage.getItem("role") !== "secretary"
                            ? `
                        <button class="btn" style="background: #f0fdf4; color: #16a34a; border: 1px solid #bbf7d0;" onclick="showAudiogramModal(${id}, '${safeName}')">${t("audiogram")}</button>
                        <button class="btn btn-primary" onclick="showReportsModal(${id}, '${safeName}', document.querySelector('#patient-row-${id}')?.dataset.age || '', document.querySelector('#patient-row-${id} .referring-doctor')?.innerText || '')">${t("reports")}</button>
                        `
                            : ""
                        }
                    </div>
                </div>
            
            <div style="margin-top: 2rem;">
                <h3>${t("select_procedures")}</h3>
                <div id="procedureCheckboxes" style="display: grid; grid-template-columns: repeat(auto-fill, minmax(200px, 1fr)); gap: 0.75rem; margin-bottom: 1rem;">
                    ${[{key:'proc_pta'},{key:'proc_tympanogram'},{key:'proc_abr'},{key:'proc_oae'},{key:'proc_vestibular'},{key:'proc_vng'}].map(p => `
                        <label style="display: flex; align-items: center; gap: 0.5rem; padding: 0.6rem 0.75rem; background: #f8fafc; border: 1.5px solid var(--border); border-radius: 8px; cursor: pointer; transition: all 0.2s; font-size: 0.9rem; font-weight: 500;" onmouseenter="this.style.borderColor='var(--primary)'; this.style.background='#eff6ff';" onmouseleave="if(!this.querySelector('input').checked){this.style.borderColor='var(--border)'; this.style.background='#f8fafc';}">
                            <input type="checkbox" class="proc-checkbox" value="${p.key}" style="width: 18px; height: 18px; accent-color: var(--primary); cursor: pointer;" onchange="if(this.checked){this.closest('label').style.borderColor='var(--primary)';this.closest('label').style.background='#eff6ff';}else{this.closest('label').style.borderColor='var(--border)';this.closest('label').style.background='#f8fafc';}">
                            ${t(p.key)}
                        </label>
                    `).join('')}
                </div>
                <button class="btn btn-primary" onclick="saveProcedure(${id})" style="width: 100%;">${t("save")}</button>
            </div>

            <table id="proceduresTable-${id}">
                <thead>
                    <tr>
                        <th>${t("procedure")}</th>
                        <th>${t("date")}</th>
                    </tr>
                </thead>
                <tbody id="proceduresTableBody-${id}">
                    ${procedures
                      .map((p) => {
                        const safeProc = p.procedure_name.replace(/'/g, "\\'");
                        return `
                        <tr id="procedure-row-${p.id}">
                            <td>${translateProc(p.procedure_name)}</td>
                            <td>${new Date(p.date).toLocaleDateString("en-GB")}</td>
                            <td>
                                <div style="display: flex; gap: 0.5rem;">
                                    <button class="btn" style="background: #fdf2f2; color: #dc2626; padding: 0.25rem 0.5rem; font-size: 0.75rem;" onclick="deleteProcedure(${p.id}, ${id}, '${safeName}')">${t("delete")}</button>
                                </div>
                            </td>
                        </tr>
                        `;
                      })
                      .join("")}
                </tbody>
            </table>
            <button class="btn" style="margin-top: 2rem" onclick="this.closest('div.modal-overlay').remove()">${t("cancel")}</button>
        </div>
    `;
    document.body.appendChild(modal);

    modal.addEventListener("click", (e) => {
      if (e.target === modal) modal.remove();
    });
  } catch (err) {
    console.error(err);
    alert("Error loading patient data");
  }
}

async function showMedicalHistoryModal(patientId, patientName) {
  const modal = document.createElement("div");
  modal.className = "modal-overlay medical-history-modal";
  modal.style =
    "position: fixed; inset: 0; background: rgba(0,0,0,0.5); display: flex; align-items: center; justify-content: center; z-index: 1100;";

  modal.innerHTML = `
    <div class="card" style="width: 600px; max-height: 90vh; overflow-y: auto;">
      <h2>${t("medical_history")} - ${patientName}</h2>
      <input type="hidden" id="mhPatientId" value="${patientId}">
      <div style="margin-bottom: 1rem;">
        <label style="font-size: 1.2rem; font-weight: 600; display: block; margin-bottom: 0.25rem;">${t("present_history")}</label>
        <textarea id="mhPresentHistory" style="width: 100%; min-height: 80px; padding: 0.75rem; border-radius: var(--radius); border: 1px solid var(--border); font-family: inherit; font-size: 1rem;resize: vertical;" placeholder="${t("present_history")}"></textarea>
      </div>
      <div style="margin-bottom: 1rem;">
        <label style="font-size: 1.2rem; font-weight: 600; display: block; margin-bottom: 0.25rem;">${t("past_history")}</label>
        <textarea id="mhPastHistory" style="width: 100%; min-height: 80px; padding: 0.75rem; border-radius: var(--radius); border: 1px solid var(--border); font-family: inherit; font-size: 1rem;resize: vertical;" placeholder="${t("past_history")}"></textarea>
      </div>
      <div style="margin-bottom: 1rem;">
        <label style="font-size: 1.2rem; font-weight: 600; display: block; margin-bottom: 0.25rem;">${t("family_history")}</label>
        <textarea id="mhFamilyHistory" style="width: 100%; min-height: 80px; padding: 0.75rem; border-radius: var(--radius); border: 1px solid var(--border); font-family: inherit; font-size: 1rem;resize: vertical;" placeholder="${t("family_history")}"></textarea>
      </div>
      <div style="margin-bottom: 1rem;">
        <label style="font-size: 1.2rem; font-weight: 600; display: block; margin-bottom: 0.25rem;">${t("medications")}</label>
        <textarea id="mhMedications" style="width: 100%; min-height: 80px; padding: 0.75rem; border-radius: var(--radius); border: 1px solid var(--border); font-family: inherit; font-size: 1rem;resize: vertical;" placeholder="${t("medications")}"></textarea>
      </div>
      <div style="display: flex; gap: 1rem; margin-top: 1rem;">
        <button class="btn btn-primary" onclick="saveMedicalHistory(${patientId})">${t("save")}</button>
        <button class="btn" onclick="this.closest('.medical-history-modal').remove()">${t("cancel")}</button>
      </div>
    </div>
  `;
  document.body.appendChild(modal);

  modal.addEventListener("click", (e) => {
    if (e.target === modal) modal.remove();
  });

  // Fetch existing data
  try {
    const res = await fetch(`/api/medical-history/${patientId}`);
    if (res.ok) {
      const data = await res.json();
      document.getElementById("mhPresentHistory").value = data.present_history || "";
      document.getElementById("mhPastHistory").value = data.past_history || "";
      document.getElementById("mhFamilyHistory").value = data.family_history || "";
      document.getElementById("mhMedications").value = data.medications || "";
    }
  } catch (e) {
    console.error("Error loading medical history:", e);
  }
}

async function saveMedicalHistory(patientId) {
  const present_history = document.getElementById("mhPresentHistory").value;
  const past_history = document.getElementById("mhPastHistory").value;
  const family_history = document.getElementById("mhFamilyHistory").value;
  const medications = document.getElementById("mhMedications").value;

  try {
    const res = await fetch(`/api/medical-history/${patientId}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ present_history, past_history, family_history, medications }),
    });

    if (!res.ok) {
      const data = await res.json();
      throw new Error(data.error || "Failed to save medical history");
    }

    document.querySelectorAll(".medical-history-modal").forEach((m) => m.remove());
  } catch (e) {
    console.error(e);
    alert(e.message);
  }
}

async function showReportsModal(
  patientId,
  patientName,
  patientAge,
  patientRefDoc,
) {
  const modal = document.createElement("div");
  modal.className = "modal-overlay main-report-modal";
  modal.style =
    "position: fixed; inset: 0; background: rgba(0,0,0,0.5); display: flex; align-items: center; justify-content: center; z-index: 1100;";

  const res = await fetch(`/api/reports/${patientId}`);
  const reports = await res.json();

  modal.innerHTML = `
        <div class="card" style="width: 800px; max-height: 90vh; overflow-y: auto;">
            <h2>${t("reports")} - ${patientName}</h2>
            
            ${
              localStorage.getItem("role") !== "secretary"
                ? `
            <div style="border: 1px solid var(--border); padding: 1.5rem; border-radius: var(--radius); margin-bottom: 2rem; background: #f8fafc;">
                <h3>${t("add_report")}</h3>
                <textarea id="rDiagnosis" placeholder="${t("diagnosis")}" style="width: 100%; min-height: 50px; padding: 0.75rem; border-radius: var(--radius); border: 1px solid var(--border); margin-bottom: 1rem; font-family: inherit; word-wrap: break-word; overflow-wrap: break-word; resize: vertical;"></textarea>
                <textarea id="rContent" placeholder="${t("notes")}" style="width: 100%; min-height: 100px; padding: 0.75rem; border-radius: var(--radius); border: 1px solid var(--border); margin-bottom: 1rem; font-family: inherit; word-wrap: break-word; overflow-wrap: break-word; white-space: pre-wrap;"></textarea>
                <button class="btn btn-primary" onclick="saveReport(${patientId}, '${patientName.replace(/'/g, "\\'")}', '${patientAge}', '${patientRefDoc.replace(/'/g, "\\'")}')">${t("save")}</button>
            </div>
            `
                : ""
            }

            <div id="reportsList-${patientId}">
                ${reports
                  .map((r) => {
                    // Properly escape backticks, quotes, and newlines for the inline onclick handler
                    const safeDiag = (r.diagnosis || "")
                      .replace(/\\/g, "\\\\")
                      .replace(/'/g, "\\'")
                      .replace(/"/g, "&quot;")
                      .replace(/\n/g, "\\n");
                    const safeContent = (r.report_content || "")
                      .replace(/\\/g, "\\\\")
                      .replace(/'/g, "\\'")
                      .replace(/"/g, "&quot;")
                      .replace(/\n/g, "\\n");
                    const safeName = patientName.replace(/'/g, "\\'");

                    return `
                    <div class="report-item" id="report-item-${r.id}">
                        <div>
                            <strong style="color: var(--primary)">${r.diagnosis}</strong>
                            <div style="font-size: 0.75rem; color: var(--text-muted)">${new Date(r.date).toLocaleDateString("en-GB")}</div>
                        </div>
                        <div style="display: flex; gap: 0.5rem;">
                            <button class="btn" style="background: #e0e7ff; color: #3730a3;" onclick="openEditReportModal(${r.id}, ${patientId}, '${safeName}', '${safeDiag}', '${safeContent}', '${patientAge}', '${patientRefDoc.replace(/'/g, "\\'")}')">${t("edit") || "Edit"}</button>
                            <button class="btn" style="background: #f1f5f9;" onclick="printReport(${patientId}, '${patientName}', '${encodeURIComponent(r.diagnosis)}', '${encodeURIComponent(r.report_content)}', '${r.date}', '${patientAge}', '${patientRefDoc.replace(/'/g, "\\'")}')">${t("print")}</button>
                            ${localStorage.getItem("role") !== "secretary" ? `<button class="btn" style="background: #fdf2f2; color: #dc2626;" onclick="deleteReport(${r.id}, ${patientId}, '${safeName}', '${patientAge}', '${patientRefDoc.replace(/'/g, "\\'")}')">${t("delete")}</button>` : ""}
                        </div>
                    </div>
                `;
                  })
                  .join("")}
            </div>
            
            <button class="btn" style="margin-top: 2rem" onclick="this.closest('div.modal-overlay').remove()">${t("cancel")}</button>
        </div>
    `;
  document.body.appendChild(modal);

  modal.addEventListener("click", (e) => {
    if (e.target === modal) modal.remove();
  });
}

async function saveReport(patient_id, patientName, patientAge, patientRefDoc) {
  const diagnosis = document.getElementById("rDiagnosis").value;
  const report_content = document.getElementById("rContent").value;

  await fetch("/api/reports", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ patient_id, diagnosis, report_content }),
  });

  // Just clear the form. Targeted updates handle the rest.
  document.getElementById("rDiagnosis").value = "";
  document.getElementById("rContent").value = "";
}

// Renders an audiogram for one ear to an off-screen canvas and returns a data URL
// Fully self-contained — does not depend on audiogramState or drawSingleAudiogram
function renderAudiogramToImage(rawData, ear) {
  // Migrate old keys
  const keyMap = {
    right_air: "right_ac",
    right_bone: "right_bc",
    left_air: "left_ac",
    left_bone: "left_bc",
  };
  const data = {};
  Object.keys(rawData).forEach((k) => {
    data[keyMap[k] || k] = rawData[k];
  });

  const W = 480,
    H = 420;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");

  const pad = { x: 50, y: 25, r: 15, b: 35 };
  const cx = pad.x,
    cy = pad.y;
  const cw = W - pad.x - pad.r,
    ch = H - pad.y - pad.b;

  const freqs = [125, 250, 500, 750, 1000, 1500, 2000, 3000, 4000, 6000, 8000];
  const dbMin = -10,
    dbMax = 120,
    dbStep = 10;

  function fx(freq) {
    const i = freqs.indexOf(freq);
    return cx + (i / (freqs.length - 1)) * cw;
  }
  function fy(db) {
    return cy + ((db - dbMin) / (dbMax - dbMin)) * ch;
  }

  // Background
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, W, H);

  // Zone shading
  const zones = [
    { min: -10, max: 25, color: ear === "right" ? "#fef2f2" : "#eff6ff" },
    { min: 25, max: 40, color: "#fefce8" },
    { min: 40, max: 55, color: "#fff7ed" },
    { min: 55, max: 70, color: "#fef2f2" },
    { min: 70, max: 90, color: "#fce7f3" },
    { min: 90, max: 120, color: "#f5f3ff" },
  ];
  zones.forEach((z) => {
    ctx.fillStyle = z.color;
    ctx.fillRect(cx, fy(z.min), cw, fy(z.max) - fy(z.min));
  });

  // Horizontal grid (dB)
  ctx.font = "bold 12px sans-serif";
  ctx.fillStyle = "#1e293b";
  ctx.textAlign = "right";
  ctx.textBaseline = "middle";
  for (let db = dbMin; db <= dbMax; db += dbStep) {
    const yy = fy(db);
    ctx.beginPath();
    ctx.strokeStyle = "#cbd5e1";
    ctx.lineWidth = 0.7;
    ctx.moveTo(cx, yy);
    ctx.lineTo(cx + cw, yy);
    ctx.stroke();
    ctx.fillStyle = "#1e293b";
    ctx.fillText(String(db), cx - 6, yy);
  }

  // Vertical grid (freq)
  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  freqs.forEach((f) => {
    const xx = fx(f);
    ctx.beginPath();
    ctx.strokeStyle = "#cbd5e1";
    ctx.lineWidth = 0.7;
    ctx.moveTo(xx, cy);
    ctx.lineTo(xx, cy + ch);
    ctx.stroke();
    ctx.fillStyle = "#1e293b";
    ctx.font = "bold 11px sans-serif";
    ctx.fillText(f >= 1000 ? f / 1000 + "k" : String(f), xx, cy + ch + 6);
  });

  // Axis labels
  ctx.fillStyle = "#0f172a";
  ctx.font = "bold 13px sans-serif";
  ctx.textAlign = "center";
  ctx.fillText("Frequency (Hz)", cx + cw / 2, cy + ch + 22);
  ctx.save();
  ctx.translate(12, cy + ch / 2);
  ctx.rotate(-Math.PI / 2);
  ctx.fillText("dB HL", 0, 0);
  ctx.restore();

  // Border
  ctx.strokeStyle = ear === "right" ? "#dc2626" : "#2563eb";
  ctx.lineWidth = 2;
  ctx.strokeRect(cx, cy, cw, ch);

  // Series for this ear
  const color = ear === "right" ? "#dc2626" : "#2563eb";
  const series =
    ear === "right"
      ? [
          { key: "right_ac", sym: "O", dash: [] },
          { key: "right_bc", sym: "<", dash: [6, 4] },
          { key: "right_masked_ac", sym: "triangle", dash: [] },
          { key: "right_masked_bc", sym: "[", dash: [6, 4] },
          { key: "right_aided", sym: "A", dash: [2, 4] },
        ]
      : [
          { key: "left_ac", sym: "X", dash: [] },
          { key: "left_bc", sym: ">", dash: [6, 4] },
          { key: "left_masked_ac", sym: "square", dash: [] },
          { key: "left_masked_bc", sym: "]", dash: [6, 4] },
          { key: "left_aided", sym: "A", dash: [2, 4] },
        ];

  series.forEach((s) => {
    const pts = [];
    freqs.forEach((f) => {
      const v = data[s.key] && data[s.key][String(f)];
      if (v !== undefined && v !== null) pts.push({ x: fx(f), y: fy(v) });
    });
    if (!pts.length) return;
    // Lines
    if (pts.length > 1) {
      ctx.beginPath();
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.8;
      ctx.setLineDash(s.dash);
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    // Symbols
    const sz = 8;
    pts.forEach((p) => {
      ctx.strokeStyle = color;
      ctx.fillStyle = color;
      ctx.lineWidth = 2;
      switch (s.sym) {
        case "O":
          ctx.beginPath();
          ctx.arc(p.x, p.y, sz, 0, Math.PI * 2);
          ctx.stroke();
          break;
        case "X":
          ctx.beginPath();
          ctx.moveTo(p.x - sz, p.y - sz);
          ctx.lineTo(p.x + sz, p.y + sz);
          ctx.moveTo(p.x + sz, p.y - sz);
          ctx.lineTo(p.x - sz, p.y + sz);
          ctx.stroke();
          break;
        case "<":
          ctx.beginPath();
          ctx.moveTo(p.x + sz * 0.4, p.y - sz);
          ctx.lineTo(p.x - sz * 0.4, p.y);
          ctx.lineTo(p.x + sz * 0.4, p.y + sz);
          ctx.stroke();
          break;
        case ">":
          ctx.beginPath();
          ctx.moveTo(p.x - sz * 0.4, p.y - sz);
          ctx.lineTo(p.x + sz * 0.4, p.y);
          ctx.lineTo(p.x - sz * 0.4, p.y + sz);
          ctx.stroke();
          break;
        case "triangle":
          ctx.beginPath();
          ctx.moveTo(p.x, p.y - sz);
          ctx.lineTo(p.x - sz, p.y + sz * 0.7);
          ctx.lineTo(p.x + sz, p.y + sz * 0.7);
          ctx.closePath();
          ctx.stroke();
          break;
        case "square":
          ctx.beginPath();
          ctx.rect(p.x - sz * 0.7, p.y - sz * 0.7, sz * 1.4, sz * 1.4);
          ctx.stroke();
          break;
        case "[":
          ctx.beginPath();
          ctx.moveTo(p.x + sz * 0.3, p.y - sz);
          ctx.lineTo(p.x - sz * 0.3, p.y - sz);
          ctx.lineTo(p.x - sz * 0.3, p.y + sz);
          ctx.lineTo(p.x + sz * 0.3, p.y + sz);
          ctx.stroke();
          break;
        case "]":
          ctx.beginPath();
          ctx.moveTo(p.x - sz * 0.3, p.y - sz);
          ctx.lineTo(p.x + sz * 0.3, p.y - sz);
          ctx.lineTo(p.x + sz * 0.3, p.y + sz);
          ctx.lineTo(p.x - sz * 0.3, p.y + sz);
          ctx.stroke();
          break;
        case "A":
          ctx.font = "bold 16px sans-serif";
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText("A", p.x, p.y);
          break;
      }
    });
  });

  return canvas.toDataURL("image/png");
}

function printReport(
  patientId,
  patientName,
  diagEncoded,
  contentEncoded,
  date,
  patientAge,
  patientRefDoc,
) {
  const diag = decodeURIComponent(diagEncoded);
  const content = decodeURIComponent(contentEncoded);
  const formattedDate = new Date(date).toLocaleDateString("en-GB");

  const printDiv = document.createElement("div");
  printDiv.className = "print-only-section";
  printDiv.innerHTML = `
        <div class="report-print-header" style="text-align: center; position: relative; min-height: 110px;">
            <h2 style="margin-bottom: 0.1rem; font-size: 2rem;">عيادة الدكتور عبدالله مكاوي</h2>
            <p style="color: var(--text-muted)">Specialist of Audio-Vestibular Medicine</p>
            <img src="logo.png" alt="Logo" class="print-logo" style="height: 80px; position: absolute; top: 0; right: 0;" />
            <img src="logo.png" alt="Logo" class="print-logo" style="height: 80px; position: absolute; top: 0; left: 0; transform: scaleX(-1);" />
        </div>
        
        <div style="margin-bottom: 2rem; border-bottom: 1px solid #eee; padding-bottom: 1rem;">
            <div>
                <strong>${t("name")}:</strong> ${patientName}<br>
                <strong>${t("age")}:</strong> ${(!patientAge || patientAge === "undefined" || patientAge === "null") ? "-" : patientAge}<br>
                <strong>${t("referring_doctor")}:</strong> ${(!patientRefDoc || patientRefDoc === "undefined" || patientRefDoc === "null") ? "-" : patientRefDoc}<br>
                <strong>${t("date")}:</strong> ${formattedDate}
            </div>
        </div>

        <div style="margin-bottom: 2rem;">
            <h3 style="border-bottom: 1px solid var(--border); padding-bottom: 0.5rem; margin-bottom: 1rem;">${t("diagnosis")}</h3>
            <p style="font-size: 1.1rem; font-weight: 600;">${diag}</p>
        </div>

        <div style="margin-bottom: 2rem;">
            <h3 style="border-bottom: 1px solid var(--border); padding-bottom: 0.5rem; margin-bottom: 1rem;">${t("notes")}</h3>
            <div style="white-space: pre-wrap; line-height: 1.8; word-break: break-word; overflow-wrap: break-word;">${content}</div>
        </div>

        <div style="margin-top: 5rem; text-align: left; padding-top: 2rem;">
            <p><strong>${t("signature")}:</strong> _________________________</p>
            <p style="font-size: 0.8rem; color: var(--text-muted); margin-top: 0.5rem;"><strong>${t("date")}:</strong> ${formattedDate}</p>
        </div>
    `;

  document.body.appendChild(printDiv);

  // Use setTimeout to allow mobile browsers to render the DOM before opening the print dialog
  setTimeout(() => {
    window.print();
    // Delay removal slightly to ensure it's not removed before the print dialog captures the content
    setTimeout(() => {
      document.body.removeChild(printDiv);
    }, 500);
  }, 100);
}

async function saveProcedure(patient_id) {
  const checkboxes = document.querySelectorAll('.proc-checkbox:checked');
  if (checkboxes.length === 0) return;

  for (const cb of checkboxes) {
    await fetch("/api/procedures", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ patient_id, procedure_name: cb.value }),
    });
  }

  // Uncheck all checkboxes and reset styles
  document.querySelectorAll('.proc-checkbox').forEach(cb => {
    cb.checked = false;
    const label = cb.closest('label');
    if (label) {
      label.style.borderColor = 'var(--border)';
      label.style.background = '#f8fafc';
    }
  });
}

async function deleteProcedure(procId, patientId, patientName) {
  showConfirm(
    t("confirm_delete_procedure") ||
      "Are you sure you want to delete this procedure?",
    async () => {
      await fetch(`/api/procedures/${procId}?patientId=${patientId}`, {
        method: "DELETE",
      });
    },
  );
}

// --- Edit Report ---
function openEditReportModal(
  reportId,
  patientId,
  patientName,
  diagnosis,
  content,
  patientAge,
  patientRefDoc,
) {
  const modal = document.createElement("div");
  modal.className = "modal-overlay edit-report-modal";
  modal.style =
    "position: fixed; inset: 0; background: rgba(0,0,0,0.5); display: flex; align-items: center; justify-content: center; z-index: 2100;";
  modal.innerHTML = `
        <div class="card" style="width: 600px;">
            <h2>${t("edit") || "Edit"} ${t("reports")}</h2>
            <div style="margin-bottom: 1rem;">
                <label style="display: block; font-size: 0.85rem; margin-bottom: 0.25rem;">${t("diagnosis")}</label>
                <textarea id="editReportDiag" style="width: 100%; min-height: 50px; padding: 0.75rem; border-radius: var(--radius); border: 1px solid var(--border); font-family: inherit; word-wrap: break-word; overflow-wrap: break-word; resize: vertical;">${diagnosis}</textarea>
            </div>
            <div style="margin-bottom: 1rem;">
                <label style="display: block; font-size: 0.85rem; margin-bottom: 0.25rem;">${t("notes")}</label>
                <textarea id="editReportContent" style="width: 100%; min-height: 100px; padding: 0.75rem; border-radius: var(--radius); border: 1px solid var(--border); font-family: inherit; word-wrap: break-word; overflow-wrap: break-word; white-space: pre-wrap;">${content}</textarea>
            </div>
            <div style="display: flex; gap: 1rem; margin-top: 1rem;">
                <button class="btn btn-primary" onclick="updateReport(${reportId}, ${patientId}, '${patientName.replace(/'/g, "\\'")}', ${patientAge}, '${patientRefDoc.replace(/'/g, "\\'")}')">${t("save")}</button>
                <button class="btn" onclick="this.closest('.edit-report-modal').remove()">${t("cancel")}</button>
            </div>
        </div>
    `;
  document.body.appendChild(modal);

  modal.addEventListener("click", (e) => {
    if (e.target === modal) modal.remove();
  });
}

async function updateReport(
  reportId,
  patientId,
  patientName,
  patientAge,
  patientRefDoc,
) {
  const diagnosis = document.getElementById("editReportDiag").value;
  const report_content = document.getElementById("editReportContent").value;

  await fetch(`/api/reports/${reportId}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ diagnosis, report_content }),
  });

  document.querySelectorAll(".edit-report-modal").forEach((m) => m.remove());
}

async function deleteReport(
  reportId,
  patientId,
  patientName,
  patientAge,
  patientRefDoc,
) {
  showConfirm(
    t("confirm_delete_report") ||
      "Are you sure you want to delete this report?",
    async () => {
      const urlParams = new URLSearchParams({ patientId });
      await fetch(`/api/reports/${reportId}?${urlParams.toString()}`, {
        method: "DELETE",
      });
    },
  );
}

async function deletePatient(id) {
  showConfirm(
    t("confirm_delete") ||
      "Are you sure you want to delete this patient and all related records?",
    async () => {
      try {
        const res = await fetch(`/api/patients/${id}`, { method: "DELETE" });
        if (!res.ok) {
          const data = await res.json();
          throw new Error(data.error || "Failed to delete patient");
        }
        refreshView();
      } catch (e) {
        console.error(e);
        alert(e.message);
      }
    },
  );
}

// ============================================================
// === REACTIVE AUDIOGRAM (Dual-Chart with Masked + Aided) ===
// ============================================================

const AUDIO_FREQUENCIES = [
  125, 250, 500, 750, 1000, 1500, 2000, 3000, 4000, 6000, 8000,
];
const AUDIO_DB_MIN = -10;
const AUDIO_DB_MAX = 120;
const AUDIO_DB_STEP = 10;

// All conduction types per ear
const CONDUCTION_TYPES = ["ac", "bc", "masked_ac", "masked_bc", "aided"];

function emptyAudiogramData() {
  const d = {};
  ["right", "left"].forEach((ear) => {
    CONDUCTION_TYPES.forEach((ct) => {
      d[`${ear}_${ct}`] = {};
    });
    d[`${ear}_speech`] = {}; // speech audiogram: intensity(dB) -> score(%)
  });
  return d;
}

// Migrate old key format (right_air → right_ac, etc.) to new format
function migrateAudiogramData(data) {
  const keyMap = {
    right_air: "right_ac",
    right_bone: "right_bc",
    left_air: "left_ac",
    left_bone: "left_bc",
  };
  const result = emptyAudiogramData();
  Object.keys(data).forEach((k) => {
    const newKey = keyMap[k] || k;
    if (result.hasOwnProperty(newKey)) {
      result[newKey] = data[k];
    }
  });
  return result;
}

let audiogramState = {
  selectedConduction: "ac",
  selectedSpeechEar: "right", // which ear to plot on speech chart
  data: emptyAudiogramData(),
  canvasRight: null,
  canvasLeft: null,
  ctxRight: null,
  ctxLeft: null,
  speechCanvas: null,
  speechCtx: null,
};

// Chart metrics (recalculated on init)
const CHART_PADDING = { x: 50, y: 25, right: 15, bottom: 35 };

function getChartArea(canvas) {
  return {
    x: CHART_PADDING.x,
    y: CHART_PADDING.y,
    width: canvas.width - CHART_PADDING.x - CHART_PADDING.right,
    height: canvas.height - CHART_PADDING.y - CHART_PADDING.bottom,
  };
}

// Series definitions — standard audiometric symbols
const ALL_SERIES = [
  // Right ear
  {
    key: "right_ac",
    ear: "right",
    color: "#dc2626",
    symbol: "O",
    lineStyle: "solid",
    label_en: "AC",
    label_ar: "هوائي",
  },
  {
    key: "right_bc",
    ear: "right",
    color: "#dc2626",
    symbol: "<",
    lineStyle: "dashed",
    label_en: "BC",
    label_ar: "عظمي",
  },
  {
    key: "right_masked_ac",
    ear: "right",
    color: "#dc2626",
    symbol: "triangle",
    lineStyle: "solid",
    label_en: "Masked AC",
    label_ar: "هوائي مقنع",
  },
  {
    key: "right_masked_bc",
    ear: "right",
    color: "#dc2626",
    symbol: "[",
    lineStyle: "dashed",
    label_en: "Masked BC",
    label_ar: "عظمي مقنع",
  },
  {
    key: "right_aided",
    ear: "right",
    color: "#dc2626",
    symbol: "A",
    lineStyle: "dotted",
    label_en: "Aided",
    label_ar: "بالسماعة",
  },
  // Left ear
  {
    key: "left_ac",
    ear: "left",
    color: "#2563eb",
    symbol: "X",
    lineStyle: "solid",
    label_en: "AC",
    label_ar: "هوائي",
  },
  {
    key: "left_bc",
    ear: "left",
    color: "#2563eb",
    symbol: ">",
    lineStyle: "dashed",
    label_en: "BC",
    label_ar: "عظمي",
  },
  {
    key: "left_masked_ac",
    ear: "left",
    color: "#2563eb",
    symbol: "square",
    lineStyle: "solid",
    label_en: "Masked AC",
    label_ar: "هوائي مقنع",
  },
  {
    key: "left_masked_bc",
    ear: "left",
    color: "#2563eb",
    symbol: "]",
    lineStyle: "dashed",
    label_en: "Masked BC",
    label_ar: "عظمي مقنع",
  },
  {
    key: "left_aided",
    ear: "left",
    color: "#2563eb",
    symbol: "A",
    lineStyle: "dotted",
    label_en: "Aided",
    label_ar: "بالسماعة",
  },
];

async function showAudiogramModal(patientId, patientName) {
  audiogramState.data = emptyAudiogramData();
  audiogramState.selectedConduction = "ac";

  const modal = document.createElement("div");
  modal.className = "modal-overlay audiogram-modal";
  modal.style =
    "position: fixed; inset: 0; background: rgba(0,0,0,0.5); display: flex; align-items: center; justify-content: center; z-index: 1500;";

  const res = await fetch(`/api/audiograms/${patientId}`);
  const audiograms = await res.json();

  const safeName = patientName.replace(/'/g, "\\'");

  modal.innerHTML = `
        <div class="card" style="width: 1100px; max-width: 98vw; max-height: 95vh; overflow-y: auto;">
            <h2>${t("audiogram")} — ${patientName}</h2>

            <!-- Legend -->
            <div class="audiogram-legend">
                <div class="legend-item"><span class="legend-symbol" style="color:#dc2626;">O</span> ${t("right_ear")} AC</div>
                <div class="legend-item"><span class="legend-symbol" style="color:#dc2626;">△</span> ${t("right_ear")} Masked AC</div>
                <div class="legend-item"><span class="legend-symbol" style="color:#dc2626;">&lt;</span> ${t("right_ear")} BC</div>
                <div class="legend-item"><span class="legend-symbol" style="color:#dc2626;">[</span> ${t("right_ear")} Masked BC</div>
                <div class="legend-item"><span class="legend-symbol" style="color:#dc2626;">A</span> ${t("right_ear")} ${t("aided")}</div>
                <div class="legend-item"><span class="legend-symbol" style="color:#2563eb;">X</span> ${t("left_ear")} AC</div>
                <div class="legend-item"><span class="legend-symbol" style="color:#2563eb;">□</span> ${t("left_ear")} Masked AC</div>
                <div class="legend-item"><span class="legend-symbol" style="color:#2563eb;">&gt;</span> ${t("left_ear")} BC</div>
                <div class="legend-item"><span class="legend-symbol" style="color:#2563eb;">]</span> ${t("left_ear")} Masked BC</div>
                <div class="legend-item"><span class="legend-symbol" style="color:#2563eb;">A</span> ${t("left_ear")} ${t("aided")}</div>
            </div>

            <!-- Conduction type toggles -->
            <div class="audiogram-controls">
                <button class="audiogram-toggle active-air" id="btn-ac" onclick="selectConduction('ac')">${t("air_conduction")}</button>
                <button class="audiogram-toggle" id="btn-bc" onclick="selectConduction('bc')">${t("bone_conduction")}</button>
                <button class="audiogram-toggle" id="btn-masked_ac" onclick="selectConduction('masked_ac')">${t("masked_ac")}</button>
                <button class="audiogram-toggle" id="btn-masked_bc" onclick="selectConduction('masked_bc')">${t("masked_bc")}</button>
                <button class="audiogram-toggle" id="btn-aided" onclick="selectConduction('aided')">${t("aided")}</button>
            </div>

            <!-- Two side-by-side charts -->
            <div style="display: flex; gap: 1rem; flex-wrap: wrap; justify-content: center;">
                <div style="flex: 1; min-width: 380px;">
                    <h3 style="text-align: center; color: #dc2626; margin-bottom: 0.5rem;">⬤ ${t("right_ear")}</h3>
                    <div class="audiogram-canvas-container">
                        <canvas id="audiogramCanvasRight" width="480" height="420"></canvas>
                    </div>
                </div>
                <div style="flex: 1; min-width: 380px;">
                    <h3 style="text-align: center; color: #2563eb; margin-bottom: 0.5rem;">⬤ ${t("left_ear")}</h3>
                    <div class="audiogram-canvas-container">
                        <canvas id="audiogramCanvasLeft" width="480" height="420"></canvas>
                    </div>
                </div>
            </div>

            <!-- Speech Audiogram (single chart, both ears) -->
            <h3 style="text-align: center; margin-top: 1.5rem; margin-bottom: 0.5rem; border-top: 2px solid var(--border); padding-top: 1rem;">${t("speech_audiogram")}</h3>
            <p style="text-align: center; font-size: 0.8rem; color: var(--text-muted); margin-bottom: 0.5rem;">${t("speech_audiogram_hint")}</p>
            <div class="audiogram-controls" style="justify-content: center;">
                <button class="audiogram-toggle active-right" id="btn-speech-right" onclick="selectSpeechEar('right')">${t("right_ear")}</button>
                <button class="audiogram-toggle" id="btn-speech-left" onclick="selectSpeechEar('left')">${t("left_ear")}</button>
            </div>
            <div style="display: flex; gap: 1rem; justify-content: center; font-size: 0.85rem; margin-bottom: 0.5rem;">
                <span style="color: #dc2626; font-weight: 700;">⬤ ${t("right_ear")}</span>
                <span style="color: #2563eb; font-weight: 700;">⬤ ${t("left_ear")}</span>
            </div>
            <div class="audiogram-canvas-container" style="max-width: 100%;">
                <canvas id="speechCanvasCombined" width="900" height="350"></canvas>
            </div>

            <div class="audiogram-actions">
                ${localStorage.getItem("role") !== "secretary" ? `<button class="btn btn-primary" onclick="saveAudiogram(${patientId}, '${safeName}')">${t("save_audiogram")}</button>` : ""}
                <button class="btn" style="background: #fef3c7; color: #92400e;" onclick="clearAudiogram()">${t("clear")}</button>
                <button class="btn" style="background: #f1f5f9; color: #334155;" onclick="printAudiogram('${safeName}')">${t("print")}</button>
            </div>

            <div style="margin-bottom: 1rem;">
                <h3 style="margin-bottom: 0.5rem;">${t("saved_audiograms")}</h3>
                <div class="saved-audiograms-list" id="audiogramList-${patientId}">
                    ${
                      audiograms.length === 0
                        ? `<p style="color: var(--text-muted); text-align: center; padding: 1rem; font-size: 0.85rem;" id="noAudiogramsText">${t("no_audiograms")}</p>`
                        : audiograms
                            .map((a) => {
                              const d = new Date(a.date).toLocaleDateString(
                                "en-GB",
                              );
                              return `
                            <div class="saved-audiogram-item" onclick="loadAudiogramIntoChart(${a.id}, '${encodeURIComponent(a.audiogram_data)}')">
                                <span>${d}</span>
                                ${localStorage.getItem("role") !== "secretary" ? `<button class="btn" style="background: #fdf2f2; color: #dc2626; padding: 0.25rem 0.5rem; font-size: 0.75rem;" onclick="event.stopPropagation(); deleteAudiogram(${a.id}, ${patientId}, '${safeName}')">${t("delete")}</button>` : ""}
                            </div>
                        `;
                            })
                            .join("")
                    }
                </div>
            </div>

            <button class="btn" style="margin-top: 1rem;" onclick="this.closest('.audiogram-modal').remove()">${t("cancel")}</button>
        </div>
    `;
  document.body.appendChild(modal);

  modal.addEventListener("click", (e) => {
    if (e.target === modal) modal.remove();
  });

  // Init PTA canvases
  audiogramState.canvasRight = document.getElementById("audiogramCanvasRight");
  audiogramState.canvasLeft = document.getElementById("audiogramCanvasLeft");
  audiogramState.ctxRight = audiogramState.canvasRight.getContext("2d");
  audiogramState.ctxLeft = audiogramState.canvasLeft.getContext("2d");

  audiogramState.canvasRight.addEventListener("click", (e) =>
    handleChartClick(e, "right"),
  );
  audiogramState.canvasLeft.addEventListener("click", (e) =>
    handleChartClick(e, "left"),
  );

  // Init Speech canvas (combined)
  audiogramState.speechCanvas = document.getElementById("speechCanvasCombined");
  audiogramState.speechCtx = audiogramState.speechCanvas.getContext("2d");
  audiogramState.speechCanvas.addEventListener("click", handleSpeechClick);

  drawBothAudiograms();
}

function selectConduction(ct) {
  audiogramState.selectedConduction = ct;
  const types = ["ac", "bc", "masked_ac", "masked_bc", "aided"];
  const classes = {
    ac: "active-air",
    bc: "active-bone",
    masked_ac: "active-air",
    masked_bc: "active-bone",
    aided: "active-aided",
  };
  types.forEach((tp) => {
    const btn = document.getElementById(`btn-${tp}`);
    if (btn)
      btn.className = "audiogram-toggle" + (tp === ct ? ` ${classes[tp]}` : "");
  });
}

// ---- Coordinate helpers (per-canvas) ----

function freqToX(freq, canvas) {
  const ca = getChartArea(canvas);
  const idx = AUDIO_FREQUENCIES.indexOf(freq);
  if (idx === -1) return ca.x;
  return ca.x + (idx / (AUDIO_FREQUENCIES.length - 1)) * ca.width;
}

function dbToY(db, canvas) {
  const ca = getChartArea(canvas);
  const ratio = (db - AUDIO_DB_MIN) / (AUDIO_DB_MAX - AUDIO_DB_MIN);
  return ca.y + ratio * ca.height;
}

function xToFreq(px, canvas) {
  const ca = getChartArea(canvas);
  const ratio = (px - ca.x) / ca.width;
  const idx = Math.round(ratio * (AUDIO_FREQUENCIES.length - 1));
  return AUDIO_FREQUENCIES[
    Math.max(0, Math.min(idx, AUDIO_FREQUENCIES.length - 1))
  ];
}

function yToDb(py, canvas) {
  const ca = getChartArea(canvas);
  const ratio = (py - ca.y) / ca.height;
  const db = AUDIO_DB_MIN + ratio * (AUDIO_DB_MAX - AUDIO_DB_MIN);
  return Math.round(db / 5) * 5;
}

// ---- Click handler ----

function handleChartClick(e, ear) {
  const canvas =
    ear === "right" ? audiogramState.canvasRight : audiogramState.canvasLeft;
  const rect = canvas.getBoundingClientRect();
  const scaleX = canvas.width / rect.width;
  const scaleY = canvas.height / rect.height;
  const px = (e.clientX - rect.left) * scaleX;
  const py = (e.clientY - rect.top) * scaleY;

  const freq = xToFreq(px, canvas);
  const db = yToDb(py, canvas);
  if (db < AUDIO_DB_MIN || db > AUDIO_DB_MAX) return;

  const key = `${ear}_${audiogramState.selectedConduction}`;
  const freqStr = String(freq);

  if (audiogramState.data[key][freqStr] === db) {
    delete audiogramState.data[key][freqStr];
  } else {
    audiogramState.data[key][freqStr] = db;
  }

  drawBothAudiograms();
}

function drawBothAudiograms() {
  drawSingleAudiogram(
    audiogramState.ctxRight,
    audiogramState.canvasRight,
    "right",
  );
  drawSingleAudiogram(
    audiogramState.ctxLeft,
    audiogramState.canvasLeft,
    "left",
  );
  if (audiogramState.speechCanvas) {
    drawCombinedSpeechAudiogram();
  }
}

function selectSpeechEar(ear) {
  audiogramState.selectedSpeechEar = ear;
  const btnR = document.getElementById("btn-speech-right");
  const btnL = document.getElementById("btn-speech-left");
  if (btnR)
    btnR.className =
      "audiogram-toggle" + (ear === "right" ? " active-right" : "");
  if (btnL)
    btnL.className =
      "audiogram-toggle" + (ear === "left" ? " active-left" : "");
}

// ---- Speech Audiogram (combined chart) ----
const SPEECH_DB_VALUES = [0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100, 110, 120];

function getSpeechChartArea(canvas) {
  return {
    x: 55,
    y: 25,
    width: canvas.width - 55 - 15,
    height: canvas.height - 25 - 35,
  };
}

function speechDbToX(db, canvas) {
  const ca = getSpeechChartArea(canvas);
  return ca.x + (db / 120) * ca.width;
}

function speechScoreToY(score, canvas) {
  const ca = getSpeechChartArea(canvas);
  return ca.y + ca.height - (score / 100) * ca.height;
}

function speechXToDb(px, canvas) {
  const ca = getSpeechChartArea(canvas);
  const ratio = (px - ca.x) / ca.width;
  return Math.max(0, Math.min(120, Math.round((ratio * 120) / 5) * 5));
}

function speechYToScore(py, canvas) {
  const ca = getSpeechChartArea(canvas);
  const ratio = 1 - (py - ca.y) / ca.height;
  return Math.max(0, Math.min(100, Math.round((ratio * 100) / 5) * 5));
}

function handleSpeechClick(e) {
  const canvas = audiogramState.speechCanvas;
  const rect = canvas.getBoundingClientRect();
  const px = (e.clientX - rect.left) * (canvas.width / rect.width);
  const py = (e.clientY - rect.top) * (canvas.height / rect.height);

  const db = speechXToDb(px, canvas);
  const score = speechYToScore(py, canvas);
  const ear = audiogramState.selectedSpeechEar;
  const key = `${ear}_speech`;
  const dbStr = String(db);

  if (audiogramState.data[key][dbStr] === score) {
    delete audiogramState.data[key][dbStr];
  } else {
    audiogramState.data[key][dbStr] = score;
  }
  drawBothAudiograms();
}

function drawCombinedSpeechAudiogram() {
  const canvas = audiogramState.speechCanvas;
  const ctx = audiogramState.speechCtx;
  const ca = getSpeechChartArea(canvas);
  const { x: cx, y: cy, width: cw, height: ch } = ca;

  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = "#f8fafc";
  ctx.fillRect(cx, cy, cw, ch);

  // Horizontal grid (score %)
  ctx.font = "bold 12px sans-serif";
  ctx.textAlign = "right";
  ctx.textBaseline = "middle";
  for (let s = 0; s <= 100; s += 10) {
    const yy = speechScoreToY(s, canvas);
    ctx.beginPath();
    ctx.strokeStyle = "#cbd5e1";
    ctx.lineWidth = 0.7;
    ctx.moveTo(cx, yy);
    ctx.lineTo(cx + cw, yy);
    ctx.stroke();
    ctx.fillStyle = "#1e293b";
    ctx.fillText(s + "%", cx - 6, yy);
  }

  // Vertical grid (intensity dB)
  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  SPEECH_DB_VALUES.forEach((db) => {
    const xx = speechDbToX(db, canvas);
    ctx.beginPath();
    ctx.strokeStyle = "#cbd5e1";
    ctx.lineWidth = 0.7;
    ctx.moveTo(xx, cy);
    ctx.lineTo(xx, cy + ch);
    ctx.stroke();
    ctx.fillStyle = "#1e293b";
    ctx.font = "bold 11px sans-serif";
    ctx.fillText(String(db), xx, cy + ch + 6);
  });

  // Axis labels
  ctx.fillStyle = "#0f172a";
  ctx.font = "bold 13px sans-serif";
  ctx.textAlign = "center";
  ctx.fillText(
    t("intensity_db") || "Intensity (dB HL)",
    cx + cw / 2,
    cy + ch + 22,
  );
  ctx.save();
  ctx.translate(14, cy + ch / 2);
  ctx.rotate(-Math.PI / 2);
  ctx.fillText(t("speech_score") || "Score (%)", 0, 0);
  ctx.restore();

  // Border
  ctx.strokeStyle = "#64748b";
  ctx.lineWidth = 2;
  ctx.strokeRect(cx, cy, cw, ch);

  // Plot both ears
  ["right", "left"].forEach((ear) => {
    const key = `${ear}_speech`;
    const color = ear === "right" ? "#dc2626" : "#2563eb";
    const sd = audiogramState.data[key] || {};
    const sorted = Object.keys(sd)
      .map(Number)
      .sort((a, b) => a - b);
    const pts = sorted.map((db) => ({
      x: speechDbToX(db, canvas),
      y: speechScoreToY(sd[String(db)], canvas),
    }));

    if (pts.length > 1) {
      ctx.beginPath();
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      ctx.setLineDash(ear === "right" ? [] : [6, 4]);
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    const sym = ear === "right" ? "O" : "X";
    pts.forEach((p) => {
      ctx.strokeStyle = color;
      ctx.fillStyle = color;
      ctx.lineWidth = 2;
      if (sym === "O") {
        ctx.beginPath();
        ctx.arc(p.x, p.y, 6, 0, Math.PI * 2);
        ctx.stroke();
      } else {
        ctx.beginPath();
        ctx.moveTo(p.x - 6, p.y - 6);
        ctx.lineTo(p.x + 6, p.y + 6);
        ctx.moveTo(p.x + 6, p.y - 6);
        ctx.lineTo(p.x - 6, p.y + 6);
        ctx.stroke();
      }
    });
  });
}

function drawSingleAudiogram(ctx, canvas, ear) {
  const ca = getChartArea(canvas);
  const { x: cx, y: cy, width: cw, height: ch } = ca;

  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Hearing zone shading
  const zones = [
    { min: -10, max: 25, color: ear === "right" ? "#fef2f2" : "#eff6ff" },
    { min: 25, max: 40, color: "#fefce8" },
    { min: 40, max: 55, color: "#fff7ed" },
    { min: 55, max: 70, color: "#fef2f2" },
    { min: 70, max: 90, color: "#fce7f3" },
    { min: 90, max: 120, color: "#f5f3ff" },
  ];
  zones.forEach((z) => {
    const zy1 = dbToY(z.min, canvas);
    const zy2 = dbToY(z.max, canvas);
    ctx.fillStyle = z.color;
    ctx.fillRect(cx, zy1, cw, zy2 - zy1);
  });

  // Grid lines - horizontal (dB)
  ctx.font = "bold 12px Cairo, Inter, sans-serif";
  ctx.fillStyle = "#1e293b";
  ctx.textAlign = "right";
  ctx.textBaseline = "middle";

  for (let db = AUDIO_DB_MIN; db <= AUDIO_DB_MAX; db += AUDIO_DB_STEP) {
    const yy = dbToY(db, canvas);
    ctx.beginPath();
    ctx.strokeStyle = "#cbd5e1";
    ctx.lineWidth = 0.7;
    ctx.moveTo(cx, yy);
    ctx.lineTo(cx + cw, yy);
    ctx.stroke();
    ctx.fillStyle = "#1e293b";
    ctx.fillText(`${db}`, cx - 6, yy);
  }

  // Grid lines - vertical (frequency)
  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  AUDIO_FREQUENCIES.forEach((freq) => {
    const xx = freqToX(freq, canvas);
    ctx.beginPath();
    ctx.strokeStyle = "#cbd5e1";
    ctx.lineWidth = 0.7;
    ctx.moveTo(xx, cy);
    ctx.lineTo(xx, cy + ch);
    ctx.stroke();
    const label = freq >= 1000 ? `${freq / 1000}k` : `${freq}`;
    ctx.fillStyle = "#1e293b";
    ctx.font = "bold 11px Cairo, Inter, sans-serif";
    ctx.fillText(label, xx, cy + ch + 6);
  });

  // Axis labels
  ctx.fillStyle = "#0f172a";
  ctx.font = "bold 13px Cairo, Inter, sans-serif";
  ctx.textAlign = "center";
  ctx.fillText(t("frequency"), cx + cw / 2, cy + ch + 22);

  ctx.save();
  ctx.translate(12, cy + ch / 2);
  ctx.rotate(-Math.PI / 2);
  ctx.fillText("dB HL", 0, 0);
  ctx.restore();

  // Chart border (ear-colored)
  ctx.strokeStyle = ear === "right" ? "#dc2626" : "#2563eb";
  ctx.lineWidth = 2;
  ctx.strokeRect(cx, cy, cw, ch);

  // Draw series for this ear only
  const earSeries = ALL_SERIES.filter((s) => s.ear === ear);
  earSeries.forEach((s) => {
    const points = [];
    AUDIO_FREQUENCIES.forEach((freq) => {
      const db =
        audiogramState.data[s.key] && audiogramState.data[s.key][String(freq)];
      if (db !== undefined) {
        points.push({
          x: freqToX(freq, canvas),
          y: dbToY(db, canvas),
          freq,
          db,
        });
      }
    });
    if (points.length === 0) return;

    // Connecting lines
    if (points.length > 1) {
      ctx.beginPath();
      ctx.strokeStyle = s.color;
      ctx.lineWidth = 1.8;
      if (s.lineStyle === "dashed") ctx.setLineDash([6, 4]);
      else if (s.lineStyle === "dotted") ctx.setLineDash([2, 4]);
      else ctx.setLineDash([]);
      ctx.moveTo(points[0].x, points[0].y);
      for (let i = 1; i < points.length; i++)
        ctx.lineTo(points[i].x, points[i].y);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Symbols
    points.forEach((p) => drawSymbol(ctx, p.x, p.y, s.symbol, s.color));
  });
}

function drawSymbol(ctx, x, y, symbol, color) {
  const s = 9;
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = 2.2;

  switch (symbol) {
    case "O": // circle (right AC)
      ctx.beginPath();
      ctx.arc(x, y, s, 0, Math.PI * 2);
      ctx.stroke();
      break;
    case "X": // cross (left AC)
      ctx.beginPath();
      ctx.moveTo(x - s, y - s);
      ctx.lineTo(x + s, y + s);
      ctx.moveTo(x + s, y - s);
      ctx.lineTo(x - s, y + s);
      ctx.stroke();
      break;
    case "<": // right bracket (right BC)
      ctx.beginPath();
      ctx.moveTo(x + s * 0.4, y - s);
      ctx.lineTo(x - s * 0.4, y);
      ctx.lineTo(x + s * 0.4, y + s);
      ctx.stroke();
      break;
    case ">": // left bracket (left BC)
      ctx.beginPath();
      ctx.moveTo(x - s * 0.4, y - s);
      ctx.lineTo(x + s * 0.4, y);
      ctx.lineTo(x - s * 0.4, y + s);
      ctx.stroke();
      break;
    case "triangle": // triangle (right masked AC)
      ctx.beginPath();
      ctx.moveTo(x, y - s);
      ctx.lineTo(x - s, y + s * 0.7);
      ctx.lineTo(x + s, y + s * 0.7);
      ctx.closePath();
      ctx.stroke();
      break;
    case "square": // square (left masked AC)
      ctx.beginPath();
      ctx.rect(x - s * 0.7, y - s * 0.7, s * 1.4, s * 1.4);
      ctx.stroke();
      break;
    case "[": // right masked BC — [ bracket
      ctx.beginPath();
      ctx.moveTo(x + s * 0.3, y - s);
      ctx.lineTo(x - s * 0.3, y - s);
      ctx.lineTo(x - s * 0.3, y + s);
      ctx.lineTo(x + s * 0.3, y + s);
      ctx.stroke();
      break;
    case "]": // left masked BC — ] bracket
      ctx.beginPath();
      ctx.moveTo(x - s * 0.3, y - s);
      ctx.lineTo(x + s * 0.3, y - s);
      ctx.lineTo(x + s * 0.3, y + s);
      ctx.lineTo(x - s * 0.3, y + s);
      ctx.stroke();
      break;
    case "A": // Aided response
      ctx.font = `bold ${s * 2}px Cairo, Inter, sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("A", x, y);
      break;
  }
}

function clearAudiogram() {
  audiogramState.data = emptyAudiogramData();
  drawBothAudiograms();
}

function renderCombinedSpeechToImage(rawData) {
  const data = {};
  const keyMap = {
    right_air: "right_ac",
    right_bone: "right_bc",
    left_air: "left_ac",
    left_bone: "left_bc",
  };
  Object.keys(rawData).forEach((k) => {
    data[keyMap[k] || k] = rawData[k];
  });

  const W = 700,
    H = 300;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  const pad = { x: 50, y: 20, r: 15, b: 35 };
  const cx = pad.x,
    cy = pad.y,
    cw = W - pad.x - pad.r,
    ch = H - pad.y - pad.b;

  function dbX(db) {
    return cx + (db / 120) * cw;
  }
  function scoreY(s) {
    return cy + ch - (s / 100) * ch;
  }

  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = "#f8fafc";
  ctx.fillRect(cx, cy, cw, ch);

  ctx.font = "bold 12px sans-serif";
  for (let s = 0; s <= 100; s += 10) {
    const yy = scoreY(s);
    ctx.beginPath();
    ctx.strokeStyle = "#cbd5e1";
    ctx.lineWidth = 0.7;
    ctx.moveTo(cx, yy);
    ctx.lineTo(cx + cw, yy);
    ctx.stroke();
    ctx.fillStyle = "#1e293b";
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    ctx.fillText(s + "%", cx - 6, yy);
  }
  for (let db = 0; db <= 120; db += 10) {
    const xx = dbX(db);
    ctx.beginPath();
    ctx.strokeStyle = "#cbd5e1";
    ctx.lineWidth = 0.7;
    ctx.moveTo(xx, cy);
    ctx.lineTo(xx, cy + ch);
    ctx.stroke();
    ctx.fillStyle = "#1e293b";
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    ctx.font = "bold 11px sans-serif";
    ctx.fillText(String(db), xx, cy + ch + 6);
  }

  ctx.fillStyle = "#0f172a";
  ctx.font = "bold 13px sans-serif";
  ctx.textAlign = "center";
  ctx.fillText("Intensity (dB HL)", cx + cw / 2, cy + ch + 22);
  ctx.save();
  ctx.translate(12, cy + ch / 2);
  ctx.rotate(-Math.PI / 2);
  ctx.fillText("Score (%)", 0, 0);
  ctx.restore();

  ctx.strokeStyle = "#64748b";
  ctx.lineWidth = 2;
  ctx.strokeRect(cx, cy, cw, ch);

  ["right", "left"].forEach((ear) => {
    const color = ear === "right" ? "#dc2626" : "#2563eb";
    const sd = data[`${ear}_speech`] || {};
    const sorted = Object.keys(sd)
      .map(Number)
      .sort((a, b) => a - b);
    const pts = sorted.map((db) => ({ x: dbX(db), y: scoreY(sd[String(db)]) }));

    if (pts.length > 1) {
      ctx.beginPath();
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      ctx.setLineDash(ear === "right" ? [] : [6, 4]);
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    pts.forEach((p) => {
      ctx.strokeStyle = color;
      ctx.fillStyle = color;
      ctx.lineWidth = 2;
      if (ear === "right") {
        ctx.beginPath();
        ctx.arc(p.x, p.y, 5, 0, Math.PI * 2);
        ctx.stroke();
      } else {
        ctx.beginPath();
        ctx.moveTo(p.x - 5, p.y - 5);
        ctx.lineTo(p.x + 5, p.y + 5);
        ctx.moveTo(p.x + 5, p.y - 5);
        ctx.lineTo(p.x - 5, p.y + 5);
        ctx.stroke();
      }
    });
  });

  return canvas.toDataURL("image/png");
}

function printAudiogram(patientName) {
  const rightImg = renderAudiogramToImage(audiogramState.data, "right");
  const leftImg = renderAudiogramToImage(audiogramState.data, "left");
  const speechImg = renderCombinedSpeechToImage(audiogramState.data);
  const now = new Date().toLocaleDateString("en-GB");

  const printDiv = document.createElement("div");
  printDiv.className = "print-only-section";
  printDiv.innerHTML = `
        <div style="text-align: center; margin-bottom: 0.5rem; position: relative; min-height: 90px;">
            <h2 style="margin-bottom: 0.1rem; font-size: 2rem;">عيادة الدكتور عبدالله مكاوي</h2>
            <p style="color: #555; font-size: 0.8rem;">Specialist of Audio-Vestibular Medicine</p>
            <img src="logo.png" alt="Logo" class="print-logo" style="height: 80px; position: absolute; top: 0; right: 0;" />
            <img src="logo.png" alt="Logo" class="print-logo" style="height: 80px; position: absolute; top: 0; left: 0; transform: scaleX(-1);" />
       </div>
        <div style="margin-bottom: 0.5rem; border-bottom: 1px solid #ccc; padding-bottom: 0.3rem; font-size: 0.85rem;">
            <strong>${t("name")}:</strong> ${patientName}
            &nbsp;&nbsp;&nbsp;
            <strong>${t("date")}:</strong> ${now}
        </div>

        <h3 style="text-align: center; margin-bottom: 0.2rem; font-size: 0.95rem;">${t("audiogram")}</h3>
        <div style="display: flex; gap: 0.5rem; justify-content: center; align-items: flex-start; page-break-inside: avoid;">
            <div style="flex: 1; text-align: center;">
                <p style="font-weight: 700; color: #dc2626; margin-bottom: 0.15rem; font-size: 0.85rem;">${t("right_ear")}</p>
                <img src="${rightImg}" style="width: 100%; height: auto; border: 1px solid #ccc;" />
            </div>
            <div style="flex: 1; text-align: center;">
                <p style="font-weight: 700; color: #2563eb; margin-bottom: 0.15rem; font-size: 0.85rem;">${t("left_ear")}</p>
                <img src="${leftImg}" style="width: 100%; height: auto; border: 1px solid #ccc;" />
            </div>
        </div>
        <div style="text-align: center; font-size: 0.65rem; color: #555; margin-top: 0.15rem;">
            O = AC &nbsp; △ = Masked AC &nbsp; &lt; = BC &nbsp; [ = Masked BC &nbsp; A = Aided
        </div>

        <h3 style="text-align: center; margin-top: 0.5rem; margin-bottom: 0.2rem; font-size: 0.95rem;">${t("speech_audiogram")}</h3>
        <div style="text-align: center; font-size: 0.7rem; color: #555; margin-bottom: 0.15rem;">
            <span style="color: #dc2626;">⬤ O — ${t("right_ear")}</span> &nbsp;&nbsp;
            <span style="color: #2563eb;">⬤ X --- ${t("left_ear")}</span>
        </div>
        <div style="text-align: center; page-break-inside: avoid;">
            <img src="${speechImg}" style="width: 65%; height: auto; border: 1px solid #ccc;" />
        </div>

        <div style="margin-top: 1.5rem; text-align: left;">
            <p><strong>${t("signature")}:</strong> _________________________</p>
        </div>
    `;

  document.body.appendChild(printDiv);
  const imgs = printDiv.querySelectorAll("img");
  Promise.all(
    Array.from(imgs).map((img) => {
      if (img.complete) return Promise.resolve();
      return new Promise((r) => {
        img.onload = r;
        img.onerror = r;
      });
    }),
  ).then(() => {
    setTimeout(() => {
      window.print();
      setTimeout(() => {
        document.body.removeChild(printDiv);
      }, 500);
    }, 300); // give it a bit more time for the canvases to render
  });
}

async function saveAudiogram(patientId, patientName) {
  const hasData = Object.values(audiogramState.data).some(
    (obj) => Object.keys(obj).length > 0,
  );
  if (!hasData) return;

  await fetch("/api/audiograms", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      patient_id: patientId,
      audiogram_data: JSON.stringify(audiogramState.data),
    }),
  });

  // Targeted DOM updates via socket Listener!
}

function loadAudiogramIntoChart(id, encodedData) {
  try {
    const data = JSON.parse(decodeURIComponent(encodedData));
    audiogramState.data = migrateAudiogramData(data);
    drawBothAudiograms();

    document
      .querySelectorAll(".saved-audiogram-item")
      .forEach((el) => el.classList.remove("active-item"));
    if (event && event.currentTarget)
      event.currentTarget.parentNode.classList.add("active-item");
  } catch (e) {
    console.error("Failed to load audiogram", e);
  }
}

async function deleteAudiogram(audioId, patientId, patientName) {
  showConfirm(t("confirm_delete_audiogram"), async () => {
    const urlParams = new URLSearchParams({ patientId });
    await fetch(`/api/audiograms/${audioId}?${urlParams.toString()}`, { method: "DELETE" });
    // Managed by sockets
  });
}

init();
