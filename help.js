
const express = require('express');
const router = express.Router();
const db = require('../db');

function queryAsync(sql, params = []) {
    return new Promise((resolve, reject) => {
        db.query(sql, params, (error, results) => {
            if (error) reject(error);
            else resolve(results);
        });
    });
}

async function isAdmin(user) {
    const rows = await queryAsync(
        `SELECT role_name
         FROM roles
         WHERE id = ?
         LIMIT 1`,
        [user.role_id]
    );

    const role = String(rows[0]?.role_name || '').toLowerCase();

    return ['admin', 'administrator', 'super admin', 'superadmin'].includes(role);
}

async function getTicket(ticketId, user, admin) {
    const sql = admin
        ? `SELECT t.*, u.full_name AS submitted_by
           FROM support_tickets t
           JOIN users u ON u.id = t.user_id
           WHERE t.id = ? LIMIT 1`
        : `SELECT t.*, u.full_name AS submitted_by
           FROM support_tickets t
           JOIN users u ON u.id = t.user_id
           WHERE t.id = ? AND t.user_id = ? LIMIT 1`;

    const params = admin ? [ticketId] : [ticketId, user.id];
    const rows = await queryAsync(sql, params);

    return rows[0] || null;
}

// GET: Tickets list and statistics
router.get('/tickets', async (req, res) => {
    try {
        const admin = await isAdmin(req.user);
        const params = admin ? [] : [req.user.id];

        const where = admin ? '' : 'WHERE t.user_id = ?';

        const tickets = await queryAsync(
            `SELECT t.id, t.user_id, t.subject, t.category,
                    t.priority, t.description, t.status, t.created_at,
                    u.full_name AS submitted_by
             FROM support_tickets t
             JOIN users u ON u.id = t.user_id
             ${where}
             ORDER BY t.created_at DESC`,
            params
        );

        const statsRows = await queryAsync(
            `SELECT
                COUNT(*) AS total,
                COALESCE(SUM(status IN ('Open', 'In Progress')), 0) AS open_count,
                COALESCE(SUM(status = 'Resolved'), 0) AS resolved_count
             FROM support_tickets
             ${admin ? '' : 'WHERE user_id = ?'}`,
            params
        );

        res.json({
            success: true,
            isAdmin: admin,
            tickets,
            stats: statsRows[0]
        });
    } catch (error) {
        console.error('Help tickets error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to load support tickets.'
        });
    }
});

// POST: Create a ticket
router.post('/tickets', async (req, res) => {
    try {
        const { subject, category, priority, description } = req.body;

        const allowedCategories = [
            'Technical Issue',
            'Account & Settings',
            'Finance',
            'Employees',
            'Projects',
            'Other'
        ];

        const allowedPriorities = ['Low', 'Medium', 'High'];

        if (
            !subject?.trim() ||
            !description?.trim() ||
            subject.trim().length > 100 ||
            description.trim().length > 5000
        ) {
            return res.status(400).json({
                success: false,
                message: 'Enter a valid subject and description.'
            });
        }

        if (!allowedCategories.includes(category)) {
            return res.status(400).json({
                success: false,
                message: 'Invalid ticket category.'
            });
        }

        if (!allowedPriorities.includes(priority)) {
            return res.status(400).json({
                success: false,
                message: 'Invalid ticket priority.'
            });
        }

        const result = await queryAsync(
            `INSERT INTO support_tickets
             (user_id, subject, category, priority, description)
             VALUES (?, ?, ?, ?, ?)`,
            [
                req.user.id,
                subject.trim(),
                category,
                priority,
                description.trim()
            ]
        );

        res.status(201).json({
            success: true,
            message: 'Ticket created successfully.',
            ticketId: result.insertId
        });
    } catch (error) {
        console.error('Create ticket error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to create ticket.'
        });
    }
});

