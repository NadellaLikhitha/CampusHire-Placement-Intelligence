const API_BASE = "/api";
let authToken = localStorage.getItem("campushire_token") || "";
let currentUser = null;

const navItems = document.querySelectorAll(".nav-item");
const pages = document.querySelectorAll(".page");
let studentsCache = [];
let companiesCache = [];
let drivesCache = [];
let applicationsCache = [];
let appConfig = {
    appName: "The 404's",
    placementCellName: "The 404's Placement Cell",
    academicYear: "2026 - 2027",
    adminName: "The 404's"
};

function applyAppConfig(data = {}) {
    appConfig = { ...appConfig, ...data };
    document.querySelectorAll("[data-app-name]").forEach(el => {
        el.textContent = appConfig.appName;
    });
    const title = document.querySelector("title");
    if (title) title.textContent = `${appConfig.appName} | College Placement Management`;
    setText("adminName", appConfig.adminName);
    setText("adminAvatar", appConfig.adminName.slice(0, 3).toUpperCase());
    setTextValue("settingPlacementCell", appConfig.placementCellName);
    setTextValue("settingAcademicYear", appConfig.academicYear);
}

navItems.forEach(item => item.addEventListener("click", () => showPage(item.dataset.page)));

function showPage(pageName) {
    const studentPages=["student-dashboard","student-skill-gap","student-preparation","student-reminders","student-personalized-plan","student-mock-test","student-help"];
    if(currentUser?.role==="student" && !studentPages.includes(pageName)) pageName="student-dashboard";
    if(currentUser?.role!=="student" && studentPages.includes(pageName)) pageName="dashboard";
    pages.forEach(page=>{ page.classList.remove("active-page"); page.style.display="none"; });
    navItems.forEach(item=>item.classList.remove("active"));
    const targetPage=document.getElementById(pageName);
    if(targetPage){ targetPage.classList.add("active-page"); targetPage.style.display="block"; }
    const activeNav=document.querySelector(`.nav-item[data-page="${pageName}"]`);
    if(activeNav)activeNav.classList.add("active");
    window.scrollTo({top:0,behavior:"smooth"});
    const loaders={
        dashboard:loadDashboardStats,students:loadStudents,companies:loadCompanies,drives:loadDrives,applications:loadApplications,
        interviews:loadInterviews,pipeline:loadPipeline,analytics:loadAnalytics,"skill-intelligence":loadSkillIntelligence,
        "preparation-intelligence":loadPreparationIntelligence,criteria:loadCriteria,settings:loadSettings,
        "student-dashboard":loadStudentPortal,"student-skill-gap":()=>loadStudentSkillGap(val("studentTargetRole")),
        "student-preparation":loadPreparationPlan,"student-reminders":loadStudentReminders,
        "student-personalized-plan":loadPersonalizedPlan,"student-mock-test":loadMockTest,
        "student-help":loadStudentHelp
    };
    if(loaders[pageName])loaders[pageName]();
    requestAnimationFrame(applyGlobalSearch);
}
function openModal(modalId) {
    const modal = document.getElementById(modalId);
    if (modal) {
        if (modalId === "studentModal" && !val("studentEditId")) resetStudentModal();
        if (modalId === "applicationModal" && !val("applicationEditId")) resetApplicationModal();
        modal.classList.add("show");
        if (modalId === "driveModal") populateCompanySelects();
        if (modalId === "applicationModal") populateApplicationForm();
        if (modalId === "interviewModal") populateInterviewForm();
        if (modalId === "criteriaModal") populateCompanySelects();
    }
}

function closeModal(modalId) {
    const modal = document.getElementById(modalId);
    if (modal) modal.classList.remove("show");
    if (modalId === "studentModal") resetStudentModal();
}

document.querySelectorAll(".modal").forEach(modal => {
    modal.addEventListener("click", event => {
        if (event.target === modal) modal.classList.remove("show");
    });
});

async function apiRequest(url, options = {}) {
    const headers={"Content-Type":"application/json",...(options.headers||{})};
    if(authToken)headers.Authorization=`Bearer ${authToken}`;
    let response;
    try{response=await fetch(`${API_BASE}${url}`,{headers,...options});}
    catch(_){throw new Error("CampusHire server is not reachable. Start the backend and open http://localhost:5000.");}
    let data={};try{data=await response.json();}catch(_){}
    if(!response.ok){
        if(response.status===401&&!url.startsWith('/auth/login')&&!url.startsWith('/auth/status'))logout(false);
        throw new Error(data.message||`Request failed (${response.status})`);
    }
    return data;
}

function setDbStatus(){ /* technical database state is intentionally hidden from users */ }

async function loadAdminAttention(){if(!['admin','placement_officer'].includes(currentUser?.role))return;try{const rows=await apiRequest('/admin/attention');const el=document.getElementById('adminAttentionList');const count=document.getElementById('adminAttentionCount');if(count)count.textContent=`${rows.length} ${rows.length===1?'item':'items'}`;if(el)el.innerHTML=rows.length?rows.map(r=>`<div class="admin-attention-item"><span class="attention-icon">${r.type==='INTERVIEW'?'🎯':'⏳'}</span><div><strong>${escapeHtml(r.student_name)}</strong><small>${escapeHtml(r.company_name)} · ${escapeHtml(r.role)} · ${r.type==='INTERVIEW'?'Interview tomorrow':'Application deadline tomorrow'}</small></div><span class="attention-date">${formatFullDate(r.event_date)}</span></div>`).join(''):'<div class="student-empty">No placement actions due tomorrow.</div>';}catch(e){console.error(e);}}

async function loadDashboardStats() {
    try {
        const data = await apiRequest("/dashboard");
        setText("totalStudentsStat", data.totalStudents);
        setText("activeCompaniesStat", data.activeCompanies);
        setText("offersReceivedStat", data.offersReceived);
        setText("averagePackageStat", `₹${Number(data.averagePackage).toFixed(1)} LPA`);
        setText("highestPackageStat", `Highest: ₹${Number(data.highestPackage).toFixed(1)} LPA`);
        setText("departmentPlacedTotal", data.offersReceived);
        renderDashboardDrives(data.upcomingDrives || []);
        renderDashboardFunnel(data.funnel || {});
        renderDepartmentLegend(data.departments || []);
        await loadAdminAttention();
        renderPlacementChart(await apiRequest(`/analytics?year=${new Date().getFullYear()}`));
        setDbStatus(true, "Placement data loaded");
    } catch (error) {
        console.error(error);
        setDbStatus(false, error.message);
    }
}

function renderDashboardDrives(drives) {
    const el = document.getElementById("dashboardDriveList");
    if (!el) return;
    if (!drives.length) { el.innerHTML = '<div class="empty-state">No upcoming drives.</div>'; return; }
    el.innerHTML = drives.map(d => `
        <div class="drive-item">
            <div class="company-logo ${companyClass(d.company_name)}">${escapeHtml(d.company_name.charAt(0))}</div>
            <div class="drive-info"><strong>${escapeHtml(d.company_name)}</strong><span>${escapeHtml(d.role)} · ${escapeHtml(d.eligible_branches)}</span></div>
            <div class="drive-date"><strong>${formatDatePart(d.drive_date, "day")}</strong><span>${formatDatePart(d.drive_date, "month")}</span></div>
        </div>`).join("");
}

function renderDashboardFunnel(funnel) {
    const el = document.getElementById("dashboardFunnel");
    if (!el) return;
    const total = Number(funnel.applications || 0) || 1;
    const items = [
        ["Applications", funnel.applications || 0],
        ["Eligible", funnel.eligible || 0],
        ["Shortlisted", funnel.shortlisted || 0],
        ["Interview", funnel.interview || 0],
        ["Selected", funnel.selected || 0]
    ];
    el.innerHTML = items.map(([label, value]) => `
        <div class="funnel-row"><div class="funnel-label"><span>${label}</span><strong>${value}</strong></div><div class="funnel-progress"><div style="width:${Math.min(100, Math.round((Number(value) / total) * 100))}%"></div></div></div>`).join("");
}

function renderDepartmentLegend(departments) {
    const legend = document.querySelector("#dashboard .legend");
    const donut = document.querySelector("#dashboard .donut");
    if (!legend) return;
    const values = departments.slice(0, 5).map(d => Number(d.placed || 0));
    const total = values.reduce((sum, value) => sum + value, 0) || 1;
    const colors = ["var(--primary)", "#8b83ff", "#70c9a7", "#f4b95d", "#d7dae3"];
    let cursor = 0;
    const stops = values.map((value, i) => { const start = Math.round(cursor / total * 100); cursor += value; const end = Math.round(cursor / total * 100); return `${colors[i]} ${start}% ${end}%`; });
    if (donut) donut.style.background = `conic-gradient(${stops.join(',')})`;
    legend.innerHTML = departments.slice(0, 5).map((d, i) => `<div><span class="legend-dot c${i+1}"></span><span>${escapeHtml(d.branch)}</span><strong>${Math.round((Number(d.placed || 0) / total) * 100)}%</strong></div>`).join("");
}

/* STUDENTS */
const branchFilter = document.getElementById("branchFilter");
const eligibilityFilter = document.getElementById("eligibilityFilter");
const cgpaFilter = document.getElementById("cgpaFilter");

async function loadStudents() {
    try {
        studentsCache = await apiRequest("/students");
        renderStudents(studentsCache);
        applyStudentFilters();
        populateApplicationForm();
        setDbStatus(true, "Students loaded");
    } catch (error) {
        showTableError("studentsTableBody", 9, error.message);
        setDbStatus(false, error.message);
    }
}

function getInitials(name) { return String(name).split(/\s+/).filter(Boolean).slice(0,2).map(x => x[0].toUpperCase()).join(""); }

function renderStudents(students) {
    const tbody = document.getElementById("studentsTableBody");
    const count = document.getElementById("studentRecordCount");
    if (!tbody) return;
    if (count) count.textContent = `${students.length} Student${students.length === 1 ? "" : "s"}`;
    if (!students.length) { tbody.innerHTML = '<tr><td colspan="9" class="empty-state">No students found. Click "+ Add Student" to create one.</td></tr>'; return; }
    tbody.innerHTML = students.map(student => {
        const eligible = Number(student.cgpa) >= 7 && Number(student.backlogs) <= 1;
        const status = eligible ? "Eligible" : "Not Eligible";
        return `<tr data-branch="${escapeHtml(student.branch)}" data-cgpa="${student.cgpa}" data-status="${status}">
            <td><div class="person"><div class="person-avatar">${escapeHtml(getInitials(student.name))}</div><strong>${escapeHtml(student.name)}</strong></div></td>
            <td>${escapeHtml(student.roll_number)}</td>
            <td>${student.email ? `<a class="email-link" href="mailto:${escapeHtml(student.email)}">${escapeHtml(student.email)}</a>` : '<span class="muted-value">Not provided</span>'}</td>
            <td>${escapeHtml(student.branch)}</td><td><strong>${Number(student.cgpa).toFixed(1)}</strong></td><td>${student.backlogs}</td><td>${escapeHtml(student.skills)}</td>
            <td><span class="status ${eligible ? "success" : "danger"}">${status}</span></td>
            <td><div class="table-actions"><button class="outline-button student-action-edit" onclick="editStudent(${student.id})">✎ Edit</button><button class="delete-button" onclick="deleteStudent(${student.id}, '${escapeJs(student.name)}')">Delete</button></div></td>
        </tr>`;
    }).join("");
    applyGlobalSearch();
}

