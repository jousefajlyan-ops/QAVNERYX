
const express = require("express");
const router = express.Router();

const bcrypt = require("bcryptjs");
const db = require("../db");
const authorize = require("../middleware/authorize");
const logActivity = require("../middleware/activityLogger");

// ==========================================
// HELPERS
// ==========================================

function sendDatabaseError(res, error, message) {
    console.error(message, error.message);

    if (error.code === "ER_DUP_ENTRY") {
        return res.status(409).json({
            success: false,
            message: "This email or employee ID is already registered."
        });
    }

    return res.status(500).json({
        success: false,
        message: "A database error occurred."
    });
}

function validateEmployee(data, isCreate = false) {
    const {
        name,
        email,
        department,
        position,
        status,
        date,
        password
    } = data;

    if (
        typeof name !== "string" || !name.trim() ||
        typeof email !== "string" || !email.trim() ||
        department === undefined ||
        department === null ||
        !String(department).trim() ||
        typeof position !== "string" || !position.trim() ||
        typeof date !== "string" || !date.trim()
    ) {
        return "Please provide all required employee fields.";
    }

    if (name.trim().length > 150) {
        return "Employee name cannot exceed 150 characters.";
    }

    if (email.trim().length > 150) {
        return "Email cannot exceed 150 characters.";
    }

    const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

    if (!emailPattern.test(email.trim())) {
        return "Please provide a valid email address.";
    }

    if (String(department).trim().length > 100) {
        return "Department value cannot exceed 100 characters.";
    }

    if (position.trim().length > 100) {
        return "Position cannot exceed 100 characters.";
    }

    if (!["Active", "On Leave", "Inactive"].includes(status)) {
        return "Invalid employee status.";
    }

    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
        return "Please provide a valid joining date.";
    }

    if (isCreate) {
        if (typeof password !== "string" || password.length < 12) {
            return "Temporary password must be at least 12 characters.";
        }
    }

    return null;
}

function getUserStatus(employeeStatus) {
    return employeeStatus === "Active" ? "Active" : "Inactive";
}

// ==========================================
// DEPARTMENT HELPER
// Accept department ID or department name
// ==========================================

function findDepartment(departmentValue, callback) {
    const value = String(departmentValue ?? "").trim();

    console.log("[QAVNERYX] Department received:", value);

    if (!value) {
        return callback(
            new Error("Selected department does not exist.")
        );
    }

    const sql = `
        SELECT id, department_name
        FROM departments
        WHERE CAST(id AS CHAR) = ?
           OR LOWER(TRIM(department_name)) = LOWER(?)
        LIMIT 1
    `;

    db.query(sql, [value, value], (error, rows) => {
        if (error) {
            console.error("[QAVNERYX] Department query error:", error);
            return callback(error);
        }

        console.log("[QAVNERYX] Department query result:", rows);

        if (!rows.length) {
            return callback(
                new Error("Selected department does not exist.")
            );
        }

        callback(null, rows[0]);
    });
}

// ==========================================
// GET ALL EMPLOYEES
// ==========================================

router.get("/", authorize("employees.view"), (req, res) => {
    const sql = `
        SELECT
            e.id,
            e.name,
            e.email,
            e.department,
            e.department_id,
            COALESCE(d.department_name, e.department) AS department_name,
            e.position,
            e.status,
            e.join_date,
            e.created_at
        FROM employees e
        LEFT JOIN departments d ON e.department_id = d.id
        ORDER BY e.created_at DESC
    `;

    db.query(sql, (error, employees) => {
        if (error) {
            return sendDatabaseError(res, error, "Load employees error:");
        }

        res.json({ success: true, employees });
    });
});

// ==========================================
// GET ONE EMPLOYEE
// ==========================================

