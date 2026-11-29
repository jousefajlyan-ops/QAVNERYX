
const express = require('express');
const router = express.Router();

const db = require('../db');
const authorize = require('../middleware/authorize');
const logActivity = require('../middleware/activityLogger');

const priorities = ['Low', 'Medium', 'High', 'Urgent'];

const statuses = [
    'Planning',
    'In Progress',
    'Completed',
    'On Hold',
    'Cancelled'
];

// ==========================================
// VALIDATION
// ==========================================

function validateProject(data) {
    const {
        project_name,
        client_name,
        manager_name,
        deadline,
        priority,
        status,
        progress,
        budget
    } = data;

    if (
        typeof project_name !== 'string' || !project_name.trim() ||
        typeof client_name !== 'string' || !client_name.trim() ||
        typeof manager_name !== 'string' || !manager_name.trim() ||
        typeof deadline !== 'string' || !deadline.trim()
    ) {
        return 'Project name, client, manager and deadline are required.';
    }

    if (priority && !priorities.includes(priority)) {
        return 'Invalid project priority.';
    }

    if (status && !statuses.includes(status)) {
        return 'Invalid project status.';
    }

    if (
        progress !== undefined &&
        (!Number.isInteger(Number(progress)) ||
            Number(progress) < 0 ||
            Number(progress) > 100)
    ) {
        return 'Progress must be between 0 and 100.';
    }

    if (
        budget !== undefined &&
        (!Number.isFinite(Number(budget)) ||
            Number(budget) < 0)
    ) {
        return 'Budget must be a valid positive number.';
    }

    return null;
}

// ==========================================
// GET ALL PROJECTS
// ==========================================

router.get('/', authorize('projects.view'), (req, res) => {
    const sql = `
        SELECT *
        FROM projects
        ORDER BY created_at DESC
    `;

    db.query(sql, (err, projects) => {
        if (err) {
            console.error('Get projects error:', err.message);

            return res.status(500).json({
                success: false,
                message: 'Failed to load projects.'
            });
        }

        res.json({
            success: true,
            projects
        });
    });
});

// ==========================================
// GET SINGLE PROJECT
// ==========================================

router.get('/:id', authorize('projects.view'), (req, res) => {
    const sql = `
        SELECT *
        FROM projects
        WHERE id = ?
        LIMIT 1
    `;

    db.query(sql, [req.params.id], (err, results) => {
        if (err) {
            console.error('Get project error:', err.message);

            return res.status(500).json({
                success: false,
                message: 'Failed to load project.'
            });
        }

        if (!results.length) {
            return res.status(404).json({
                success: false,
                message: 'Project not found.'
            });
        }

        res.json({
            success: true,
            project: results[0]
        });
    });
});

// ==========================================
// CREATE PROJECT
// ==========================================

router.post('/', authorize('projects.create'), (req, res) => {
    const error = validateProject(req.body);

    if (error) {
        return res.status(400).json({
            success: false,
            message: error
        });
    }

    const {
        project_name,
        client_name,
        manager_name,
        start_date,
        deadline,
        budget,
        priority,
        status,
        progress,
        description
    } = req.body;

    const sql = `
        INSERT INTO projects (
            project_name,
            client_name,
            manager_name,
            start_date,
            deadline,
            budget,
            priority,
            status,
            progress,
            description
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `;

    const values = [
        project_name.trim(),
        client_name.trim(),
        manager_name.trim(),
        start_date || null,
        deadline,
        budget ?? 0,
        priority || 'Medium',
        status || 'Planning',
        progress ?? 0,
        description || null
    ];

    db.query(sql, values, (err, result) => {
        if (err) {
            console.error('Create project error:', err.message);

            return res.status(500).json({
                success: false,
                message: 'Failed to create project.'
            });
        }

        logActivity(
            req,
            'CREATE',
            'Projects',
            `Created project: ${project_name.trim()} (ID: ${result.insertId})`
        );

        res.status(201).json({
            success: true,
            message: 'Project created successfully.',
            projectId: result.insertId
        });
    });
});

// ==========================================
// UPDATE PROJECT
// ==========================================

router.put('/:id', authorize('projects.edit'), (req, res) => {
    const error = validateProject(req.body);

    if (error) {
        return res.status(400).json({
            success: false,
            message: error
        });
    }

    const {
        project_name,
        client_name,
        manager_name,
        start_date,
        deadline,
        budget,
        priority,
        status,
        progress,
        description
    } = req.body;

    const sql = `
        UPDATE projects
        SET
            project_name = ?,
            client_name = ?,
            manager_name = ?,
            start_date = ?,
            deadline = ?,
            budget = ?,
            priority = ?,
            status = ?,
            progress = ?,
            description = ?
        WHERE id = ?
    `;

    const values = [
        project_name.trim(),
        client_name.trim(),
        manager_name.trim(),
        start_date || null,
        deadline,
        budget ?? 0,
        priority || 'Medium',
        status || 'Planning',
        progress ?? 0,
        description || null,
        req.params.id
    ];

    const finishUpdate = () => {
        logActivity(
            req,
            'UPDATE',
            'Projects',
            `Updated project: ${project_name.trim()} (ID: ${req.params.id})`
        );

        res.json({
            success: true,
            message: 'Project updated successfully.'
        });
    };

    db.query(sql, values, (err, result) => {
        if (err) {
            console.error('Update project error:', err.message);

            return res.status(500).json({
                success: false,
                message: 'Failed to update project.'
            });
        }

        if (result.affectedRows === 0) {
            return db.query(
                'SELECT id FROM projects WHERE id = ? LIMIT 1',
                [req.params.id],
                (checkErr, rows) => {
                    if (checkErr) {
                        return res.status(500).json({
                            success: false,
                            message: 'Failed to verify project.'
                        });
                    }

                    if (!rows.length) {
                        return res.status(404).json({
                            success: false,
                            message: 'Project not found.'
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
// DELETE PROJECT
// ==========================================

router.delete('/:id', authorize('projects.delete'), (req, res) => {
    db.query(
        'SELECT project_name FROM projects WHERE id = ? LIMIT 1',
        [req.params.id],
        (findErr, rows) => {
            if (findErr) {
                console.error('Find project error:', findErr.message);

                return res.status(500).json({
                    success: false,
                    message: 'Failed to find project.'
                });
            }

            if (!rows.length) {
                return res.status(404).json({
                    success: false,
                    message: 'Project not found.'
                });
            }

            const projectName = rows[0].project_name;

            db.query(
                'DELETE FROM projects WHERE id = ?',
                [req.params.id],
                (err, result) => {
                    if (err) {
                        console.error('Delete project error:', err.message);

                        return res.status(500).json({
                            success: false,
                            message: 'Failed to delete project.'
                        });
                    }

                    if (!result.affectedRows) {
                        return res.status(404).json({
                            success: false,
                            message: 'Project not found.'
                        });
                    }

                    logActivity(
                        req,
                        'DELETE',
                        'Projects',
                        `Deleted project: ${projectName} (ID: ${req.params.id})`
                    );

                    res.json({
                        success: true,
                        message: 'Project deleted successfully.'
                    });
                }
            );
        }
    );
});

module.exports = router;