// GET: Ticket details and replies
router.get('/tickets/:id', async (req, res) => {
    try {
        const admin = await isAdmin(req.user);
        const ticket = await getTicket(req.params.id, req.user, admin);

        if (!ticket) {
            return res.status(404).json({
                success: false,
                message: 'Ticket not found.'
            });
        }

        const replies = await queryAsync(
            `SELECT r.id, r.message, r.created_at,
                    r.user_id, u.full_name AS author_name
             FROM support_ticket_replies r
             JOIN users u ON u.id = r.user_id
             WHERE r.ticket_id = ?
             ORDER BY r.created_at ASC`,
            [ticket.id]
        );

        res.json({
            success: true,
            isAdmin: admin,
            ticket,
            replies
        });
    } catch (error) {
        console.error('Ticket details error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to load ticket details.'
        });
    }
});

// POST: Reply to a ticket
router.post('/tickets/:id/replies', async (req, res) => {
    try {
        const message = req.body.message?.trim();

        if (!message || message.length > 5000) {
            return res.status(400).json({
                success: false,
                message: 'Enter a valid reply.'
            });
        }

        const admin = await isAdmin(req.user);
        const ticket = await getTicket(req.params.id, req.user, admin);

        if (!ticket) {
            return res.status(404).json({
                success: false,
                message: 'Ticket not found.'
            });
        }

        if (ticket.status === 'Resolved') {
            return res.status(400).json({
                success: false,
                message: 'This ticket has already been resolved.'
            });
        }

        await queryAsync(
            `INSERT INTO support_ticket_replies
             (ticket_id, user_id, message)
             VALUES (?, ?, ?)`,
            [ticket.id, req.user.id, message]
        );

        // A user reply reopens the ticket.
        // An admin reply moves it to In Progress.
        if (admin) {
            await queryAsync(
                `UPDATE support_tickets
                 SET status = 'In Progress'
                 WHERE id = ?`,
                [ticket.id]
            );
        } else {
            await queryAsync(
                `UPDATE support_tickets
                 SET status = 'Open'
                 WHERE id = ?`,
                [ticket.id]
            );
        }

        res.status(201).json({
            success: true,
            message: 'Reply submitted successfully.'
        });
    } catch (error) {
        console.error('Ticket reply error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to submit reply.'
        });
    }
});

// PUT: Admin changes ticket status
router.put('/tickets/:id/status', async (req, res) => {
    try {
        const admin = await isAdmin(req.user);

        if (!admin) {
            return res.status(403).json({
                success: false,
                message: 'Only administrators can change ticket status.'
            });
        }

        const allowedStatuses = ['Open', 'In Progress', 'Resolved'];
        const { status } = req.body;

        if (!allowedStatuses.includes(status)) {
            return res.status(400).json({
                success: false,
                message: 'Invalid ticket status.'
            });
        }

        const result = await queryAsync(
            `UPDATE support_tickets
             SET status = ?
             WHERE id = ?`,
            [status, req.params.id]
        );

        if (!result.affectedRows) {
            return res.status(404).json({
                success: false,
                message: 'Ticket not found.'
            });
        }

        res.json({
            success: true,
            message: 'Ticket status updated.'
        });
    } catch (error) {
        console.error('Ticket status error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to update ticket status.'
        });
    }
});

// DELETE: Admin can delete any ticket; user can delete own Open ticket
router.delete('/tickets/:id', async (req, res) => {
    try {
        const admin = await isAdmin(req.user);

        const sql = admin
            ? `DELETE FROM support_tickets WHERE id = ?`
            : `DELETE FROM support_tickets
               WHERE id = ? AND user_id = ? AND status = 'Open'`;

        const params = admin
            ? [req.params.id]
            : [req.params.id, req.user.id];

        const result = await queryAsync(sql, params);

        if (!result.affectedRows) {
            return res.status(404).json({
                success: false,
                message: 'Ticket not found or cannot be deleted.'
            });
        }

        res.json({
            success: true,
            message: 'Ticket deleted successfully.'
        });
    } catch (error) {
        console.error('Delete ticket error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to delete ticket.'
        });
    }
});

module.exports = router;
