
const db = require("../db");

function logActivity(req, action, module, description) {
    const user = req.user || {};

    const sql = `
        INSERT INTO activity_logs
        (user_id, user_name, action, module, description, ip_address)
        VALUES (?, ?, ?, ?, ?, ?)
    `;

    db.query(
        sql,
        [
            user.id || null,
            user.name || "Unknown",
            action,
            module,
            description || null,
            req.ip || null
        ],
        (error) => {
            if (error) {
                console.error("Activity log error:", error.message);
            }
        }
    );
}

module.exports = logActivity;
