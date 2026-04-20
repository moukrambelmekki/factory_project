require('dotenv').config();
const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const cors = require('cors');
const path = require('path');
const { MongoClient } = require('mongodb');
const bcrypt = require('bcrypt');

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: "*" } });

app.use(cors());
app.use(express.json());

// Serve frontend static files
app.use(express.static(path.join(__dirname, '..', 'frontend')));

const mongoUri = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017';
const mongoDbName = process.env.MONGODB_DB_NAME || 'smart_factory_db';

let mongoClient;
let db;
let usersCol;
let machinesCol;
let maintenanceTicketsCol;
let plcReadingsCol;
let plcAlertsCol;
let countersCol;

const ALLOWED_ROLES = new Set(['manager', 'maintenance', 'operator']);
const PASSWORD_SALT_ROUNDS = 10;
let lastBroadcastPlcAlertId = null;

const DEFAULT_MACHINES = [
    { id: 1, name: 'Broyeur', type: 'Crusher' },
    { id: 2, name: 'Atomiseur', type: 'Sprayer' },
    { id: 3, name: 'Presse', type: 'Press' },
    { id: 4, name: 'Séchoir', type: 'Dryer' },
    { id: 5, name: 'Imprimante', type: 'Printer' },
    { id: 6, name: 'Four', type: 'Oven' },
    { id: 7, name: 'Marpack', type: 'Packer' }
];

const DEFAULT_USERS = [
    { username: 'manager', password: 'manager123', role: 'manager', assigned_machine: null },
    { username: 'operator1', password: 'op123', role: 'operator', assigned_machine: 'Broyeur' },
    { username: 'operator2', password: 'op123', role: 'operator', assigned_machine: 'Atomiseur' }
];

function normalizeText(value) {
    return typeof value === 'string' ? value.trim() : '';
}

function isBcryptHash(value) {
    return typeof value === 'string' && /^\$2[aby]\$\d{2}\$/.test(value);
}

async function hashPassword(password) {
    return bcrypt.hash(password, PASSWORD_SALT_ROUNDS);
}

async function verifyPassword(candidatePassword, storedPassword) {
    if (typeof storedPassword !== 'string' || !storedPassword) {
        return false;
    }

    if (isBcryptHash(storedPassword)) {
        return bcrypt.compare(candidatePassword, storedPassword);
    }

    return candidatePassword === storedPassword;
}

function normalizeTicketStatus(value) {
    const raw = normalizeText(value).toLowerCase();
    if (raw === 'pending') return 'Pending';
    if (raw === 'in-progress' || raw === 'in progress') return 'In-Progress';
    if (raw === 'resolved') return 'Resolved';
    return '';
}

function extractUpdatedDoc(result) {
    if (!result) {
        return null;
    }

    if (result.value) {
        return result.value;
    }

    return result;
}

async function getNextSequence(name) {
    const result = await countersCol.findOneAndUpdate(
        { _id: name },
        { $inc: { seq: 1 } },
        { upsert: true, returnDocument: 'after' }
    );

    const updated = extractUpdatedDoc(result);
    if (updated && typeof updated.seq === 'number') {
        return updated.seq;
    }

    const fallback = await countersCol.findOne({ _id: name });
    return fallback?.seq || 1;
}

async function ensureCounterAtLeast(name, minValue) {
    await countersCol.updateOne(
        { _id: name },
        { $max: { seq: minValue } },
        { upsert: true }
    );
}

async function findMaxNumericField(collection, fieldName) {
    const docs = await collection
        .find({ [fieldName]: { $type: 'number' } }, { projection: { [fieldName]: 1, _id: 0 } })
        .sort({ [fieldName]: -1 })
        .limit(1)
        .toArray();

    if (!docs[0] || typeof docs[0][fieldName] !== 'number') {
        return 0;
    }

    return docs[0][fieldName];
}