function applyStudentFilters() {
    const branch = branchFilter?.value || "all";
    const status = eligibilityFilter?.value || "all";
    const minimumCgpa = cgpaFilter?.value ? parseFloat(cgpaFilter.value) : 0;
    document.querySelectorAll("#studentsTable tbody tr").forEach(row => {
        if (!row.dataset.branch) return;
        const ok = (branch === "all" || row.dataset.branch === branch) && (status === "all" || row.dataset.status === status) && parseFloat(row.dataset.cgpa) >= minimumCgpa;
        row.style.display = ok ? "" : "none";
    });
    applyGlobalSearch();
}
branchFilter?.addEventListener("change", applyStudentFilters);
eligibilityFilter?.addEventListener("change", applyStudentFilters);
cgpaFilter?.addEventListener("input", applyStudentFilters);

function editStudent(id){
    const student=studentsCache.find(s=>Number(s.id)===Number(id)); if(!student)return;
    setText("studentModalTitle","Edit Student"); setText("studentModalSubtitle","Update student details. The student will see these changes immediately after refresh.");
    setTextValue("studentEditId",student.id); setTextValue("studentName",student.name); setTextValue("studentRollNumber",student.roll_number); setTextValue("studentEmail",student.email||""); setTextValue("studentBranch",student.branch); setTextValue("studentCgpa",student.cgpa); setTextValue("studentBacklogs",student.backlogs); setTextValue("studentSkills",student.skills||""); setTextValue("studentUpdateNote","");
    const noteGroup=document.getElementById("studentUpdateNoteGroup"); if(noteGroup)noteGroup.style.display=currentUser?.role==="placement_officer"?"block":"none";
    setText("studentSubmitButton","Save Changes"); openModal("studentModal");
}
function resetStudentModal(){
    document.getElementById("studentForm")?.reset(); setTextValue("studentEditId",""); setTextValue("studentBacklogs","0"); setTextValue("studentUpdateNote",""); setText("studentModalTitle","Add Student"); setText("studentModalSubtitle","Save a student record to the MySQL database."); setText("studentSubmitButton","Add Student"); const noteGroup=document.getElementById("studentUpdateNoteGroup"); if(noteGroup)noteGroup.style.display="none";
}
async function exportStudents(){
    try{const response=await fetch(`${API_BASE}/students/export`,{headers:{Authorization:`Bearer ${authToken}`}});if(!response.ok){let d={};try{d=await response.json()}catch{};throw new Error(d.message||"Export failed.");}const blob=await response.blob();const url=URL.createObjectURL(blob);const a=document.createElement("a");a.href=url;a.download="CampusHire-Students.xls";document.body.appendChild(a);a.click();a.remove();URL.revokeObjectURL(url);}catch(e){alert(`Could not export student data.\n\n${e.message}`);}
}

async function deleteStudent(id, name) {
    if (!confirm(`Delete student "${name}"?`)) return;
    try { await apiRequest(`/students/${id}`, {method:"DELETE"}); await loadStudents(); await loadDashboardStats(); alert("Student deleted successfully."); }
    catch(error){ alert(`Could not delete student.\n\n${error.message}`); }
}

document.getElementById("studentForm")?.addEventListener("submit", async event => {
    event.preventDefault();
    const student={name:val("studentName").trim(),roll_number:val("studentRollNumber").trim(),email:val("studentEmail").trim(),branch:val("studentBranch"),cgpa:Number(val("studentCgpa")),backlogs:Number(val("studentBacklogs")),skills:val("studentSkills").trim()};
    const id=val("studentEditId");
    try{if(id){student.update_note=val("studentUpdateNote").trim();await apiRequest(`/students/${id}`,{method:"PATCH",body:JSON.stringify(student)});alert("Student details updated successfully.");}else{await apiRequest("/students",{method:"POST",body:JSON.stringify(student)});alert("Student added successfully.");}resetStudentModal();closeModal("studentModal");await loadStudents();await loadDashboardStats();}catch(error){alert(`Could not save student.\n\n${error.message}`);}
});

/* COMPANIES */
async function loadCompanies() {
    try { companiesCache = await apiRequest("/companies"); renderCompanies(companiesCache); populateCompanySelects(); setDbStatus(true,"Companies loaded"); }
    catch(error){ const grid=document.getElementById("companyGrid"); if(grid)grid.innerHTML=`<div class="panel empty-state">Unable to load companies: ${escapeHtml(error.message)}</div>`; setDbStatus(false,error.message); }
}
function companyClass(name) { const lower=String(name).toLowerCase(); if(lower.includes("tcs"))return"tcs";if(lower.includes("deloitte"))return"deloitte";if(lower.includes("cloud"))return"cloud";if(lower.includes("infosys"))return"infosys";if(lower.includes("accenture"))return"accenture";if(lower.includes("amazon"))return"amazon";return"new-company"; }
function renderCompanies(companies) {
    const grid=document.getElementById("companyGrid"); if(!grid)return;
    if(!companies.length){grid.innerHTML='<div class="panel empty-state">No companies registered. Click "+ Register Company" to add one.</div>';return;}
    grid.innerHTML=companies.map(c=>`<div class="company-card"><div class="large-company-logo ${companyClass(c.name)}">${escapeHtml(c.name.charAt(0).toUpperCase())}</div><h3>${escapeHtml(c.name)}</h3><p>${escapeHtml(c.industry)}</p><div class="company-stats"><span>${c.positions} Positions</span><span>₹${Number(c.package_lpa).toFixed(1)} LPA</span></div><div class="company-website">${c.website?`<a href="${safeUrl(c.website)}" target="_blank" rel="noopener noreferrer">🌐 Visit Website</a>`:'<span class="muted-value">Website not provided</span>'}</div><div class="company-actions"><button class="outline-button" onclick="viewCompany('${escapeJs(c.name)}','${escapeJs(c.industry)}')">View Company</button><button class="delete-button" onclick="deleteCompany(${c.id},'${escapeJs(c.name)}')">Delete</button></div></div>`).join("");
    applyGlobalSearch();
}

function viewCompany(name, industry){ alert(`${name}\n\nIndustry: ${industry}\n\nCompany profile is loaded.`); }
async function deleteCompany(id,name){if(!confirm(`Delete company "${name}"?`))return;try{await apiRequest(`/companies/${id}`,{method:"DELETE"});await loadCompanies();await loadDashboardStats();alert("Company deleted successfully.");}catch(e){alert(`Could not delete company.\n\n${e.message}`);}}

document.getElementById("companyForm")?.addEventListener("submit",async event=>{event.preventDefault();const company={name:val("companyName").trim(),industry:val("companyIndustry").trim(),positions:Number(val("companyPositions")),package_lpa:Number(val("companyPackage")),website:val("companyWebsite").trim()};try{await apiRequest("/companies",{method:"POST",body:JSON.stringify(company)});event.target.reset();closeModal("companyModal");await loadCompanies();await loadDashboardStats();alert("Company registered successfully.");}catch(e){alert(`Could not register company.\n\n${e.message}`);}});

/* DRIVES */
async function loadDrives(){try{drivesCache=await apiRequest("/drives");renderDrives(drivesCache);populateApplicationForm();setDbStatus(true,"Placement drives loaded");}catch(e){const el=document.getElementById("driveCards");if(el)el.innerHTML=`<div class="panel empty-state">${escapeHtml(e.message)}</div>`;setDbStatus(false,e.message);}}
function renderDrives(drives){const el=document.getElementById("driveCards");if(!el)return;if(!drives.length){el.innerHTML='<div class="panel empty-state">No placement drives registered.</div>';return;}el.innerHTML=drives.map(d=>`<div class="drive-card"><div class="drive-card-top"><div class="company-logo ${companyClass(d.company_name)}">${escapeHtml(d.company_name.charAt(0))}</div><span class="status ${d.status==='open'?'active':d.status==='completed'?'success':d.status==='cancelled'?'danger':'upcoming'}">${escapeHtml(d.status==='open'?'Registration Open':d.status.charAt(0).toUpperCase()+d.status.slice(1))}</span></div><h3>${escapeHtml(d.company_name)}</h3><p>${escapeHtml(d.role)}</p><div class="drive-details"><span>📅 ${formatFullDate(d.drive_date)}</span><span>📍 ${escapeHtml(d.venue)}</span><span>👨‍🎓 ${escapeHtml(d.eligible_branches)}</span><span>CGPA ≥ ${Number(d.min_cgpa).toFixed(1)}</span><span>📋 ${d.application_count} application(s)</span></div><button class="outline-button full" onclick="deleteDrive(${d.id},'${escapeJs(d.company_name)}')">Delete Drive</button></div>`).join("");applyGlobalSearch();}
async function deleteDrive(id,name){if(!confirm(`Delete drive for "${name}"?`))return;try{await apiRequest(`/drives/${id}`,{method:'DELETE'});await loadDrives();await loadDashboardStats();alert('Drive deleted successfully.');}catch(e){alert(e.message);}}

document.getElementById("driveForm")?.addEventListener("submit",async event=>{event.preventDefault();const drive={company_id:Number(val("driveCompany")),role:val("driveRole").trim(),drive_date:val("driveDate"),application_deadline:val("driveApplicationDeadline")||val("driveDate"),venue:val("driveVenue").trim(),min_cgpa:Number(val("driveMinCgpa")),eligible_branches:val("driveBranches"),status:'open'};try{await apiRequest('/drives',{method:'POST',body:JSON.stringify(drive)});event.target.reset();closeModal('driveModal');await loadDrives();await loadDashboardStats();alert('Placement drive scheduled successfully.');}catch(e){alert(`Could not schedule drive.\n\n${e.message}`);}});

