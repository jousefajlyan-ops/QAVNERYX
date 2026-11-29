
const express = require("express");
const router = express.Router();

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
            message: "A department with this name already exists."
        });
    }

    return res.status(500).json({
        success: false,
        message: "A database error occurred."
    });
}

function validateDepartmentName(name) {
    if (typeof name !== "string" || !name.trim()) {
        return "Department name is required.";
    }

    if (name.trim().length > 100) {
        return "Department name cannot exceed 100 characters.";
    }

    return null;
}

function validateDescription(description) {
    if (
        description !== undefined &&
        description !== null &&
        typeof description !== "string"
    ) {
        return "Invalid department description.";
    }

    if (typeof description === "string" && description.length > 2000) {
        return "Department description cannot exceed 2000 characters.";
    }

    return null;
}

function validateStatus(status) {
    if (
        status !== undefined &&
        !["Active", "Inactive"].includes(status)
    ) {
        return "Invalid department status.";
    }

    return null;
}

function normalizeManagerId(managerId) {
    if (
        managerId === undefined ||
        managerId === null ||
        String(managerId).trim() === ""
    ) {
        return null;
    }

    return String(managerId).trim();
}

// ==========================================
// GET ALL DEPARTMENTS
// ==========================================

router.get("/", authorize("departments.view"), (req, res) => {
    const sql = `
        SELECT
            d.id,
            d.department_name,
            d.description,
            d.manager_id,
            d.status,
            d.created_at,
            e.name AS manager_name,
            (
                SELECT COUNT(*)
                FROM employees emp
                WHERE emp.department_id = d.id
            ) AS employee_count
        FROM departments d
        LEFT JOIN employees e
            ON d.manager_id = e.id
        ORDER BY d.created_at DESC
    `;

    db.query(sql, (err, departments) => {
        if (err) {
            return sendDatabaseError(
                res,
                err,
                "Load departments error:"
            );
        }

        res.json({
            success: true,
            departments
        });
    });
});

// ==========================================
// GET ONE DEPARTMENT
// ==========================================

router.get("/:id", authorize("departments.view"), (req, res) => {
    const sql = `
        SELECT
            d.id,
            d.department_name,
            d.description,
            d.manager_id,
            d.status,
            d.created_at,
            e.name AS manager_name,
            (
                SELECT COUNT(*)
                FROM employees emp
                WHERE emp.department_id = d.id
            ) AS employee_count
        FROM departments d
        LEFT JOIN employees e
            ON d.manager_id = e.id
        WHERE d.id = ?
        LIMIT 1
    `;

    db.query(sql, [req.params.id], (err, rows) => {
        if (err) {
            return sendDatabaseError(
                res,
                err,
                "Get department error:"
            );
        }

        if (!rows.length) {
            return res.status(404).json({
                success: false,
                message: "Department not found."
            });
        }

        res.json({
            success: true,
            department: rows[0]
        });
    });
});

// ==========================================
// VALIDATE MANAGER
// ==========================================

function validateManager(managerId, callback) {
    const normalizedId = normalizeManagerId(managerId);

    if (!normalizedId) {
        return callback(null, null);
    }

    db.query(
        `
            SELECT id, name
            FROM employees
            WHERE id = ?
            LIMIT 1
        `,
        [normalizedId],
        (err, rows) => {
            if (err) {
                return callback(err);
            }

            if (!rows.length) {
                return callback(
                    new Error("Selected department head does not exist.")
                );
            }

            callback(null, rows[0]);
        }
    );
}

// ==========================================
// CREATE DEPARTMENT
// ==========================================

router.post("/", authorize("departments.create"), (req, res) => {
    const {
        department_name,
        description,
        manager_id,
        status
    } = req.body;

    const nameError = validateDepartmentName(department_name);
    const descriptionError = validateDescription(description);
    const statusError = validateStatus(status);

    if (nameError || descriptionError || statusError) {
        return res.status(400).json({
            success: false,
            message: nameError || descriptionError || statusError
        });
    }

    const departmentStatus = status || "Active";

    validateManager(manager_id, (managerError, manager) => {
        if (managerError) {
            if (
                managerError.message ===
                "Selected department head does not exist."
            ) {
                return res.status(400).json({
                    success: false,
                    message: managerError.message
                });
            }

            return sendDatabaseError(
                res,
                managerError,
                "Find manager error:"
            );
        }

        const sql = `
            INSERT INTO departments (
                department_name,
                description,
                manager_id,
                status
            )
            VALUES (?, ?, ?, ?)
        `;

        db.query(
            sql,
            [
                department_name.trim(),
                description?.trim() || null,
                manager ? manager.id : null,
                departmentStatus
            ],
            (err, result) => {
                if (err) {
                    return sendDatabaseError(
                        res,
                        err,
                        "Create department error:"
                    );
                }

                logActivity(
                    req,
                    "CREATE",
                    "Departments",
                    `Created department: ${department_name.trim()} (ID: ${result.insertId})`
                );

                res.status(201).json({
                    success: true,
                    message: "Department created successfully.",
                    department_id: result.insertId
                });
            }
        );
    });
});