router.get("/:id", authorize("employees.view"), (req, res) => {
    const sql = `
        SELECT
            e.id,
            e.name,
            e.email,
            e.department,
            e.department_id,
            COALESCE(d.department_name, e.department) AS department_name,
            e.position,
            e.status,
            e.join_date,
            e.created_at
        FROM employees e
        LEFT JOIN departments d ON e.department_id = d.id
        WHERE e.id = ?
        LIMIT 1
    `;

    db.query(sql, [req.params.id], (error, rows) => {
        if (error) {
            return sendDatabaseError(res, error, "Get employee error:");
        }

        if (!rows.length) {
            return res.status(404).json({
                success: false,
                message: "Employee not found."
            });
        }

        res.json({ success: true, employee: rows[0] });
    });
});

// ==========================================
// CREATE EMPLOYEE
// ==========================================

router.post("/", authorize("employees.create"), (req, res) => {
    const {
        id,
        name,
        email,
        department,
        position,
        status,
        date,
        password
    } = req.body;

    const validationError = validateEmployee(req.body, true);

    if (validationError) {
        return res.status(400).json({
            success: false,
            message: validationError
        });
    }

    if (
        typeof id !== "string" ||
        !id.trim() ||
        id.trim().length > 50
    ) {
        return res.status(400).json({
            success: false,
            message: "A valid employee ID is required."
        });
    }

    findDepartment(department, async (departmentError, departmentRecord) => {
        if (departmentError) {
            if (departmentError.message === "Selected department does not exist.") {
                return res.status(400).json({
                    success: false,
                    message: departmentError.message
                });
            }

            return sendDatabaseError(
                res,
                departmentError,
                "Find department error:"
            );
        }

        try {
            const passwordHash = await bcrypt.hash(password, 12);

            db.beginTransaction(transactionError => {
                if (transactionError) {
                    return sendDatabaseError(
                        res,
                        transactionError,
                        "Begin employee transaction error:"
                    );
                }

                const employeeSql = `
                    INSERT INTO employees (
                        id, name, email, department, department_id,
                        position, status, join_date
                    )
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                `;

                db.query(
                    employeeSql,
                    [
                        id.trim(),
                        name.trim(),
                        email.trim().toLowerCase(),
                        departmentRecord.department_name,
                        departmentRecord.id,
                        position.trim(),
                        status,
                        date
                    ],
                    employeeError => {
                        if (employeeError) {
                            return db.rollback(() => {
                                sendDatabaseError(
                                    res,
                                    employeeError,
                                    "Create employee error:"
                                );
                            });
                        }

                        const userSql = `
                            INSERT INTO users (
                                full_name, email, password_hash,
                                role_id, status, employee_id
                            )
                            VALUES (?, ?, ?, ?, ?, ?)
                        `;

                        db.query(
                            userSql,
                            [
                                name.trim(),
                                email.trim().toLowerCase(),
                                passwordHash,
                                6,
                                getUserStatus(status),
                                id.trim()
                            ],
                            userError => {
                                if (userError) {
                                    return db.rollback(() => {
                                        sendDatabaseError(
                                            res,
                                            userError,
                                            "Create employee account error:"
                                        );
                                    });
                                }

                                db.commit(commitError => {
                                    if (commitError) {
                                        return db.rollback(() => {
                                            sendDatabaseError(
                                                res,
                                                commitError,
                                                "Commit employee transaction error:"
                                            );
                                        });
                                    }

                                    logActivity(
                                        req,
                                        "CREATE",
                                        "Employees",
                                        `Created employee: ${name.trim()} (${id.trim()})`
                                    );

                                    res.status(201).json({
                                        success: true,
                                        message: "Employee created successfully.",
                                        employee_id: id.trim()
                                    });
                                });
                            }
                        );
                    }
                );
            });
        } catch (error) {
            console.error("Password hashing error:", error.message);

            res.status(500).json({
                success: false,
                message: "Unable to securely create employee account."
            });
        }
    });
});

// ==========================================
// UPDATE EMPLOYEE
// ==========================================

