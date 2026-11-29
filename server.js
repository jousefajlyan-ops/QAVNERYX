
require('dotenv').config();

const express = require('express');
const cors = require('cors');
const db = require('./db');
const authenticate = require('./middleware/auth');

const app = express();
const PORT = process.env.PORT || 5000;

// ==========================================
// MIDDLEWARE
// ==========================================

app.use(cors());
app.use(express.json({ limit: '1mb' }));

// ==========================================
// SERVER STATUS
// ==========================================

app.get('/', (req, res) => {
    res.json({
        success: true,
        message: 'QAVNERYX Backend is Running Successfully!'
    });
});

// ==========================================
// DATABASE STATUS
// ==========================================

app.get('/api/test-db', (req, res) => {
    db.query('SELECT 1 AS test', (err) => {
        if (err) {
            console.error('Database connection failed:', err.message);

            return res.status(500).json({
                success: false,
                message: 'Database connection failed.'
            });
        }

        res.json({
            success: true,
            message: 'Database Connected Successfully!'
        });
    });
});

// ==========================================
// AUTHENTICATION
// ==========================================

const authRoutes = require('./routes/auth');

app.use('/api/auth', authRoutes);

// ==========================================
// EMPLOYEES
// ==========================================

const employeesRoutes = require('./routes/employees');

app.use('/api/employees', authenticate, employeesRoutes);

// ==========================================
// DEPARTMENTS
// ==========================================

const departmentsRoutes = require('./routes/departments');

app.use('/api/departments', authenticate, departmentsRoutes);

// ==========================================
// PROJECTS
// ==========================================

const projectsRoutes = require('./routes/projects');

app.use('/api/projects', authenticate, projectsRoutes);

// ==========================================
// CLIENTS
// ==========================================

const clientsRoutes = require('./routes/clients');

app.use('/api/clients', authenticate, clientsRoutes);

// ====================================
//finance
//=====================================

const financeRoutes = require("./routes/finance");

app.use("/api/finance", authenticate, financeRoutes);

// ========================================
// inventory
// ========================================

const inventoryRoutes = require("./routes/inventory");

app.use("/api/inventory", authenticate, inventoryRoutes);

// ==========================================
// purchases
// ==========================================

const purchasesRoutes = require("./routes/purchases");

app.use("/api/purchases", authenticate, purchasesRoutes);

// =========================================
// Documents
// =========================================

const documentsRoutes = require("./routes/documents");

app.use("/api/documents", authenticate, documentsRoutes);

// =========================================
// analytics
// =========================================

const analyticsRoutes = require('./routes/analytics');

app.use('/api/analytics', authenticate, analyticsRoutes);

// ==========================================
// comunication
// ==========================================

const communicationRoutes = require('./routes/communication');

app.use('/api/communication', authenticate, communicationRoutes);

// =========================================
// setting
// =========================================

const settingsRoutes = require('./routes/settings');

app.use('/api/settings', authenticate, settingsRoutes);

// =========================================
// help
// =========================================

const helpRoutes = require('./routes/help');

app.use('/api/help', authenticate, helpRoutes);

// ==========================================
// DASHBOARD
// ==========================================

const dashboardRoutes = require('./routes/dashboard');

app.use('/api/dashboard', authenticate, dashboardRoutes);

// ==========================================
// UNKNOWN API ROUTES
// ==========================================

app.use('/api', (req, res) => {
    res.status(404).json({
        success: false,
        message: 'API endpoint not found.'
    });
});

// ==========================================
// ERROR HANDLER
// ==========================================

app.use((err, req, res, next) => {
    console.error('Server error:', err.message);

    res.status(500).json({
        success: false,
        message: 'Internal server error.'
    });
});

// ==========================================
// START SERVER
// ==========================================

app.listen(PORT, () => {
    console.log(`QAVNERYX Server is running on port ${PORT}`);
});
