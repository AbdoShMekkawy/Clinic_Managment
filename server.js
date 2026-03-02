const express = require('express');
const cors = require('cors');
const bodyParser = require('body-parser');
const db = require('./database');
const http = require('http');
const { Server } = require("socket.io");

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: "*" } });

const PORT = process.env.TEST_PORT || process.env.PORT || 3000;
const NETWORK_MODE = process.argv.includes('--network');
const HOST = NETWORK_MODE ? '0.0.0.0' : 'localhost';

app.use(cors());
app.use(bodyParser.json());
app.use(express.static('public'));

// Helper to broadcast to all including the sender socket
function broadcastEvent(req, eventName, payload) {
    io.emit(eventName, payload);
}

// Helper: SQL query to check if a patient has any records (reports, audiograms, or non-empty medical history)
const HAS_RECORDS_SQL = `SELECT CASE WHEN EXISTS (SELECT 1 FROM patient_reports WHERE patient_id = ?) OR EXISTS (SELECT 1 FROM patient_audiograms WHERE patient_id = ?) OR EXISTS (SELECT 1 FROM medical_histories WHERE patient_id = ? AND (present_history != '' OR past_history != '' OR family_history != '' OR medications != '')) THEN 1 ELSE 0 END as has_records`;

// --- Authentication ---
const crypto = require('crypto');

function generateToken() {
    return crypto.randomBytes(32).toString('hex');
}

// Login route
app.post('/api/login', (req, res) => {
    const { username, password } = req.body;
    db.get('SELECT * FROM users WHERE username = ? AND password = ?', [username, password], (err, user) => {
        if (err) return res.status(500).json({ error: err.message });
        if (!user) return res.status(401).json({ error: 'Invalid username or password' });

        const token = generateToken();
        db.run('UPDATE users SET token = ? WHERE id = ?', [token, user.id], (err) => {
            if (err) return res.status(500).json({ error: err.message });
            res.json({ token, role: user.role, username: user.username });
        });
    });
});

// Logout route
app.post('/api/logout', (req, res) => {
    const authHeader = req.headers['authorization'];
    const token = authHeader && authHeader.split(' ')[1];
    if (token) {
        db.run('UPDATE users SET token = NULL WHERE token = ?', [token]);
    }
    res.json({ message: 'Logged out' });
});

// Authentication Middleware
function authenticateToken(req, res, next) {
    const authHeader = req.headers['authorization'];
    const token = authHeader && authHeader.split(' ')[1];
    if (!token) return res.status(401).json({ error: 'Unauthorized' });

    db.get('SELECT * FROM users WHERE token = ?', [token], (err, user) => {
        if (err) return res.status(500).json({ error: err.message });
        if (!user) return res.status(401).json({ error: 'Unauthorized' });
        req.user = user;
        next();
    });
}

// Role Middleware
function requireRole(role) {
    return (req, res, next) => {
        if (!req.user || req.user.role !== role) {
            return res.status(403).json({ error: 'Forbidden' });
        }
        next();
    }
}

// Apply authentication middleware to all /api routes except /api/login
app.use('/api', (req, res, next) => {
    if (req.path === '/login') return next();
    authenticateToken(req, res, next);
});

// --- Database Backup Route ---
app.get('/api/backup', requireRole('admin'), (req, res) => {
    const dbPath = require('path').resolve(__dirname, 'clinic.db');
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    res.download(dbPath, `AudioCare_Backup_${timestamp}.db`, (err) => {
        if (err) {
            console.error("Backup download error:", err);
            if (!res.headersSent) res.status(500).send("Error downloading database.");
        }
    });
});

// --- Dashboard Stats Route ---
app.get('/api/stats', requireRole('admin'), (req, res) => {
    const queries = {
        patients: 'SELECT COUNT(*) as count FROM patients',
        procedures: 'SELECT COUNT(*) as count FROM patient_procedures',
        reports: 'SELECT COUNT(*) as count FROM patient_reports',
        audiograms: 'SELECT COUNT(*) as count FROM patient_audiograms'
    };

    let results = {};
    let pending = Object.keys(queries).length;

    Object.keys(queries).forEach(key => {
        db.get(queries[key], [], (err, row) => {
            if (err) return res.status(500).json({ error: err.message });
            results[key] = row.count;
            pending--;
            if (pending === 0) {
                res.json(results);
            }
        });
    });
});