router.put("/:id", authorize("employees.edit"), (req, res) => {
    const {
        name,
        email,
        department,
        position,
        status,
        date
    } = req.body;

    const validationError = validateEmployee(req.body, false);

    if (validationError) {
        return res.status(400).json({
            success: false,
            message: validationError
        });
    }

    findDepartment(department, (departmentError, departmentRecord) => {
        if (departmentError) {
            if (departmentError.message === "Selected department does not exist.") {
                return res.status(400).json({
                    success: false,
                    message: departmentError.message
                });
            }

            return sendDatabaseError(
                res,
                departmentError,
                "Find department error:"
            );
        }

        db.beginTransaction(transactionError => {
            if (transactionError) {
                return sendDatabaseError(
                    res,
                    transactionError,
                    "Begin update transaction error:"
                );
            }

            const employeeSql = `
                UPDATE employees
                SET
                    name = ?,
                    email = ?,
                    department = ?,
                    department_id = ?,
                    position = ?,
                    status = ?,
                    join_date = ?
                WHERE id = ?
            `;

            db.query(
                employeeSql,
                [
                    name.trim(),
                    email.trim().toLowerCase(),
                    departmentRecord.department_name,
                    departmentRecord.id,
                    position.trim(),
                    status,
                    date,
                    req.params.id
                ],
                (employeeError, employeeResult) => {
                    if (employeeError) {
                        return db.rollback(() => {
                            sendDatabaseError(
                                res,
                                employeeError,
                                "Update employee error:"
                            );
                        });
                    }

                    if (!employeeResult.affectedRows) {
                        return db.rollback(() => {
                            res.status(404).json({
                                success: false,
                                message: "Employee not found."
                            });
                        });
                    }

                    const userSql = `
                        UPDATE users
                        SET full_name = ?, email = ?, status = ?
                        WHERE employee_id = ?
                    `;

                    db.query(
                        userSql,
                        [
                            name.trim(),
                            email.trim().toLowerCase(),
                            getUserStatus(status),
                            req.params.id
                        ],
                        userError => {
                            if (userError) {
                                return db.rollback(() => {
                                    sendDatabaseError(
                                        res,
                                        userError,
                                        "Update employee account error:"
                                    );
                                });
                            }

                            db.commit(commitError => {
                                if (commitError) {
                                    return db.rollback(() => {
                                        sendDatabaseError(
                                            res,
                                            commitError,
                                            "Commit update transaction error:"
                                        );
                                    });
                                }

                                logActivity(
                                    req,
                                    "UPDATE",
                                    "Employees",
                                    `Updated employee: ${name.trim()} (${req.params.id})`
                                );

                                res.json({
                                    success: true,
                                    message: "Employee updated successfully."
                                });
                            });
                        }
                    );
                }
            );
        });
    });
});

// ==========================================
// DELETE EMPLOYEE
// ==========================================

router.delete("/:id", authorize("employees.delete"), (req, res) => {
    db.query(
        "SELECT name FROM employees WHERE id = ? LIMIT 1",
        [req.params.id],
        (lookupError, rows) => {
            if (lookupError) {
                return sendDatabaseError(
                    res,
                    lookupError,
                    "Find employee before deletion error:"
                );
            }

            if (!rows.length) {
                return res.status(404).json({
                    success: false,
                    message: "Employee not found."
                });
            }

            const employeeName = rows[0].name;

            db.query(
                "DELETE FROM employees WHERE id = ?",
                [req.params.id],
                (error, result) => {
                    if (error) {
                        return sendDatabaseError(
                            res,
                            error,
                            "Delete employee error:"
                        );
                    }

                    if (!result.affectedRows) {
                        return res.status(404).json({
                            success: false,
                            message: "Employee not found."
                        });
                    }

                    logActivity(
                        req,
                        "DELETE",
                        "Employees",
                        `Deleted employee: ${employeeName} (${req.params.id})`
                    );

                    res.json({
                        success: true,
                        message: "Employee deleted successfully."
                    });
                }
            );
        }
    );
});

module.exports = router;
