
const express = require('express');
const db = require('../db');

const router = express.Router();

function queryAsync(sql, params = []) {
    return new Promise((resolve, reject) => {
        db.query(sql, params, (error, results) => {
            if (error) reject(error);
            else resolve(results);
        });
    });
}

async function ensureUserSettings(userId) {
    await queryAsync(
        'INSERT IGNORE INTO user_settings (user_id) VALUES (?)',
        [userId]
    );
}

router.get('/', async (req, res) => {
    try {
        const userId = req.user.id;

        await ensureUserSettings(userId);

        const [companyRows, userRows, profileRows] = await Promise.all([
            queryAsync(
                'SELECT * FROM company_settings WHERE id = 1 LIMIT 1'
            ),
            queryAsync(
                'SELECT * FROM user_settings WHERE user_id = ? LIMIT 1',
                [userId]
            ),
            queryAsync(
                'SELECT id, full_name, email FROM users WHERE id = ? LIMIT 1',
                [userId]
            )
        ]);

        if (!profileRows.length) {
            return res.status(404).json({
                success: false,
                message: 'User account was not found.'
            });
        }

        res.json({
            success: true,
            company: companyRows[0] || {},
            profile: {
                ...profileRows[0],
                ...userRows[0]
            }
        });
    } catch (error) {
        console.error('Settings load error:', error);
        res.status(500).json({
            success: false,
            message: 'Could not load settings.'
        });
    }
});

router.put('/company', async (req, res) => {
    try {
        const {
            companyName,
            companyIndustry,
            companyEmail,
            companyPhone,
            companyAddress,
            companyDescription
        } = req.body;

        await queryAsync(
            `UPDATE company_settings
             SET company_name = ?,
                 industry = ?,
                 business_email = ?,
                 phone = ?,
                 address = ?,
                 description = ?
             WHERE id = 1`,
            [
                companyName || '',
                companyIndustry || '',
                companyEmail || '',
                companyPhone || '',
                companyAddress || '',
                companyDescription || ''
            ]
        );

        res.json({
            success: true,
            message: 'Company profile saved successfully.'
        });
    } catch (error) {
        console.error('Company settings error:', error);
        res.status(500).json({
            success: false,
            message: 'Could not save company profile.'
        });
    }
});

router.put('/profile', async (req, res) => {
    try {
        const userId = req.user.id;
        const {
            adminName,
            adminEmail,
            adminRole,
            adminPhone
        } = req.body;

        if (!adminName || !adminEmail) {
            return res.status(400).json({
                success: false,
                message: 'Full name and email are required.'
            });
        }

        const email = String(adminEmail).trim().toLowerCase();

        const duplicate = await queryAsync(
            'SELECT id FROM users WHERE email = ? AND id <> ? LIMIT 1',
            [email, userId]
        );

        if (duplicate.length) {
            return res.status(409).json({
                success: false,
                message: 'This email is already used by another account.'
            });
        }

        await queryAsync(
            'UPDATE users SET full_name = ?, email = ? WHERE id = ?',
            [String(adminName).trim(), email, userId]
        );

        await ensureUserSettings(userId);

        await queryAsync(
            `UPDATE user_settings
             SET job_title = ?, phone = ?
             WHERE user_id = ?`,
            [
                adminRole || '',
                adminPhone || '',
                userId
            ]
        );

        res.json({
            success: true,
            message: 'Profile updated successfully.',
            user: {
                id: userId,
                name: String(adminName).trim(),
                email
            }
        });
    } catch (error) {
        console.error('Profile settings error:', error);
        res.status(500).json({
            success: false,
            message: 'Could not update profile.'
        });
    }
});

