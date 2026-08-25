# The 404's - College Placement Management

CampusHire is a full-stack college placement management portal using HTML/CSS/JavaScript, Node.js/Express, and MySQL.

## Dynamic features

The portal now uses MySQL-backed REST APIs for the major management areas:

- Dashboard live counts, offers, packages, upcoming drives, application funnel, and department distribution
- Students: list, add, edit, delete, eligibility filtering, search, Excel export
- Authentication: Admin, Placement Officer, and Student role-based login with protected APIs
- Student portal: eligible/open vacancies, apply to drives, application status, interviews, profile and placement-officer updates
- Placement Officer: edit student details and publish student-specific notes that appear in that student's portal
- Companies: list, register, delete, website links
- Placement Drives: list, schedule, delete, company/student relationships
- Applications: create, list, filter by company, edit student/drive/status, update, delete
- Interviews: schedule, list, delete
- Selection Pipeline: live stages with stage updates
- Analytics: placement rate, offers, packages, department performance, package distribution
- Job Criteria: create/update, list, delete
- Settings: persistent placement cell name, academic year, notification and eligibility settings
- Notifications: generated from live database activity

The original UI/design is retained as much as possible. Static demo records used by the old pages have been replaced with database-backed rendering and seeded data.

## Technology

Frontend: HTML, CSS, JavaScript
Backend: Node.js + Express 5
Database: MySQL
Database driver: mysql2

## Project structure

```text
CampusHire-College-Placement-FullStack-Updated/
├── backend/
│   ├── .env
│   ├── .env.example
│   ├── package.json
│   ├── package-lock.json
│   ├── schema.sql
│   └── server.js
├── frontend/
│   ├── index.html
│   ├── script.js
│   └── style.css
└── start-backend.bat
```

## Run in VS Code

1. Install Node.js LTS and MySQL Server.
2. Open the project folder in VS Code.
3. Make sure MySQL is running.
4. Check the values in `backend/.env`.
5. Open the VS Code terminal:

```bash
cd backend
npm install
npm start
```

6. Open:

```text
http://localhost:5000
```

Do not double-click `frontend/index.html`; use the Express URL so the frontend can call `/api`.

## Database setup

The server automatically creates the `campushire` database and required tables on startup, including role-based authentication and student update tables. It also inserts sample students, companies, drives, applications, interviews, pipeline records, criteria, and default settings when those tables are empty.

You can also run `backend/schema.sql` manually in MySQL Workbench.

## API endpoints

### Dashboard

- GET `/api/dashboard`
- GET `/api/analytics`
- GET `/api/notifications`
- GET `/api/health`

### Authentication

- POST `/api/auth/login`
- GET `/api/auth/me`
- POST `/api/auth/change-password`

Default local demo accounts are created automatically on first startup:
- Admin: `admin` / `admin123`
- Placement Officer: `officer` / `officer123`
- Student demo: `student` / `student123` (linked to the existing `20CSE071` demo profile)
- Student legacy logins: existing roll-number usernames / `student123` (where present)

### Students

- GET `/api/students`
- POST `/api/students`
- PATCH `/api/students/:id`
- GET `/api/students/export`
- DELETE `/api/students/:id`

### Student portal

- GET `/api/student/portal`
- GET `/api/student/profile`
- POST `/api/student/apply/:driveId`

### Companies

- GET `/api/companies`
- POST `/api/companies`
- DELETE `/api/companies/:id`

### Placement Drives

- GET `/api/drives`
- POST `/api/drives`
- DELETE `/api/drives/:id`

### Applications

- GET `/api/applications`
- POST `/api/applications`
- PATCH `/api/applications/:id`
- DELETE `/api/applications/:id`

### Interviews

- GET `/api/interviews`
- POST `/api/interviews`
- DELETE `/api/interviews/:id`

### Selection Pipeline

- GET `/api/pipeline`
- PATCH `/api/pipeline/:id`

### Job Criteria

- GET `/api/criteria`
- POST `/api/criteria`
- DELETE `/api/criteria/:id`

### Settings

- GET `/api/settings`
- PUT `/api/settings`

## Important

The included `.env` may contain local database credentials. Do not commit real credentials to GitHub. Use `.env.example` for sharing the project.


## Latest UI / dynamic updates

- Placement admin display is now **The 404's**.
- Placement-cell branding is stored in the database settings and can be changed without editing HTML.
- Academic year is rendered from the settings API.
- Dashboard and management pages continue to use MySQL-backed REST APIs rather than hardcoded records.
- Selection Pipeline now uses a professional Kanban-style layout with live counts, drag-and-drop stage movement, and a fallback stage selector.
- Refreshed the visual system with a professional blue/slate palette, softer cards, improved spacing, responsive behavior, focus states, and subtle interactions.
- The app is served by Express at `/`, with the frontend using the same-origin `/api` path, so it is ready to be deployed behind a public URL later.

### Deployment note

When you are ready to put the project online, deploy the Node.js backend and MySQL database, set the production environment variables from `.env.example`, and expose the Express application over HTTPS. Because the frontend calls `/api` on the same origin, you do not need to hardcode a future domain into the frontend.


## Final UI and workflow fixes

This version includes the requested final changes:

1. **Global search** now filters only matching records on the active management page and keeps the search applied after data reloads.
2. **Students** has working edit/update flow with database persistence and placement-officer notes.
3. **Applications** now has a full Edit action for student, placement drive, and status, with database persistence and eligibility validation.
4. **Need Help?** is now an interactive support card that opens a professional support modal with email, phone, and common-help guidance.
5. **Login** has a redesigned premium visual style, password show/hide control, improved role/field styling, and the easy demo student login `student / student123`.

### Final local run

```bash
cd backend
npm install
npm start
```

Then open `http://localhost:5000`.


## CampusHire V3 placement-intelligence updates

- No DB Connected / MySQL technical status is shown to end users.
- Students table keeps both **Edit** and **Delete** actions; Edit is used to correct wrong records.
- Drives have an application deadline. Students who applied receive an in-portal next-day reminder when the deadline is tomorrow; scheduled interviews also trigger a next-day reminder. Placement admins/officers get a separate Tomorrow's Attention view.
- Student Skill Gap Intelligence now shows missing skills, concepts to learn, companies expecting each skill, demand count and where to concentrate.
- Smart Preparation Planner prioritizes missing skills and includes a mock-question set.
- Demo credentials are removed. Students use the Register flow to create their own email + password account.

1. Create a Google OAuth 2.0 Web application in Google Cloud Console.
2. Add the authorized redirect URI: `http://localhost:5000/api/auth/google/callback`.
4. Student email in the Students table must match the verified Google account.
5. For admin/officer local login, set `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `OFFICER_EMAIL`, and `OFFICER_PASSWORD` in `.env`. These are not seeded as demo credentials.


REMINDER EMAIL SETUP
=====================
The portal sends an actual email to a student on the day before an application deadline or scheduled interview round. Configure SMTP in backend/.env:

SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=your-placement-email@gmail.com
SMTP_PASS=your-gmail-app-password
MAIL_FROM=your-placement-email@gmail.com
PLACEMENT_CELL_EMAIL=placement@campushire.com

For Gmail SMTP, use a Google App Password for SMTP_PASS; do not use the normal Gmail account password. If SMTP is not configured, the in-portal reminder still works, but an external email cannot be sent.

## V4 changes in this build

### Admin / Placement Officer sidebar
- Added **Skill Gap Intelligence** to the main sidebar.
- Added **Smart Preparation** to the main sidebar.
- Existing Students, Companies, Drives, Applications, Interviews, Selection Pipeline, Analytics, Criteria and Settings remain unchanged.

### Skill Gap Intelligence
- Compares every registered student's current skills with the skills required by company Job Criteria.
- Shows the student, missing skill, company, role, demand count and priority.
- Includes Student, Skill and Company filters.
- This is calculated from MySQL data, not hardcoded demo text.

### Smart Preparation
- Shows student readiness, target role, missing skills, top preparation focus and completion of preparation tasks.
- Uses the student's profile, company skill match, applications, interviews and preparation task progress.

### Authentication
- New students must use **Register** to create their account.
- Registration stores a secure password hash; the plain password is never stored.
- Student login requires the same registered email and password.
- Existing student records do not automatically become login accounts.

### Next-day email reminders
- When a student successfully logs in, CampusHire checks whether an application deadline or scheduled interview is tomorrow.
- If so, the reminder is sent to that student's registered email address through the configured SMTP account.
- A reminder is logged so the same event is not emailed repeatedly.
- The background reminder check remains enabled every 30 minutes as an additional safety net.

### SMTP configuration
Set these in `backend/.env` before expecting real email delivery:

```text
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=your-placement-email@gmail.com
SMTP_PASS=your-gmail-app-password
MAIL_FROM=your-placement-email@gmail.com
```

For Gmail, use a Google App Password rather than your normal Gmail password.


## Authentication rules (final)
- Admin login: only the email/password configured in `backend/.env` with role `Admin`.
- Placement Officer login: only the email/password configured in `backend/.env` with role `Placement Officer`.
- Student login: only students with a row in `users` having role `student` and a password hash can log in. A row in `students` alone is not enough.
- New Student? Register creates/updates the student profile, creates the student authentication record, hashes the password, and signs the student in.
- Logout clears the browser session token and returns to the login screen.
- SMTP is independent of login; a wrong SMTP password cannot prevent normal login.

## Preparation intelligence (final)
- Skill Gap shows the missing skill, exact concepts, companies requiring it, demand, priority, and where to practice it.
- Smart Preparation creates concept-focused tasks plus coding, aptitude, interview and mock-test work.
- Mock Test is a real multiple-choice test with scoring and answer review.

## Student Intelligence & Exam Controls

Student modules are displayed as separate application pages and their data loaders run when the selected module is opened. The student sidebar includes Skill Gap, Smart Preparation, My Reminders, Personalized Plan, Mock Test, Mock Interview, Need Help, Settings and Logout.

The dedicated Mock Test contains at least five questions per attempt, selects fresh questions without repeating previously seen question IDs until the available bank is exhausted, gives immediate score/correct-answer/explanation review after submission, and monitors tab/window visibility. The second detected exam-window violation automatically submits the attempt. No exam link opens a new browser tab.