async function buildMachineNameMap() {
    const machines = await machinesCol.find({}, { projection: { id: 1, name: 1, _id: 0 } }).toArray();
    const nameMap = new Map();

    machines.forEach(machine => {
        if (typeof machine.id === 'number') {
            nameMap.set(machine.id, machine.name);
        }
    });

    return nameMap;
}

function buildMockLatestRows() {
    return [
        { machine_name: 'Broyeur', machine_id: 1, timestamp: new Date(), status_bits: 1, sensor_data: { temperature: 42, speed: 1500, status: 'ON', pressure: 2.1 } },
        { machine_name: 'Atomiseur', machine_id: 2, timestamp: new Date(), status_bits: 1, sensor_data: { temperature: 38, speed: 1200, status: 'ON', pressure: 1.8 } },
        { machine_name: 'Presse', machine_id: 3, timestamp: new Date(), status_bits: 1, sensor_data: { temperature: 45, speed: 1800, status: 'ON', pressure: 2.5 } },
        { machine_name: 'Séchoir', machine_id: 4, timestamp: new Date(), status_bits: 1, sensor_data: { temperature: 65, speed: 800, status: 'ON', pressure: 1.2 } },
        { machine_name: 'Imprimante', machine_id: 5, timestamp: new Date(), status_bits: 1, sensor_data: { temperature: 35, speed: 2000, status: 'ON', pressure: 1.5 } },
        { machine_name: 'Four', machine_id: 6, timestamp: new Date(), status_bits: 1, sensor_data: { temperature: 180, speed: 600, status: 'ON', pressure: 0.8 } },
        { machine_name: 'Marpack', machine_id: 7, timestamp: new Date(), status_bits: 1, sensor_data: { temperature: 28, speed: 900, status: 'ON', pressure: 1.0 } }
    ];
}

function hasAnyPlcReading(rows) {
    return Array.isArray(rows) && rows.some(row => row && row.timestamp);
}

async function getLatestPlcRows() {
    const readings = await plcReadingsCol
        .find({}, { projection: { machine_id: 1, timestamp: 1, status_bits: 1, sensor_data: 1, _id: 0 } })
        .sort({ timestamp: -1 })
        .toArray();

    const latestByMachine = new Map();
    readings.forEach(reading => {
        if (typeof reading.machine_id === 'number' && !latestByMachine.has(reading.machine_id)) {
            latestByMachine.set(reading.machine_id, reading);
        }
    });

    const machineNameMap = await buildMachineNameMap();
    const rows = [];

    machineNameMap.forEach((machineName, machineId) => {
        const latest = latestByMachine.get(machineId);
        rows.push({
            machine_name: machineName,
            machine_id: machineId,
            timestamp: latest?.timestamp || null,
            status_bits: latest?.status_bits || 0,
            sensor_data: latest?.sensor_data || {}
        });
    });

    rows.sort((a, b) => a.machine_id - b.machine_id);
    return rows;
}

