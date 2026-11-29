
const express = require('express');
const router = express.Router();

const db = require('../db');
const authorize = require('../middleware/authorize');
const logActivity = require('../middleware/activityLogger');

// ==========================================
// HELPERS
// ==========================================

const allowedTypes = ['Corporate', 'Individual'];
const allowedStatuses = ['Active', 'Potential', 'Inactive'];

function sendDatabaseError(res, error, message) {
    console.error(message, error.message);

    if (error.code === 'ER_DUP_ENTRY') {
        return res.status(409).json({
            success: false,
            message: 'A client with this email already exists.'
        });
    }

    return res.status(500).json({
        success: false,
        message: 'A database error occurred.'
    });
}

function validateClient(data, isUpdate = false) {
    const {
        client_name,
        email,
        client_type,
        status,
        revenue
    } = data;

    if (
        typeof client_name !== 'string' ||
        !client_name.trim() ||
        typeof email !== 'string' ||
        !email.trim()
    ) {
        return 'Client name and email are required.';
    }

    if (client_name.trim().length > 150) {
        return 'Client name cannot exceed 150 characters.';
    }

    if (email.trim().length > 150) {
        return 'Email cannot exceed 150 characters.';
    }

    const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

    if (!emailPattern.test(email.trim())) {
        return 'Please provide a valid email address.';
    }

    if (
        isUpdate &&
        !allowedTypes.includes(client_type)
    ) {
        return 'Invalid client type.';
    }

    if (
        isUpdate &&
        !allowedStatuses.includes(status)
    ) {
        return 'Invalid client status.';
    }

    if (
        !isUpdate &&
        client_type !== undefined &&
        !allowedTypes.includes(client_type)
    ) {
        return 'Invalid client type.';
    }

    if (
        !isUpdate &&
        status !== undefined &&
        !allowedStatuses.includes(status)
    ) {
        return 'Invalid client status.';
    }

    const clientRevenue = Number(revenue ?? 0);

    if (
        !Number.isFinite(clientRevenue) ||
        clientRevenue < 0
    ) {
        return 'Revenue must be a valid non-negative number.';
    }

    return null;
}

// ==========================================
// GET ALL CLIENTS
// ==========================================

router.get('/', authorize('clients.view'), (req, res) => {
    const sql = `
        SELECT
            c.*,
            (
                SELECT COUNT(*)
                FROM projects p
                WHERE p.client_name = CASE
                    WHEN c.client_type = 'Corporate'
                         AND c.company_name IS NOT NULL
                         AND c.company_name != ''
                    THEN c.company_name
                    ELSE c.client_name
                END
            ) AS projects_count
        FROM clients c
        ORDER BY c.created_at DESC
    `;

    db.query(sql, (err, clients) => {
        if (err) {
            return sendDatabaseError(
                res,
                err,
                'Get clients error:'
            );
        }

        const statistics = {
            totalClients: clients.length,

            activeClients: clients.filter(
                client => client.status === 'Active'
            ).length,

            potentialClients: clients.filter(
                client => client.status === 'Potential'
            ).length,

            totalRevenue: clients.reduce(
                (total, client) =>
                    total + Number(client.revenue || 0),
                0
            )
        };

        res.json({
            success: true,
            clients,
            statistics
        });
    });
});

// ==========================================
// ADD CLIENT
// ==========================================

