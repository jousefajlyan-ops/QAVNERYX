
const express = require('express');
const router = express.Router();
const db = require('../db');

const messageTypes = ['General', 'Announcement', 'Urgent'];

function queryAsync(sql, params = []) {
    return new Promise((resolve, reject) => {
        db.query(sql, params, (error, results) => {
            if (error) reject(error);
            else resolve(results);
        });
    });
}

// GET DEPARTMENTS FOR MESSAGE FILTERS
router.get('/departments', async (req, res) => {
    try {
        const departments = await queryAsync(`
            SELECT id, department_name
            FROM departments
            WHERE status = 'Active'
            ORDER BY department_name ASC
        `);

        res.json({ success: true, departments });
    } catch (error) {
        console.error('Communication departments error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to load departments.'
        });
    }
});

// GET MESSAGES + STATISTICS
router.get('/', async (req, res) => {
    try {
        const [messages, stats] = await Promise.all([
            queryAsync(`
                SELECT
                    m.id,
                    m.title,
                    m.content,
                    m.type,
                    m.department_id,
                    COALESCE(d.department_name, 'All Departments') AS department_name,
                    m.author_name,
                    m.created_at,
                    m.updated_at
                FROM company_messages m
                LEFT JOIN departments d ON d.id = m.department_id
                ORDER BY m.created_at DESC, m.id DESC
            `),

            queryAsync(`
                SELECT
                    COUNT(*) AS total_messages,
                    SUM(type = 'Announcement') AS announcements,
                    SUM(type = 'Urgent') AS urgent_messages,
                    COUNT(DISTINCT department_id) AS departments_reached
                FROM company_messages
            `)
        ]);

        const row = stats[0];

        res.json({
            success: true,
            messages,
            stats: {
                totalMessages: Number(row.total_messages || 0),
                announcements: Number(row.announcements || 0),
                urgentMessages: Number(row.urgent_messages || 0),
                departmentsReached: Number(row.departments_reached || 0)
            }
        });
    } catch (error) {
        console.error('Load communication error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to load company messages.'
        });
    }
});

// CREATE MESSAGE
router.post('/', async (req, res) => {
    try {
        const { title, content, type, department_id } = req.body;

        if (typeof title !== 'string' || !title.trim()) {
            return res.status(400).json({
                success: false,
                message: 'Message title is required.'
            });
        }

        if (title.trim().length > 100) {
            return res.status(400).json({
                success: false,
                message: 'Message title cannot exceed 100 characters.'
            });
        }

        if (typeof content !== 'string' || !content.trim()) {
            return res.status(400).json({
                success: false,
                message: 'Message content is required.'
            });
        }

        if (type && !messageTypes.includes(type)) {
            return res.status(400).json({
                success: false,
                message: 'Invalid message type.'
            });
        }

        let selectedDepartment = null;

        if (
            department_id !== undefined &&
            department_id !== null &&
            department_id !== '' &&
            department_id !== 'all'
        ) {
            selectedDepartment = Number(department_id);

            if (!Number.isInteger(selectedDepartment) || selectedDepartment <= 0) {
                return res.status(400).json({
                    success: false,
                    message: 'Invalid department.'
                });
            }

            const department = await queryAsync(
                'SELECT id FROM departments WHERE id = ? AND status = ? LIMIT 1',
                [selectedDepartment, 'Active']
            );

            if (!department.length) {
                return res.status(400).json({
                    success: false,
                    message: 'Selected department was not found or is inactive.'
                });
            }
        }

        const user = req.user || {};
        const authorName =
            user.name ||
            user.full_name ||
            user.username ||
            'Administrator';

        const result = await queryAsync(`
            INSERT INTO company_messages
                (title, content, type, department_id, author_name)
            VALUES (?, ?, ?, ?, ?)
        `, [
            title.trim(),
            content.trim(),
            type || 'General',
            selectedDepartment,
            authorName
        ]);

        res.status(201).json({
            success: true,
            message: 'Message published successfully.',
            messageId: result.insertId
        });
    } catch (error) {
        console.error('Create message error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to publish message.'
        });
    }
});

// UPDATE MESSAGE
router.put('/:id', async (req, res) => {
    try {
        const { title, content, type, department_id } = req.body;
        const id = Number(req.params.id);

        if (!Number.isInteger(id) || id <= 0) {
            return res.status(400).json({
                success: false,
                message: 'Invalid message ID.'
            });
        }

        if (typeof title !== 'string' || !title.trim() || title.trim().length > 100) {
            return res.status(400).json({
                success: false,
                message: 'Enter a valid message title (maximum 100 characters).'
            });
        }

        if (typeof content !== 'string' || !content.trim()) {
            return res.status(400).json({
                success: false,
                message: 'Message content is required.'
            });
        }

        if (!messageTypes.includes(type)) {
            return res.status(400).json({
                success: false,
                message: 'Invalid message type.'
            });
        }

        let selectedDepartment = null;

        if (
            department_id !== undefined &&
            department_id !== null &&
            department_id !== '' &&
            department_id !== 'all'
        ) {
            selectedDepartment = Number(department_id);

            if (!Number.isInteger(selectedDepartment) || selectedDepartment <= 0) {
                return res.status(400).json({
                    success: false,
                    message: 'Invalid department.'
                });
            }

            const department = await queryAsync(
                'SELECT id FROM departments WHERE id = ? AND status = ? LIMIT 1',
                [selectedDepartment, 'Active']
            );

            if (!department.length) {
                return res.status(400).json({
                    success: false,
                    message: 'Selected department was not found or is inactive.'
                });
            }
        }

        const result = await queryAsync(`
            UPDATE company_messages
            SET title = ?, content = ?, type = ?, department_id = ?
            WHERE id = ?
        `, [
            title.trim(),
            content.trim(),
            type,
            selectedDepartment,
            id
        ]);

        if (!result.affectedRows) {
            const existing = await queryAsync(
                'SELECT id FROM company_messages WHERE id = ?',
                [id]
            );

            if (!existing.length) {
                return res.status(404).json({
                    success: false,
                    message: 'Message not found.'
                });
            }
        }

        res.json({
            success: true,
            message: 'Message updated successfully.'
        });
    } catch (error) {
        console.error('Update message error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to update message.'
        });
    }
});

// DELETE MESSAGE
router.delete('/:id', async (req, res) => {
    try {
        const id = Number(req.params.id);

        if (!Number.isInteger(id) || id <= 0) {
            return res.status(400).json({
                success: false,
                message: 'Invalid message ID.'
            });
        }

        const result = await queryAsync(
            'DELETE FROM company_messages WHERE id = ?',
            [id]
        );

        if (!result.affectedRows) {
            return res.status(404).json({
                success: false,
                message: 'Message not found.'
            });
        }

        res.json({
            success: true,
            message: 'Message deleted successfully.'
        });
    } catch (error) {
        console.error('Delete message error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to delete message.'
        });
    }
});

module.exports = router;