router.put('/preferences', async (req, res) => {
    try {
        const userId = req.user.id;
        const {
            language,
            currency,
            dateFormat,
            timezone
        } = req.body;

        const allowedLanguages = ['English', 'Arabic'];
        const allowedCurrencies = ['EGP', 'USD', 'EUR', 'SAR'];
        const allowedDateFormats = [
            'DD/MM/YYYY',
            'MM/DD/YYYY',
            'YYYY-MM-DD'
        ];
        const allowedTimezones = [
            'Africa/Cairo',
            'UTC',
            'Europe/London',
            'Asia/Riyadh'
        ];

        if (
            !allowedLanguages.includes(language) ||
            !allowedCurrencies.includes(currency) ||
            !allowedDateFormats.includes(dateFormat) ||
            !allowedTimezones.includes(timezone)
        ) {
            return res.status(400).json({
                success: false,
                message: 'One or more preference values are invalid.'
            });
        }

        await ensureUserSettings(userId);

        await queryAsync(
            `UPDATE user_settings
             SET language = ?,
                 currency = ?,
                 date_format = ?,
                 timezone = ?
             WHERE user_id = ?`,
            [language, currency, dateFormat, timezone, userId]
        );

        res.json({
            success: true,
            message: 'Preferences saved successfully.'
        });
    } catch (error) {
        console.error('Preferences error:', error);
        res.status(500).json({
            success: false,
            message: 'Could not save preferences.'
        });
    }
});

router.put('/notifications', async (req, res) => {
    try {
        const userId = req.user.id;
        const {
            notifyProjects,
            notifyEmployees,
            notifyFinance,
            notifyInventory,
            notifyAnnouncements
        } = req.body;

        await ensureUserSettings(userId);

        await queryAsync(
            `UPDATE user_settings
             SET notify_projects = ?,
                 notify_employees = ?,
                 notify_finance = ?,
                 notify_inventory = ?,
                 notify_announcements = ?
             WHERE user_id = ?`,
            [
                Boolean(notifyProjects),
                Boolean(notifyEmployees),
                Boolean(notifyFinance),
                Boolean(notifyInventory),
                Boolean(notifyAnnouncements),
                userId
            ]
        );

        res.json({
            success: true,
            message: 'Notification settings saved.'
        });
    } catch (error) {
        console.error('Notifications error:', error);
        res.status(500).json({
            success: false,
            message: 'Could not save notification settings.'
        });
    }
});

router.put('/security', async (req, res) => {
    try {
        const userId = req.user.id;
        const { confirmDelete, sessionReminder } = req.body;

        await ensureUserSettings(userId);

        await queryAsync(
            `UPDATE user_settings
             SET confirm_delete = ?,
                 session_reminder = ?
             WHERE user_id = ?`,
            [Boolean(confirmDelete), Boolean(sessionReminder), userId]
        );

        res.json({
            success: true,
            message: 'Security preferences saved.'
        });
    } catch (error) {
        console.error('Security settings error:', error);
        res.status(500).json({
            success: false,
            message: 'Could not save security preferences.'
        });
    }
});

router.get('/backup', async (req, res) => {
    try {
        const userId = req.user.id;
        await ensureUserSettings(userId);

        const [company, profile, preferences] = await Promise.all([
            queryAsync(
                'SELECT company_name, industry, business_email, phone, address, description FROM company_settings WHERE id = 1'
            ),
            queryAsync(
                'SELECT id, full_name, email FROM users WHERE id = ?',
                [userId]
            ),
            queryAsync(
                `SELECT job_title, phone, language, currency, date_format,
                        timezone, notify_projects, notify_employees,
                        notify_finance, notify_inventory,
                        notify_announcements, confirm_delete,
                        session_reminder
                 FROM user_settings WHERE user_id = ?`,
                [userId]
            )
        ]);

        res.json({
            success: true,
            exportedAt: new Date().toISOString(),
            backup: {
                company: company[0] || {},
                user: profile[0] || {},
                settings: preferences[0] || {}
            }
        });
    } catch (error) {
        console.error('Backup export error:', error);
        res.status(500).json({
            success: false,
            message: 'Could not export settings backup.'
        });
    }
});

router.delete('/reset', async (req, res) => {
    try {
        await queryAsync(
            'DELETE FROM user_settings WHERE user_id = ?',
            [req.user.id]
        );

        await ensureUserSettings(req.user.id);

        res.json({
            success: true,
            message: 'Your personal preferences have been reset. Company and business records were not changed.'
        });
    } catch (error) {
        console.error('Settings reset error:', error);
        res.status(500).json({
            success: false,
            message: 'Could not reset personal settings.'
        });
    }
});

module.exports = router;