router.post('/', authorize('clients.create'), (req, res) => {
    const validationError = validateClient(req.body);

    if (validationError) {
        return res.status(400).json({
            success: false,
            message: validationError
        });
    }

    const {
        client_name,
        company_name,
        email,
        phone,
        client_type,
        status,
        revenue
    } = req.body;

    const type = client_type || 'Corporate';
    const clientStatus = status || 'Potential';
    const clientRevenue = Number(revenue ?? 0);

    const sql = `
        INSERT INTO clients (
            client_name,
            company_name,
            email,
            phone,
            client_type,
            status,
            revenue
        )
        VALUES (?, ?, ?, ?, ?, ?, ?)
    `;

    db.query(
        sql,
        [
            client_name.trim(),
            company_name ? String(company_name).trim() : null,
            email.trim().toLowerCase(),
            phone ? String(phone).trim() : null,
            type,
            clientStatus,
            clientRevenue
        ],
        (err, result) => {
            if (err) {
                return sendDatabaseError(
                    res,
                    err,
                    'Add client error:'
                );
            }

            const clientCode =
                `CL-${String(result.insertId).padStart(4, '0')}`;

            db.query(
                'UPDATE clients SET client_code = ? WHERE id = ?',
                [clientCode, result.insertId],
                updateError => {
                    if (updateError) {
                        console.error(
                            'Client code update error:',
                            updateError.message
                        );

                        return res.status(500).json({
                            success: false,
                            message: 'Client was created, but its code could not be generated.',
                            id: result.insertId
                        });
                    }

                    logActivity(
                        req,
                        'CREATE',
                        'Clients',
                        `Created client: ${client_name.trim()} (ID: ${result.insertId}, Code: ${clientCode})`
                    );

                    res.status(201).json({
                        success: true,
                        message: 'Client added successfully.',
                        id: result.insertId,
                        client_code: clientCode
                    });
                }
            );
        }
    );
});

// ==========================================
// UPDATE CLIENT
// ==========================================

router.put('/:id', authorize('clients.edit'), (req, res) => {
    const validationError = validateClient(req.body, true);

    if (validationError) {
        return res.status(400).json({
            success: false,
            message: validationError
        });
    }

    const {
        client_name,
        company_name,
        email,
        phone,
        client_type,
        status,
        revenue
    } = req.body;

    const sql = `
        UPDATE clients
        SET
            client_name = ?,
            company_name = ?,
            email = ?,
            phone = ?,
            client_type = ?,
            status = ?,
            revenue = ?
        WHERE id = ?
    `;

    const values = [
        client_name.trim(),
        company_name ? String(company_name).trim() : null,
        email.trim().toLowerCase(),
        phone ? String(phone).trim() : null,
        client_type,
        status,
        Number(revenue ?? 0),
        req.params.id
    ];

    const finishUpdate = () => {
        logActivity(
            req,
            'UPDATE',
            'Clients',
            `Updated client: ${client_name.trim()} (ID: ${req.params.id})`
        );

        res.json({
            success: true,
            message: 'Client updated successfully.'
        });
    };

    db.query(sql, values, (err, result) => {
        if (err) {
            return sendDatabaseError(
                res,
                err,
                'Update client error:'
            );
        }

        if (!result.affectedRows) {
            return db.query(
                'SELECT id FROM clients WHERE id = ? LIMIT 1',
                [req.params.id],
                (checkError, rows) => {
                    if (checkError) {
                        return sendDatabaseError(
                            res,
                            checkError,
                            'Verify client error:'
                        );
                    }

                    if (!rows.length) {
                        return res.status(404).json({
                            success: false,
                            message: 'Client not found.'
                        });
                    }

                    finishUpdate();
                }
            );
        }

        finishUpdate();
    });
});

// ==========================================
// DELETE CLIENT
// ==========================================

router.delete('/:id', authorize('clients.delete'), (req, res) => {
    db.query(
        'SELECT client_name FROM clients WHERE id = ? LIMIT 1',
        [req.params.id],
        (findError, rows) => {
            if (findError) {
                return sendDatabaseError(
                    res,
                    findError,
                    'Find client error:'
                );
            }

            if (!rows.length) {
                return res.status(404).json({
                    success: false,
                    message: 'Client not found.'
                });
            }

            const clientName = rows[0].client_name;

            db.query(
                'DELETE FROM clients WHERE id = ?',
                [req.params.id],
                (err, result) => {
                    if (err) {
                        return sendDatabaseError(
                            res,
                            err,
                            'Delete client error:'
                        );
                    }

                    if (!result.affectedRows) {
                        return res.status(404).json({
                            success: false,
                            message: 'Client not found.'
                        });
                    }

                    logActivity(
                        req,
                        'DELETE',
                        'Clients',
                        `Deleted client: ${clientName} (ID: ${req.params.id})`
                    );

                    res.json({
                        success: true,
                        message: 'Client deleted successfully.'
                    });
                }
            );
        }
    );
});

module.exports = router;