async function initializeMongo() {
    mongoClient = new MongoClient(mongoUri, { serverSelectionTimeoutMS: 5000 });
    await mongoClient.connect();

    db = mongoClient.db(mongoDbName);
    usersCol = db.collection('users');
    machinesCol = db.collection('machines');
    maintenanceTicketsCol = db.collection('maintenance_tickets');
    plcReadingsCol = db.collection('plc_readings');
    plcAlertsCol = db.collection('plc_alerts');
    countersCol = db.collection('counters');

    await usersCol.createIndex({ username: 1 }, { unique: true });
    await machinesCol.createIndex({ name: 1 }, { unique: true });
    await machinesCol.createIndex({ id: 1 }, { unique: true });
    await maintenanceTicketsCol.createIndex({ ticket_id: 1 }, { unique: true });
    await plcAlertsCol.createIndex({ id: 1 }, { unique: true, sparse: true });
    await plcReadingsCol.createIndex({ machine_id: 1, timestamp: -1 });
    await plcAlertsCol.createIndex({ machine_id: 1, timestamp: -1 });

    for (const machine of DEFAULT_MACHINES) {
        await machinesCol.updateOne({ name: machine.name }, { $setOnInsert: machine }, { upsert: true });
    }

    const defaultUsers = await Promise.all(DEFAULT_USERS.map(async user => ({
        ...user,
        password: await hashPassword(user.password)
    })));

    for (const user of defaultUsers) {
        await usersCol.updateOne({ username: user.username }, { $setOnInsert: user }, { upsert: true });
    }

    const maxMachineId = await findMaxNumericField(machinesCol, 'id');
    const maxTicketId = await findMaxNumericField(maintenanceTicketsCol, 'ticket_id');
    const maxAlertId = await findMaxNumericField(plcAlertsCol, 'id');

    await ensureCounterAtLeast('machines', maxMachineId);
    await ensureCounterAtLeast('maintenance_tickets', maxTicketId);
    await ensureCounterAtLeast('plc_alerts', maxAlertId);

    console.log(`Connected to MongoDB: ${mongoDbName}`);
}

async function broadcastNewPlcAlerts() {
    try {
        if (lastBroadcastPlcAlertId === null) {
            lastBroadcastPlcAlertId = await findMaxNumericField(plcAlertsCol, 'id');
            return;
        }

        const alerts = await plcAlertsCol
            .find({ id: { $gt: lastBroadcastPlcAlertId } }, { projection: { _id: 0 } })
            .sort({ id: 1 })
            .limit(50)
            .toArray();

        if (alerts.length === 0) {
            return;
        }

        const machineNameMap = await buildMachineNameMap();
        alerts.forEach(alert => {
            const payload = {
                id: alert.id,
                machine_name: machineNameMap.get(alert.machine_id) || `Machine ${alert.machine_id}`,
                timestamp: alert.timestamp,
                level: alert.level,
                message: alert.message,
                status_code: alert.status_code
            };
            io.emit('plc_alert', payload);
        });

        lastBroadcastPlcAlertId = Number(alerts[alerts.length - 1].id) || lastBroadcastPlcAlertId;
    } catch (alertErr) {
        console.error('Error broadcasting alerts:', alertErr);
    }
}