/* APPLICATIONS */
async function loadApplications(){try{applicationsCache=await apiRequest('/applications');renderApplications(applicationsCache);updateApplicationStats(applicationsCache);populateApplicationForm();populateInterviewForm();setDbStatus(true,'Applications loaded');}catch(e){const el=document.getElementById('applicationsTableBody');if(el)el.innerHTML=`<tr><td colspan="7" class="empty-state">${escapeHtml(e.message)}</td></tr>`;setDbStatus(false,e.message);}}
function renderApplications(apps){
    const tbody=document.getElementById('applicationsTableBody');
    if(!tbody)return;
    if(!apps.length){tbody.innerHTML='<tr><td colspan="7" class="empty-state">No applications yet.</td></tr>';return;}
    const filter=val('applicationCompanyFilter')||'all';
    const shown=filter==='all'?apps:apps.filter(a=>String(a.company_id||'')===String(filter));
    tbody.innerHTML=shown.map(a=>{
        const branches=String(a.eligible_branches||'All Branches').split(',').map(x=>x.trim().toLowerCase());
        const eligible=Number(a.cgpa)>=Number(a.min_cgpa||0) && Number(a.backlogs||0)<=1 && (branches.includes('all branches')||branches.includes(String(a.branch||'').toLowerCase()));
        return `<tr><td><strong>${escapeHtml(a.student_name)}</strong></td><td>${escapeHtml(a.company_name)}</td><td>${escapeHtml(a.role)}</td><td>${Number(a.cgpa).toFixed(1)}</td><td><span class="status ${eligible?'success':'danger'}">${eligible?'Eligible':'Not Eligible'}</span></td><td><select onchange="updateApplicationStatus(${a.id},this.value)"><option value="under_review" ${a.status==='under_review'?'selected':''}>Under Review</option><option value="shortlisted" ${a.status==='shortlisted'?'selected':''}>Shortlisted</option><option value="rejected" ${a.status==='rejected'?'selected':''}>Rejected</option><option value="selected" ${a.status==='selected'?'selected':''}>Selected</option><option value="offer_issued" ${a.status==='offer_issued'?'selected':''}>Offer Issued</option></select></td><td><div class="table-actions"><button class="outline-button" onclick="editApplication(${a.id})">Edit</button><button class="delete-button" onclick="deleteApplication(${a.id})">Delete</button></div></td></tr>`;
    }).join('');
    applyGlobalSearch();
}
function updateApplicationStats(apps){
    const eligible=apps.filter(a=>{const branches=String(a.eligible_branches||'All Branches').split(',').map(x=>x.trim().toLowerCase());return Number(a.cgpa)>=Number(a.min_cgpa||0)&&Number(a.backlogs||0)<=1&&(branches.includes('all branches')||branches.includes(String(a.branch||'').toLowerCase()));});
    setText('applicationTotalStat',apps.length);setText('applicationEligibleStat',eligible.length);setText('applicationShortlistedStat',apps.filter(a=>['shortlisted','selected','offer_issued'].includes(a.status)).length);setText('applicationRejectedStat',apps.filter(a=>a.status==='rejected').length);
}
async function updateApplicationStatus(id,status){try{await apiRequest(`/applications/${id}`,{method:'PATCH',body:JSON.stringify({status})});await loadApplications();await loadDashboardStats();}catch(e){alert(e.message);await loadApplications();}}
async function editApplication(id){
    const application=applicationsCache.find(a=>Number(a.id)===Number(id));
    if(!application)return;
    setTextValue('applicationEditId',application.id);
    setText('applicationModalTitle','Edit Application');
    setText('applicationModalSubtitle','Update the student, placement drive or application status.');
    setText('applicationSubmitButton','Save Changes');
    populateApplicationForm();
    setTextValue('applicationStudent',application.student_id);
    setTextValue('applicationDrive',application.drive_id);
    setTextValue('applicationStatus',application.status);
    openModal('applicationModal');
}
function resetApplicationModal(){
    document.getElementById('applicationForm')?.reset();
    setTextValue('applicationEditId','');
    setText('applicationModalTitle','Add Application');
    setText('applicationModalSubtitle','Connect a student to a placement drive.');
    setText('applicationSubmitButton','Add Application');
}
async function deleteApplication(id){if(!confirm('Delete this application?'))return;try{await apiRequest(`/applications/${id}`,{method:'DELETE'});await loadApplications();await loadDashboardStats();}catch(e){alert(e.message);}}
document.getElementById('applicationCompanyFilter')?.addEventListener('change',()=>renderApplications(applicationsCache));
document.getElementById('applicationForm')?.addEventListener('submit',async event=>{
    event.preventDefault();
    const id=val('applicationEditId');
    const payload={student_id:Number(val('applicationStudent')),drive_id:Number(val('applicationDrive')),status:val('applicationStatus')};
    try{
        if(id){
            await apiRequest(`/applications/${id}`,{method:'PATCH',body:JSON.stringify(payload)});
            alert('Application details updated successfully.');
        }else{
            await apiRequest('/applications',{method:'POST',body:JSON.stringify(payload)});
            alert('Application added successfully.');
        }
        resetApplicationModal();closeModal('applicationModal');await loadApplications();await loadDashboardStats();
    }catch(e){alert(`Could not save application.\n\n${e.message}`);}
});

/* INTERVIEWS */
async function loadInterviews(){try{const rows=await apiRequest('/interviews');renderInterviews(rows);populateInterviewForm();setDbStatus(true,'Interviews loaded');}catch(e){const el=document.getElementById('interviewsTableBody');if(el)el.innerHTML=`<tr><td colspan="8" class="empty-state">${escapeHtml(e.message)}</td></tr>`;setDbStatus(false,e.message);}}
function renderInterviews(rows){const tbody=document.getElementById('interviewsTableBody');if(!tbody)return;if(!rows.length){tbody.innerHTML='<tr><td colspan="8" class="empty-state">No interviews scheduled.</td></tr>';return;}tbody.innerHTML=rows.map(i=>`<tr><td>${formatFullDate(i.interview_date)}</td><td>${String(i.interview_time).slice(0,5)}</td><td><strong>${escapeHtml(i.student_name)}</strong></td><td>${escapeHtml(i.company_name)}</td><td>${escapeHtml(i.round_type)}</td><td>${escapeHtml(i.mode)}</td><td><span class="status ${i.status==='scheduled'?'pending':i.status==='completed'?'success':'danger'}">${escapeHtml(i.status)}</span></td><td><button class="delete-button" onclick="deleteInterview(${i.id})">Delete</button></td></tr>`).join('');applyGlobalSearch();}
async function deleteInterview(id){if(!confirm('Delete this interview?'))return;try{await apiRequest(`/interviews/${id}`,{method:'DELETE'});await loadInterviews();}catch(e){alert(e.message);}}
document.getElementById('interviewForm')?.addEventListener('submit',async event=>{event.preventDefault();try{await apiRequest('/interviews',{method:'POST',body:JSON.stringify({application_id:Number(val('interviewApplication')),round_type:val('interviewRound'),interview_date:val('interviewDate'),interview_time:val('interviewTime'),mode:val('interviewMode')})});event.target.reset();closeModal('interviewModal');await loadInterviews();alert('Interview scheduled successfully.');}catch(e){alert(`Could not schedule interview.\n\n${e.message}`);}});

/* PIPELINE */
async function loadPipeline(){try{const rows=await apiRequest('/pipeline');renderPipeline(rows);setDbStatus(true,'Selection pipeline loaded');}catch(e){const el=document.getElementById('pipelineBoard');if(el)el.innerHTML=`<div class="panel empty-state">${escapeHtml(e.message)}</div>`;setDbStatus(false,e.message);}}
function renderPipeline(rows){
    const el=document.getElementById('pipelineBoard');
    if(!el)return;
    const stages=[
        ['online_test','Online Test','Candidates entering the process'],
        ['technical','Technical Round','Technical evaluation'],
        ['hr','HR Round','Final people round'],
        ['selected','Selected','Approved candidates'],
        ['offer_issued','Offer Issued','Offers ready to close']
    ];
    el.innerHTML=stages.map(([key,label,subtitle])=>{
        const items=rows.filter(r=>r.stage===key);
        return `<div class="pipeline-column" data-stage="${key}"
                    ondragover="event.preventDefault();this.classList.add('drag-over')"
                    ondragleave="this.classList.remove('drag-over')"
                    ondrop="dropPipeline(event,'${key}',this)">
            <div class="pipeline-heading">
                <div><span>${label}</span><small>${subtitle}</small></div>
                <strong>${items.length}</strong>
            </div>
            <div class="pipeline-cards">
                ${items.map(r=>`<article class="candidate-card ${key==='selected'?'selected-card':''} ${key==='offer_issued'?'offer-card':''}"
                    draggable="true" data-candidate-id="${r.id}"
                    ondragstart="event.dataTransfer.setData('text/plain','${r.id}')">
                    <div class="person-avatar">${escapeHtml(getInitials(r.student_name))}</div>
                    <div class="candidate-content">
                        <div class="candidate-topline">
                            <strong>${escapeHtml(r.student_name)}</strong>
                            <span class="stage-badge">${escapeHtml(label)}</span>
                        </div>
                        <span class="candidate-meta">${escapeHtml(r.company_name)}${r.package_lpa?` · ₹${Number(r.package_lpa).toFixed(1)} LPA`:''}</span>
                        <select aria-label="Move candidate" onchange="updatePipeline(${r.id},this.value)">
                            ${stages.map(([value,text])=>`<option value="${value}" ${key===value?'selected':''}>Move to ${text}</option>`).join('')}
                        </select>
                    </div>
                </article>`).join('') || '<div class="pipeline-empty"><span>✓</span><p>No candidates here</p><small>Drag a candidate into this stage</small></div>'}
            </div>
        </div>`;
    }).join('');
    applyGlobalSearch();
}
async function dropPipeline(event,stage,column){
    event.preventDefault();
    column.classList.remove('drag-over');
    const id=event.dataTransfer.getData('text/plain');
    if(id) await updatePipeline(id,stage);
}
async function updatePipeline(id,stage){
    try{
        await apiRequest(`/pipeline/${id}`,{method:'PATCH',body:JSON.stringify({stage})});
        await loadPipeline();
        await loadApplications();
        await loadDashboardStats();
    }catch(e){alert(e.message);}
}



/* ANALYTICS */
async function loadAnalytics(){try{const data=await apiRequest('/analytics');setText('analyticsPlacementRate',`${data.placementRate}%`);setText('analyticsHighestPackage',`₹${Number(data.highestPackage).toFixed(1)} LPA`);setText('analyticsHighestSubtext',`Average offer: ₹${Number(data.averagePackage).toFixed(1)} LPA`);setText('analyticsTotalOffers',data.totalOffers);setText('analyticsOffersSubtext',`From ${data.companyCount} companies`);renderDepartmentAnalytics(data.department||[]);renderPackageAnalytics(data.packageDistribution||[]);setDbStatus(true,'Analytics calculated');}catch(e){setDbStatus(false,e.message);}}
function renderDepartmentAnalytics(rows){const el=document.getElementById('departmentAnalytics');if(!el)return;el.innerHTML=rows.map(r=>{const rate=Number(r.students)?Math.round((Number(r.placed||0)/Number(r.students))*100):0;return `<div class="h-row"><span>${escapeHtml(r.branch)}</span><div><i style="width:${rate}%"></i></div><strong>${rate}%</strong></div>`;}).join('')||'<div class="empty-state">No department data.</div>';}
function renderPackageAnalytics(rows){const el=document.getElementById('packageAnalytics');if(!el)return;const total=rows.reduce((sum,r)=>sum+Number(r.total),0)||1;el.innerHTML=rows.map(r=>{const pct=Math.round(Number(r.total)/total*100);return `<div class="package-row"><span>${escapeHtml(r.range_name)}</span><strong>${pct}%</strong><div><i style="width:${pct}%"></i></div></div>`;}).join('')||'<div class="empty-state">No offer data.</div>';}