// --- Patient Routes ---
app.get('/api/patients', (req, res) => {
    const query = `
        SELECT 
            p.*, 
            (SELECT GROUP_CONCAT(procedure_name, ', ') FROM (SELECT procedure_name FROM patient_procedures pp WHERE pp.patient_id = p.id ORDER BY id ASC)) as latest_procedure,
            (SELECT diagnosis FROM patient_reports pr WHERE pr.patient_id = p.id ORDER BY date ASC LIMIT 1) as first_diagnosis,
            CASE WHEN EXISTS (SELECT 1 FROM patient_reports WHERE patient_id = p.id) OR EXISTS (SELECT 1 FROM patient_audiograms WHERE patient_id = p.id) OR EXISTS (SELECT 1 FROM medical_histories WHERE patient_id = p.id AND (present_history != '' OR past_history != '' OR family_history != '' OR medications != '')) THEN 1 ELSE 0 END as has_records
        FROM patients p 
        ORDER BY p.id ASC
    `;
    db.all(query, [], (err, rows) => {
        if (err) return res.status(500).json({ error: err.message });
        res.json(rows);
    });
});

app.post('/api/patients', (req, res) => {
    const { name, age, phone, address, referring_doctor } = req.body;
    if (!name || name.trim() === '') {
        return res.status(400).json({ error: 'Patient name is required' });
    }
    
    db.run('INSERT INTO patients (name, age, phone, address, referring_doctor, created_at) VALUES (?, ?, ?, ?, ?, datetime("now", "localtime"))', 
        [name, age, phone, address, referring_doctor], function(err) {
        if (err) {
            return res.status(500).json({ error: err.message });
        }
        const patientId = this.lastID;
        broadcastEvent(req, 'patient_added', { id: patientId, name, age, phone, address, referring_doctor, latest_procedure: null, first_diagnosis: null, has_records: 0, created_at: new Date().toISOString() });
        res.json({ id: patientId });
    });
});

app.put('/api/patients/:id', (req, res) => {
    const { id } = req.params;
    const { name, age, phone, address, referring_doctor } = req.body;
    if (!name || name.trim() === '') return res.status(400).json({ error: 'Patient name is required' });

    const userRole = req.user.role;

    if (userRole === 'secretary') {
        db.get(HAS_RECORDS_SQL, [id, id, id], (err, row) => {
            if (err) return res.status(500).json({ error: err.message });
            if (row && row.has_records === 1) {
                return res.status(403).json({ error: 'Cannot edit patient: Reports or audiograms exist.' });
            }
            proceedWithUpdate();
        });
    } else {
        proceedWithUpdate();
    }

    function proceedWithUpdate() {
        db.run('UPDATE patients SET name = ?, age = ?, phone = ?, address = ?, referring_doctor = ? WHERE id = ?', 
            [name, age, phone, address, referring_doctor, id], function(err) {
            if (err) return res.status(500).json({ error: err.message });
            broadcastEvent(req, 'patient_updated', { id, name, age, phone, address, referring_doctor });
            res.json({ message: 'Patient updated successfully' });
        });
    }
});

app.delete('/api/patients/:id', (req, res) => {
    const { id } = req.params;
    const userRole = req.user.role;

    if (userRole === 'secretary') {
        db.get(HAS_RECORDS_SQL, [id, id, id], (err, row) => {
            if (err) return res.status(500).json({ error: err.message });
            if (row && row.has_records === 1) {
                return res.status(403).json({ error: 'Cannot delete patient: Reports or audiograms exist.' });
            }
            proceedWithDelete();
        });
    } else {
        proceedWithDelete();
    }

    function proceedWithDelete() {
        // SQLite foreign key support might need to be enabled if we want cascading deletes, 
        // but we'll do it manually to be safe or rely on the schema if it's there.
        db.serialize(() => {
            db.run('DELETE FROM patient_reports WHERE patient_id = ?', [id]);
            db.run('DELETE FROM patient_procedures WHERE patient_id = ?', [id]);
            db.run('DELETE FROM patient_audiograms WHERE patient_id = ?', [id]);
            db.run('DELETE FROM medical_histories WHERE patient_id = ?', [id]);
            db.run('DELETE FROM patients WHERE id = ?', [id], function(err) {
                if (err) return res.status(500).json({ error: err.message });
                broadcastEvent(req, 'patient_deleted', { id });
                res.json({ message: 'Deleted' });
            });
        });
    }
});

// --- Procedure Routes ---
app.get('/api/procedures/:patientId', (req, res) => {
    db.all('SELECT * FROM patient_procedures WHERE patient_id = ? ORDER BY date DESC', [req.params.patientId], (err, rows) => {
        if (err) return res.status(500).json({ error: err.message });
        res.json(rows);
    });
});

