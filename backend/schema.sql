CREATE DATABASE IF NOT EXISTS campushire;
USE campushire;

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
);

CREATE TABLE IF NOT EXISTS companies (
    id INT AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(120) NOT NULL UNIQUE,
    industry VARCHAR(120) NOT NULL,
    positions INT NOT NULL DEFAULT 1,
    package_lpa DECIMAL(6,2) NOT NULL DEFAULT 0,
    website VARCHAR(255) NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS drives (
    id INT AUTO_INCREMENT PRIMARY KEY,
    company_id INT NOT NULL,
    role VARCHAR(150) NOT NULL,
    drive_date DATE NOT NULL,
    application_deadline DATE NULL,
    venue VARCHAR(150) NOT NULL,
    min_cgpa DECIMAL(3,1) NOT NULL DEFAULT 0,
    eligible_branches VARCHAR(255) NOT NULL DEFAULT 'All Branches',
    status ENUM('upcoming','open','completed','cancelled') NOT NULL DEFAULT 'upcoming',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS applications (
    id INT AUTO_INCREMENT PRIMARY KEY,
    student_id INT NOT NULL,
    drive_id INT NOT NULL,
    status ENUM('under_review','shortlisted','rejected','selected','offer_issued') NOT NULL DEFAULT 'under_review',
    applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY uq_student_drive (student_id, drive_id),
    FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE,
    FOREIGN KEY (drive_id) REFERENCES drives(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS interviews (
    id INT AUTO_INCREMENT PRIMARY KEY,
    application_id INT NOT NULL,
    round_type VARCHAR(80) NOT NULL,
    interview_date DATE NOT NULL,
    interview_time TIME NOT NULL,
    mode VARCHAR(50) NOT NULL DEFAULT 'On Campus',
    status ENUM('scheduled','completed','cancelled') NOT NULL DEFAULT 'scheduled',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (application_id) REFERENCES applications(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS pipeline_candidates (
    id INT AUTO_INCREMENT PRIMARY KEY,
    application_id INT NOT NULL UNIQUE,
    stage ENUM('online_test','technical','hr','selected','offer_issued') NOT NULL DEFAULT 'online_test',
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    FOREIGN KEY (application_id) REFERENCES applications(id) ON DELETE CASCADE
);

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
    FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS settings (
    setting_key VARCHAR(80) PRIMARY KEY,
    setting_value VARCHAR(255) NOT NULL
);


CREATE TABLE IF NOT EXISTS users (
    id INT AUTO_INCREMENT PRIMARY KEY,
    username VARCHAR(120) NOT NULL UNIQUE,
    password_hash VARCHAR(255) NULL,
    role ENUM('admin','placement_officer','student') NOT NULL,
    student_id INT NULL UNIQUE,
    auth_provider VARCHAR(30) NOT NULL DEFAULT 'local',
    google_sub VARCHAR(255) NULL UNIQUE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS student_updates (
    id INT AUTO_INCREMENT PRIMARY KEY,
    student_id INT NOT NULL,
    note VARCHAR(500) NOT NULL,
    created_by VARCHAR(120) NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE
);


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
    FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE
);


CREATE TABLE IF NOT EXISTS mock_questions (
    id INT AUTO_INCREMENT PRIMARY KEY,
    skill VARCHAR(80) NOT NULL,
    concept VARCHAR(120) NOT NULL,
    question VARCHAR(500) NOT NULL,
    difficulty ENUM('Easy','Medium','Hard') NOT NULL DEFAULT 'Medium',
    answer_hint VARCHAR(500) NULL
);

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
);

CREATE TABLE IF NOT EXISTS reminder_email_log (
    id INT AUTO_INCREMENT PRIMARY KEY,
    student_id INT NOT NULL,
    reference_id INT NOT NULL,
    reminder_type VARCHAR(40) NOT NULL,
    event_date DATE NOT NULL,
    sent_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY uq_reminder_email (student_id,reference_id,reminder_type,event_date),
    FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE
);