function startRealtimeBroadcasting() {
    setInterval(async () => {
        try {
            const latestRows = await getLatestPlcRows();
            const hasLiveReadings = hasAnyPlcReading(latestRows);

            let plcData;
            if (!hasLiveReadings) {
                // Use mock data for testing when database is empty
                const mockData = [
                    { machine_name: 'Broyeur', machine_id: 1, timestamp: new Date(), status_bits: 1, sensor_data: { temperature: Math.floor(Math.random() * 10) + 35, speed: Math.floor(Math.random() * 500) + 1200, status: 'ON', pressure: (Math.random() * 1.5 + 1).toFixed(1) } },
                    { machine_name: 'Atomiseur', machine_id: 2, timestamp: new Date(), status_bits: 1, sensor_data: { temperature: Math.floor(Math.random() * 8) + 32, speed: Math.floor(Math.random() * 400) + 1000, status: 'ON', pressure: (Math.random() * 1.2 + 1.5).toFixed(1) } },
                    { machine_name: 'Presse', machine_id: 3, timestamp: new Date(), status_bits: 1, sensor_data: { temperature: Math.floor(Math.random() * 12) + 38, speed: Math.floor(Math.random() * 600) + 1400, status: 'ON', pressure: (Math.random() * 2 + 1.8).toFixed(1) } },
                    { machine_name: 'Séchoir', machine_id: 4, timestamp: new Date(), status_bits: 1, sensor_data: { temperature: Math.floor(Math.random() * 15) + 55, speed: Math.floor(Math.random() * 300) + 700, status: 'ON', pressure: (Math.random() * 0.8 + 0.9).toFixed(1) } },
                    { machine_name: 'Imprimante', machine_id: 5, timestamp: new Date(), status_bits: 1, sensor_data: { temperature: Math.floor(Math.random() * 6) + 30, speed: Math.floor(Math.random() * 800) + 1600, status: 'ON', pressure: (Math.random() * 1 + 1.2).toFixed(1) } },
                    { machine_name: 'Four', machine_id: 6, timestamp: new Date(), status_bits: 1, sensor_data: { temperature: Math.floor(Math.random() * 20) + 160, speed: Math.floor(Math.random() * 200) + 500, status: 'ON', pressure: (Math.random() * 0.5 + 0.6).toFixed(1) } },
                    { machine_name: 'Marpack', machine_id: 7, timestamp: new Date(), status_bits: 1, sensor_data: { temperature: Math.floor(Math.random() * 5) + 25, speed: Math.floor(Math.random() * 400) + 700, status: 'ON', pressure: (Math.random() * 0.8 + 0.8).toFixed(1) } }
                ];
                plcData = mockData.map(row => ({
                    machine_id: row.machine_id,
                    machine_name: row.machine_name,
                    data: row.sensor_data,
                    timestamp: row.timestamp,
                    status_bits: row.status_bits
                }));
            } else {
                plcData = latestRows.map(row => ({
                    machine_id: row.machine_id,
                    machine_name: row.machine_name,
                    data: row.sensor_data,
                    timestamp: row.timestamp,
                    status_bits: row.status_bits
                }));
            }

            io.emit('factory_live_data', plcData);
            await broadcastNewPlcAlerts();
        } catch (err) {
            console.error('Error broadcasting PLC data:', err);
        }
    }, 2000); // Broadcast every 2 seconds
}

// --- 1. UNIFIED LOGIN ROUTE ---
// Handles both Manager and Operator logins
app.post('/api/login', async (req, res) => {
    const { username, password } = req.body;
    console.log(`Log: Login attempt for: ${username}`);

    try {
        const user = await usersCol.findOne(
            { username },
            { projection: { _id: 0, username: 1, assigned_machine: 1, role: 1, password: 1 } }
        );

        if (user && await verifyPassword(password, user.password)) {
            if (!isBcryptHash(user.password)) {
                const upgradedPassword = await hashPassword(password);
                await usersCol.updateOne({ username }, { $set: { password: upgradedPassword } });
            }

            const safeUser = {
                username: user.username,
                assigned_machine: user.assigned_machine,
                role: user.role
            };

            console.log(`Log: Login Successful: ${username} (${user.role})`);
            res.json({ success: true, user: safeUser });
        } else {
            res.status(401).json({ success: false, message: "Invalid credentials" });
        }
    } catch (err) {
        console.error("Database Error:", err.message);
        res.status(500).json({ error: 'Database Error' });
    }
});

// --- 2. USER MANAGEMENT (For Manager Dashboard) ---