app.post('/api/procedures', (req, res) => {
    const { patient_id, procedure_name } = req.body;
    if (!patient_id) return res.status(400).json({ error: 'Patient ID is required' });
    if (!procedure_name || procedure_name.trim() === '') return res.status(400).json({ error: 'Procedure name is required' });

    db.run('INSERT INTO patient_procedures (patient_id, procedure_name, date) VALUES (?, ?, datetime("now", "localtime"))', 
        [patient_id, procedure_name], function(err) {
        if (err) return res.status(500).json({ error: err.message });
        const newProcId = this.lastID;

        db.get('SELECT GROUP_CONCAT(procedure_name, ", ") as procedure_name FROM (SELECT procedure_name FROM patient_procedures WHERE patient_id = ? ORDER BY id ASC)', [patient_id], (err, row) => {
             const latest_procedure = row && row.procedure_name ? row.procedure_name : procedure_name;
             broadcastEvent(req, 'procedure_added', { id: newProcId, patient_id, procedure_name, latest_procedure, date: new Date().toISOString() });
             res.json({ id: newProcId });
        });
    });
});

app.put('/api/procedures/:id', (req, res) => {
    const { id } = req.params;
    const { procedure_name } = req.body;
    db.run('UPDATE patient_procedures SET procedure_name = ? WHERE id = ?', 
        [procedure_name, id], function(err) {
        if (err) return res.status(500).json({ error: err.message });
        res.json({ message: 'Procedure updated successfully' });
    });
});

app.delete('/api/procedures/:id', (req, res) => {
    const { id } = req.params;
    const patientId = req.query.patientId;
    db.run('DELETE FROM patient_procedures WHERE id = ?', [id], function(err) {
        if (err) return res.status(500).json({ error: err.message });
        
        db.get('SELECT GROUP_CONCAT(procedure_name, ", ") as procedure_name FROM (SELECT procedure_name FROM patient_procedures WHERE patient_id = ? ORDER BY id ASC)', [patientId], (err, row) => {
             const latest_procedure = row && row.procedure_name ? row.procedure_name : '-';
             broadcastEvent(req, 'procedure_deleted', { id, patient_id: patientId, latest_procedure });
             res.json({ message: 'Procedure deleted successfully' });
        });
    });
});

// --- Report Routes ---
app.get('/api/reports/:patientId', (req, res) => {
    db.all('SELECT * FROM patient_reports WHERE patient_id = ? ORDER BY date DESC', [req.params.patientId], (err, rows) => {
        if (err) return res.status(500).json({ error: err.message });
        res.json(rows);
    });
});

app.post('/api/reports', requireRole('admin'), (req, res) => {
    const { patient_id, report_content, diagnosis } = req.body;
    if (!patient_id) return res.status(400).json({ error: 'Patient ID is required' });
    if (!diagnosis || diagnosis.trim() === '') return res.status(400).json({ error: 'Diagnosis is required' });

    db.run('INSERT INTO patient_reports (patient_id, report_content, diagnosis, date) VALUES (?, ?, ?, datetime("now", "localtime"))', 
        [patient_id, report_content, diagnosis], function(err) {
        if (err) return res.status(500).json({ error: err.message });
        const lastID = this.lastID;
        db.get(HAS_RECORDS_SQL, [patient_id, patient_id, patient_id], (err2, row) => {
            broadcastEvent(req, 'report_added', { id: lastID, patient_id, report_content, diagnosis, has_records: row ? row.has_records : 1, date: new Date().toISOString() });
            res.json({ id: lastID });
        });
    });
});

app.put('/api/reports/:id', requireRole('admin'), (req, res) => {
    const { id } = req.params;
    const { report_content, diagnosis } = req.body;
    db.run('UPDATE patient_reports SET report_content = ?, diagnosis = ? WHERE id = ?', 
        [report_content, diagnosis, id], function(err) {
        if (err) return res.status(500).json({ error: err.message });
        broadcastEvent(req, 'report_updated', { id, report_content, diagnosis });
        res.json({ message: 'Report updated successfully' });
    });
});