/* CRITERIA */
async function loadCriteria(){try{const rows=await apiRequest('/criteria');renderCriteria(rows);setDbStatus(true,'Job criteria loaded');}catch(e){const el=document.getElementById('criteriaGrid');if(el)el.innerHTML=`<div class="panel empty-state">${escapeHtml(e.message)}</div>`;setDbStatus(false,e.message);}}
function renderCriteria(rows){const el=document.getElementById('criteriaGrid');if(!el)return;if(!rows.length){el.innerHTML='<div class="panel empty-state">No criteria defined yet.</div>';return;}el.innerHTML=rows.map(r=>`<div class="criteria-card"><div class="criteria-company"><div class="company-logo ${companyClass(r.company_name)}">${escapeHtml(r.company_name.charAt(0))}</div><div><h3>${escapeHtml(r.company_name)}</h3><span>${escapeHtml(r.role)}</span></div></div><div class="criteria-list"><div><span>Minimum CGPA</span><strong>${Number(r.min_cgpa).toFixed(1)}</strong></div><div><span>Maximum Backlogs</span><strong>${r.max_backlogs}</strong></div><div><span>Eligible Branches</span><strong>${escapeHtml(r.eligible_branches)}</strong></div><div><span>Required Skills</span><strong>${escapeHtml(r.required_skills || 'Any')}</strong></div></div><button class="outline-button full" onclick="editCriteria(${r.company_id},'${escapeJs(r.role)}',${r.min_cgpa},${r.max_backlogs},'${escapeJs(r.eligible_branches)}','${escapeJs(r.required_skills || '')}')">Edit Criteria</button><button class="delete-button" style="width:100%;margin-top:8px" onclick="deleteCriteria(${r.id})">Delete</button></div>`).join('');applyGlobalSearch();}
function editCriteria(companyId,role,minCgpa,maxBacklogs,branches,skills){populateCompanySelects();setTimeout(()=>{document.getElementById('criteriaCompany').value=companyId;document.getElementById('criteriaRole').value=role;document.getElementById('criteriaMinCgpa').value=minCgpa;document.getElementById('criteriaMaxBacklogs').value=maxBacklogs;document.getElementById('criteriaBranches').value=branches;document.getElementById('criteriaSkills').value=skills;openModal('criteriaModal');},0);}
async function deleteCriteria(id){if(!confirm('Delete these job criteria?'))return;try{await apiRequest(`/criteria/${id}`,{method:'DELETE'});await loadCriteria();}catch(e){alert(e.message);}}
document.getElementById('criteriaForm')?.addEventListener('submit',async event=>{event.preventDefault();try{await apiRequest('/criteria',{method:'POST',body:JSON.stringify({company_id:Number(val('criteriaCompany')),role:val('criteriaRole').trim(),min_cgpa:Number(val('criteriaMinCgpa')),max_backlogs:Number(val('criteriaMaxBacklogs')),eligible_branches:val('criteriaBranches').trim(),required_skills:val('criteriaSkills').trim()})});event.target.reset();closeModal('criteriaModal');await loadCriteria();alert('Criteria saved successfully.');}catch(e){alert(`Could not save criteria.\n\n${e.message}`);}});

/* SETTINGS */
async function loadSettings(){try{const data=await apiRequest('/settings');applyAppConfig({placementCellName:data.placement_cell_name||appConfig.placementCellName,academicYear:data.academic_year||appConfig.academicYear,adminName:data.admin_name||appConfig.adminName});setChecked('settingEmailNotifications',data.email_notifications==='true');setChecked('settingAutomaticEligibility',data.automatic_eligibility!=='false');}catch(e){console.error(e);}}
async function saveSettings(){try{await apiRequest('/settings',{method:'PUT',body:JSON.stringify({placement_cell_name:val('settingPlacementCell'),academic_year:val('settingAcademicYear'),admin_name:appConfig.adminName,email_notifications:document.getElementById('settingEmailNotifications').checked,automatic_eligibility:document.getElementById('settingAutomaticEligibility').checked})});alert('Settings saved successfully.');}catch(e){alert(e.message);}}

/* SEARCH + NOTIFICATIONS */
let globalSearchTerm = '';
const globalSearch = document.getElementById('globalSearch');
function applyGlobalSearch(){
    const active = document.querySelector('.page.active-page');
    if(!active)return;
    const term = globalSearchTerm;
    const selectors = ['#studentsTable tbody tr','#applicationsTableBody tr','.company-card','.drive-card','.candidate-card','.criteria-card','#interviewsTableBody tr'];
    const records = active.querySelectorAll(selectors.join(','));
    records.forEach(record=>{
        if(!term){record.style.display='';return;}
        const text=String(record.innerText||record.textContent||'').toLowerCase();
        record.style.display=text.includes(term)?'':'none';
    });
}
globalSearch?.addEventListener('input',function(){globalSearchTerm=this.value.toLowerCase().trim();applyGlobalSearch();});

document.querySelector('.notification-button')?.addEventListener('click',async()=>{try{const notes=await apiRequest('/notifications');alert(`Notifications\n\n${notes.map(n=>`• ${n.message}`).join('\n')}`);}catch(e){alert(e.message);}});
document.getElementById('refreshSkillIntelligence')?.addEventListener('click',loadSkillIntelligence);
document.getElementById('refreshPreparationIntelligence')?.addEventListener('click',loadPreparationIntelligence);
['gapStudentFilter','gapSkillFilter','gapCompanyFilter'].forEach(id=>document.getElementById(id)?.addEventListener('change',renderSkillGapIntelligence));


/* SELECT HELPERS */
function populateCompanySelects(){
    const selects=['driveCompany','criteriaCompany','applicationCompanyFilter'];
    selects.forEach(id=>{const el=document.getElementById(id);if(!el)return;const current=el.value;const isFilter=id==='applicationCompanyFilter';el.innerHTML=(isFilter?'<option value="all">All Companies</option>':'<option value="">Select company</option>')+companiesCache.map(c=>`<option value="${c.id}">${escapeHtml(c.name)}</option>`).join('');if(current)el.value=current;});
}
function populateApplicationForm(){const student=document.getElementById('applicationStudent');const drive=document.getElementById('applicationDrive');if(student)student.innerHTML='<option value="">Select student</option>'+studentsCache.map(s=>`<option value="${s.id}">${escapeHtml(s.name)} · ${escapeHtml(s.roll_number)}</option>`).join('');if(drive)drive.innerHTML='<option value="">Select drive</option>'+drivesCache.map(d=>`<option value="${d.id}">${escapeHtml(d.company_name)} · ${escapeHtml(d.role)} · ${formatFullDate(d.drive_date)}</option>`).join('');}
function populateInterviewForm(){const select=document.getElementById('interviewApplication');if(!select)return;const candidates=applicationsCache.filter(a=>['shortlisted','selected','offer_issued'].includes(a.status));select.innerHTML='<option value="">Select application</option>'+candidates.map(a=>`<option value="${a.id}">${escapeHtml(a.student_name)} · ${escapeHtml(a.company_name)} · ${escapeHtml(a.role)}</option>`).join('');}

/* CHART PERIOD */
document.getElementById('chartPeriod')?.addEventListener('change',async()=>{try{const year=Number(document.getElementById('chartPeriod').value);renderPlacementChart(await apiRequest(`/analytics?year=${year}`));}catch(e){console.error(e);}});
function renderPlacementChart(data){const values=(data.monthly||[]).map(x=>Number(x.placed));const max=Math.max(...values,1);document.querySelectorAll('.bar').forEach((bar,i)=>bar.style.height=`${Math.max(8,Math.round((values[i]||0)/max*90))}%`);}

