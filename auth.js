
const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const db = require('../db');

const router = express.Router();

router.post('/login', (req, res) => {
    const { email, password } = req.body;

    if (!email || !password) {
        return res.status(400).json({
            success: false,
            message: 'Email and password are required.'
        });
    }

    const sql = `
        SELECT users.id, users.full_name, users.email,
               users.password_hash, users.status, roles.role_name
        FROM users
        JOIN roles ON users.role_id = roles.id
        WHERE users.email = ?
        LIMIT 1
    `;

    db.query(sql, [email.trim().toLowerCase()], async (err, results) => {
        if (err) {
            return res.status(500).json({
                success: false,
                message: 'Database error.'
            });
        }

        if (results.length === 0 || results[0].status !== 'Active') {
            return res.status(401).json({
                success: false,
                message: 'Invalid email or password.'
            });
        }

        try {
            const user = results[0];
            const passwordMatch = await bcrypt.compare(
                password,
                user.password_hash
            );

            if (!passwordMatch) {
                return res.status(401).json({
                    success: false,
                    message: 'Invalid email or password.'
                });
            }

            const token = jwt.sign(
                {
                    id: user.id,
                    role: user.role_name
                },
                process.env.JWT_SECRET,
                { expiresIn: '8h' }
            );

            db.query(
                'UPDATE users SET last_login = NOW() WHERE id = ?',
                [user.id]
            );

            res.json({
                success: true,
                message: 'Login successful.',
                token,
                user: {
                    id: user.id,
                    name: user.full_name,
                    email: user.email,
                    role: user.role_name
                }
            });

        } catch (error) {
            res.status(500).json({
                success: false,
                message: 'Login could not be completed.'
            });
        }
    });
});

module.exports = router;
