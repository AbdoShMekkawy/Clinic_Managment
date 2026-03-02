const sqlite3 = require("sqlite3").verbose();
const path = require("path");

const dbPath = path.resolve(__dirname, "clinic.db");
const db = new sqlite3.Database(dbPath);

db.serialize(() => {
  // Users table
  db.run(`CREATE TABLE IF NOT EXISTS users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        username TEXT UNIQUE NOT NULL,
        password TEXT NOT NULL,
        role TEXT NOT NULL,
        token TEXT
    )`);

  // Insert default users if table is empty
  db.get("SELECT COUNT(*) as count FROM users", [], (err, row) => {
    if (!err && row.count === 0) {
      db.run(
        `INSERT INTO users (username, password, role) VALUES ('admin', 'admin', 'admin')`,
      );
      db.run(
        `INSERT INTO users (username, password, role) VALUES ('secretary', 'secretary', 'secretary')`,
      );
      console.log("Default users (admin, secretary) created.");
    }
  });

  // Patients table
  db.run(`CREATE TABLE IF NOT EXISTS patients (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        age INTEGER,
        phone TEXT,
        referring_doctor TEXT,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )`);
  db.run(
    `ALTER TABLE patients ADD COLUMN referring_doctor TEXT`,
    function (err) {
      // Ignore error if column already exists
    },
  );
  db.run(
    `ALTER TABLE patients ADD COLUMN next_appointment DATETIME`,
    function (err) {
      // Ignore error if column already exists
    },
  );
  db.run(`ALTER TABLE patients ADD COLUMN address TEXT`, function (err) {
    // Ignore error if column already exists
  });

  // Procedures / Visits table
  db.run(`CREATE TABLE IF NOT EXISTS patient_procedures (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        patient_id INTEGER,
        procedure_name TEXT NOT NULL,
        cost REAL DEFAULT 0,
        paid REAL DEFAULT 0,
        date DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (patient_id) REFERENCES patients(id)
    )`);

  // Expenses table
  db.run(`CREATE TABLE IF NOT EXISTS expenses (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        description TEXT NOT NULL,
        amount REAL DEFAULT 0,
        category TEXT,
        date DATETIME DEFAULT CURRENT_TIMESTAMP
    )`);

  // Reports table
  db.run(`CREATE TABLE IF NOT EXISTS patient_reports (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        patient_id INTEGER,
        report_content TEXT,
        diagnosis TEXT,
        date DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (patient_id) REFERENCES patients(id)
    )`);

  // Audiograms table
  db.run(`CREATE TABLE IF NOT EXISTS patient_audiograms (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        patient_id INTEGER,
        audiogram_data TEXT,
        date DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (patient_id) REFERENCES patients(id)
    )`);

  // Medical Histories table
  db.run(`CREATE TABLE IF NOT EXISTS medical_histories (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        patient_id INTEGER UNIQUE,
        present_history TEXT DEFAULT '',
        past_history TEXT DEFAULT '',
        family_history TEXT DEFAULT '',
        medications TEXT DEFAULT '',
        FOREIGN KEY (patient_id) REFERENCES patients(id)
    )`);
});

console.log("Database initialized at:", dbPath);

module.exports = db;