// ==========================================
// UPDATE DEPARTMENT
// ==========================================

router.put("/:id", authorize("departments.edit"), (req, res) => {
    const {
        department_name,
        description,
        manager_id,
        status
    } = req.body;

    const nameError = validateDepartmentName(department_name);
    const descriptionError = validateDescription(description);
    const statusError = validateStatus(status);

    if (nameError || descriptionError || statusError) {
        return res.status(400).json({
            success: false,
            message: nameError || descriptionError || statusError
        });
    }

    db.query(
        `
            SELECT id, status
            FROM departments
            WHERE id = ?
            LIMIT 1
        `,
        [req.params.id],
        (findError, departmentRows) => {
            if (findError) {
                return sendDatabaseError(
                    res,
                    findError,
                    "Find department before update error:"
                );
            }

            if (!departmentRows.length) {
                return res.status(404).json({
                    success: false,
                    message: "Department not found."
                });
            }

            const currentDepartment = departmentRows[0];

            validateManager(
                manager_id,
                (managerError, manager) => {
                    if (managerError) {
                        if (
                            managerError.message ===
                            "Selected department head does not exist."
                        ) {
                            return res.status(400).json({
                                success: false,
                                message: managerError.message
                            });
                        }

                        return sendDatabaseError(
                            res,
                            managerError,
                            "Find manager error:"
                        );
                    }

                    const sql = `
                        UPDATE departments
                        SET
                            department_name = ?,
                            description = ?,
                            manager_id = ?,
                            status = ?
                        WHERE id = ?
                    `;

                    db.query(
                        sql,
                        [
                            department_name.trim(),
                            description?.trim() || null,
                            manager ? manager.id : null,
                            status || currentDepartment.status,
                            req.params.id
                        ],
                        (err) => {
                            if (err) {
                                return sendDatabaseError(
                                    res,
                                    err,
                                    "Update department error:"
                                );
                            }

                            logActivity(
                                req,
                                "UPDATE",
                                "Departments",
                                `Updated department: ${department_name.trim()} (ID: ${req.params.id})`
                            );

                            res.json({
                                success: true,
                                message: "Department updated successfully."
                            });
                        }
                    );
                }
            );
        }
    );
});

// ==========================================
// DELETE DEPARTMENT
// ==========================================

router.delete("/:id", authorize("departments.delete"), (req, res) => {
    db.query(
        `
            SELECT id, department_name
            FROM departments
            WHERE id = ?
            LIMIT 1
        `,
        [req.params.id],
        (findError, rows) => {
            if (findError) {
                return sendDatabaseError(
                    res,
                    findError,
                    "Find department error:"
                );
            }

            if (!rows.length) {
                return res.status(404).json({
                    success: false,
                    message: "Department not found."
                });
            }

            const departmentName = rows[0].department_name;

            db.query(
                `
                    SELECT COUNT(*) AS total
                    FROM employees
                    WHERE department_id = ?
                `,
                [req.params.id],
                (countError, countRows) => {
                    if (countError) {
                        return sendDatabaseError(
                            res,
                            countError,
                            "Check department employees error:"
                        );
                    }

                    if (Number(countRows[0].total) > 0) {
                        return res.status(409).json({
                            success: false,
                            message: "This department has employees assigned. Reassign them before deleting it."
                        });
                    }

                    db.query(
                        `
                            DELETE FROM departments
                            WHERE id = ?
                        `,
                        [req.params.id],
                        (deleteError, result) => {
                            if (deleteError) {
                                return sendDatabaseError(
                                    res,
                                    deleteError,
                                    "Delete department error:"
                                );
                            }

                            if (!result.affectedRows) {
                                return res.status(404).json({
                                    success: false,
                                    message: "Department not found."
                                });
                            }

                            logActivity(
                                req,
                                "DELETE",
                                "Departments",
                                `Deleted department: ${departmentName} (ID: ${req.params.id})`
                            );

                            res.json({
                                success: true,
                                message: "Department deleted successfully."
                            });
                        }
                    );
                }
            );
        }
    );
});

module.exports = router;