app.delete('/api/reports/:id', requireRole('admin'), (req, res) => {
    const { id } = req.params;
    const patientId = req.query.patientId;
    db.run('DELETE FROM patient_reports WHERE id = ?', [id], function(err) {
        if (err) return res.status(500).json({ error: err.message });

        db.get('SELECT diagnosis FROM patient_reports WHERE patient_id = ? ORDER BY date DESC LIMIT 1', [patientId], (err, dRow) => {
             const latest_diagnosis = dRow ? dRow.diagnosis : '-';
             
             db.get(HAS_RECORDS_SQL, [patientId, patientId, patientId], (err2, hRow) => {
                 broadcastEvent(req, 'report_deleted', { id, patient_id: patientId, latest_diagnosis, has_records: hRow ? hRow.has_records : 0 });
                 res.json({ message: 'Report deleted successfully' });
             });
        });
    });
});

// --- Medical History Routes ---
app.get('/api/medical-history/:patientId', requireRole('admin'), (req, res) => {
    const { patientId } = req.params;
    db.get('SELECT * FROM medical_histories WHERE patient_id = ?', [patientId], (err, row) => {
        if (err) return res.status(500).json({ error: err.message });
        res.json(row || { patient_id: parseInt(patientId), present_history: '', past_history: '', family_history: '', medications: '' });
    });
});

app.put('/api/medical-history/:patientId', requireRole('admin'), (req, res) => {
    const { patientId } = req.params;
    const { present_history, past_history, family_history, medications } = req.body;
    
    db.run(`INSERT INTO medical_histories (patient_id, present_history, past_history, family_history, medications)
            VALUES (?, ?, ?, ?, ?)
            ON CONFLICT(patient_id) DO UPDATE SET
                present_history = excluded.present_history,
                past_history = excluded.past_history,
                family_history = excluded.family_history,
                medications = excluded.medications`,
        [patientId, present_history || '', past_history || '', family_history || '', medications || ''],
        function(err) {
            if (err) return res.status(500).json({ error: err.message });
            db.get(HAS_RECORDS_SQL, [patientId, patientId, patientId], (err2, row) => {
                broadcastEvent(req, 'medical_history_updated', { patient_id: parseInt(patientId), present_history, past_history, family_history, medications, has_records: row ? row.has_records : 0 });
                res.json({ message: 'Medical history updated successfully' });
            });
        });
});

// --- Audiogram Routes ---
app.get('/api/audiograms/:patientId', (req, res) => {
    db.all('SELECT * FROM patient_audiograms WHERE patient_id = ? ORDER BY date DESC', [req.params.patientId], (err, rows) => {
        if (err) return res.status(500).json({ error: err.message });
        res.json(rows);
    });
});

app.post('/api/audiograms', requireRole('admin'), (req, res) => {
    const { patient_id, audiogram_data } = req.body;
    db.run('INSERT INTO patient_audiograms (patient_id, audiogram_data, date) VALUES (?, ?, datetime("now", "localtime"))',
        [patient_id, audiogram_data], function(err) {
        if (err) return res.status(500).json({ error: err.message });
        const lastID = this.lastID;
        db.get(HAS_RECORDS_SQL, [patient_id, patient_id, patient_id], (err2, row) => {
            broadcastEvent(req, 'audiogram_added', { id: lastID, patient_id, audiogram_data, has_records: row ? row.has_records : 1, date: new Date().toISOString() });
            res.json({ id: lastID });
        });
    });
});

app.delete('/api/audiograms/:id', requireRole('admin'), (req, res) => {
    const { id } = req.params;
    const patientId = req.query.patientId;
    db.run('DELETE FROM patient_audiograms WHERE id = ?', [id], function(err) {
        if (err) return res.status(500).json({ error: err.message });
        
        db.get(HAS_RECORDS_SQL, [patientId, patientId, patientId], (err2, row) => {
            broadcastEvent(req, 'audiogram_deleted', { id, patient_id: patientId, has_records: row ? row.has_records : 0 });
            res.json({ message: 'Audiogram deleted successfully' });
        });
    });
});


io.on('connection', (socket) => {
    socket.on('disconnect', () => {
        // Handle disconnect if needed
    });
});



server.listen(PORT, HOST, () => {
    console.log(`Server running on http://localhost:${PORT}`);
    if (NETWORK_MODE) {
        const nets = require('os').networkInterfaces();
        let localIP = 'localhost';
        for (const name of Object.keys(nets)) {
            for (const net of nets[name]) {
                if (net.family === 'IPv4' && !net.internal) {
                    localIP = net.address;
                    break;
                }
            }
        }
        console.log(`Network access:    http://${localIP}:${PORT}`);
    } else {
        console.log('Local only mode. Use --network flag for WiFi access.');
    }
});