// Fetch all users to show in the table
app.get('/api/users', async (req, res) => {
    try {
        const users = await usersCol
            .find({}, { projection: { _id: 0, username: 1, role: 1, assigned_machine: 1 } })
            .sort({ role: -1 })
            .toArray();
        res.json(users);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// Create a new user account
app.post('/api/register', async (req, res) => {
    const username = normalizeText(req.body.username);
    const password = typeof req.body.password === 'string' ? req.body.password : '';
    const role = normalizeText(req.body.role).toLowerCase();
    const machine = normalizeText(req.body.machine);

    try {
        if (!username) {
            return res.status(400).json({ error: 'Username is required' });
        }

        if (username.length < 3 || username.length > 50) {
            return res.status(400).json({ error: 'Username must be between 3 and 50 characters' });
        }

        if (!password || password.length < 6) {
            return res.status(400).json({ error: 'Password must be at least 6 characters' });
        }

        if (!ALLOWED_ROLES.has(role)) {
            return res.status(400).json({ error: 'Role must be manager, maintenance, or operator' });
        }

        let assignedMachine = null;
        if (role === 'operator') {
            if (!machine || machine === 'None') {
                return res.status(400).json({ error: 'Operator must be assigned to a machine' });
            }

            const machineCheck = await machinesCol.findOne({ name: machine }, { projection: { _id: 1 } });
            if (!machineCheck) {
                return res.status(400).json({ error: 'Assigned machine does not exist' });
            }
            assignedMachine = machine;
        }

        const hashedPassword = await hashPassword(password);

        await usersCol.insertOne({
            username,
            password: hashedPassword,
            role,
            assigned_machine: assignedMachine
        });
        res.status(200).json({ message: "User created" });
    } catch (err) {
        if (err.code === 11000) {
            return res.status(400).json({ error: 'Username already exists' });
        }
        res.status(500).json({ error: err.message });
    }
});

// --- 3. MAINTENANCE TICKETS ---

app.post('/send_fault', async (req, res) => {
    const { machineName, faultType, operator, status } = req.body;
    try {
        const now = new Date();
        const ticketId = await getNextSequence('maintenance_tickets');
        const initialStatus = normalizeTicketStatus(status) || 'Pending';
        const ticket = {
            ticket_id: ticketId,
            machine_name: machineName,
            fault_type: faultType,
            operator_name: operator,
            status: initialStatus,
            created_at: now,
            updated_at: now,
            fault_started_at: now,
            fault_ended_at: initialStatus === 'Resolved' ? now : null,
            resolved_by: null,
            status_history: [
                {
                    status: initialStatus,
                    at: now,
                    by: normalizeText(operator) || 'operator'
                }
            ]
        };

        await maintenanceTicketsCol.insertOne(ticket);
        io.emit('notify_maintenance', ticket); 
        res.status(200).json({ message: 'Success', ticket });
    } catch (err) {
        res.status(500).json({ error: 'Database Error' });
    }
});

app.get('/tickets', async (req, res) => {
    try {
        const tickets = await maintenanceTicketsCol
            .find({}, { projection: { _id: 0 } })
            .sort({ updated_at: -1, created_at: -1 })
            .limit(100)
            .toArray();
        res.json(tickets);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.get('/machines', async (req, res) => {
    try {
        const machines = await machinesCol.find({}, { projection: { _id: 0 } }).sort({ id: 1 }).toArray();
        res.json(machines);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// Create a new machine
app.post('/api/machines', async (req, res) => {
    const name = normalizeText(req.body.name);
    const type = normalizeText(req.body.type);

    try {
        if (!name) {
            return res.status(400).json({ error: 'Machine name is required' });
        }

        if (name.length < 2 || name.length > 60) {
            return res.status(400).json({ error: 'Machine name must be between 2 and 60 characters' });
        }

        if (type && type.length > 60) {
            return res.status(400).json({ error: 'Machine type must be 60 characters or less' });
        }
        
        const nextId = await getNextSequence('machines');
        const machine = { id: nextId, name, type: type || 'Unspecified' };

        await machinesCol.insertOne(machine);
        res.status(201).json({ message: 'Machine created successfully', machine });
    } catch (err) {
        if (err.code === 11000) {
            return res.status(400).json({ error: 'Machine name already exists' });
        }
        res.status(500).json({ error: err.message });
    }
});

app.put('/ticket/:id', async (req, res) => {
    const { id } = req.params;
    const status = normalizeTicketStatus(req.body.status);
    const actor = normalizeText(req.body.resolvedBy || req.body.updatedBy || req.body.technician) || 'maintenance';

    if (!status) {
        return res.status(400).json({ error: 'Invalid status. Use Pending, In-Progress, or Resolved.' });
    }

    try {
        const ticketId = Number(id);
        const existing = await maintenanceTicketsCol.findOne({ ticket_id: ticketId }, { projection: { _id: 0 } });
        if (!existing) {
            return res.status(404).json({ error: 'Ticket not found' });
        }

        const now = new Date();
        const setFields = {
            status,
            updated_at: now
        };

        if (!existing.fault_started_at) {
            setFields.fault_started_at = existing.created_at || now;
        }

        if (status === 'Resolved') {
            setFields.fault_ended_at = now;
            setFields.resolved_by = actor;
        }

        const updatedResult = await maintenanceTicketsCol.findOneAndUpdate(
            { ticket_id: ticketId },
            {
                $set: setFields,
                $push: {
                    status_history: {
                        status,
                        at: now,
                        by: actor
                    }
                }
            },
            { returnDocument: 'after' }
        );

        const ticket = extractUpdatedDoc(updatedResult);
        if (!ticket) {
            return res.status(404).json({ error: 'Ticket not found' });
        }

        delete ticket._id;
        io.emit('ticket_updated', ticket);
        res.json({ message: 'Updated successfully', ticket });
    } catch (err) {
        res.status(500).json({ error: 'Database error' });
    }
});

// --- PLC DATA ENDPOINTS ---

// Get latest PLC readings for all machines
app.get('/api/plc/latest', async (req, res) => {
    try {
        const latestRows = await getLatestPlcRows();
        const hasLiveReadings = hasAnyPlcReading(latestRows);
        
        // If no data in database, return mock data for testing
        if (!hasLiveReadings) {
            res.json(buildMockLatestRows());
        } else {
            res.json(latestRows);
        }
    } catch (err) {
        console.error('Error fetching PLC data:', err);
        res.status(500).json({ error: 'Database error' });
    }
});

// Get PLC readings for a specific machine
app.get('/api/plc/machine/:machineId', async (req, res) => {
    const machineId = Number(req.params.machineId);
    try {
        const machine = await machinesCol.findOne({ id: machineId }, { projection: { _id: 0, name: 1 } });
        const readings = await plcReadingsCol
            .find({ machine_id: machineId }, { projection: { _id: 0, timestamp: 1, status_bits: 1, sensor_data: 1 } })
            .sort({ timestamp: -1 })
            .limit(50)
            .toArray();

        const machineName = machine?.name || `Machine ${machineId}`;
        const response = readings.map(reading => ({
            machine_name: machineName,
            timestamp: reading.timestamp,
            status_bits: reading.status_bits,
            sensor_data: reading.sensor_data
        }));

        res.json(response);
    } catch (err) {
        console.error('Error fetching machine PLC data:', err);
        res.status(500).json({ error: 'Database error' });
    }
});

// Get PLC alerts
app.get('/api/plc/alerts', async (req, res) => {
    try {
        const machineNameMap = await buildMachineNameMap();
        const alerts = await plcAlertsCol
            .find({}, { projection: { _id: 0, id: 1, machine_id: 1, timestamp: 1, level: 1, message: 1, status_code: 1 } })
            .sort({ timestamp: -1 })
            .limit(100)
            .toArray();

        const response = alerts.map(alert => ({
            id: alert.id,
            machine_name: machineNameMap.get(alert.machine_id) || `Machine ${alert.machine_id}`,
            timestamp: alert.timestamp,
            level: alert.level,
            message: alert.message,
            status_code: alert.status_code
        }));

        res.json(response);
    } catch (err) {
        console.error('Error fetching PLC alerts:', err);
        res.status(500).json({ error: 'Database error' });
    }
});



const PORT = process.env.SERVER_PORT || 3000;

async function startServer() {
    try {
        await initializeMongo();
        startRealtimeBroadcasting();
        server.listen(PORT, () => console.log(`🚀 Server active on port ${PORT}`));
    } catch (err) {
        console.error('Failed to initialize MongoDB:', err.message);
        process.exit(1);
    }
}

startServer();