/* HELPERS */
function setText(id,value){const el=document.getElementById(id);if(el)el.textContent=value;}
function setTextValue(id,value){const el=document.getElementById(id);if(el)el.value=value;}
function setChecked(id,value){const el=document.getElementById(id);if(el)el.checked=value;}
function val(id){return document.getElementById(id)?.value ?? '';}
function formatFullDate(value){const d=new Date(value);return Number.isNaN(d.getTime())?String(value):d.toLocaleDateString('en-IN',{day:'2-digit',month:'short',year:'numeric'});}
function formatDatePart(value,part){const d=new Date(value);if(Number.isNaN(d.getTime()))return '';return part==='day'?String(d.getDate()).padStart(2,'0'):d.toLocaleString('en-IN',{month:'short'}).toUpperCase();}
function showTableError(tbodyId,columns,message){const tbody=document.getElementById(tbodyId);if(tbody)tbody.innerHTML=`<tr><td colspan="${columns}" class="empty-state">Backend error: ${escapeHtml(message)}</td></tr>`;}
function safeUrl(value){try{const url=new URL(value);return ['http:','https:'].includes(url.protocol)?escapeHtml(url.toString()):'#';}catch(_){return '#';}}
function escapeHtml(value){return String(value??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#039;');}
function escapeJs(value){return String(value??'').replaceAll('\\','\\\\').replaceAll("'","\\'").replaceAll('\n','\\n').replaceAll('\r','');}

/* AUTHENTICATION + STUDENT PORTAL */
function roleLabel(role){return role==="admin"?"Administrator":role==="placement_officer"?"Placement Officer":"Student";}

/* ================= STUDENT MOCK TEST ================= */
let currentMockTestQuestions=[];
let mockTestSubmitted=false;
let mockTestViolationCount=0;
let mockTestVisibilityHandler=null;
let mockTestBlurHandler=null;

function getMockTestSeen(){try{return JSON.parse(localStorage.getItem("campushire_mock_test_seen")||"[]")}catch{return[]}}
function setMockTestSeen(ids){localStorage.setItem("campushire_mock_test_seen",JSON.stringify(ids))}
function cleanupMockTestGuards(){
    if(mockTestVisibilityHandler)document.removeEventListener("visibilitychange",mockTestVisibilityHandler);
    if(mockTestBlurHandler)window.removeEventListener("blur",mockTestBlurHandler);
    mockTestVisibilityHandler=null;mockTestBlurHandler=null;
}
function renderMockTestIntro(){
    const el=document.getElementById("mockTestContent"); if(!el)return;
    el.innerHTML=`<div class="mock-test-start panel"><div class="mock-test-start-icon">📝</div><div><span class="eyebrow">READY?</span><h2>Start your placement mock test</h2><p>You will receive exactly 5 questions. Keep this tab active. If you switch away twice, the test will be automatically submitted.</p><ul><li>One attempt at a time</li><li>Fresh questions selected from the question bank</li><li>Score and explanations appear immediately after submission</li></ul></div><button class="primary-button" type="button" id="startMockTestButton">Start Mock Test</button></div>`;
    document.getElementById("startMockTestButton")?.addEventListener("click",startMockTest);
}
async function loadMockTest(){
    if(currentUser?.role!=="student")return;
    cleanupMockTestGuards();mockTestSubmitted=false;mockTestViolationCount=0;currentMockTestQuestions=[];
    setText("mockTestStatus","");
    renderMockTestIntro();
}
async function startMockTest(){
    try{
        const all=await apiRequest("/student/mock-questions?limit=20");
        let bank=Array.isArray(all)?all:[];
        if(bank.length<5)throw new Error("At least 5 mock-test questions are required. Please add questions to the question bank.");
        let seen=getMockTestSeen();
        let fresh=bank.filter(q=>!seen.includes(Number(q.id)));
        if(fresh.length<5){
            seen=[];setMockTestSeen([]);fresh=bank.slice();
            setText("mockTestStatus","Question bank completed. Starting a new cycle with fresh ordering.");
        }
        fresh.sort(()=>Math.random()-0.5);
        currentMockTestQuestions=fresh.slice(0,5);
        setMockTestSeen([...seen,...currentMockTestQuestions.map(q=>Number(q.id))]);
        renderActiveMockTest();
        installMockTestGuards();
    }catch(e){
        const el=document.getElementById("mockTestContent");if(el)el.innerHTML=`<div class="student-empty">Unable to start the mock test: ${escapeHtml(e.message)}</div>`;
    }
}
function renderActiveMockTest(){
    const el=document.getElementById("mockTestContent");if(!el)return;
    el.innerHTML=`<form id="activeMockTestForm" class="mock-test-form"><div class="mock-test-live-bar"><strong>EXAM IN PROGRESS</strong><span id="mockViolationText">Tab switches: 0 / 2</span></div>${currentMockTestQuestions.map((q,i)=>`<article class="mock-question mock-test-card"><div class="mock-q-top"><span>Q${i+1}</span><b>${escapeHtml(q.skill)} · ${escapeHtml(q.concept)}</b><em>${escapeHtml(q.difficulty||"Mixed")}</em></div><p>${escapeHtml(q.question)}</p><div class="mock-options">${Object.entries(q.options||{}).map(([key,text])=>`<label><input type="radio" name="mt_${q.id}" value="${escapeHtml(key)}" required><span><b>${escapeHtml(key)}</b> ${escapeHtml(text)}</span></label>`).join("")}</div></article>`).join("")}<button class="primary-button" type="submit">Submit Mock Test</button></form>`;
    document.getElementById("activeMockTestForm")?.addEventListener("submit",submitMockTestNow);
}
function installMockTestGuards(){
    cleanupMockTestGuards();
    mockTestViolationCount=0;
    mockTestVisibilityHandler=()=>{if(document.hidden)registerMockTestViolation();};
    mockTestBlurHandler=()=>registerMockTestViolation();
    document.addEventListener("visibilitychange",mockTestVisibilityHandler);
    window.addEventListener("blur",mockTestBlurHandler);
}
function registerMockTestViolation(){
    if(mockTestSubmitted||!currentMockTestQuestions.length)return;
    // One visibility change can trigger both blur and visibilitychange; debounce duplicates.
    const now=Date.now();if(registerMockTestViolation.last&&now-registerMockTestViolation.last<1200)return;registerMockTestViolation.last=now;
    mockTestViolationCount++;
    setText("mockViolationText",`Tab switches: ${mockTestViolationCount} / 2`);
    if(mockTestViolationCount>=2){
        setText("mockTestStatus","Two tab-switch violations detected. Your exam is being submitted automatically.");
        submitMockTestNow(null,true);
    }else{
        setText("mockTestStatus","Warning: leaving the exam window again will automatically submit your test.");
    }
}
async function submitMockTestNow(e,forced=false){
    if(e)e.preventDefault();
    if(mockTestSubmitted)return;
    mockTestSubmitted=true;cleanupMockTestGuards();
    const answers=currentMockTestQuestions.map(q=>({questionId:q.id,option:document.querySelector(`input[name="mt_${q.id}"]:checked`)?.value||""}));
    try{
        const result=await apiRequest("/student/mock-test/submit",{method:"POST",body:JSON.stringify({answers})});
        const byId=new Map(currentMockTestQuestions.map(q=>[Number(q.id),q]));
        const review=(result.results||[]).map((r,i)=>{const q=byId.get(Number(r.questionId));return `<article class="mock-review ${r.correct?'correct':'incorrect'}"><div><strong>Q${i+1} · ${r.correct?'Correct':'Incorrect'}</strong><span>${escapeHtml(q?.skill||'')}</span></div><p><b>Your answer:</b> ${escapeHtml(r.selected||'Not answered')}</p><p><b>Correct answer:</b> ${escapeHtml(r.correctOption||q?.correct_option||'')}</p><p><b>Explanation:</b> ${escapeHtml(r.explanation||q?.explanation||'Review this concept before your next attempt.')}</p></article>`}).join("");
        const el=document.getElementById("mockTestContent");if(el)el.innerHTML=`<div class="mock-test-result panel"><div class="result-score"><span>RESULT</span><strong>${result.score}/${result.total}</strong><b>${result.percentage}%</b></div><h2>${forced?'Exam auto-submitted after two tab-switch violations.':'Mock test completed.'}</h2><p>${result.percentage>=80?'Excellent readiness. Move to a harder set.':result.percentage>=60?'Good progress. Review the concepts you missed.':'Use the explanations below to focus your next preparation session.'}</p><div class="mock-review-list">${review}</div><button class="primary-button" type="button" id="newMockTestAfterResult">Start New Mock Test</button></div>`;
        document.getElementById("newMockTestAfterResult")?.addEventListener("click",loadMockTest);
    }catch(err){mockTestSubmitted=false;alert(err.message);installMockTestGuards();}
}

/* ================= STUDENT WINNING MODULES ================= */
const MOCK_INTERVIEW_BANK = [
 {id:'mi1',skill:'DSA',concept:'Arrays',q:'What is the average time complexity of accessing an element by index in an array?',o:{A:'O(1)',B:'O(log n)',C:'O(n)',D:'O(n log n)'},a:'A',e:'Array elements are stored contiguously, so direct index access is constant time.'},
 {id:'mi2',skill:'DSA',concept:'Hashing',q:'What is the average-case lookup complexity in a well-designed hash table?',o:{A:'O(n)',B:'O(1)',C:'O(log n)',D:'O(n log n)'},a:'B',e:'With a good hash function and controlled load factor, lookup is O(1) on average.'},
 {id:'mi3',skill:'DSA',concept:'Trees',q:'Which traversal of a Binary Search Tree produces keys in sorted order?',o:{A:'Preorder',B:'Postorder',C:'Inorder',D:'Level order'},a:'C',e:'Inorder traversal visits left subtree, root, then right subtree, producing sorted keys in a BST.'},
 {id:'mi4',skill:'DSA',concept:'Complexity',q:'What is the time complexity of binary search on a sorted array?',o:{A:'O(n)',B:'O(log n)',C:'O(1)',D:'O(n²)'},a:'B',e:'Each comparison halves the remaining search space.'},
 {id:'mi5',skill:'DBMS',concept:'SQL',q:'Which SQL clause filters groups after GROUP BY?',o:{A:'WHERE',B:'ORDER BY',C:'HAVING',D:'DISTINCT'},a:'C',e:'HAVING filters aggregated groups, while WHERE filters rows before grouping.'},
 {id:'mi6',skill:'DBMS',concept:'Normalization',q:'The main purpose of normalization is to reduce what?',o:{A:'Queries',B:'Redundancy and update anomalies',C:'Indexes',D:'Transactions'},a:'B',e:'Normalization structures data to reduce redundancy and insertion, update and deletion anomalies.'},
 {id:'mi7',skill:'OOP',concept:'Polymorphism',q:'Which OOP principle allows one interface to represent different implementations?',o:{A:'Encapsulation',B:'Inheritance',C:'Polymorphism',D:'Abstraction only'},a:'C',e:'Polymorphism lets the same interface invoke different implementations depending on the object.'},
 {id:'mi8',skill:'OOP',concept:'Encapsulation',q:'What does encapsulation primarily achieve?',o:{A:'Hiding internal state behind controlled access',B:'Faster execution',C:'Removing classes',D:'Eliminating inheritance'},a:'A',e:'Encapsulation bundles state and behavior and controls how internal state is accessed.'},
 {id:'mi9',skill:'JavaScript',concept:'Async',q:'Which keyword pauses an async function until a Promise settles?',o:{A:'defer',B:'wait',C:'await',D:'pause'},a:'C',e:'await pauses execution inside an async function until the Promise resolves or rejects.'},
 {id:'mi10',skill:'JavaScript',concept:'Closures',q:'A closure allows a function to retain access to what?',o:{A:'Only global variables',B:'Its lexical environment',C:'Only DOM nodes',D:'Database rows'},a:'B',e:'A closure retains access to variables from its lexical scope even after the outer function returns.'},
 {id:'mi11',skill:'Networks',concept:'HTTP',q:'Which HTTP status code means the request succeeded and returned a response?',o:{A:'200',B:'301',C:'404',D:'500'},a:'A',e:'200 OK indicates successful processing of the request.'},
 {id:'mi12',skill:'Networks',concept:'TCP',q:'Which TCP property provides reliable, ordered delivery?',o:{A:'Best effort only',B:'Connection-oriented sequencing and acknowledgements',C:'Broadcasting',D:'Stateless requests'},a:'B',e:'TCP uses sequence numbers, acknowledgements and retransmission to provide reliable ordered delivery.'},
 {id:'mi13',skill:'OS',concept:'Processes',q:'What is a process?',o:{A:'A program in execution',B:'A database table',C:'A compiler error',D:'A network packet'},a:'A',e:'A process is an instance of a program currently executing with its own execution context.'},
 {id:'mi14',skill:'OS',concept:'Deadlock',q:'Which condition is required for deadlock?',o:{A:'Mutual exclusion',B:'Infinite CPU speed',C:'No shared resources',D:'Only one process'},a:'A',e:'Mutual exclusion is one of the necessary Coffman conditions for deadlock.'},
 {id:'mi15',skill:'Aptitude',concept:'Percentages',q:'A value increases from 80 to 100. What is the percentage increase?',o:{A:'20%',B:'25%',C:'30%',D:'12.5%'},a:'B',e:'Increase is 20; 20/80 × 100 = 25%.'},
 {id:'mi16',skill:'Aptitude',concept:'Probability',q:'What is the probability of getting heads on a fair coin toss?',o:{A:'0',B:'1/4',C:'1/2',D:'1'},a:'C',e:'A fair coin has two equally likely outcomes, so heads has probability 1/2.'},
 {id:'mi17',skill:'Python',concept:'Data Structures',q:'Which Python structure stores key-value pairs?',o:{A:'List',B:'Tuple',C:'Dictionary',D:'Set'},a:'C',e:'Python dictionaries map unique keys to values.'},
 {id:'mi18',skill:'Python',concept:'Complexity',q:'Average membership testing in a Python set is approximately:',o:{A:'O(1)',B:'O(n)',C:'O(log n)',D:'O(n²)'},a:'A',e:'Sets use hashing, giving average O(1) membership checks.'},
 {id:'mi19',skill:'SQL',concept:'Joins',q:'Which JOIN returns matching rows from both tables only?',o:{A:'LEFT JOIN',B:'RIGHT JOIN',C:'INNER JOIN',D:'FULL OUTER JOIN'},a:'C',e:'INNER JOIN returns rows where the join condition matches in both tables.'},
 {id:'mi20',skill:'Software Engineering',concept:'Testing',q:'What is the main purpose of unit testing?',o:{A:'Test individual components in isolation',B:'Replace deployment',C:'Design UI colors',D:'Manage passwords'},a:'A',e:'Unit tests validate small pieces of logic independently, making defects easier to isolate.'}
];
document.getElementById('refreshMockTestButton')?.addEventListener('click',startMockTest);
function loadPersonalizedPlan(){
    if(currentUser?.role!=='student')return;
    Promise.all([apiRequest('/student/skill-gap'),apiRequest('/student/preparation')]).then(([gap,tasks])=>{
        const el=document.getElementById('personalizedPlanContent'); if(!el)return;
        const missing=gap.details||[]; const pending=(tasks||[]).filter(t=>t.status!=='COMPLETED');
        el.innerHTML=`<div class="personal-plan-hero panel"><div><span class="eyebrow">YOUR NEXT BEST ACTIONS</span><h2>${escapeHtml(currentUser.student?.name||'Student')}, focus on the highest-impact gaps.</h2><p>Target role: <b>${escapeHtml(gap.targetRole||'Choose a role')}</b> · Skill match: <b>${Number(gap.skillMatch||0)}%</b></p></div><div class="readiness-orb"><strong>${Number(gap.skillMatch||0)}%</strong><span>skill match</span></div></div><div class="personal-plan-columns"><div class="panel"><div class="panel-heading"><div><h3>1 · Close the biggest gaps</h3><p>Start with concepts that affect the most company opportunities.</p></div></div>${missing.slice(0,5).map((x,i)=>`<div class="plan-step"><span>${i+1}</span><div><strong>${escapeHtml(x.skill)}</strong><p>${escapeHtml(x.concept||'Core fundamentals')} · ${escapeHtml(x.practice||x.preparation||'Practice interview questions')}</p></div><b>${escapeHtml(x.priority||'MEDIUM')}</b></div>`).join('')||'<div class="student-empty">No current skill gaps. Keep practicing to maintain readiness.</div>'}</div><div class="panel"><div class="panel-heading"><div><h3>2 · Complete your roadmap</h3><p>${pending.length} task(s) need attention.</p></div></div>${pending.slice(0,6).map((t,i)=>`<div class="plan-step"><span>✓</span><div><strong>${escapeHtml(t.title)}</strong><p>${escapeHtml(t.description)}</p></div><b>${escapeHtml(t.priority||'MEDIUM')}</b></div>`).join('')||'<div class="student-empty">Your preparation roadmap is complete. Take the Mock Test to measure your improvement.</div>'}</div></div><div class="panel next-action-panel"><div><h3>3 · Prove improvement</h3><p>After preparation, take a <b>Mock Test</b> to measure technical and aptitude improvement. Recently attempted questions are avoided.</p></div><button class="primary-button" type="button" onclick="showPage('student-mock-test')">Start Mock Test →</button></div>`;
    }).catch(e=>{const el=document.getElementById('personalizedPlanContent');if(el)el.innerHTML=`<div class="student-empty">Unable to load your personalized plan: ${escapeHtml(e.message)}</div>`;});
}
function loadStudentHelp(){
    const el=document.getElementById('studentHelpTopics'); if(!el)return;
    const topics=[['🔐','Login & Registration','New student: use New Student? Register and create your password. Existing registered students must use the same email and password. If login fails, contact the Placement Cell.'],['🧩','Skill Gap','Open Skill Gap Intelligence to see missing skills, exact concepts, company demand, priority and where to work on each gap.'],['🚀','Preparation','Open Smart Preparation to generate your roadmap, update task status and track completion.'],['📝','Mock Test','Open Mock Test to start exactly five questions. Submit to see score, correct answers and explanations.'],['🎯','Interview Preparation','Use Smart Preparation for role-specific interview preparation and practice prompts. The Mock Test is the scored assessment module.'],['🔔','Deadline Reminder','Tomorrow\'s application deadlines and interviews are checked for your account. Keep your registered email correct and ensure notification settings are configured.'],['📋','Application','Open your Dashboard to see eligible drives, apply before the deadline and track your application status.']];
    el.innerHTML=topics.map((t,i)=>`<button class="help-topic" type="button" data-help-index="${i}"><span>${t[0]}</span><strong>${t[1]}</strong><small>Get guidance →</small></button>`).join('');
    el.querySelectorAll('.help-topic').forEach((b,i)=>b.addEventListener('click',()=>setText('studentHelpResponse',topics[i][2])));
    setText('studentHelpResponse','Select a topic above to get help.');
}

function setupStudentPages(){
    // Student modules are real independent page sections. Nothing is moved into the dashboard.
    return true;
}
function applyRoleUI(){
    const student=currentUser?.role==="student";
    const dashboardNav=document.querySelector('.nav-item[data-page="dashboard"]');
    if(dashboardNav) dashboardNav.dataset.page=student?"student-dashboard":"dashboard";
    document.querySelectorAll(".nav-item").forEach(n=>{ n.style.display=(student ? (n.classList.contains("student-page-nav") || n.dataset.page==="student-dashboard" ? "flex" : "none") : "flex"); });
    const studentMenu=document.getElementById("studentSideMenu"); if(studentMenu)studentMenu.style.display=student?"block":"none";
    document.querySelectorAll(".page").forEach(p=>{if(student)p.classList.remove("active-page");});
    const portal=document.getElementById("student-dashboard"); if(portal)portal.style.display=student?"block":"";
    const appShell=document.getElementById("appShell"),login=document.getElementById("loginScreen"); if(appShell)appShell.style.display="";if(login)login.style.display="none";
    const name=currentUser?.student?.name||currentUser?.username||"Placement Admin";setText("sidebarUserName",name);setText("adminName",name);setText("adminAvatar",name.slice(0,3).toUpperCase());setText("userRoleLabel",roleLabel(currentUser?.role));
    if(student)showPage("student-dashboard");else showPage("dashboard");
}
function logout(show=true){
    authToken="";currentUser=null;localStorage.removeItem("campushire_token");
    const app=document.getElementById("appShell"),login=document.getElementById("loginScreen");
    if(app)app.style.display="none";if(login)login.style.display="grid";
    if(show)setText("loginError","You have been logged out. Please sign in again.");
}
async function sendStudentReminderCheck(){try{await apiRequest('/student/reminders/check',{method:'POST'});}catch(e){console.warn('Reminder check:',e.message);}}
async function completeLogin(token,user){
    if(!token||!user?.role)throw new Error("Login response was incomplete. Please restart the backend and try again.");
    authToken=token;currentUser=user;localStorage.setItem("campushire_token",token);applyRoleUI();
    if(user.role==="student")await loadStudentPortal();
    else await Promise.all([loadStudents(),loadCompanies(),loadDrives(),loadApplications(),loadDashboardStats(),loadAnalytics(),loadCriteria(),loadSettings(),loadSkillIntelligence(),loadPreparationIntelligence()]);
}
document.getElementById("loginForm")?.addEventListener("submit",async e=>{
    e.preventDefault();setText("loginError","");
    const btn=e.target.querySelector('button[type="submit"]');if(btn){btn.disabled=true;btn.textContent="Signing in…";}
    try{
        const data=await apiRequest("/auth/login",{method:"POST",body:JSON.stringify({role:val("loginRole"),username:val("loginUsername").trim().toLowerCase(),password:val("loginPassword")})});
        await completeLogin(data.token,data.user);e.target.reset();
    }catch(err){setText("loginError",err.message);}
    finally{if(btn){btn.disabled=false;btn.textContent="Sign in";}}
});
document.getElementById("loginRole")?.addEventListener("change",()=>{const role=val("loginRole"),input=document.getElementById("loginUsername");if(input)input.placeholder=role==="student"?"your.email@gmail.com":"admin@college.edu";});
const registerModal=document.getElementById("registerModal");
function openRegisterModal(){ registerModal?.classList.add("show"); setText("registerError",""); }
function closeRegisterModal(){ registerModal?.classList.remove("show"); document.getElementById("registerForm")?.reset(); setText("registerBacklogs","0"); setText("registerError",""); }
document.getElementById("openRegisterButton")?.addEventListener("click",openRegisterModal);
document.getElementById("closeRegisterButton")?.addEventListener("click",closeRegisterModal);
document.getElementById("cancelRegisterButton")?.addEventListener("click",closeRegisterModal);
document.getElementById("registerForm")?.addEventListener("submit",async e=>{
    e.preventDefault(); setText("registerError","");
    const password=val("registerPassword"), confirm=val("registerConfirmPassword");
    if(password.length<8){setText("registerError","Password must contain at least 8 characters.");return;}
    if(password!==confirm){setText("registerError","Passwords do not match.");return;}
    const payload={name:val("registerName").trim(),roll_number:val("registerRollNumber").trim(),email:val("registerEmail").trim().toLowerCase(),branch:val("registerBranch"),cgpa:Number(val("registerCgpa")),backlogs:Number(val("registerBacklogs")),skills:val("registerSkills").trim(),password};
    try{
        const data=await apiRequest("/auth/register",{method:"POST",body:JSON.stringify(payload)});
        closeRegisterModal(); await completeLogin(data.token,data.user);
    }catch(err){setText("registerError",err.message);}
});
document.getElementById("logoutButton")?.addEventListener("click",()=>logout(true));
document.getElementById("topLogoutButton")?.addEventListener("click",()=>logout(true));
document.getElementById("sidebarLogoutButton")?.addEventListener("click",()=>logout(true));
document.addEventListener("click",(e)=>{const btn=e.target.closest?.("[data-logout-action]");if(btn){e.preventDefault();logout(true);}});
async function loadStudentPortal(){
    if(currentUser?.role!=="student")return;
    try{
        const data=await apiRequest("/student/portal");
        const s=data.student;
        const insights=data.insights||{};
        const stats=data.stats||{applications:0,shortlisted:0,offers:0};

        setText("studentWelcome",`Welcome, ${s.name} 👋`);
        setText("studentApplicationsCount",stats.applications);
        setText("studentShortlistedCount",stats.shortlisted);
        setText("studentOffersCount",stats.offers);
        setText("studentCgpaCard",Number(s.cgpa).toFixed(1));
        setText("studentBranchCard",`${s.branch} · ${s.roll_number}`);
        setText("studentApplicationTrend",stats.applications?"LIVE":"START");

        /* Student Growth / readiness */
        const score=Number(insights.readinessScore||0);
        const profileCompletion=Number(insights.profileCompletion||0);
        setText("studentReadinessScore",score);
        setText("studentReadinessBadge",`${score}%`);
        const readinessRing=document.querySelector(".readiness-ring"); if(readinessRing)readinessRing.style.setProperty("--readiness",`${score}%`);
        setText("studentProfileCompletion",`${profileCompletion}%`);
        setText("studentGrowthApplications",stats.applications);
        setText("studentGrowthInterviews",data.interviews?.length||0);
        setText("studentNextMilestone",insights.nextMilestone||"Keep building your placement profile.");
        setText("studentGrowthSummary",`You currently have ${stats.applications} application${stats.applications===1?'':'s'}, ${data.interviews?.length||0} interview${(data.interviews?.length||0)===1?'':'s'}, and ${stats.offers} offer${stats.offers===1?'':'s'}.`);
        const profileBar=document.getElementById("studentProfileBar");
        const applicationsBar=document.getElementById("studentApplicationsBar");
        const interviewsBar=document.getElementById("studentInterviewsBar");
        if(profileBar)profileBar.style.width=`${profileCompletion}%`;
        if(applicationsBar)applicationsBar.style.width=`${Math.min(100,stats.applications*20)}%`;
        if(interviewsBar)interviewsBar.style.width=`${Math.min(100,(data.interviews?.length||0)*33.33)}%`;

        /* Profile */
        const profile=[
            ['Name',s.name],
            ['Roll Number',s.roll_number],
            ['Email',s.email||'Not provided'],
            ['Branch',s.branch],
            ['CGPA',Number(s.cgpa).toFixed(1)],
            ['Backlogs',s.backlogs],
            ['Skills',s.skills||'Not provided']
        ];
        const pc=document.getElementById("studentProfileCard");
        if(pc)pc.innerHTML=profile.map(([k,v])=>`<div class="profile-item"><span>${escapeHtml(k)}</span><strong>${escapeHtml(v)}</strong></div>`).join('');

        /* Placement officer updates */
        const updates=document.getElementById("studentUpdatesList");
        if(updates)updates.innerHTML=data.updates?.length
            ?data.updates.map(u=>`<div class="student-update"><strong>${escapeHtml(u.created_by)}</strong><p>${escapeHtml(u.note)}</p><small>${formatFullDate(u.created_at)}</small></div>`).join('')
            :'<div class="student-empty">No new placement officer updates.</div>';

        /* Skills to improve */
        const gap=document.getElementById("studentSkillGap");
        if(gap){
            const gaps=insights.skillGap||[];
            gap.innerHTML=gaps.length
                ?gaps.map(item=>`<div class="skill-gap-item"><div class="skill-gap-main"><span class="skill-icon">✦</span><div><strong>${escapeHtml(item.skill)}</strong><small>${escapeHtml(item.companies.slice(0,2).join(' · '))}</small></div></div><span class="skill-priority ${item.priority==='High'?'high':''}">${escapeHtml(item.priority)}</span></div>`).join('')
                :'<div class="student-empty">Great — no major skill gaps were found in the current company criteria.</div>';
        }

        /* What companies need */
        const needs=document.getElementById("studentCompanyNeeds");
        if(needs){
            const demand=insights.topDemandedSkills||[];
            needs.innerHTML=demand.length
                ?demand.map((item,index)=>`<div class="need-row"><span class="need-rank">${index+1}</span><div class="need-info"><strong>${escapeHtml(item.skill)}</strong><small>${item.count} company criteria · ${escapeHtml(item.companies.slice(0,2).join(', '))}</small></div><div class="need-meter"><i><b style="width:${Math.min(100,Number(item.count)*30)}%"></b></i></div></div>`).join('')
                :'<div class="student-empty">Company skill requirements will appear here when job criteria are configured.</div>';
        }

        /* Main companies */
        const mainCompanies=document.getElementById("studentMainCompanies");
        const companies=insights.mainCompanies||[];
        setText("studentCompanyCount",`${companies.length} ${companies.length===1?'company':'companies'}`);
        if(mainCompanies){
            mainCompanies.innerHTML=companies.length
                ?companies.map(c=>`<article class="student-company-card"><div class="student-company-top"><div class="large-company-logo ${companyClass(c.company_name)}">${escapeHtml(c.company_name.charAt(0))}</div><span class="company-match-badge">${c.upcoming_drives>0?`${c.upcoming_drives} upcoming`: 'Target company'}</span></div><h3>${escapeHtml(c.company_name)}</h3><p>${escapeHtml(c.industry)}</p><div class="student-company-package">₹${Number(c.package_lpa).toFixed(1)} LPA <span>typical package</span></div><div class="company-skill-chips">${c.required_skills.map(skill=>`<span>${escapeHtml(skill)}</span>`).join('')}</div></article>`).join('')
                :'<div class="student-empty">Company recommendations will appear once placement criteria are available.</div>';
        }

        /* Open vacancies */
        const drives=document.getElementById("studentDrivesList");
        if(drives)drives.innerHTML=data.drives?.length
            ?data.drives.map(d=>{
                const applied=Number(d.applied)===1;
                const branches=String(d.eligible_branches||'All Branches').split(',').map(x=>x.trim().toLowerCase());
                const eligible=Number(s.cgpa)>=Number(d.min_cgpa)&&Number(s.backlogs)<=1&&(branches[0]==='all branches'||branches.includes(String(s.branch).toLowerCase()));
                const disabled=applied||!eligible;
                return `<article class="student-drive-card"><div class="student-drive-card-head"><div class="company-logo ${companyClass(d.company_name)}">${escapeHtml(d.company_name.charAt(0))}</div><span class="drive-open-badge">OPEN</span></div><h3>${escapeHtml(d.company_name)}</h3><p>${escapeHtml(d.role)}</p><div class="student-drive-meta"><span>📅 ${formatFullDate(d.drive_date)}</span><span>💰 ₹${Number(d.package_lpa).toFixed(1)} LPA</span><span>👥 ${d.positions} positions</span><span>🎯 CGPA ≥ ${Number(d.min_cgpa).toFixed(1)} · ${escapeHtml(d.eligible_branches)}</span><span>📍 ${escapeHtml(d.venue)}</span></div><button class="primary-button" ${disabled?'disabled':''} onclick="applyToDrive(${d.id})">${applied?'✓ Applied':eligible?'Apply for this Job':'Not Eligible'}</button></article>`;
            }).join('')
            :'<div class="student-empty">No open job vacancies are available right now.</div>';

        /* Applications */
        const apps=document.getElementById("studentApplicationsTableBody");
        if(apps)apps.innerHTML=data.applications?.length
            ?data.applications.map(a=>`<tr><td><strong>${escapeHtml(a.company_name)}</strong></td><td>${escapeHtml(a.role)}</td><td>${formatFullDate(a.drive_date)}</td><td>₹${Number(a.package_lpa).toFixed(1)} LPA</td><td><span class="status ${a.status==='rejected'?'danger':a.status==='selected'||a.status==='offer_issued'?'success':a.status==='shortlisted'?'pending':'upcoming'}">${escapeHtml(a.status.replaceAll('_',' '))}</span></td></tr>`).join('')
            :'<tr><td colspan="5" class="student-empty">No applications submitted yet.</td></tr>';

        /* Interviews */
        const ints=document.getElementById("studentInterviewsList");
        if(ints)ints.innerHTML=data.interviews?.length
            ?data.interviews.map(i=>`<div class="student-interview"><strong>${escapeHtml(i.company_name)} · ${escapeHtml(i.role)}</strong><span>${escapeHtml(i.round_type)}</span><span>📅 ${formatFullDate(i.interview_date)} · ${String(i.interview_time).slice(0,5)}</span><span>💻 ${escapeHtml(i.mode)}</span><span>Status: ${escapeHtml(i.status)}</span></div>`).join('')
            :'<div class="student-empty">No interviews scheduled yet.</div>';

        setDbStatus(true,"Student dashboard loaded");
    }catch(e){
        setDbStatus(false,e.message);
        console.error("Student portal load failed:",e);
    }
}
async function loadStudentReminders(){if(currentUser?.role!=='student')return;try{const rows=await apiRequest('/notifications');const el=document.getElementById('studentReminderList');const count=document.getElementById('studentReminderCount');if(count)count.textContent=`${rows.length} ${rows.length===1?'reminder':'reminders'}`;if(el)el.innerHTML=rows.length?rows.map(r=>`<div class="student-reminder ${r.type==='INTERVIEW'?'interview':''}"><span>${r.type==='INTERVIEW'?'🎯':'⏰'}</span><div><strong>${escapeHtml(r.title)}</strong><p>${escapeHtml(r.message)}</p></div></div>`).join(''):'<div class="student-empty">No next-day reminders. You are clear for tomorrow.</div>';}catch(e){console.error(e);}}

let currentMockQuestions=[];
async function loadMockQuestions(skill=''){
    if(currentUser?.role!=='student')return;
    try{
        const qs=await apiRequest(`/student/mock-questions${skill?`?skill=${encodeURIComponent(skill)}`:''}`);
        currentMockQuestions=qs||[]; const el=document.getElementById('mockQuestionsList'); if(!el)return;
        el.innerHTML=currentMockQuestions.length?`<form id="mockTestForm">${currentMockQuestions.map((q,i)=>`<article class="mock-question"><div class="mock-q-top"><span>Q${i+1}</span><b>${escapeHtml(q.skill)} · ${escapeHtml(q.concept)}</b><em>${escapeHtml(q.difficulty)}</em></div><p>${escapeHtml(q.question)}</p><div class="mock-options">${Object.entries(q.options||{}).map(([key,text])=>`<label><input type="radio" name="q_${q.id}" value="${key}" required><span><b>${key}</b> ${escapeHtml(text)}</span></label>`).join('')}</div></article>`).join('')}<button class="primary-button" type="submit">Submit Mock Test</button></form>`:'<div class="student-empty">No mock questions are available yet.</div>';
        document.getElementById('mockTestForm')?.addEventListener('submit',submitMockTest);
    }catch(e){console.error('Mock test load failed:',e);}
}
async function submitMockTest(e){
    e.preventDefault();
    const answers=currentMockQuestions.map(q=>({questionId:q.id,option:(document.querySelector(`input[name="q_${q.id}"]:checked`)||{}).value})).filter(a=>a.option);
    try{const result=await apiRequest('/student/mock-test/submit',{method:'POST',body:JSON.stringify({answers})});const el=document.getElementById('mockQuestionsList');if(el)el.insertAdjacentHTML('afterbegin',`<div class="mock-result"><strong>Mock Test Score: ${result.score}/${result.total} (${result.percentage}%)</strong><p>${result.percentage>=80?'Excellent. Keep this level and move to harder questions.':result.percentage>=60?'Good start. Revisit the concepts you missed.':'Focus on the weak concepts first, then retake the mock test.'}</p><details><summary>Review answers</summary>${result.results.map((r,i)=>`<p>Q${i+1}: ${r.correct?'✓ Correct':'✗ Incorrect'}${r.correct?'':` — Correct option: ${escapeHtml(r.correctOption)}. ${escapeHtml(r.explanation)}`}</p>`).join('')}</details></div>`);}catch(err){alert(err.message);}
}

async function loadStudentSkillGap(role=''){
    if(currentUser?.role!=='student')return;
    try{
        const data=await apiRequest(`/student/skill-gap${role?`?role=${encodeURIComponent(role)}`:''}`);
        const roleSelect=document.getElementById('studentTargetRole');
        if(roleSelect){
            const current=role||roleSelect.value;
            roleSelect.innerHTML='<option value="">Select target role</option>'+((data.allRoles||[]).map(r=>`<option value="${escapeHtml(r)}">${escapeHtml(r)}</option>`).join(''));
            if(current)roleSelect.value=current;
            if(!roleSelect.value && data.targetRole)roleSelect.value=data.targetRole;
        }
        setText('skillGapTargetRole',data.targetRole||'No criteria configured');
        setText('skillGapMatch',`${Number(data.skillMatch||0)}%`);
        setText('skillGapMissingCount',String((data.missingSkills||[]).length));
        const currentEl=document.getElementById('skillGapCurrentSkills');
        if(currentEl)currentEl.innerHTML=(data.currentSkills||[]).length?data.currentSkills.map(x=>`<span class="skill-chip matched">✓ ${escapeHtml(x)}</span>`).join(''):'<span class="student-empty">No skills added to your profile.</span>';
        const detailEl=document.getElementById('skillGapDetails');
        if(detailEl)detailEl.innerHTML=(data.details||[]).length?data.details.map(item=>`<article class="skill-gap-detail"><div class="skill-gap-detail-head"><strong>${escapeHtml(item.skill)}</strong><span class="skill-priority ${item.priority==='HIGH'?'high':''}">${escapeHtml(item.priority)}</span></div><p><b>Concepts to learn:</b> ${escapeHtml(item.concept||'Core fundamentals')}</p><p><b>Companies expecting it:</b> ${escapeHtml((item.mostExpectedBy||item.companies||[]).join(', '))}</p><p><b>Demand:</b> ${Number(item.demandCount||1)} current company criteria</p><p><b>Why this matters:</b> ${escapeHtml(item.why)}</p><p><b>Where to concentrate:</b> ${escapeHtml(item.focus||item.preparation)}</p><p><b>Where to work:</b> ${escapeHtml(item.practice||'Use official documentation plus interview practice.')}</p><p><b>Preparation action:</b> ${escapeHtml(item.preparation)}</p></article>`).join(''):'<div class="student-empty">Excellent — no missing skills for this target role.</div>';
    }catch(e){console.error('Skill gap load failed:',e);}
}

async function loadPreparationPlan(){
    if(currentUser?.role!=='student')return;
    try{
        let tasks=await apiRequest('/student/preparation');
        if(!tasks.length){
            let role=val('studentTargetRole');
            if(!role){ try { const gap=await apiRequest('/student/skill-gap'); role=gap.targetRole||''; } catch(_){} }
            tasks=await apiRequest('/student/preparation/generate',{method:'POST',body:JSON.stringify({role})});
        }
        renderPreparationTasks(tasks);
    }catch(e){
        const list=document.getElementById('preparationList');
        if(list)list.innerHTML=`<div class="student-empty">Could not load your preparation plan: ${escapeHtml(e.message)}</div>`;
        console.error('Preparation plan load failed:',e);
    }
}

function renderPreparationTasks(tasks){
    const list=document.getElementById('preparationList');
    if(!list)return;
    const completed=tasks.filter(t=>t.status==='COMPLETED').length;
    const pct=tasks.length?Math.round(completed/tasks.length*100):0;
    setText('preparationProgressText',`${completed} / ${tasks.length} completed`);
    setText('preparationProgressPercent',`${pct}%`);
    const bar=document.getElementById('preparationProgressBar'); if(bar)bar.style.width=`${pct}%`;
    list.innerHTML=tasks.length?tasks.map((t,index)=>`<article class="prep-task ${t.status==='COMPLETED'?'completed':''}"><div class="prep-day">DAY ${index+1}</div><div class="prep-task-main"><div class="prep-task-head"><strong>${escapeHtml(t.title)}</strong><span class="prep-priority ${String(t.priority).toLowerCase()}">${escapeHtml(t.priority)}</span></div><p>${escapeHtml(t.description)}</p><div class="prep-meta"><span>⏱ ${Number(t.estimated_minutes)} min</span><span>📚 ${escapeHtml(t.category)}</span></div></div><select class="prep-status" onchange="updatePreparationTask(${t.id},this.value)"><option value="PENDING" ${t.status==='PENDING'?'selected':''}>Pending</option><option value="IN_PROGRESS" ${t.status==='IN_PROGRESS'?'selected':''}>In Progress</option><option value="COMPLETED" ${t.status==='COMPLETED'?'selected':''}>Completed</option></select></article>`).join(''):'<div class="student-empty">No preparation tasks yet.</div>';
}

async function updatePreparationTask(id,status){try{await apiRequest(`/student/preparation/${id}`,{method:'PATCH',body:JSON.stringify({status})});await loadPreparationPlan();}catch(e){alert(e.message);}}

document.getElementById('studentTargetRole')?.addEventListener('change',async function(){await loadStudentSkillGap(this.value);await apiRequest('/student/preparation/generate',{method:'POST',body:JSON.stringify({role:this.value})}).catch(()=>{});});
document.getElementById('refreshStudentSkillGapButton')?.addEventListener('click',()=>loadStudentSkillGap(val('studentTargetRole')));
document.getElementById('refreshPreparationButton')?.addEventListener('click',()=>loadPreparationPlan());
document.getElementById('generatePreparationButton')?.addEventListener('click',async()=>{try{const tasks=await apiRequest('/student/preparation/generate',{method:'POST',body:JSON.stringify({role:val('studentTargetRole')})});renderPreparationTasks(tasks);alert('Preparation plan generated successfully.');}catch(e){alert(e.message);}});
document.getElementById('refreshStudentRemindersButton')?.addEventListener('click',()=>loadStudentReminders());

async function applyToDrive(driveId){if(!confirm('Apply for this placement drive?'))return;try{await apiRequest(`/student/apply/${driveId}`,{method:'POST'});alert('Application submitted successfully.');await loadStudentPortal();}catch(e){alert(e.message);}}


/* PLACEMENT INTELLIGENCE */
let placementIntelligenceCache = { gaps: [], preparation: [] };

async function loadSkillIntelligence(){
    if(!['admin','placement_officer'].includes(currentUser?.role)) return;
    try{
        const data=await apiRequest('/placement-intelligence');
        placementIntelligenceCache.gaps=data.gaps||[];
        setText('gapStudentsCount',data.summary?.studentsWithGaps||0);
        setText('gapSkillTypesCount',data.summary?.skillTypes||0);
        setText('gapCompaniesCount',data.summary?.companies||0);
        setText('gapInstancesCount',placementIntelligenceCache.gaps.length);
        const student=document.getElementById('gapStudentFilter');
        const skill=document.getElementById('gapSkillFilter');
        const company=document.getElementById('gapCompanyFilter');
        const keep={student:student?.value||'all',skill:skill?.value||'all',company:company?.value||'all'};
        if(student)student.innerHTML='<option value="all">All Students</option>'+data.filters.students.map(x=>`<option value="${x.id}">${escapeHtml(x.name)} · ${escapeHtml(x.roll_number)}</option>`).join('');
        if(skill)skill.innerHTML='<option value="all">All Missing Skills</option>'+data.filters.skills.map(x=>`<option value="${escapeHtml(x)}">${escapeHtml(x)}</option>`).join('');
        if(company)company.innerHTML='<option value="all">All Companies</option>'+data.filters.companies.map(x=>`<option value="${escapeHtml(x)}">${escapeHtml(x)}</option>`).join('');
        if(student)student.value=keep.student;
        if(skill)skill.value=keep.skill;
        if(company)company.value=keep.company;
        renderSkillGapIntelligence();
    }catch(e){
        const body=document.getElementById('skillGapIntelligenceBody');
        if(body)body.innerHTML=`<tr><td colspan="7" class="empty-state">Could not load intelligence: ${escapeHtml(e.message)}</td></tr>`;
    }
}
function renderSkillGapIntelligence(){
    const student=val('gapStudentFilter')||'all', skill=val('gapSkillFilter')||'all', company=val('gapCompanyFilter')||'all';
    const rows=placementIntelligenceCache.gaps.filter(r=>
        (student==='all'||String(r.student_id)===String(student)) &&
        (skill==='all'||r.skill===skill) &&
        (company==='all'||r.company_name===company)
    );
    setText('gapTableCount',`${rows.length} ${rows.length===1?'gap':'gaps'}`);
    const body=document.getElementById('skillGapIntelligenceBody');
    if(!body)return;
    body.innerHTML=rows.length?rows.map(r=>`<tr>
        <td><strong>${escapeHtml(r.student_name)}</strong><small class="table-subtext">${escapeHtml(r.roll_number)} · ${escapeHtml(r.email||'No email')}</small></td>
        <td>${escapeHtml(r.branch)}<small class="table-subtext">CGPA ${Number(r.cgpa).toFixed(1)}</small></td>
        <td><span class="skill-chip missing">✕ ${escapeHtml(r.skill)}</span></td>
        <td><strong>${escapeHtml(r.company_name)}</strong></td>
        <td>${escapeHtml(r.role)}</td>
        <td>${Number(r.demand_count)} company criteria</td>
        <td><span class="skill-priority ${r.priority==='HIGH'?'high':''}">${escapeHtml(r.priority)}</span></td>
    </tr>`).join(''):'<tr><td colspan="7" class="empty-state">No matching skill gaps. Students are aligned with the selected company requirements.</td></tr>';
}

async function loadPreparationIntelligence(){
    if(!['admin','placement_officer'].includes(currentUser?.role)) return;
    try{
        const data=await apiRequest('/placement-intelligence/preparation');
        placementIntelligenceCache.preparation=data.students||[];
        setText('prepTableCount',`${placementIntelligenceCache.preparation.length} students`);
        const body=document.getElementById('preparationIntelligenceBody');
        if(!body)return;
        body.innerHTML=placementIntelligenceCache.preparation.length?placementIntelligenceCache.preparation.map(r=>{
            const focus=(r.missing_skills||[]).slice(0,3);
            const focusReason=r.focus_reason||'No active skill gap. Maintain preparation through assessment and practice.';
            return `<tr>
                <td><strong>${escapeHtml(r.name)}</strong><small class="table-subtext">${escapeHtml(r.roll_number)} · ${escapeHtml(r.branch)}</small></td>
                <td><strong>${Number(r.readiness)}%</strong><div class="mini-progress"><i style="width:${Math.min(100,Number(r.readiness))}%"></i></div><small class="table-subtext">${escapeHtml(r.readiness_basis||'Profile + skills + applications + interviews + preparation')}</small></td>
                <td>${escapeHtml(r.target_role||'Choose from criteria')}</td>
                <td>${r.missing_skills?.length?`<span class="skill-chip missing">${r.missing_skills.length} gaps</span>`:'<span class="status success">No gaps</span>'}</td>
                <td>${focus.length?focus.map(x=>`<span class="small-chip">${escapeHtml(x)}</span>`).join(' '):'—'}${r.focus_concept?`<small class="table-subtext"><b>Concepts:</b> ${escapeHtml(r.focus_concept)}</small>`:''}<small class="table-subtext focus-reason">${escapeHtml(focusReason)}</small></td>
                <td>${Number(r.completed_tasks)>0?`${r.completed_tasks}/${r.total_tasks} tasks complete`:'Plan not started'}</td>
            </tr>`;
        }).join(''):'<tr><td colspan="6" class="empty-state">No students found.</td></tr>';
    }catch(e){
        const body=document.getElementById('preparationIntelligenceBody');
        if(body)body.innerHTML=`<tr><td colspan="6" class="empty-state">Could not load readiness: ${escapeHtml(e.message)}</td></tr>`;
    }
}

/* HELP + LOGIN UX */
document.getElementById('helpBox')?.addEventListener('click',()=>openModal('helpModal'));
const togglePassword=document.getElementById('togglePassword');
togglePassword?.addEventListener('click',()=>{
    const input=document.getElementById('loginPassword');
    if(!input)return;
    const showing=input.type==='text';
    input.type=showing?'password':'text';
    togglePassword.textContent=showing?'◉':'◌';
    togglePassword.setAttribute('aria-label',showing?'Show password':'Hide password');
    togglePassword.title=showing?'Show password':'Hide password';
});

/* INITIALIZATION */
function showLoginScreen(){const app=document.getElementById('appShell'),login=document.getElementById('loginScreen');if(app)app.style.display='none';if(login)login.style.display='grid';}
async function loadLoginAccountStatus(){try{const d=await apiRequest('/auth/status');setText('loginAccountStatus',d.databaseReady===false?`⚠ Database not ready · ${d.message||'Start MySQL before signing in.'}`:`Database students: ${d.totalStudents} · Registered student logins: ${d.registeredStudents} · Admin: ${d.adminConfigured?'configured':'not configured'} · Officer: ${d.officerConfigured?'configured':'not configured'}`);}catch(e){setText('loginAccountStatus',e.message);}}
document.addEventListener('DOMContentLoaded',async()=>{
    setupStudentPages();
    // Always start at the login screen when the app is opened/restarted.
    // Do not silently restore the previous browser session.
    authToken='';
    currentUser=null;
    localStorage.removeItem('campushire_token');
    showLoginScreen();
    await loadLoginAccountStatus();
});
