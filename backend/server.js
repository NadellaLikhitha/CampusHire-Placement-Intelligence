const express = require("express");
const cors = require("cors");
const mysql = require("mysql2/promise");
const path = require("path");
const fs = require("fs");
const crypto = require("crypto");
const nodemailer = require("nodemailer");
require("dotenv").config();

const app = express();
const PORT = Number(process.env.PORT || 5000);

app.use(cors());
app.use(express.json());

const dbConfig = {
    host: process.env.DB_HOST || process.env.MYSQLHOST || "localhost",
    user: process.env.DB_USER || process.env.MYSQLUSER || "root",
    password: process.env.DB_PASSWORD || process.env.MYSQLPASSWORD || "",
    database: process.env.DB_NAME || process.env.MYSQLDATABASE || "campushire",
    port: Number(process.env.DB_PORT || process.env.MYSQLPORT || 3306)
};

let pool;
let dbReady = false;
let dbInitError = null;
const frontendPath = path.join(__dirname, "..", "frontend");
const frontendIndex = path.join(frontendPath, "index.html");


let mailTransporter = null;
function getMailTransporter() {
    if (mailTransporter) return mailTransporter;
    const host = String(process.env.SMTP_HOST || "").trim();
    const user = String(process.env.SMTP_USER || "").trim();
    const pass = String(process.env.SMTP_PASS || "");
    if (!host || !user || !pass) return null;
    mailTransporter = nodemailer.createTransport({
        host,
        port: Number(process.env.SMTP_PORT || 587),
        secure: String(process.env.SMTP_SECURE || "false").toLowerCase() === "true",
        auth: { user, pass }
    });
    return mailTransporter;
}
function escMail(value) { return String(value ?? "").replace(/[&<>\"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c])); }
async function sendCampusHireEmail({to, subject, html, text}) {
    const transporter = getMailTransporter();
    if (!transporter) { console.warn("SMTP not configured; in-portal reminder remains available but email was not sent."); return false; }
    await transporter.sendMail({from: process.env.MAIL_FROM || process.env.SMTP_USER, to, subject, html, text});
    return true;
}
async function sendNextDayReminderEmails(studentId = null) {
    if (!pool) return;
    try {
        const tomorrow = new Date(); tomorrow.setDate(tomorrow.getDate()+1); const iso=tomorrow.toISOString().slice(0,10);
        const appStudentClause = studentId ? ' AND s.id=?' : '';
        const intStudentClause = studentId ? ' AND s.id=?' : '';
        const appParams = studentId ? [iso, studentId] : [iso];
        const intParams = studentId ? [iso, studentId] : [iso];
        const [apps]=await pool.query(`SELECT a.id reference_id,s.id student_id,s.name student_name,s.email,c.name company_name,d.role,d.application_deadline event_date FROM applications a JOIN students s ON s.id=a.student_id JOIN drives d ON d.id=a.drive_id JOIN companies c ON c.id=d.company_id WHERE d.application_deadline=? AND a.status NOT IN ('rejected') AND s.email IS NOT NULL AND s.email<>''${appStudentClause}`,appParams);
        const [ints]=await pool.query(`SELECT i.id reference_id,s.id student_id,s.name student_name,s.email,c.name company_name,d.role,i.round_type,i.interview_date event_date,i.interview_time,i.mode FROM interviews i JOIN applications a ON a.id=i.application_id JOIN students s ON s.id=a.student_id JOIN drives d ON d.id=a.drive_id JOIN companies c ON c.id=d.company_id WHERE i.interview_date=? AND i.status='scheduled' AND s.email IS NOT NULL AND s.email<>''${intStudentClause}`,intParams);
        for(const row of apps){
            const [sent]=await pool.query("SELECT id FROM reminder_email_log WHERE student_id=? AND reference_id=? AND reminder_type='APPLICATION_DEADLINE' AND event_date=? LIMIT 1",[row.student_id,row.reference_id,iso]);
            if(sent.length) continue;
            const subject=`CampusHire reminder: ${row.company_name} application deadline is tomorrow`;
            const msg=`Your ${row.role} application for ${row.company_name} closes tomorrow (${iso}). Please complete any remaining application steps today.`;
            if(await sendCampusHireEmail({to:row.email,subject,text:`Hi ${row.student_name},\n\n${msg}\n\nCampusHire Placement Cell`,html:`<div style="font-family:Arial,sans-serif;max-width:620px;margin:auto;padding:24px"><h2>CampusHire — Deadline Reminder</h2><p>Hi ${escMail(row.student_name)},</p><p>${escMail(msg)}</p><div style="padding:14px;background:#f4f7ff;border-radius:10px"><b>Company:</b> ${escMail(row.company_name)}<br><b>Role:</b> ${escMail(row.role)}<br><b>Deadline:</b> ${escMail(iso)}</div></div>`})) await pool.query("INSERT INTO reminder_email_log (student_id,reference_id,reminder_type,event_date) VALUES (?,?,?,?)",[row.student_id,row.reference_id,'APPLICATION_DEADLINE',iso]);
        }
        for(const row of ints){
            const [sent]=await pool.query("SELECT id FROM reminder_email_log WHERE student_id=? AND reference_id=? AND reminder_type='INTERVIEW' AND event_date=? LIMIT 1",[row.student_id,row.reference_id,iso]);
            if(sent.length) continue;
            const time=String(row.interview_time||'').slice(0,5); const subject=`CampusHire reminder: ${row.round_type} at ${row.company_name} is tomorrow`; const msg=`Your ${row.round_type} for ${row.company_name} (${row.role}) is tomorrow at ${time}. Mode: ${row.mode}.`;
            if(await sendCampusHireEmail({to:row.email,subject,text:`Hi ${row.student_name},\n\n${msg}\n\nCampusHire Placement Cell`,html:`<div style="font-family:Arial,sans-serif;max-width:620px;margin:auto;padding:24px"><h2>CampusHire — Interview Reminder</h2><p>Hi ${escMail(row.student_name)},</p><p>${escMail(msg)}</p><div style="padding:14px;background:#f4f7ff;border-radius:10px"><b>Company:</b> ${escMail(row.company_name)}<br><b>Role:</b> ${escMail(row.role)}<br><b>Round:</b> ${escMail(row.round_type)}<br><b>Date:</b> ${escMail(iso)}<br><b>Time:</b> ${escMail(time)}<br><b>Mode:</b> ${escMail(row.mode)}</div></div>`})) await pool.query("INSERT INTO reminder_email_log (student_id,reference_id,reminder_type,event_date) VALUES (?,?,?,?)",[row.student_id,row.reference_id,'INTERVIEW',iso]);
        }
    } catch(e){ console.error('Next-day reminder email job failed:',e.message); }
}

function sendError(res, error, fallback = "Request failed") {
    console.error(error);
    res.status(500).json({ message: error.message || fallback });
}

function normalizeDate(value) {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return null;
    return date.toISOString().slice(0, 10);
}

function hashPassword(password, salt = crypto.randomBytes(16).toString("hex")) {
    const hash = crypto.scryptSync(String(password), salt, 64).toString("hex");
    return `${salt}:${hash}`;
}
function verifyPassword(password, stored) {
    try {
        const [salt, expected] = String(stored).split(":");
        if (!salt || !expected) return false;
        const actual = crypto.scryptSync(String(password), salt, 64).toString("hex");
        return crypto.timingSafeEqual(Buffer.from(actual, "hex"), Buffer.from(expected, "hex"));
    } catch { return false; }
}

function createToken(payload) {
    const body = Buffer.from(JSON.stringify({ ...payload, exp: Date.now() + 8 * 60 * 60 * 1000 })).toString("base64url");
    const secret = process.env.AUTH_SECRET || "campushire-local-secret-change-me";
    const sig = crypto.createHmac("sha256", secret).update(body).digest("base64url");
    return `${body}.${sig}`;
}
function readToken(token) {
    try {
        const [body, sig] = String(token || "").split(".");
        if (!body || !sig) return null;
        const secret = process.env.AUTH_SECRET || "campushire-local-secret-change-me";
        const expected = crypto.createHmac("sha256", secret).update(body).digest("base64url");
        if (sig.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
        const data = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
        if (!data.exp || data.exp < Date.now()) return null;
        return data;
    } catch { return null; }
}
function auth(requiredRoles = []) {
    return (req, res, next) => {
        const token = req.headers.authorization?.replace(/^Bearer\s+/i, "");
        const user = readToken(token);
        if (!user) return res.status(401).json({ message: "Please login to continue." });
        if (requiredRoles.length && !requiredRoles.includes(user.role)) return res.status(403).json({ message: "You do not have permission for this action." });
        req.user = user;
        next();
    };
}

async function ensureUser(username, password, role, studentId = null) {
    const normalized = String(username || '').trim().toLowerCase();
    if (!normalized || !password) return;
    const hash = hashPassword(password);
    let [rows] = await pool.query("SELECT id,student_id FROM users WHERE LOWER(username)=? LIMIT 1", [normalized]);
    if (!rows.length && studentId !== null) [rows] = await pool.query("SELECT id,student_id FROM users WHERE student_id=? LIMIT 1", [studentId]);
    if (!rows.length) {
        await pool.query("INSERT INTO users (username,password_hash,role,student_id,auth_provider) VALUES (?,?,?,?, 'local')", [normalized, hash, role, studentId]);
        return;
    }
    await pool.query("UPDATE users SET username=?,password_hash=?,role=?,student_id=?,auth_provider='local',google_sub=NULL WHERE id=?", [normalized, hash, role, studentId, rows[0].id]);
}

async function initializeDatabase() {
    console.log("Connecting to MySQL...");

    const adminConnection = await mysql.createConnection({
        host: dbConfig.host,
        port: dbConfig.port,
        user: dbConfig.user,
        password: dbConfig.password
    });

    await adminConnection.query(`CREATE DATABASE IF NOT EXISTS \`${dbConfig.database}\``);
    await adminConnection.end();

    pool = mysql.createPool({
        host: dbConfig.host,
        port: dbConfig.port,
        user: dbConfig.user,
        password: dbConfig.password,
        database: dbConfig.database,
        waitForConnections: true,
        connectionLimit: 10,
        queueLimit: 0
    });

    await pool.query("SELECT 1");

    await pool.query(`
        CREATE TABLE IF NOT EXISTS students (
            id INT AUTO_INCREMENT PRIMARY KEY,
            name VARCHAR(100) NOT NULL,
            roll_number VARCHAR(50) NOT NULL UNIQUE,
            email VARCHAR(150) NULL,
            branch VARCHAR(20) NOT NULL,
            cgpa DECIMAL(3,1) NOT NULL,
            backlogs INT NOT NULL DEFAULT 0,
            skills VARCHAR(255) NOT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
    `);

    await pool.query(`
        CREATE TABLE IF NOT EXISTS companies (
            id INT AUTO_INCREMENT PRIMARY KEY,
            name VARCHAR(120) NOT NULL UNIQUE,
            industry VARCHAR(120) NOT NULL,
            positions INT NOT NULL DEFAULT 1,
            package_lpa DECIMAL(6,2) NOT NULL DEFAULT 0,
            website VARCHAR(255) NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
    `);

    await pool.query(`
        CREATE TABLE IF NOT EXISTS drives (
            id INT AUTO_INCREMENT PRIMARY KEY,
            company_id INT NOT NULL,
            role VARCHAR(150) NOT NULL,
            drive_date DATE NOT NULL,
            venue VARCHAR(150) NOT NULL,
            min_cgpa DECIMAL(3,1) NOT NULL DEFAULT 0,
            eligible_branches VARCHAR(255) NOT NULL DEFAULT 'All Branches',
            status ENUM('upcoming','open','completed','cancelled') NOT NULL DEFAULT 'upcoming',
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            CONSTRAINT fk_drives_company FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE
        )
    `);

    // Backward-compatible migration for older databases that created drives before application_deadline existed.
    const [[deadlineColumn]] = await pool.query(`SELECT COUNT(*) AS count FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=? AND TABLE_NAME='drives' AND COLUMN_NAME='application_deadline'`, [dbConfig.database]);
    if (Number(deadlineColumn.count) === 0) {
        await pool.query(`ALTER TABLE drives ADD COLUMN application_deadline DATE NULL AFTER drive_date`);
    }

    await pool.query(`
        CREATE TABLE IF NOT EXISTS applications (
            id INT AUTO_INCREMENT PRIMARY KEY,
            student_id INT NOT NULL,
            drive_id INT NOT NULL,
            status ENUM('under_review','shortlisted','rejected','selected','offer_issued') NOT NULL DEFAULT 'under_review',
            applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            UNIQUE KEY uq_student_drive (student_id, drive_id),
            CONSTRAINT fk_app_student FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE,
            CONSTRAINT fk_app_drive FOREIGN KEY (drive_id) REFERENCES drives(id) ON DELETE CASCADE
        )
    `);

    await pool.query(`
        CREATE TABLE IF NOT EXISTS interviews (
            id INT AUTO_INCREMENT PRIMARY KEY,
            application_id INT NOT NULL,
            round_type VARCHAR(80) NOT NULL,
            interview_date DATE NOT NULL,
            interview_time TIME NOT NULL,
            mode VARCHAR(50) NOT NULL DEFAULT 'On Campus',
            status ENUM('scheduled','completed','cancelled') NOT NULL DEFAULT 'scheduled',
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            CONSTRAINT fk_interview_application FOREIGN KEY (application_id) REFERENCES applications(id) ON DELETE CASCADE
        )
    `);

    await pool.query(`
        CREATE TABLE IF NOT EXISTS pipeline_candidates (
            id INT AUTO_INCREMENT PRIMARY KEY,
            application_id INT NOT NULL UNIQUE,
            stage ENUM('online_test','technical','hr','selected','offer_issued') NOT NULL DEFAULT 'online_test',
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            CONSTRAINT fk_pipeline_application FOREIGN KEY (application_id) REFERENCES applications(id) ON DELETE CASCADE
        )
    `);

    await pool.query(`
        CREATE TABLE IF NOT EXISTS criteria (
            id INT AUTO_INCREMENT PRIMARY KEY,
            company_id INT NOT NULL UNIQUE,
            role VARCHAR(150) NOT NULL,
            min_cgpa DECIMAL(3,1) NOT NULL DEFAULT 0,
            max_backlogs INT NOT NULL DEFAULT 0,
            eligible_branches VARCHAR(255) NOT NULL DEFAULT 'All Branches',
            required_skills VARCHAR(255) NOT NULL DEFAULT '',
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            CONSTRAINT fk_criteria_company FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE
        )
    `);

    await pool.query(`
        CREATE TABLE IF NOT EXISTS users (
            id INT AUTO_INCREMENT PRIMARY KEY,
            username VARCHAR(120) NOT NULL UNIQUE,
            password_hash VARCHAR(255) NULL,
            role ENUM('admin','placement_officer','student') NOT NULL,
            student_id INT NULL UNIQUE,
            auth_provider VARCHAR(30) NOT NULL DEFAULT 'local',
            google_sub VARCHAR(255) NULL UNIQUE,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            CONSTRAINT fk_user_student FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE
        )
    `);

    await pool.query("ALTER TABLE users MODIFY password_hash VARCHAR(255) NULL").catch(()=>{});
    await pool.query("ALTER TABLE users ADD COLUMN auth_provider VARCHAR(30) NOT NULL DEFAULT 'local'").catch(()=>{});
    await pool.query("ALTER TABLE users ADD COLUMN google_sub VARCHAR(255) NULL UNIQUE").catch(()=>{});
    await pool.query("DELETE FROM users WHERE username IN ('admin','officer','student')").catch(()=>{});

    await pool.query(`
        CREATE TABLE IF NOT EXISTS mock_questions (
            id INT AUTO_INCREMENT PRIMARY KEY,
            skill VARCHAR(80) NOT NULL,
            concept VARCHAR(120) NOT NULL,
            question VARCHAR(500) NOT NULL,
            difficulty ENUM('Easy','Medium','Hard') NOT NULL DEFAULT 'Medium',
            answer_hint VARCHAR(500) NULL
        )
    `);

    await pool.query(`
        CREATE TABLE IF NOT EXISTS notifications (
            id INT AUTO_INCREMENT PRIMARY KEY,
            student_id INT NULL,
            audience_role VARCHAR(30) NOT NULL DEFAULT 'student',
            type VARCHAR(40) NOT NULL,
            title VARCHAR(180) NOT NULL,
            message VARCHAR(500) NOT NULL,
            reference_id INT NULL,
            event_date DATE NULL,
            read_at TIMESTAMP NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE
        )
    `);

    await pool.query(`
        CREATE TABLE IF NOT EXISTS reminder_email_log (
            id INT AUTO_INCREMENT PRIMARY KEY,
            student_id INT NOT NULL,
            reference_id INT NOT NULL,
            reminder_type VARCHAR(40) NOT NULL,
            event_date DATE NOT NULL,
            sent_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            UNIQUE KEY uq_reminder_email (student_id,reference_id,reminder_type,event_date),
            CONSTRAINT fk_reminder_student FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE
        )
    `);

    await pool.query(`
        CREATE TABLE IF NOT EXISTS student_updates (
            id INT AUTO_INCREMENT PRIMARY KEY,
            student_id INT NOT NULL,
            note VARCHAR(500) NOT NULL,
            created_by VARCHAR(120) NOT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE
        )
    `);

    await pool.query(`
        CREATE TABLE IF NOT EXISTS settings (
            setting_key VARCHAR(80) PRIMARY KEY,
            setting_value VARCHAR(255) NOT NULL
        )
    `);

    await pool.query(`
        CREATE TABLE IF NOT EXISTS student_action_items (
            id INT AUTO_INCREMENT PRIMARY KEY,
            student_id INT NOT NULL,
            target_role VARCHAR(150) NULL,
            category VARCHAR(60) NOT NULL,
            title VARCHAR(180) NOT NULL,
            description VARCHAR(500) NOT NULL,
            priority VARCHAR(20) NOT NULL DEFAULT 'MEDIUM',
            estimated_minutes INT NOT NULL DEFAULT 30,
            status ENUM('PENDING','IN_PROGRESS','COMPLETED') NOT NULL DEFAULT 'PENDING',
            due_date DATE NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            UNIQUE KEY uq_student_action_title (student_id,title),
            CONSTRAINT fk_action_student FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE
        )
    `);

    const [studentCount] = await pool.query("SELECT COUNT(*) AS count FROM students");
    if (Number(studentCount[0].count) === 0) {
        await pool.query(`
            INSERT INTO students (name, roll_number, email, branch, cgpa, backlogs, skills) VALUES
            ('Arjun Kumar','20CSE001','arjun.kumar@campushire.com','CSE',9.2,0,'Java, AWS, SQL'),
            ('Priya Sharma','20ECE014','priya.sharma@campushire.com','ECE',8.6,0,'Python, IoT'),
            ('Rahul Kumar','20CSE032','rahul.kumar@campushire.com','CSE',7.4,1,'Java, React'),
            ('Vamsi Krishna','20MECH022','vamsi.krishna@campushire.com','MECH',6.8,2,'AutoCAD'),
            ('Sneha Nair','20EEE008','sneha.nair@campushire.com','EEE',8.9,0,'Java, SQL'),
            ('Manoj B','20CSE071','manoj.b@campushire.com','CSE',6.4,3,'HTML, CSS')
        `);
    }

    const [companyCount] = await pool.query("SELECT COUNT(*) AS count FROM companies");
    if (Number(companyCount[0].count) === 0) {
        await pool.query(`
            INSERT INTO companies (name, industry, positions, package_lpa, website) VALUES
            ('TCS Digital','Information Technology',12,7.5,'https://www.tcs.com'),
            ('Deloitte','Consulting & Technology',8,9.2,'https://www.deloitte.com'),
            ('CloudScale','Cloud & DevOps',5,11.0,'https://www.cloudscale.com'),
            ('Infosys','Information Technology',20,6.5,'https://www.infosys.com'),
            ('Accenture','Technology Services',15,8.2,'https://www.accenture.com'),
            ('Amazon','E-Commerce & Cloud',6,18.0,'https://www.amazon.jobs')
        `);
    }

    const [driveCount] = await pool.query("SELECT COUNT(*) AS count FROM drives");
    if (Number(driveCount[0].count) === 0) {
        const [companies] = await pool.query("SELECT id, name FROM companies");
        const ids = Object.fromEntries(companies.map(c => [c.name, c.id]));
        await pool.query(`
            INSERT INTO drives (company_id, role, drive_date, application_deadline, venue, min_cgpa, eligible_branches, status) VALUES
            (?, 'Software Engineer', DATE_ADD(CURDATE(), INTERVAL 3 DAY), DATE_ADD(CURDATE(), INTERVAL 2 DAY), 'Main Auditorium', 7.0, 'CSE, ECE', 'upcoming'),
            (?, 'Business Technology Analyst', DATE_ADD(CURDATE(), INTERVAL 6 DAY), DATE_ADD(CURDATE(), INTERVAL 5 DAY), 'Seminar Hall', 7.5, 'All Branches', 'open'),
            (?, 'Cloud Engineer', DATE_ADD(CURDATE(), INTERVAL 9 DAY), DATE_ADD(CURDATE(), INTERVAL 8 DAY), 'Lab Block', 8.0, 'CSE, IT', 'open'),
            (?, 'System Engineer', DATE_ADD(CURDATE(), INTERVAL 12 DAY), DATE_ADD(CURDATE(), INTERVAL 11 DAY), 'Main Auditorium', 6.5, 'All Branches', 'upcoming')
        `, [ids['TCS Digital'], ids['Deloitte'], ids['CloudScale'], ids['Infosys']]);
    }

    const [applicationCount] = await pool.query("SELECT COUNT(*) AS count FROM applications");
    if (Number(applicationCount[0].count) === 0) {
        const [students] = await pool.query("SELECT id, name FROM students");
        const [drives] = await pool.query(`SELECT d.id, c.name FROM drives d JOIN companies c ON c.id=d.company_id ORDER BY d.id`);
        const studentIds = Object.fromEntries(students.map(s => [s.name, s.id]));
        const driveIds = Object.fromEntries(drives.map(d => [`${d.name}`, d.id]));
        const rows = [
            [studentIds['Arjun Kumar'], driveIds['TCS Digital'], 'shortlisted'],
            [studentIds['Priya Sharma'], driveIds['Deloitte'], 'shortlisted'],
            [studentIds['Rahul Kumar'], driveIds['CloudScale'], 'under_review'],
            [studentIds['Vamsi Krishna'], driveIds['TCS Digital'], 'rejected'],
            [studentIds['Sneha Nair'], driveIds['Infosys'], 'selected']
        ].filter(r => r.every(Boolean));
        if (rows.length) await pool.query("INSERT INTO applications (student_id, drive_id, status) VALUES ?", [rows]);
    }

    const [interviewCount] = await pool.query("SELECT COUNT(*) AS count FROM interviews");
    if (Number(interviewCount[0].count) === 0) {
        const [apps] = await pool.query("SELECT id FROM applications WHERE status IN ('shortlisted','selected','offer_issued') ORDER BY id LIMIT 4");
        const values = apps.map((a, i) => [a.id, i % 2 ? 'HR Round' : 'Technical Round', `2026-08-${String(19 + i).padStart(2,'0')}`, `${10 + i}:00:00`, i % 2 ? 'Online' : 'On Campus', 'scheduled']);
        if (values.length) await pool.query("INSERT INTO interviews (application_id, round_type, interview_date, interview_time, mode, status) VALUES ?", [values]);
    }

    const [pipelineCount] = await pool.query("SELECT COUNT(*) AS count FROM pipeline_candidates");
    if (Number(pipelineCount[0].count) === 0) {
        const [apps] = await pool.query("SELECT id, status FROM applications ORDER BY id");
        const stageFor = { under_review: 'online_test', shortlisted: 'technical', rejected: 'online_test', selected: 'selected', offer_issued: 'offer_issued' };
        const values = apps.map(a => [a.id, stageFor[a.status] || 'online_test']);
        if (values.length) await pool.query("INSERT INTO pipeline_candidates (application_id, stage) VALUES ?", [values]);
    }

    const [criteriaCount] = await pool.query("SELECT COUNT(*) AS count FROM criteria");
    if (Number(criteriaCount[0].count) === 0) {
        const [companies] = await pool.query("SELECT id, name FROM companies");
        const rules = {
            'TCS Digital': ['Software Engineer', 7.0, 0, 'CSE, ECE, IT', 'Java, SQL, DSA'],
            'Deloitte': ['Technology Analyst', 7.5, 0, 'All Branches', 'Python, SQL'],
            'CloudScale': ['Cloud Engineer', 8.0, 0, 'CSE, IT', 'AWS, Linux, Docker']
        };
        const values = companies.filter(c => rules[c.name]).map(c => [c.id, ...rules[c.name]]);
        if (values.length) await pool.query("INSERT INTO criteria (company_id, role, min_cgpa, max_backlogs, eligible_branches, required_skills) VALUES ?", [values]);
    }

    // Mock-test migration: keep existing databases compatible while adding real multiple-choice tests.
    await pool.query("ALTER TABLE mock_questions ADD COLUMN options_json TEXT NULL").catch(()=>{});
    await pool.query("ALTER TABLE mock_questions ADD COLUMN correct_option CHAR(1) NULL").catch(()=>{});
    await pool.query("ALTER TABLE mock_questions ADD COLUMN explanation VARCHAR(500) NULL").catch(()=>{});

    const mockQuestionSeeds = [
        ['Java','OOP','Explain the difference between abstraction and encapsulation with a real example.','Medium','Mention data hiding, implementation hiding and a short Java example.'],
        ['Java','Collections','When would you choose HashMap over TreeMap in an interview problem?','Medium','Compare ordering, average lookup and complexity.'],
        ['SQL','Joins','Write a query to find the second-highest salary from an employee table.','Easy','Use a subquery, DENSE_RANK or LIMIT/OFFSET approach.'],
        ['SQL','Aggregation','How would you find departments having more than five employees?','Easy','Use GROUP BY with HAVING.'],
        ['DSA','Arrays & Hashing','Find the first non-repeating element in an array in O(n).','Medium','Track frequencies with a hash map.'],
        ['DSA','Complexity','Explain the time complexity of binary search and why it requires sorted data.','Easy','Discuss divide-and-conquer and O(log n).'],
        ['Python','Data Structures','When would you use a list, tuple, set and dictionary in Python?','Easy','Compare mutability, uniqueness and key-value lookup.'],
        ['Python','OOP','Explain inheritance, polymorphism and composition in Python.','Medium','Give one practical example for each.'],
        ['React','State & Props','What is the difference between props and state in React?','Easy','Props flow into a component; state is managed by the component.'],
        ['React','Hooks','Why is useEffect used and what can cause an infinite effect loop?','Medium','Discuss dependencies and state updates.'],
        ['AWS','IAM','Why should an application use an IAM role instead of hard-coded AWS keys?','Medium','Explain temporary credentials and least privilege.'],
        ['AWS','Cloud Fundamentals','When would you choose EC2, S3 and RDS in a typical application?','Easy','Map compute, object storage and relational database needs.'],
        ['Linux','Processes','How do you inspect and stop a running process in Linux?','Easy','Mention ps/top and kill with signals.'],
        ['Docker','Containers','What is the difference between a Docker image and a container?','Easy','Image is the immutable template; container is a running instance.'],
        ['Docker','Networking','How would you connect two containers on the same application network?','Medium','Use a user-defined Docker network and service/container names.']
    ];
    for (const q of mockQuestionSeeds) {
        await pool.query("INSERT INTO mock_questions (skill,concept,question,difficulty,answer_hint) SELECT ?,?,?,?,? WHERE NOT EXISTS (SELECT 1 FROM mock_questions WHERE skill=? AND question=?)", [...q,q[0],q[2]]);
    }
    const mockMcqs = [
      ['Java','OOP','Which principle hides implementation details behind a public interface?','Easy','Encapsulation','A','Abstraction is the concept of exposing essential behavior while hiding implementation details.'],
      ['Java','Collections','Which collection stores unique elements and does not guarantee insertion order?','Easy','HashSet','B','HashSet is a Set implementation for unique elements with no insertion-order guarantee.'],
      ['SQL','Joins','Which JOIN returns every row from the left table and matching rows from the right table?','Easy','LEFT JOIN','C','LEFT JOIN keeps all rows from the left table and adds matching right-side data.'],
      ['SQL','Aggregation','Which clause filters grouped results after GROUP BY?','Easy','HAVING','D','HAVING filters groups after aggregation; WHERE filters rows before grouping.'],
      ['DSA','Complexity','What is the average time complexity of hash-table lookup with a good hash function?','Medium','O(1)','A','Average lookup is O(1), though worst-case can degrade.'],
      ['DSA','Trees','Which traversal of a binary search tree outputs values in sorted order?','Easy','Inorder','B','Inorder traversal visits left, root, right and therefore yields sorted BST values.'],
      ['Python','Data Structures','Which Python type is immutable?','Easy','Tuple','C','Tuples are immutable sequences; lists can be changed after creation.'],
      ['React','Hooks','Which hook is commonly used to store component state?','Easy','useState','D','useState adds local state to a functional React component.'],
      ['AWS','Cloud','Which AWS service is object storage?','Easy','S3','A','Amazon S3 is AWS object storage.'],
      ['Linux','Processes','Which command is commonly used to view running processes?','Easy','ps','B','ps displays information about currently running processes.'],
      ['Docker','Containers','A Docker container is best described as what?','Easy','A running instance of an image','C','An image is the template; a container is a running instance of that image.'],
      ['JavaScript','Async','Which keyword waits for a Promise inside an async function?','Easy','await','D','await pauses the async function until the Promise settles.']
    ]
    for (const [skill,concept,question,difficulty,correct,option,explanation] of mockMcqs) {
        const options = {A: 'Option A', B: 'Option B', C: 'Option C', D: 'Option D'};
        const actual = {
          'Encapsulation':{A:'Inheritance',B:'Encapsulation',C:'Polymorphism',D:'Compilation'},
          'HashSet':{A:'ArrayList',B:'HashSet',C:'LinkedList',D:'Queue'},
          'LEFT JOIN':{A:'INNER JOIN',B:'RIGHT JOIN',C:'LEFT JOIN',D:'CROSS JOIN'},
          'HAVING':{A:'ORDER BY',B:'WHERE',C:'LIMIT',D:'HAVING'},
          'O(1)':{A:'O(1)',B:'O(n)',C:'O(log n)',D:'O(n²)'},
          'Inorder':{A:'Preorder',B:'Inorder',C:'Postorder',D:'Level order'},
          'Tuple':{A:'List',B:'Set',C:'Tuple',D:'Dictionary'},
          'useState':{A:'useMemo',B:'useEffect',C:'useRef',D:'useState'},
          'S3':{A:'S3',B:'EC2',C:'RDS',D:'Lambda'},
          'ps':{A:'cd',B:'ps',C:'pwd',D:'mkdir'},
          'A running instance of an image':{A:'A source-code file',B:'A database',C:'A running instance of an image',D:'A Git branch'},
          'await':{A:'async',B:'defer',C:'yield',D:'await'}
        }[correct];
        await pool.query(`INSERT INTO mock_questions (skill,concept,question,difficulty,answer_hint,options_json,correct_option,explanation) SELECT ?,?,?,?,?,?,?,? WHERE NOT EXISTS (SELECT 1 FROM mock_questions WHERE question=?)`,[skill,concept,question,difficulty,explanation,JSON.stringify(actual),option,explanation,question]);
    }

    await pool.query(`
        INSERT INTO settings (setting_key, setting_value) VALUES
        ('placement_cell_name',"The 404's Placement Cell"),
        ('academic_year','2026 - 2027'),
        ('admin_name',"The 404's"),
        ('email_notifications','true'),
        ('automatic_eligibility','true')
        ON DUPLICATE KEY UPDATE setting_key = VALUES(setting_key)
    `);
    // One-time migration for databases created by older CampusHire builds.
    await pool.query(
        "UPDATE settings SET setting_value = 'The 404\\'s Placement Cell' WHERE setting_key = 'placement_cell_name' AND setting_value = 'CampusHire Placement Cell'"
    );
    await pool.query(
        "INSERT INTO settings (setting_key, setting_value) VALUES ('admin_name', 'The 404\\'s') ON DUPLICATE KEY UPDATE setting_key = setting_key"
    );

    // Authentication: no demo credentials are exposed or seeded.
    // Admin/officer local accounts are created only when explicit environment credentials exist.
    if (process.env.ADMIN_EMAIL && process.env.ADMIN_PASSWORD) await ensureUser(process.env.ADMIN_EMAIL.toLowerCase(), process.env.ADMIN_PASSWORD, 'admin');
    if (process.env.OFFICER_EMAIL && process.env.OFFICER_PASSWORD) await ensureUser(process.env.OFFICER_EMAIL.toLowerCase(), process.env.OFFICER_PASSWORD, 'placement_officer');
    // Existing student records are not automatically login-enabled. A student becomes an authenticated user only after registration creates a password.
    // This keeps the rule strict: registered users only.


    console.log("Database initialized successfully.");
}

app.get("/", (req, res) => {
    if (fs.existsSync(frontendIndex)) return res.sendFile(frontendIndex);
    res.status(200).send("<h1>CampusHire backend is running.</h1>");
});

app.post("/api/auth/register", async (req, res) => {
    if(!dbReady || !pool) return res.status(503).json({message:"MySQL database is not ready. Start MySQL and try again."});
    const conn = await pool.getConnection();
    try {
        const { name, roll_number, email, branch, cgpa, backlogs, skills, password } = req.body || {};
        const n=String(name||'').trim(), r=String(roll_number||'').trim(), e=String(email||'').trim().toLowerCase(), b=String(branch||'').trim(), s=String(skills||'').trim(), p=String(password||'');
        const c=Number(cgpa), bl=Number(backlogs);
        if(!n||!r||!e||!b||!s||!p) return res.status(400).json({message:'Please complete all registration fields.'});
        if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) return res.status(400).json({message:'Please enter a valid college email address.'});
        if(p.length<8) return res.status(400).json({message:'Password must contain at least 8 characters.'});
        if(!Number.isFinite(c)||c<0||c>10) return res.status(400).json({message:'CGPA must be between 0 and 10.'});
        if(!Number.isInteger(bl)||bl<0) return res.status(400).json({message:'Backlogs must be a non-negative whole number.'});
        await conn.beginTransaction();
        const [[emailStudent]] = await conn.query('SELECT id FROM students WHERE LOWER(email)=? LIMIT 1',[e]);
        const [[rollStudent]] = await conn.query('SELECT id FROM students WHERE LOWER(roll_number)=LOWER(?) LIMIT 1',[r]);
        if(emailStudent && rollStudent && Number(emailStudent.id)!==Number(rollStudent.id)) { await conn.rollback(); return res.status(409).json({message:'That email and roll number belong to different student records.'}); }
        let studentId=emailStudent?.id||rollStudent?.id||null;
        if(studentId){
            await conn.query('UPDATE students SET name=?,roll_number=?,email=?,branch=?,cgpa=?,backlogs=?,skills=? WHERE id=?',[n,r,e,b,c,bl,s,studentId]);
        }else{
            const [sr]=await conn.query('INSERT INTO students (name,roll_number,email,branch,cgpa,backlogs,skills) VALUES (?,?,?,?,?,?,?)',[n,r,e,b,c,bl,s]);
            studentId=sr.insertId;
        }
        const [[existingUser]] = await conn.query('SELECT id,role FROM users WHERE student_id=? OR LOWER(username)=? LIMIT 1',[studentId,e]);
        if(existingUser && existingUser.role!=='student'){ await conn.rollback(); return res.status(409).json({message:'This email is already assigned to a non-student account.'}); }
        if(existingUser){
            await conn.query("UPDATE users SET username=?,password_hash=?,role='student',student_id=?,auth_provider='local',google_sub=NULL WHERE id=?",[e,hashPassword(p),studentId,existingUser.id]);
        }else{
            await conn.query("INSERT INTO users (username,password_hash,role,student_id,auth_provider) VALUES (?,?,?,?, 'local')",[e,hashPassword(p),'student',studentId]);
        }
        await conn.commit();
        const [[student]] = await pool.query('SELECT id,name,roll_number,email,branch,cgpa,backlogs,skills FROM students WHERE id=?',[studentId]);
        const [[user]] = await pool.query('SELECT id,username,role,student_id FROM users WHERE student_id=? LIMIT 1',[studentId]);
        const profile={id:user.id,username:user.username,role:user.role,studentId:user.student_id,student};
        const token=createToken(profile);
        res.status(201).json({message:'Registration successful. Your CampusHire account is ready.',token,user:profile});
    } catch(error){ try{await conn.rollback();}catch{} if(error.code==='ER_DUP_ENTRY') return res.status(409).json({message:'An account with that email or roll number already exists.'}); sendError(res,error); }
    finally{conn.release();}
});

app.post("/api/auth/login", async (req, res) => {
    if(!dbReady || !pool) return res.status(503).json({message:"MySQL database is not ready. Start MySQL and try again."});
    try {
        const role = String(req.body?.role || "").trim();
        const username = String(req.body?.username || req.body?.email || "").trim().toLowerCase();
        const password = String(req.body?.password || "");
        if (!['admin','placement_officer','student'].includes(role) || !username || !password) {
            return res.status(400).json({ message: "Select a role and enter both email and password." });
        }

        // Admin and Placement Officer credentials are authoritative from .env.
        // This prevents stale rows from an older database from blocking a valid configured login.
        const configuredEmail = role === 'admin' ? String(process.env.ADMIN_EMAIL || '').trim().toLowerCase() : String(process.env.OFFICER_EMAIL || '').trim().toLowerCase();
        const configuredPassword = role === 'admin' ? String(process.env.ADMIN_PASSWORD || '') : String(process.env.OFFICER_PASSWORD || '');
        if (role !== 'student' && configuredEmail && username === configuredEmail && password === configuredPassword) {
            await ensureUser(configuredEmail, configuredPassword, role);
        }

        const [rows] = await pool.query(
            "SELECT id,username,password_hash,role,student_id,auth_provider FROM users WHERE LOWER(username)=? AND role=? LIMIT 1",
            [username, role]
        );
        if (!rows.length) {
            if (role === 'student') {
                const [[student]] = await pool.query("SELECT id,name,email FROM students WHERE LOWER(email)=? LIMIT 1", [username]);
                if (student) return res.status(401).json({ message: "This student exists in the database but is not registered for login yet. Use 'New Student? Register' and create a password first." });
            }
            return res.status(401).json({ message: "No CampusHire account exists for this email and role." });
        }
        if (!rows[0].password_hash || !verifyPassword(password, rows[0].password_hash)) {
            return res.status(401).json({ message: "Incorrect password. Use the password created during registration, or the configured admin/officer password." });
        }
        const user = rows[0];
        let profile = { id: user.id, username: user.username, role: user.role, studentId: user.student_id };
        if (user.student_id) {
            const [[student]] = await pool.query("SELECT id,name,roll_number,email,branch,cgpa,backlogs,skills FROM students WHERE id=?", [user.student_id]);
            profile.student = student || null;
        }
        const token = createToken(profile);
        if (role === 'student' && profile.studentId) {
            // Check and send any next-day application/interview reminders at student login.
            // Email delivery is independent from authentication; SMTP failure never blocks login.
            sendNextDayReminderEmails(profile.studentId).catch(err => console.warn('Student reminder check failed:', err.message));
        }
        res.json({ token, user: profile });
    } catch (e) { sendError(res, e); }
});

app.post("/api/student/reminders/check", auth(["student"]), async (req, res) => {
    try {
        await sendNextDayReminderEmails(req.user.studentId);
        const tomorrow = new Date(); tomorrow.setDate(tomorrow.getDate() + 1);
        const iso = tomorrow.toISOString().slice(0,10);
        const [rows] = await pool.query(`
            SELECT 'APPLICATION_DEADLINE' type,c.name company_name,d.role,d.application_deadline event_date
            FROM applications a JOIN drives d ON d.id=a.drive_id JOIN companies c ON c.id=d.company_id
            WHERE a.student_id=? AND d.application_deadline=? AND a.status NOT IN ('rejected')
            UNION ALL
            SELECT 'INTERVIEW' type,c.name company_name,d.role,i.interview_date event_date
            FROM interviews i JOIN applications a ON a.id=i.application_id JOIN drives d ON d.id=a.drive_id JOIN companies c ON c.id=d.company_id
            WHERE a.student_id=? AND i.interview_date=? AND i.status='scheduled'
            ORDER BY event_date`, [req.user.studentId, iso, req.user.studentId, iso]);
        res.json({date: iso, reminders: rows});
    } catch (e) { sendError(res, e, 'Could not check reminders.'); }
});

app.get("/api/auth/me", auth(), async (req, res) => {
    if(!dbReady || !pool) return res.status(503).json({message:"MySQL database is not ready. Start MySQL and try again."});
    try {
        const user = { ...req.user };
        if (user.studentId) {
            const [[student]] = await pool.query("SELECT id,name,roll_number,email,branch,cgpa,backlogs,skills FROM students WHERE id=?", [user.studentId]);
            user.student = student || null;
        }
        res.json({ user });
    } catch (e) { sendError(res, e); }
});

app.post("/api/auth/change-password", auth(), async (req, res) => {
    if(!dbReady || !pool) return res.status(503).json({message:"MySQL database is not ready. Start MySQL and try again."});
    try {
        const current = String(req.body?.currentPassword || "");
        const nextPassword = String(req.body?.newPassword || "");
        if (nextPassword.length < 6) return res.status(400).json({ message: "New password must contain at least 6 characters." });
        const [[row]] = await pool.query("SELECT password_hash FROM users WHERE id=?", [req.user.id]);
        if (!row || !verifyPassword(current, row.password_hash)) return res.status(400).json({ message: "Current password is incorrect." });
        await pool.query("UPDATE users SET password_hash=? WHERE id=?", [hashPassword(nextPassword), req.user.id]);
        res.json({ message: "Password changed successfully." });
    } catch (e) { sendError(res, e); }
});

app.get("/api/health", async (req, res) => {
    try {
        await pool.query("SELECT 1");
        res.json({ status: "ok", database: dbConfig.database, host: dbConfig.host, port: dbConfig.port });
    } catch (error) { sendError(res, error); }
});

app.get("/api/dashboard", auth(["admin","placement_officer"]), async (req, res) => {
    try {
        const [[students]] = await pool.query("SELECT COUNT(*) AS totalStudents FROM students");
        const [[companies]] = await pool.query("SELECT COUNT(*) AS activeCompanies FROM companies");
        const [[offers]] = await pool.query("SELECT COUNT(*) AS offersReceived FROM applications WHERE status IN ('selected','offer_issued')");
        const [[interviewCount]] = await pool.query("SELECT COUNT(DISTINCT application_id) AS total FROM interviews WHERE status <> 'cancelled'");
        const [[packageStats]] = await pool.query("SELECT COALESCE(AVG(c.package_lpa),0) AS averagePackage, COALESCE(MAX(c.package_lpa),0) AS highestPackage FROM applications a JOIN drives d ON d.id=a.drive_id JOIN companies c ON c.id=d.company_id WHERE a.status IN ('selected','offer_issued')");
        const [drives] = await pool.query(`SELECT d.id,c.name company_name,c.industry,d.role,d.drive_date,d.venue,d.min_cgpa,d.eligible_branches,d.status FROM drives d JOIN companies c ON c.id=d.company_id WHERE d.drive_date >= CURDATE() AND d.status <> 'cancelled' ORDER BY d.drive_date LIMIT 4`);
        const [funnel] = await pool.query(`SELECT COUNT(*) applications, SUM(status <> 'rejected') eligible, SUM(status IN ('shortlisted','selected','offer_issued')) shortlisted, SUM(status IN ('selected','offer_issued')) selected FROM applications`);
        const [departments] = await pool.query(`SELECT s.branch, COUNT(*) total, SUM(a.status IN ('selected','offer_issued')) placed FROM students s LEFT JOIN applications a ON a.student_id=s.id GROUP BY s.branch ORDER BY total DESC`);
        res.json({
            totalStudents: Number(students.totalStudents),
            activeCompanies: Number(companies.activeCompanies),
            offersReceived: Number(offers.offersReceived),
            averagePackage: Number(packageStats.averagePackage),
            highestPackage: Number(packageStats.highestPackage),
            upcomingDrives: drives,
            funnel: { applications: Number(funnel[0].applications || 0), eligible: Number(funnel[0].eligible || 0), shortlisted: Number(funnel[0].shortlisted || 0), interview: Number(interviewCount.total || 0), selected: Number(funnel[0].selected || 0) },
            departments
        });
    } catch (error) { sendError(res, error); }
});

app.get("/api/students", auth(["admin","placement_officer"]), async (req, res) => {
    try { const [rows] = await pool.query("SELECT id,name,roll_number,email,branch,cgpa,backlogs,skills FROM students ORDER BY id DESC"); res.json(rows); }
    catch (error) { sendError(res, error); }
});

app.post("/api/students", auth(["admin","placement_officer"]), async (req, res) => {
    try {
        const { name, roll_number, email, branch, cgpa, backlogs, skills } = req.body;
        const n = String(name || '').trim(), r = String(roll_number || '').trim(), e = String(email || '').trim().toLowerCase(), b = String(branch || '').trim(), s = String(skills || '').trim();
        const c = Number(cgpa), bl = Number(backlogs);
        if (!n || !r || !e || !b || !s) return res.status(400).json({ message: "All student fields are required." });
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) return res.status(400).json({ message: "Please enter a valid email address." });
        if (!Number.isFinite(c) || c < 0 || c > 10) return res.status(400).json({ message: "CGPA must be between 0 and 10." });
        if (!Number.isInteger(bl) || bl < 0) return res.status(400).json({ message: "Backlogs must be a non-negative whole number." });
        const [result] = await pool.query("INSERT INTO students (name,roll_number,email,branch,cgpa,backlogs,skills) VALUES (?,?,?,?,?,?,?)", [n,r,e,b,c,bl,s]);
        await ensureUser(e, "", "student", result.insertId);
        const [rows] = await pool.query("SELECT id,name,roll_number,email,branch,cgpa,backlogs,skills FROM students WHERE id=?", [result.insertId]);
        res.status(201).json(rows[0]);
    } catch (error) { if (error.code === 'ER_DUP_ENTRY') return res.status(409).json({ message: 'That roll number already exists.' }); sendError(res, error); }
});

app.patch("/api/students/:id", auth(["admin","placement_officer"]), async (req, res) => {
    try {
        const { name, roll_number, email, branch, cgpa, backlogs, skills, update_note } = req.body || {};
        const n=String(name||'').trim(), r=String(roll_number||'').trim(), e=String(email||'').trim().toLowerCase(), b=String(branch||'').trim(), s=String(skills||'').trim();
        const c=Number(cgpa), bl=Number(backlogs);
        if(!n||!r||!e||!b||!s) return res.status(400).json({message:'All student fields are required.'});
        if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) return res.status(400).json({message:'Please enter a valid email address.'});
        if(!Number.isFinite(c)||c<0||c>10) return res.status(400).json({message:'CGPA must be between 0 and 10.'});
        if(!Number.isInteger(bl)||bl<0) return res.status(400).json({message:'Backlogs must be a non-negative whole number.'});
        await pool.query("UPDATE students SET name=?,roll_number=?,email=?,branch=?,cgpa=?,backlogs=?,skills=? WHERE id=?",[n,r,e,b,c,bl,s,req.params.id]);
        if(String(update_note||'').trim()) await pool.query("INSERT INTO student_updates (student_id,note,created_by) VALUES (?,?,?)",[req.params.id,String(update_note).trim(),req.user.username]);
        const [rows]=await pool.query("SELECT id,name,roll_number,email,branch,cgpa,backlogs,skills FROM students WHERE id=?",[req.params.id]);
        if(!rows.length) return res.status(404).json({message:'Student not found.'});
        // Keep the registered email synchronized so the student always signs in with the current email.
        await pool.query("UPDATE users SET username=? WHERE student_id=?",[e,req.params.id]);
        res.json(rows[0]);
    } catch(error){ if(error.code==='ER_DUP_ENTRY')return res.status(409).json({message:'That roll number already exists.'}); sendError(res,error); }
});

app.get("/api/students/export", auth(["admin","placement_officer"]), async (req,res)=>{
    try{
        const [rows]=await pool.query("SELECT name,roll_number,email,branch,cgpa,backlogs,skills FROM students ORDER BY id ASC");
        const esc=v=>String(v??'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/\"/g,'&quot;');
        const html=`<html><head><meta charset="UTF-8"></head><body><table border="1"><tr><th>Name</th><th>Roll Number</th><th>Email</th><th>Branch</th><th>CGPA</th><th>Backlogs</th><th>Skills</th></tr>${rows.map(s=>`<tr><td>${esc(s.name)}</td><td>${esc(s.roll_number)}</td><td>${esc(s.email)}</td><td>${esc(s.branch)}</td><td>${esc(s.cgpa)}</td><td>${esc(s.backlogs)}</td><td>${esc(s.skills)}</td></tr>`).join('')}</table></body></html>`;
        res.setHeader('Content-Type','application/vnd.ms-excel; charset=utf-8');
        res.setHeader('Content-Disposition','attachment; filename="CampusHire-Students.xls"');
        res.send(html);
    }catch(e){sendError(res,e);}
});

app.get("/api/auth/status", async (req,res)=>{
    try{
        const [[counts]] = await pool.query("SELECT COUNT(*) AS registered_students FROM users WHERE role='student' AND password_hash IS NOT NULL");
        const [[studentRows]] = await pool.query("SELECT COUNT(*) AS total_students FROM students");
        res.json({
            database: dbConfig.database,
            adminConfigured: Boolean(process.env.ADMIN_EMAIL && process.env.ADMIN_PASSWORD),
            officerConfigured: Boolean(process.env.OFFICER_EMAIL && process.env.OFFICER_PASSWORD),
            totalStudents: Number(studentRows.total_students||0),
            registeredStudents: Number(counts.registered_students||0)
        });
    }catch(e){sendError(res,e);}
});

app.delete("/api/students/:id", auth(["admin","placement_officer"]), async (req, res) => {
    try { const [result] = await pool.query("DELETE FROM students WHERE id=?", [req.params.id]); if (!result.affectedRows) return res.status(404).json({message:'Student not found.'}); res.json({message:'Student deleted successfully.'}); }
    catch (error) { sendError(res, error); }
});

app.get("/api/student/portal", auth(["student"]), async(req,res)=>{
    try{
        const studentId=req.user.studentId;
        const [[student]]=await pool.query(
            "SELECT id,name,roll_number,email,branch,cgpa,backlogs,skills FROM students WHERE id=?",
            [studentId]
        );
        if(!student) return res.status(404).json({message:'Student profile not found.'});

        const [drives]=await pool.query(`
            SELECT d.id,d.role,d.drive_date,d.application_deadline,d.venue,d.min_cgpa,d.eligible_branches,d.status,
                   c.name company_name,c.industry,c.positions,c.package_lpa,c.website,
                   CASE WHEN a.id IS NULL THEN 0 ELSE 1 END applied,
                   a.status application_status
            FROM drives d
            JOIN companies c ON c.id=d.company_id
            LEFT JOIN applications a ON a.drive_id=d.id AND a.student_id=?
            WHERE d.status='open' AND d.drive_date>=CURDATE()
            ORDER BY d.drive_date
        `,[studentId]);

        const [applications]=await pool.query(`
            SELECT a.id,a.status,a.applied_at,d.role,d.drive_date,c.name company_name,c.package_lpa
            FROM applications a
            JOIN drives d ON d.id=a.drive_id
            JOIN companies c ON c.id=d.company_id
            WHERE a.student_id=?
            ORDER BY a.id DESC
        `,[studentId]);

        const [interviews]=await pool.query(`
            SELECT i.id,i.round_type,i.interview_date,i.interview_time,i.mode,i.status,
                   c.name company_name,d.role
            FROM interviews i
            JOIN applications a ON a.id=i.application_id
            JOIN drives d ON d.id=a.drive_id
            JOIN companies c ON c.id=d.company_id
            WHERE a.student_id=?
            ORDER BY i.interview_date,i.interview_time
        `,[studentId]);

        const [updates]=await pool.query(
            "SELECT note,created_by,created_at FROM student_updates WHERE student_id=? ORDER BY id DESC LIMIT 20",
            [studentId]
        );

        const [[stats]]=await pool.query(`
            SELECT
                COUNT(*) applications,
                COALESCE(SUM(status IN ('selected','offer_issued')),0) offers,
                COALESCE(SUM(status='shortlisted'),0) shortlisted
            FROM applications
            WHERE student_id=?
        `,[studentId]);

        /* Dynamic student intelligence:
           These values are calculated from the same placement data used by the
           admin dashboard, so they change automatically when drives/criteria
           or applications are changed. */
        const [criteriaRows]=await pool.query(`
            SELECT cr.company_id,cr.role,cr.min_cgpa,cr.max_backlogs,
                   cr.eligible_branches,cr.required_skills,
                   c.name company_name,c.industry,c.package_lpa,c.website,
                   COALESCE((
                       SELECT COUNT(*)
                       FROM drives d2
                       WHERE d2.company_id=cr.company_id
                         AND d2.status IN ('open','upcoming')
                         AND d2.drive_date>=CURDATE()
                   ),0) upcoming_drives
            FROM criteria cr
            JOIN companies c ON c.id=cr.company_id
            ORDER BY c.package_lpa DESC,c.name ASC
        `);

        const normalizeSkill = value => String(value||'')
            .trim()
            .toLowerCase()
            .replace(/\s+/g,' ');

        const currentSkills = String(student.skills||'')
            .split(',')
            .map(normalizeSkill)
            .filter(Boolean);

        const branchMatches = branchesText => {
            const branches = String(branchesText||'All Branches')
                .split(',')
                .map(x=>normalizeSkill(x));
            return branches[0]==='all branches' || branches.includes(normalizeSkill(student.branch));
        };

        const eligibleCriteria = criteriaRows.filter(row =>
            Number(student.cgpa) >= Number(row.min_cgpa) &&
            Number(student.backlogs) <= Number(row.max_backlogs) &&
            branchMatches(row.eligible_branches)
        );

        const skillDemandMap = new Map();
        criteriaRows.forEach(row=>{
            String(row.required_skills||'')
                .split(',')
                .map(x=>x.trim())
                .filter(Boolean)
                .forEach(skill=>{
                    const key=normalizeSkill(skill);
                    if(!skillDemandMap.has(key)) skillDemandMap.set(key,{skill,companies:[],count:0});
                    const item=skillDemandMap.get(key);
                    item.count++;
                    if(!item.companies.includes(row.company_name)) item.companies.push(row.company_name);
                });
        });

        const eligibleDemandMap = new Map();
        eligibleCriteria.forEach(row=>{
            String(row.required_skills||'')
                .split(',')
                .map(x=>x.trim())
                .filter(Boolean)
                .forEach(skill=>{
                    const key=normalizeSkill(skill);
                    if(!eligibleDemandMap.has(key)) eligibleDemandMap.set(key,{skill,companies:[],count:0});
                    const item=eligibleDemandMap.get(key);
                    item.count++;
                    if(!item.companies.includes(row.company_name)) item.companies.push(row.company_name);
                });
        });

        const skillGap = [...eligibleDemandMap.values()]
            .filter(item=>!currentSkills.includes(normalizeSkill(item.skill)))
            .sort((a,b)=>b.count-a.count || a.skill.localeCompare(b.skill))
            .slice(0,6)
            .map(item=>({...item,priority:item.count>=2?'High':'Recommended'}));

        const topDemandedSkills = [...skillDemandMap.values()]
            .sort((a,b)=>b.count-a.count || a.skill.localeCompare(b.skill))
            .slice(0,7);

        const recommendedCompanies = eligibleCriteria
            .sort((a,b)=>Number(b.package_lpa)-Number(a.package_lpa))
            .slice(0,5)
            .map(row=>({
                company_id:row.company_id,
                company_name:row.company_name,
                industry:row.industry,
                role:row.role,
                package_lpa:Number(row.package_lpa),
                required_skills:String(row.required_skills||'').split(',').map(x=>x.trim()).filter(Boolean),
                upcoming_drives:Number(row.upcoming_drives)
            }));

        const companyMap = new Map();
        criteriaRows.forEach(row=>{
            if(!companyMap.has(row.company_id)){
                companyMap.set(row.company_id,{
                    company_id:row.company_id,
                    company_name:row.company_name,
                    industry:row.industry,
                    package_lpa:Number(row.package_lpa),
                    website:row.website,
                    required_skills:new Set(),
                    upcoming_drives:Number(row.upcoming_drives)
                });
            }
            const item=companyMap.get(row.company_id);
            String(row.required_skills||'').split(',').map(x=>x.trim()).filter(Boolean)
                .forEach(skill=>item.required_skills.add(skill));
        });

        const mainCompanies=[...companyMap.values()]
            .sort((a,b)=>Number(b.upcoming_drives)-Number(a.upcoming_drives) || b.package_lpa-a.package_lpa)
            .slice(0,6)
            .map(item=>({...item,required_skills:[...item.required_skills].slice(0,5)}));

        const profileFields=[
            student.name,student.roll_number,student.email,student.branch,
            student.cgpa!==null && student.cgpa!==undefined,student.skills
        ];
        const profileCompletion=Math.round(profileFields.filter(Boolean).length/profileFields.length*100);
        const interviewCount=interviews.length;
        const applicationCount=Number(stats.applications||0);
        const shortlistedCount=Number(stats.shortlisted||0);
        const offerCount=Number(stats.offers||0);

        /* Readiness is intentionally explainable rather than a fake AI score. */
        const readinessScore=Math.min(100,Math.round(
            profileCompletion*0.20 +
            Math.min(applicationCount,5)/5*20 +
            Math.min(shortlistedCount,3)/3*20 +
            Math.min(interviewCount,3)/3*20 +
            Math.min(offerCount,1)*20
        ));

        let nextMilestone='Apply to a suitable open drive';
        if(profileCompletion<100) nextMilestone='Complete your placement profile';
        else if(applicationCount===0) nextMilestone='Submit your first placement application';
        else if(shortlistedCount===0) nextMilestone='Prepare to convert an application into a shortlist';
        else if(interviewCount===0) nextMilestone='Prepare for your first interview';
        else if(offerCount===0) nextMilestone='Focus on converting interviews into an offer';
        else nextMilestone='Maintain momentum and target higher packages';

        res.json({
            student,
            drives,
            applications,
            interviews,
            updates,
            stats:{
                applications:applicationCount,
                offers:offerCount,
                shortlisted:shortlistedCount
            },
            insights:{
                readinessScore,
                profileCompletion,
                currentSkillCount:currentSkills.length,
                nextMilestone,
                skillGap,
                topDemandedSkills,
                recommendedCompanies,
                mainCompanies
            }
        });
    }catch(e){sendError(res,e);}
});

app.post("/api/student/apply/:driveId", auth(["student"]), async(req,res)=>{
    try{
        const driveId=Number(req.params.driveId), studentId=req.user.studentId;
        const [[student]]=await pool.query("SELECT cgpa,backlogs,branch FROM students WHERE id=?",[studentId]);
        const [[drive]]=await pool.query("SELECT id,min_cgpa,eligible_branches,status,drive_date FROM drives WHERE id=?",[driveId]);
        if(!student||!drive)return res.status(404).json({message:'Student or placement drive not found.'});
        if(drive.status!=='open')return res.status(400).json({message:'Applications are not open for this drive.'});
        const branches=String(drive.eligible_branches||'All Branches').split(',').map(x=>x.trim().toLowerCase());
        if(Number(student.cgpa)<Number(drive.min_cgpa)||Number(student.backlogs)>1||(branches[0]!=='all branches'&&!branches.includes(String(student.branch).toLowerCase()))) return res.status(400).json({message:'You are not eligible for this placement drive.'});
        await pool.query("INSERT INTO applications (student_id,drive_id,status) VALUES (?,?,?)",[studentId,driveId,'under_review']);
        res.status(201).json({message:'Application submitted successfully.'});
    }catch(e){if(e.code==='ER_DUP_ENTRY')return res.status(409).json({message:'You already applied for this company drive.'});sendError(res,e);}
});

function normalizeSkillValue(value){
    return String(value||'').trim().toLowerCase().replace(/\s+/g,' ');
}

async function getStudentSkillGap(studentId, requestedRole = ''){
    const [[student]] = await pool.query("SELECT id,name,branch,cgpa,backlogs,skills FROM students WHERE id=?",[studentId]);
    if(!student) return null;
    const [criteriaRows] = await pool.query(`
        SELECT cr.company_id,cr.role,cr.min_cgpa,cr.max_backlogs,cr.eligible_branches,cr.required_skills,
               c.name company_name,c.package_lpa
        FROM criteria cr JOIN companies c ON c.id=cr.company_id
        ORDER BY c.package_lpa DESC,c.name
    `);
    const roleFilter=normalizeSkillValue(requestedRole);
    const target=criteriaRows.find(r=>normalizeSkillValue(r.role)===roleFilter) || criteriaRows[0] || null;
    if(!target) return {student,currentSkills:[],targetRole:'',requiredSkills:[],matchedSkills:[],missingSkills:[],skillMatch:0};
    const currentSkills=String(student.skills||'').split(',').map(normalizeSkillValue).filter(Boolean);
    const requiredSkills=String(target.required_skills||'').split(',').map(x=>x.trim()).filter(Boolean);
    const matchedSkills=requiredSkills.filter(skill=>currentSkills.includes(normalizeSkillValue(skill)));
    const missingSkills=requiredSkills.filter(skill=>!currentSkills.includes(normalizeSkillValue(skill)));
    const skillMatch=requiredSkills.length?Math.round(matchedSkills.length/requiredSkills.length*100):100;
    const allDemand=new Map();
    criteriaRows.forEach(row=>String(row.required_skills||'').split(',').map(x=>x.trim()).filter(Boolean).forEach(skill=>{
        const key=normalizeSkillValue(skill); allDemand.set(key,(allDemand.get(key)||0)+1);
    }));
    const conceptMap={Java:'OOP, Collections, Exception Handling',SQL:'Joins, Aggregation, Subqueries',DSA:'Arrays, Hashing, Trees, Time & Space Complexity',Python:'Data Structures, OOP, Problem Solving',React:'Components, State, Props, Hooks',AWS:'IAM, EC2, S3, VPC & Cloud Fundamentals',Linux:'Processes, Shell, Networking, Permissions',Docker:'Images, Containers, Networking, Volumes',JavaScript:'ES6, DOM, Async/Await, APIs',HTML:'Semantic HTML, Forms, Accessibility',CSS:'Box Model, Flexbox, Grid, Responsive Design'};
    const practiceMap={Java:'HackerRank Java + one small OOP project',SQL:'SQLBolt / HackerRank SQL + daily query practice',DSA:'LeetCode / HackerRank DSA + timed problem sets',Python:'HackerRank Python + one automation/data mini-project',React:'React docs + build a CRUD mini-project',AWS:'AWS Skill Builder + deploy one small service',Linux:'OverTheWire / Linux terminal + shell exercises',Docker:'Docker Docs + containerize one project',JavaScript:'MDN + build API/DOM exercises',HTML:'MDN + rebuild one accessible form/page',CSS:'MDN + recreate one responsive UI'};
    const demanders=new Map();
    criteriaRows.forEach(row=>String(row.required_skills||'').split(',').map(x=>x.trim()).filter(Boolean).forEach(req=>{
        if(normalizeSkillValue(req)!==normalizeSkillValue(target.required_skills?.split(',')[0]||req) && !requiredSkills.some(x=>normalizeSkillValue(x)===normalizeSkillValue(req))){}
        const key=normalizeSkillValue(req); if(!demanders.has(key)) demanders.set(key,[]); if(!demanders.get(key).includes(row.company_name)) demanders.get(key).push(row.company_name);
    }));
    const details=missingSkills.map(skill=>{
        const companies=demanders.get(normalizeSkillValue(skill))||[target.company_name];
        const demandCount=companies.length;
        return {
            skill,
            priority:demandCount>=2?'HIGH':'MEDIUM',
            demandCount,
            companies,
            mostExpectedBy:companies.slice(0,4),
            concept:conceptMap[skill]||`${skill} fundamentals, problem solving and interview application`,
            practice:practiceMap[skill]||`${skill} documentation + HackerRank/LeetCode-style practice`,
            why:`${target.company_name} expects ${skill} for ${target.role}; ${demandCount} current company criteria list this skill.`,
            focus:`Spend more time on ${skill} because it is a recurring requirement. Learn the core concepts, solve interview questions and build one practical example.`,
            preparation:`Concepts: ${conceptMap[skill]||'core fundamentals and interview application'}. Work here: ${practiceMap[skill]||`${skill} documentation + HackerRank/LeetCode-style practice`}. Finish with one practical mini-project and 5 interview questions.`
        };
    });
    return {student,currentSkills,targetRole:target.role,companyName:target.company_name,packageLpa:Number(target.package_lpa||0),requiredSkills,matchedSkills,missingSkills,skillMatch,details,companyExpectations:criteriaRows.map(r=>({companyName:r.company_name,role:r.role,requiredSkills:String(r.required_skills||'').split(',').map(x=>x.trim()).filter(Boolean),packageLpa:Number(r.package_lpa||0)})),allRoles:[...new Set(criteriaRows.map(r=>r.role))]};
}

app.get("/api/student/skill-gap", auth(["student"]), async(req,res)=>{
    try{const data=await getStudentSkillGap(req.user.studentId,req.query.role||''); if(!data)return res.status(404).json({message:'Student not found.'}); res.json(data);}catch(e){sendError(res,e);}
});

app.get("/api/student/preparation", auth(["student"]), async(req,res)=>{
    try{
        const [rows]=await pool.query(`SELECT id,target_role,category,title,description,priority,estimated_minutes,status,due_date FROM student_action_items WHERE student_id=? ORDER BY FIELD(priority,'CRITICAL','HIGH','MEDIUM','LOW'), status='COMPLETED', COALESCE(due_date,'9999-12-31'), id`,[req.user.studentId]);
        res.json(rows);
    }catch(e){sendError(res,e);}
});

app.post("/api/student/preparation/generate", auth(["student"]), async(req,res)=>{
    try{
        const gap=await getStudentSkillGap(req.user.studentId,req.body?.role||'');
        if(!gap)return res.status(404).json({message:'Student not found.'});
        const tasks=[];
        gap.details.forEach((item,index)=>tasks.push({target_role:gap.targetRole,category:'SKILL GAP',title:`Learn ${item.skill}`,description:item.preparation,priority:item.priority,estimated_minutes:item.priority==='HIGH'?60:45}));
        tasks.push({target_role:gap.targetRole,category:'PRACTICE',title:'Practice coding problems',description:`Solve 5 interview-style problems related to ${gap.targetRole}.`,priority:gap.missingSkills.length?'HIGH':'MEDIUM',estimated_minutes:60});
        tasks.push({target_role:gap.targetRole,category:'APTITUDE',title:'Practice aptitude',description:'Complete quantitative, logical reasoning and verbal aptitude practice.',priority:'MEDIUM',estimated_minutes:45});
        tasks.push({target_role:gap.targetRole,category:'INTERVIEW',title:'Prepare technical interview questions',description:`Prepare core technical questions for ${gap.targetRole} and explain your projects clearly.`,priority:'MEDIUM',estimated_minutes:45});
        if(gap.details.length) tasks.push({target_role:gap.targetRole,category:'MOCK TEST',title:'Attempt a skill-gap mock set',description:`Attempt 5 mock questions focused on ${gap.details[0].skill} (${gap.details[0].concept}). Review every wrong answer and repeat the set after two days.`,priority:'HIGH',estimated_minutes:30});
        for(const task of tasks){
            await pool.query(`INSERT INTO student_action_items (student_id,target_role,category,title,description,priority,estimated_minutes) VALUES (?,?,?,?,?,?,?) ON DUPLICATE KEY UPDATE target_role=VALUES(target_role),description=VALUES(description),priority=VALUES(priority),estimated_minutes=VALUES(estimated_minutes)`,[req.user.studentId,task.target_role,task.category,task.title,task.description,task.priority,task.estimated_minutes]);
        }
        const [rows]=await pool.query(`SELECT id,target_role,category,title,description,priority,estimated_minutes,status,due_date FROM student_action_items WHERE student_id=? ORDER BY FIELD(priority,'CRITICAL','HIGH','MEDIUM','LOW'), status='COMPLETED', COALESCE(due_date,'9999-12-31'), id`,[req.user.studentId]);
        res.json(rows);
    }catch(e){sendError(res,e);}
});

app.patch("/api/student/preparation/:id", auth(["student"]), async(req,res)=>{
    try{
        const status=String(req.body?.status||'').toUpperCase();
        if(!['PENDING','IN_PROGRESS','COMPLETED'].includes(status))return res.status(400).json({message:'Invalid preparation status.'});
        const [r]=await pool.query("UPDATE student_action_items SET status=? WHERE id=? AND student_id=?",[status,req.params.id,req.user.studentId]);
        if(!r.affectedRows)return res.status(404).json({message:'Preparation task not found.'});
        res.json({message:'Preparation task updated.'});
    }catch(e){sendError(res,e);}
});

app.get("/api/notifications", auth(), async(req,res)=>{
    try{
        const tomorrow=new Date(); tomorrow.setDate(tomorrow.getDate()+1); const iso=tomorrow.toISOString().slice(0,10);
        let rows=[];
        if(req.user.role==='student'){
            [rows]=await pool.query(`
                SELECT 'APPLICATION_DEADLINE' type,a.id reference_id,d.application_deadline event_date,
                       CONCAT(c.name,' application deadline') title,
                       CONCAT('Reminder: your ',d.role,' application for ',c.name,' closes tomorrow (',DATE_FORMAT(d.application_deadline,'%d %b %Y'),'). Complete any required steps today.') message
                FROM applications a JOIN drives d ON d.id=a.drive_id JOIN companies c ON c.id=d.company_id
                WHERE a.student_id=? AND d.application_deadline=? AND a.status NOT IN ('rejected')
                UNION ALL
                SELECT 'INTERVIEW' type,i.id reference_id,i.interview_date event_date,
                       CONCAT(c.name,' · ',i.round_type) title,
                       CONCAT('Reminder: your ',i.round_type,' for ',c.name,' is tomorrow at ',DATE_FORMAT(i.interview_time,'%h:%i %p'),'. Mode: ',i.mode,'.') message
                FROM interviews i JOIN applications a ON a.id=i.application_id JOIN drives d ON d.id=a.drive_id JOIN companies c ON c.id=d.company_id
                WHERE a.student_id=? AND i.interview_date=? AND i.status='scheduled'
                ORDER BY event_date`,[req.user.studentId,iso,req.user.studentId,iso]);
        }else{
            [rows]=await pool.query(`
                SELECT 'APPLICATION_DEADLINE' type,a.id reference_id,d.application_deadline event_date,
                       CONCAT(c.name,' · ',s.name) title,
                       CONCAT('Application deadline tomorrow for ',d.role,' at ',c.name,' — student: ',s.name,' (',s.roll_number,').') message
                FROM applications a JOIN students s ON s.id=a.student_id JOIN drives d ON d.id=a.drive_id JOIN companies c ON c.id=d.company_id
                WHERE d.application_deadline=? AND a.status NOT IN ('rejected')
                UNION ALL
                SELECT 'INTERVIEW' type,i.id reference_id,i.interview_date event_date,
                       CONCAT(c.name,' · ',s.name) title,
                       CONCAT('Interview tomorrow: ',i.round_type,' for ',s.name,' at ',c.name,' (',d.role,') · ',DATE_FORMAT(i.interview_time,'%h:%i %p'),'.') message
                FROM interviews i JOIN applications a ON a.id=i.application_id JOIN students s ON s.id=a.student_id JOIN drives d ON d.id=a.drive_id JOIN companies c ON c.id=d.company_id
                WHERE i.interview_date=? AND i.status='scheduled'
                ORDER BY event_date`,[iso,iso]);
        }
        res.json(rows);
    }catch(e){sendError(res,e);}
});

app.get("/api/student/mock-questions", auth(["student"]), async(req,res)=>{
    try{
        const skill=String(req.query.skill||'').trim();
        const requested=Math.min(Math.max(Number(req.query.limit||8),5),50);
        let rows=[];
        if(skill){[rows]=await pool.query(`SELECT id,skill,concept,question,difficulty,answer_hint,options_json FROM mock_questions WHERE LOWER(skill)=LOWER(?) AND options_json IS NOT NULL ORDER BY RAND() LIMIT ${requested}`,[skill]);}
        if(rows.length<5){[rows]=await pool.query(`SELECT id,skill,concept,question,difficulty,answer_hint,options_json FROM mock_questions WHERE options_json IS NOT NULL ORDER BY RAND() LIMIT ${requested}`);}
        res.json(rows.map(r=>({...r,options:JSON.parse(r.options_json||'{}')})));
    }catch(e){sendError(res,e);}
});

app.post("/api/student/mock-test/submit", auth(["student"]), async(req,res)=>{
    try{
        const answers=Array.isArray(req.body?.answers)?req.body.answers:[];
        if(!answers.length)return res.status(400).json({message:'Submit at least one answer.'});
        const ids=answers.map(a=>Number(a.questionId)).filter(Number.isInteger);
        const [rows]=await pool.query(`SELECT id,skill,concept,question,correct_option,explanation FROM mock_questions WHERE id IN (${ids.map(()=>'?').join(',')})`,ids);
        const byId=new Map(rows.map(r=>[Number(r.id),r]));
        let score=0; const results=answers.map(a=>{const q=byId.get(Number(a.questionId));const selected=String(a.option||'').toUpperCase();const correct=q?selected===q.correct_option:false;if(correct)score++;return {questionId:Number(a.questionId),selected,correct,correctOption:q?.correct_option||'',explanation:q?.explanation||''};});
        res.json({score,total:rows.length,percentage:rows.length?Math.round(score/rows.length*100):0,results});
    }catch(e){sendError(res,e);}
});

app.get("/api/admin/attention", auth(["admin","placement_officer"]), async(req,res)=>{
    try{
        const tomorrow=new Date(); tomorrow.setDate(tomorrow.getDate()+1); const iso=tomorrow.toISOString().slice(0,10);
        const [rows]=await pool.query(`
            SELECT 'APPLICATION_DEADLINE' type,s.id student_id,s.name student_name,s.roll_number,c.name company_name,d.role,d.application_deadline event_date,a.status
            FROM applications a JOIN students s ON s.id=a.student_id JOIN drives d ON d.id=a.drive_id JOIN companies c ON c.id=d.company_id
            WHERE d.application_deadline=? AND a.status NOT IN ('rejected')
            UNION ALL
            SELECT 'INTERVIEW' type,s.id student_id,s.name student_name,s.roll_number,c.name company_name,d.role,i.interview_date event_date,a.status
            FROM interviews i JOIN applications a ON a.id=i.application_id JOIN students s ON s.id=a.student_id JOIN drives d ON d.id=a.drive_id JOIN companies c ON c.id=d.company_id
            WHERE i.interview_date=? AND i.status='scheduled'
            ORDER BY event_date,student_name`,[iso,iso]);
        res.json(rows);
    }catch(e){sendError(res,e);}
});

app.get("/api/student/profile", auth(["student"]), async(req,res)=>{
    try{const [[student]]=await pool.query("SELECT id,name,roll_number,email,branch,cgpa,backlogs,skills FROM students WHERE id=?",[req.user.studentId]);res.json(student||{});}catch(e){sendError(res,e);}
});

app.get("/api/companies", auth(["admin","placement_officer"]), async (req, res) => {
    try { const [rows] = await pool.query("SELECT id,name,industry,positions,package_lpa,website FROM companies ORDER BY id DESC"); res.json(rows); }
    catch (error) { sendError(res, error); }
});

app.post("/api/companies", auth(["admin","placement_officer"]), async (req, res) => {
    try {
        const { name, industry, positions, package_lpa, website } = req.body;
        const n=String(name||'').trim(), i=String(industry||'').trim(), w=String(website||'').trim(), p=Number(positions), pkg=Number(package_lpa);
        let url; try { url = new URL(w); if (!['http:','https:'].includes(url.protocol)) throw new Error(); } catch { return res.status(400).json({message:'Please enter a valid website URL starting with http:// or https://'}); }
        if (!n || !i) return res.status(400).json({message:'Company name and industry are required.'});
        if (!Number.isInteger(p) || p < 1) return res.status(400).json({message:'Positions must be a positive whole number.'});
        if (!Number.isFinite(pkg) || pkg < 0) return res.status(400).json({message:'Package cannot be negative.'});
        const [result] = await pool.query("INSERT INTO companies (name,industry,positions,package_lpa,website) VALUES (?,?,?,?,?)", [n,i,p,pkg,url.toString()]);
        const [rows] = await pool.query("SELECT id,name,industry,positions,package_lpa,website FROM companies WHERE id=?", [result.insertId]);
        res.status(201).json(rows[0]);
    } catch (error) { if (error.code === 'ER_DUP_ENTRY') return res.status(409).json({message:'That company already exists.'}); sendError(res,error); }
});

app.delete("/api/companies/:id", auth(["admin","placement_officer"]), async (req,res)=>{
    try { const [result]=await pool.query("DELETE FROM companies WHERE id=?",[req.params.id]); if(!result.affectedRows) return res.status(404).json({message:'Company not found.'}); res.json({message:'Company deleted successfully.'}); }
    catch(error){ sendError(res,error); }
});

app.get("/api/drives", auth(["admin","placement_officer"]), async (req,res)=>{
    try { const [rows]=await pool.query(`SELECT d.id,d.company_id,c.name company_name,c.industry,d.role,d.drive_date,d.application_deadline,d.venue,d.min_cgpa,d.eligible_branches,d.status,COUNT(a.id) application_count FROM drives d JOIN companies c ON c.id=d.company_id LEFT JOIN applications a ON a.drive_id=d.id GROUP BY d.id ORDER BY d.drive_date ASC`); res.json(rows); }
    catch(error){ sendError(res,error); }
});

app.post("/api/drives", auth(["admin","placement_officer"]), async (req,res)=>{
    try {
        const { company_id, role, drive_date, application_deadline, venue, min_cgpa, eligible_branches, status }=req.body;
        const date=normalizeDate(drive_date), deadline=normalizeDate(application_deadline||drive_date), cgpa=Number(min_cgpa);
        if(!Number(company_id)||!String(role||'').trim()||!date||!deadline||!String(venue||'').trim()) return res.status(400).json({message:'Company, role, drive date, application deadline and venue are required.'});
        if(!Number.isFinite(cgpa)||cgpa<0||cgpa>10) return res.status(400).json({message:'Minimum CGPA must be between 0 and 10.'});
        const [result]=await pool.query("INSERT INTO drives (company_id,role,drive_date,application_deadline,venue,min_cgpa,eligible_branches,status) VALUES (?,?,?,?,?,?,?,?)",[company_id,String(role).trim(),date,deadline,String(venue).trim(),cgpa,String(eligible_branches||'All Branches').trim(),status||'upcoming']);
        const [rows]=await pool.query(`SELECT d.id,d.company_id,c.name company_name,d.role,d.drive_date,d.application_deadline,d.venue,d.min_cgpa,d.eligible_branches,d.status FROM drives d JOIN companies c ON c.id=d.company_id WHERE d.id=?`,[result.insertId]);
        res.status(201).json(rows[0]);
    } catch(error){ sendError(res,error); }
});

app.delete("/api/drives/:id", auth(["admin","placement_officer"]), async(req,res)=>{ try{const [r]=await pool.query("DELETE FROM drives WHERE id=?",[req.params.id]); if(!r.affectedRows)return res.status(404).json({message:'Drive not found.'}); res.json({message:'Drive deleted successfully.'});}catch(e){sendError(res,e);} });

app.get("/api/applications", auth(["admin","placement_officer"]), async(req,res)=>{
    try {
        const [rows]=await pool.query(`SELECT a.id,a.student_id,a.drive_id,s.name student_name,s.cgpa,s.backlogs,s.branch,c.id company_id,c.name company_name,d.role,d.min_cgpa,d.eligible_branches,a.status,a.applied_at FROM applications a JOIN students s ON s.id=a.student_id JOIN drives d ON d.id=a.drive_id JOIN companies c ON c.id=d.company_id ORDER BY a.id DESC`);
        res.json(rows);
    } catch(error){ sendError(res,error); }
});

app.post("/api/applications", auth(["admin","placement_officer"]), async(req,res)=>{
    try{
        const {student_id,drive_id,status='under_review'}=req.body;
        if(!Number(student_id)||!Number(drive_id))return res.status(400).json({message:'Student and drive are required.'});
        const [[student]]=await pool.query("SELECT cgpa,backlogs,branch FROM students WHERE id=?",[student_id]);
        const [[drive]]=await pool.query("SELECT min_cgpa,eligible_branches FROM drives WHERE id=?",[drive_id]);
        if(!student||!drive)return res.status(404).json({message:'Student or drive not found.'});
        const branches=String(drive.eligible_branches).split(',').map(x=>x.trim().toLowerCase());
        const branchOk=branches.includes('all branches')||branches.includes(String(student.branch).toLowerCase());
        if(Number(student.cgpa)<Number(drive.min_cgpa)||!branchOk||Number(student.backlogs)>1)return res.status(400).json({message:'Student does not meet the drive eligibility criteria.'});
        const [r]=await pool.query("INSERT INTO applications (student_id,drive_id,status) VALUES (?,?,?)",[student_id,drive_id,status]);
        await pool.query("INSERT INTO pipeline_candidates (application_id,stage) VALUES (?,?) ON DUPLICATE KEY UPDATE stage=VALUES(stage)",[r.insertId,status==='selected'?'selected':status==='offer_issued'?'offer_issued':status==='shortlisted'?'technical':'online_test']);
        const [rows]=await pool.query(`SELECT a.id,a.student_id,a.drive_id,c.id company_id,s.name student_name,s.backlogs,s.branch,c.name company_name,d.role,d.min_cgpa,d.eligible_branches,a.status,s.cgpa FROM applications a JOIN students s ON s.id=a.student_id JOIN drives d ON d.id=a.drive_id JOIN companies c ON c.id=d.company_id WHERE a.id=?`,[r.insertId]);
        res.status(201).json(rows[0]);
    }catch(error){if(error.code==='ER_DUP_ENTRY')return res.status(409).json({message:'This student has already applied for this drive.'});sendError(res,error);}
});

app.patch("/api/applications/:id", auth(["admin","placement_officer"]), async(req,res)=>{
    try {
        const applicationId = Number(req.params.id);
        if (!applicationId) return res.status(400).json({message:'Invalid application id.'});
        const currentRows = await pool.query("SELECT id,student_id,drive_id,status FROM applications WHERE id=?", [applicationId]);
        const current = currentRows[0][0];
        if (!current) return res.status(404).json({message:'Application not found.'});

        const studentId = req.body?.student_id == null || req.body.student_id === '' ? Number(current.student_id) : Number(req.body.student_id);
        const driveId = req.body?.drive_id == null || req.body.drive_id === '' ? Number(current.drive_id) : Number(req.body.drive_id);
        const status = req.body?.status || current.status;
        const validStatuses = ['under_review','shortlisted','rejected','selected','offer_issued'];
        if (!studentId || !driveId) return res.status(400).json({message:'Student and drive are required.'});
        if (!validStatuses.includes(status)) return res.status(400).json({message:'Invalid application status.'});

        const [[student]] = await pool.query("SELECT cgpa,backlogs,branch FROM students WHERE id=?", [studentId]);
        const [[drive]] = await pool.query("SELECT min_cgpa,eligible_branches FROM drives WHERE id=?", [driveId]);
        if (!student || !drive) return res.status(404).json({message:'Student or drive not found.'});
        const branches = String(drive.eligible_branches || 'All Branches').split(',').map(x=>x.trim().toLowerCase());
        const branchOk = branches.includes('all branches') || branches.includes(String(student.branch).toLowerCase());
        if (Number(student.cgpa) < Number(drive.min_cgpa) || !branchOk || Number(student.backlogs) > 1) {
            return res.status(400).json({message:'Student does not meet the selected drive eligibility criteria.'});
        }

        await pool.query("UPDATE applications SET student_id=?,drive_id=?,status=? WHERE id=?", [studentId, driveId, status, applicationId]);
        const stage = status==='selected'?'selected':status==='offer_issued'?'offer_issued':status==='shortlisted'?'technical':'online_test';
        await pool.query("INSERT INTO pipeline_candidates (application_id,stage) VALUES (?,?) ON DUPLICATE KEY UPDATE stage=VALUES(stage)",[applicationId,stage]);
        const [rows] = await pool.query(`SELECT a.id,a.student_id,a.drive_id,s.name student_name,s.cgpa,c.name company_name,d.role,a.status,a.applied_at FROM applications a JOIN students s ON s.id=a.student_id JOIN drives d ON d.id=a.drive_id JOIN companies c ON c.id=d.company_id WHERE a.id=?`, [applicationId]);
        res.json(rows[0]);
    } catch(e) {
        if (e.code === 'ER_DUP_ENTRY') return res.status(409).json({message:'This student has already applied for the selected drive.'});
        sendError(res,e);
    }
});

app.delete("/api/applications/:id", auth(["admin","placement_officer"]), async(req,res)=>{try{const [r]=await pool.query("DELETE FROM applications WHERE id=?",[req.params.id]);if(!r.affectedRows)return res.status(404).json({message:'Application not found.'});res.json({message:'Application deleted.'});}catch(e){sendError(res,e);}});

app.get("/api/interviews", auth(["admin","placement_officer"]), async(req,res)=>{try{const [rows]=await pool.query(`SELECT i.id,i.application_id,s.name student_name,c.name company_name,d.role,i.round_type,i.interview_date,i.interview_time,i.mode,i.status FROM interviews i JOIN applications a ON a.id=i.application_id JOIN students s ON s.id=a.student_id JOIN drives d ON d.id=a.drive_id JOIN companies c ON c.id=d.company_id ORDER BY i.interview_date,i.interview_time`);res.json(rows);}catch(e){sendError(res,e);}});

app.post("/api/interviews", auth(["admin","placement_officer"]), async(req,res)=>{try{const {application_id,round_type,interview_date,interview_time,mode='On Campus',status='scheduled'}=req.body;if(!Number(application_id)||!String(round_type||'').trim()||!normalizeDate(interview_date)||!interview_time)return res.status(400).json({message:'Application, round, date and time are required.'});const [r]=await pool.query("INSERT INTO interviews (application_id,round_type,interview_date,interview_time,mode,status) VALUES (?,?,?,?,?,?)",[application_id,String(round_type).trim(),normalizeDate(interview_date),interview_time,mode,status]);const [rows]=await pool.query(`SELECT i.id,i.application_id,s.name student_name,c.name company_name,d.role,i.round_type,i.interview_date,i.interview_time,i.mode,i.status FROM interviews i JOIN applications a ON a.id=i.application_id JOIN students s ON s.id=a.student_id JOIN drives d ON d.id=a.drive_id JOIN companies c ON c.id=d.company_id WHERE i.id=?`,[r.insertId]);res.status(201).json(rows[0]);}catch(e){sendError(res,e);}});

app.delete("/api/interviews/:id", auth(["admin","placement_officer"]), async(req,res)=>{try{const [r]=await pool.query("DELETE FROM interviews WHERE id=?",[req.params.id]);if(!r.affectedRows)return res.status(404).json({message:'Interview not found.'});res.json({message:'Interview deleted.'});}catch(e){sendError(res,e);}});

app.get("/api/pipeline", auth(["admin","placement_officer"]), async(req,res)=>{try{const [rows]=await pool.query(`SELECT p.id,p.application_id,p.stage,s.name student_name,c.name company_name,d.role,c.package_lpa FROM pipeline_candidates p JOIN applications a ON a.id=p.application_id JOIN students s ON s.id=a.student_id JOIN drives d ON d.id=a.drive_id JOIN companies c ON c.id=d.company_id ORDER BY p.updated_at DESC`);res.json(rows);}catch(e){sendError(res,e);}});

app.patch("/api/pipeline/:id", auth(["admin","placement_officer"]), async(req,res)=>{try{const {stage}=req.body;if(!['online_test','technical','hr','selected','offer_issued'].includes(stage))return res.status(400).json({message:'Invalid pipeline stage.'});await pool.query("UPDATE pipeline_candidates SET stage=? WHERE id=?",[stage,req.params.id]);const statusMap={online_test:'under_review',technical:'shortlisted',hr:'shortlisted',selected:'selected',offer_issued:'offer_issued'};await pool.query("UPDATE applications a JOIN pipeline_candidates p ON p.application_id=a.id SET a.status=? WHERE p.id=?",[statusMap[stage],req.params.id]);res.json({message:'Pipeline stage updated.'});}catch(e){sendError(res,e);}});

app.get("/api/criteria", auth(["admin","placement_officer"]), async(req,res)=>{try{const [rows]=await pool.query(`SELECT cr.id,cr.company_id,c.name company_name,cr.role,cr.min_cgpa,cr.max_backlogs,cr.eligible_branches,cr.required_skills FROM criteria cr JOIN companies c ON c.id=cr.company_id ORDER BY c.name`);res.json(rows);}catch(e){sendError(res,e);}});

app.post("/api/criteria", auth(["admin","placement_officer"]), async(req,res)=>{try{const {company_id,role,min_cgpa,max_backlogs,eligible_branches,required_skills}=req.body;const c=Number(min_cgpa),b=Number(max_backlogs);if(!Number(company_id)||!String(role||'').trim()||!Number.isFinite(c)||c<0||c>10||!Number.isInteger(b)||b<0)return res.status(400).json({message:'Valid company, role, CGPA and backlog values are required.'});await pool.query(`INSERT INTO criteria (company_id,role,min_cgpa,max_backlogs,eligible_branches,required_skills) VALUES (?,?,?,?,?,?) ON DUPLICATE KEY UPDATE role=VALUES(role),min_cgpa=VALUES(min_cgpa),max_backlogs=VALUES(max_backlogs),eligible_branches=VALUES(eligible_branches),required_skills=VALUES(required_skills)`,[company_id,String(role).trim(),c,b,String(eligible_branches||'All Branches').trim(),String(required_skills||'').trim()]);res.json({message:'Criteria saved.'});}catch(e){sendError(res,e);}});

app.delete("/api/criteria/:id", auth(["admin","placement_officer"]), async(req,res)=>{try{const [r]=await pool.query("DELETE FROM criteria WHERE id=?",[req.params.id]);if(!r.affectedRows)return res.status(404).json({message:'Criteria not found.'});res.json({message:'Criteria deleted.'});}catch(e){sendError(res,e);}});

app.get("/api/settings", auth(["admin","placement_officer"]), async(req,res)=>{try{const [rows]=await pool.query("SELECT setting_key,setting_value FROM settings");res.json(Object.fromEntries(rows.map(r=>[r.setting_key,r.setting_value])));}catch(e){sendError(res,e);}});

app.put("/api/settings", auth(["admin","placement_officer"]), async(req,res)=>{try{const entries=Object.entries(req.body||{});for(const [key,value] of entries){await pool.query("INSERT INTO settings (setting_key,setting_value) VALUES (?,?) ON DUPLICATE KEY UPDATE setting_value=VALUES(setting_value)",[key,String(value)]);}res.json({message:'Settings saved.'});}catch(e){sendError(res,e);}});

app.get("/api/placement-intelligence", auth(["admin","placement_officer"]), async(req,res)=>{
    try{
        const [students]=await pool.query(`SELECT id,name,roll_number,email,branch,cgpa,backlogs,skills FROM students ORDER BY name`);
        const [criteriaRows]=await pool.query(`SELECT cr.company_id,c.name company_name,cr.role,cr.min_cgpa,cr.max_backlogs,cr.eligible_branches,cr.required_skills FROM criteria cr JOIN companies c ON c.id=cr.company_id ORDER BY c.name`);
        const demand=new Map();
        criteriaRows.forEach(row=>String(row.required_skills||'').split(',').map(x=>x.trim()).filter(Boolean).forEach(skill=>{
            const key=skill.toLowerCase();
            if(!demand.has(key)) demand.set(key,{count:0,companies:new Set()});
            demand.get(key).count++;
            demand.get(key).companies.add(row.company_name);
        }));
        const gaps=[];
        for(const st of students){
            const current=new Set(String(st.skills||'').split(',').map(x=>x.trim().toLowerCase()).filter(Boolean));
            for(const row of criteriaRows){
                const branches=String(row.eligible_branches||'All Branches').split(',').map(x=>x.trim().toLowerCase());
                const eligible=branches.includes('all branches')||branches.includes(String(st.branch||'').toLowerCase());
                if(!eligible || Number(st.cgpa)<Number(row.min_cgpa) || Number(st.backlogs)>Number(row.max_backlogs)) continue;
                for(const raw of String(row.required_skills||'').split(',').map(x=>x.trim()).filter(Boolean)){
                    if(current.has(raw.toLowerCase())) continue;
                    const d=demand.get(raw.toLowerCase())||{count:1};
                    gaps.push({student_id:st.id,student_name:st.name,roll_number:st.roll_number,email:st.email,branch:st.branch,cgpa:Number(st.cgpa),skill:raw,company_name:row.company_name,role:row.role,demand_count:d.count,priority:d.count>=3?'HIGH':d.count>=2?'MEDIUM':'LOW'});
                }
            }
        }
        const unique=[...new Map(gaps.map(x=>[`${x.student_id}|${x.skill.toLowerCase()}|${x.company_name}|${x.role}`,x])).values()];
        const summary={studentsWithGaps:new Set(unique.map(x=>x.student_id)).size,skillTypes:new Set(unique.map(x=>x.skill.toLowerCase())).size,companies:new Set(unique.map(x=>x.company_name)).size};
        res.json({summary,gaps:unique.sort((a,b)=>b.demand_count-a.demand_count||a.student_name.localeCompare(b.student_name)),filters:{students:students.filter(st=>unique.some(g=>g.student_id===st.id)),skills:[...new Set(unique.map(x=>x.skill))].sort(),companies:[...new Set(unique.map(x=>x.company_name))].sort()}});
    }catch(e){sendError(res,e);}
});

app.get("/api/placement-intelligence/preparation", auth(["admin","placement_officer"]), async(req,res)=>{
    try{
        const [students]=await pool.query(`SELECT id,name,roll_number,branch,cgpa,backlogs,skills,email FROM students ORDER BY name`);
        const [criteriaRows]=await pool.query(`SELECT cr.company_id,c.name company_name,cr.role,cr.min_cgpa,cr.max_backlogs,cr.eligible_branches,cr.required_skills FROM criteria cr JOIN companies c ON c.id=cr.company_id ORDER BY c.name`);
        const [apps]=await pool.query(`SELECT student_id,COUNT(*) total,COUNT(CASE WHEN status IN ('shortlisted','selected','offer_issued') THEN 1 END) progressed FROM applications GROUP BY student_id`);
        const [interviews]=await pool.query(`SELECT a.student_id,COUNT(*) total FROM interviews i JOIN applications a ON a.id=i.application_id GROUP BY a.student_id`);
        const [tasks]=await pool.query(`SELECT student_id,COUNT(*) total,COUNT(CASE WHEN status='COMPLETED' THEN 1 END) completed FROM student_action_items GROUP BY student_id`);
        const appMap=new Map(apps.map(x=>[x.student_id,x])), intMap=new Map(interviews.map(x=>[x.student_id,x])), taskMap=new Map(tasks.map(x=>[x.student_id,x]));
        const result=students.map(st=>{
            const current=new Set(String(st.skills||'').split(',').map(x=>x.trim().toLowerCase()).filter(Boolean));
            let best=null;
            const allMissing=[];
            for(const row of criteriaRows){
                const branches=String(row.eligible_branches||'All Branches').split(',').map(x=>x.trim().toLowerCase());
                if(!(branches.includes('all branches')||branches.includes(String(st.branch||'').toLowerCase()))) continue;
                if(Number(st.cgpa)<Number(row.min_cgpa)||Number(st.backlogs)>Number(row.max_backlogs)) continue;
                const req=String(row.required_skills||'').split(',').map(x=>x.trim()).filter(Boolean);
                const missing=req.filter(x=>!current.has(x.toLowerCase()));
                const match=req.length?Math.round((req.length-missing.length)/req.length*100):100;
                const candidate={role:row.role,company:row.company_name,missing,match};
                if(!best||match>best.match||(match===best.match&&missing.length<best.missing.length)) best=candidate;
                missing.forEach(skill=>allMissing.push({skill,company:row.company_name,role:row.role}));
            }
            const demand=new Map();
            for(const m of allMissing){const k=m.skill.toLowerCase(); if(!demand.has(k)) demand.set(k,{skill:m.skill,companies:new Set(),roles:new Set()}); demand.get(k).companies.add(m.company); demand.get(k).roles.add(m.role);}
            const orderedMissing=[...demand.values()].sort((a,b)=>b.companies.size-a.companies.size||b.roles.size-a.roles.size).map(x=>x.skill);
            const a=appMap.get(st.id)||{total:0,progressed:0}, i=intMap.get(st.id)||{total:0}, t=taskMap.get(st.id)||{total:0,completed:0};
            const profile=[st.name,st.email,st.branch,st.cgpa,st.skills].every(v=>v!==null&&v!==undefined&&String(v).trim()!=='');
            const profileScore=profile?25:10;
            const skillScore=best?best.match*.45:0;
            const applicationScore=Math.min(15,Number(a.progressed)*5);
            const interviewScore=Math.min(10,Number(i.total)*5);
            const preparationScore=Math.min(5,Number(t.completed)*2);
            const readiness=Math.round(profileScore+skillScore+applicationScore+interviewScore+preparationScore);
            const focus=orderedMissing[0]||'';
            const focusMeta=focus?demand.get(focus.toLowerCase()):null;
            const conceptMap={Java:'OOP, Collections and Exception Handling',SQL:'Joins, Aggregation and Subqueries',DSA:'Arrays, Hashing, Trees and Time Complexity',Python:'Data Structures, OOP and Problem Solving',React:'Components, State, Props and Hooks',JavaScript:'ES6, Async/Await, DOM and APIs',AWS:'IAM, EC2, S3 and VPC fundamentals',Linux:'Processes, Shell, Networking and Permissions',Docker:'Images, Containers, Networking and Volumes',Aptitude:'Percentages, Ratios, Probability and Logical Reasoning'};
            const focusConcept=focus?conceptMap[focus]||`${focus} fundamentals and interview application`:'';
            const focusReason=focusMeta?`${focus} is the highest-priority gap because it is required by ${focusMeta.companies.size} matching company${focusMeta.companies.size===1?'':'ies'} across ${focusMeta.roles.size} role${focusMeta.roles.size===1?'':'s'}. Focus concepts: ${focusConcept}.`:'No active skill gap in the current company criteria.';
            return {id:st.id,name:st.name,roll_number:st.roll_number,branch:st.branch,readiness:Math.min(100,readiness),target_role:best?.role||'',target_company:best?.company||'',missing_skills:orderedMissing,focus_skill:focus,focus_concept:focusConcept,focus_reason:focusReason,readiness_basis:`Profile ${Math.round(profileScore)}/25 · Skills ${Math.round(skillScore)}/45 · Applications ${applicationScore}/15 · Interviews ${interviewScore}/10 · Preparation ${preparationScore}/5`,completed_tasks:Number(t.completed||0),total_tasks:Number(t.total||0)};
        });
        res.json({students:result.sort((a,b)=>a.readiness-b.readiness)});
    }catch(e){sendError(res,e);}
});

app.get("/api/analytics", auth(["admin","placement_officer"]), async(req,res)=>{try{
    const [[summary]]=await pool.query(`SELECT COUNT(DISTINCT CASE WHEN a.status IN ('selected','offer_issued') THEN a.student_id END) placed, COUNT(DISTINCT a.student_id) applicants, COUNT(*) totalApplications FROM applications a`);
    const [[packages]]=await pool.query(`SELECT COALESCE(MAX(c.package_lpa),0) highestPackage,COALESCE(AVG(CASE WHEN a.status IN ('selected','offer_issued') THEN c.package_lpa END),0) averagePackage FROM applications a JOIN drives d ON d.id=a.drive_id JOIN companies c ON c.id=d.company_id`);
    const [department]=await pool.query(`SELECT s.branch,COUNT(DISTINCT s.id) students,COUNT(DISTINCT CASE WHEN a.status IN ('selected','offer_issued') THEN s.id END) placed FROM students s LEFT JOIN applications a ON a.student_id=s.id GROUP BY s.branch ORDER BY students DESC`);
    const [packageDistribution]=await pool.query(`SELECT CASE WHEN c.package_lpa < 5 THEN '₹3 - ₹5 LPA' WHEN c.package_lpa < 8 THEN '₹5 - ₹8 LPA' WHEN c.package_lpa < 12 THEN '₹8 - ₹12 LPA' ELSE '₹12+ LPA' END range_name,COUNT(*) total FROM applications a JOIN drives d ON d.id=a.drive_id JOIN companies c ON c.id=d.company_id WHERE a.status IN ('selected','offer_issued') GROUP BY range_name ORDER BY MIN(c.package_lpa)`);
    const year = Number(req.query.year) || new Date().getFullYear();
    const [monthly]=await pool.query(`SELECT DATE_FORMAT(a.applied_at,'%b') month_name,COUNT(CASE WHEN a.status IN ('selected','offer_issued') THEN 1 END) placed FROM applications a WHERE YEAR(a.applied_at)=? GROUP BY MONTH(a.applied_at),month_name ORDER BY MONTH(a.applied_at)`, [year]);
    const [[companyCount]]=await pool.query("SELECT COUNT(*) total FROM companies");
    res.json({year,placementRate:summary.applicants?Number(((summary.placed/summary.applicants)*100).toFixed(1)):0,totalOffers:Number(summary.placed),highestPackage:Number(packages.highestPackage),averagePackage:Number(packages.averagePackage),companyCount:Number(companyCount.total),department,packageDistribution,monthly});
} catch(e){sendError(res,e);}});


// Serve the frontend immediately, even while MySQL is starting.
if (fs.existsSync(frontendIndex)) {
    app.use(express.static(frontendPath));
    app.get("/", (req,res)=>res.sendFile(frontendIndex));
    app.get("/{*splat}", (req,res)=>{
        if(req.path.startsWith('/api/')) return res.status(404).json({error:'API route not found',path:req.originalUrl});
        res.sendFile(frontendIndex);
    });
}

app.use((req,res)=>res.status(404).json({error:'Route not found',path:req.originalUrl}));

async function startServer(){
    // Start HTTP first so the login page is always reachable.
    app.listen(PORT,'0.0.0.0',()=>console.log(`CampusHire running at http://localhost:${PORT}`));

    const initialize = async () => {
        try{
            dbInitError = null;
            await initializeDatabase();
            dbReady = true;
            console.log("Database is ready.");
            await sendNextDayReminderEmails();
            if (!global.__campusHireReminderTimer) {
                global.__campusHireReminderTimer = setInterval(sendNextDayReminderEmails, 30 * 60 * 1000);
            }
        }catch(error){
            dbReady = false;
            dbInitError = error;
            console.error("CampusHire database initialization failed:", error.message);
            console.error("The login page remains available. Fix MySQL/.env and restart the backend.");
        }
    };

    await initialize();

    if (!dbReady && !global.__campusHireDbRetryTimer) {
        global.__campusHireDbRetryTimer = setInterval(async () => {
            if (dbReady) return;
            await initialize();
        }, 10000);
    }
}

startServer();
