
const express = require("express");
const db = require("../db");
const authorize = require("../middleware/authorize");
const logActivity = require("../middleware/activityLogger");

const router = express.Router();

// ==========================================
// HELPERS
// ==========================================

function isValidAmount(value) {
    return (
        value !== null &&
        value !== undefined &&
        value !== "" &&
        Number.isFinite(Number(value)) &&
        Number(value) > 0
    );
}

function validTransactionType(type) {
    return type === "income" || type === "expense";
}

function isValidDate(value) {
    if (typeof value !== "string") return false;

    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
        return false;
    }

    const date = new Date(`${value}T00:00:00Z`);

    return (
        !Number.isNaN(date.getTime()) &&
        date.toISOString().slice(0, 10) === value
    );
}

function sendDatabaseError(res, error, message) {
    console.error(message, error.message);

    return res.status(500).json({
        success: false,
        message: "A database error occurred."
    });
}

function validateTransaction(data) {
    const {
        description,
        type,
        category,
        amount,
        transaction_date
    } = data;

    if (
        typeof description !== "string" ||
        !description.trim() ||
        typeof category !== "string" ||
        !category.trim() ||
        !validTransactionType(type) ||
        !isValidAmount(amount) ||
        !isValidDate(transaction_date)
    ) {
        return "Please provide valid transaction details.";
    }

    return null;
}

function validateInvoice(data) {
    const {
        client_name,
        description,
        amount,
        due_date
    } = data;

    if (
        typeof client_name !== "string" ||
        !client_name.trim() ||
        typeof description !== "string" ||
        !description.trim() ||
        !isValidAmount(amount) ||
        !isValidDate(due_date)
    ) {
        return "Please provide valid invoice details.";
    }

    return null;
}

// ==========================================
// GET FINANCE DATA
// ==========================================

router.get("/", authorize("finance.view"), (req, res) => {
    const transactionsSql = `
        SELECT
            id,
            description,
            type,
            category,
            amount,
            DATE_FORMAT(transaction_date, '%Y-%m-%d') AS transaction_date,
            notes,
            created_at
        FROM financial_transactions
        ORDER BY transaction_date DESC, id DESC
    `;

    const invoicesSql = `
        SELECT
            id,
            invoice_code,
            client_name,
            description,
            amount,
            paid_amount,
            DATE_FORMAT(due_date, '%Y-%m-%d') AS due_date,
            status,
            created_at
        FROM invoices
        ORDER BY due_date DESC, id DESC
    `;

    db.query(transactionsSql, (transactionError, transactions) => {
        if (transactionError) {
            return sendDatabaseError(
                res,
                transactionError,
                "Finance transactions fetch error:"
            );
        }

        db.query(invoicesSql, (invoiceError, invoices) => {
            if (invoiceError) {
                return sendDatabaseError(
                    res,
                    invoiceError,
                    "Finance invoices fetch error:"
                );
            }

            const revenue = transactions
                .filter(item => item.type === "income")
                .reduce(
                    (sum, item) => sum + Number(item.amount),
                    0
                );

            const expenses = transactions
                .filter(item => item.type === "expense")
                .reduce(
                    (sum, item) => sum + Number(item.amount),
                    0
                );

            const invoiceTotal = invoices.reduce(
                (sum, item) => sum + Number(item.amount),
                0
            );

            const paidTotal = invoices.reduce(
                (sum, item) => sum + Number(item.paid_amount),
                0
            );

            const pendingPayments = invoices.filter(
                item => item.status !== "Paid"
            ).length;

            return res.json({
                success: true,
                transactions,
                invoices,
                statistics: {
                    totalRevenue: revenue,
                    totalExpenses: expenses,
                    netProfit: revenue - expenses,
                    totalTransactions: transactions.length,
                    totalInvoices: invoices.length,
                    pendingPayments,
                    invoiceTotal,
                    paidTotal,
                    outstanding: invoiceTotal - paidTotal
                }
            });
        });
    });
});

// ==========================================
// CREATE TRANSACTION
// ==========================================

router.post(
    "/transactions",
    authorize("finance.create"),
    (req, res) => {
        const validationError = validateTransaction(req.body);

        if (validationError) {
            return res.status(400).json({
                success: false,
                message: validationError
            });
        }

        const {
            description,
            type,
            category,
            amount,
            transaction_date,
            notes
        } = req.body;

        const sql = `
            INSERT INTO financial_transactions (
                description,
                type,
                category,
                amount,
                transaction_date,
                notes
            )
            VALUES (?, ?, ?, ?, ?, ?)
        `;

        db.query(
            sql,
            [
                description.trim(),
                type,
                category.trim(),
                Number(amount),
                transaction_date,
                typeof notes === "string" ? notes.trim() || null : null
            ],
            (error, result) => {
                if (error) {
                    return sendDatabaseError(
                        res,
                        error,
                        "Create transaction error:"
                    );
                }

                logActivity(
                    req,
                    "CREATE",
                    "Finance",
                    `Created ${type} transaction: ${description.trim()} - Amount: ${Number(amount)} (ID: ${result.insertId})`
                );

                return res.status(201).json({
                    success: true,
                    message: "Transaction created successfully.",
                    id: result.insertId
                });
            }
        );
    }
);

// ==========================================
// UPDATE TRANSACTION
// ==========================================

router.put(
    "/transactions/:id",
    authorize("finance.edit"),
    (req, res) => {
        const validationError = validateTransaction(req.body);

        if (validationError) {
            return res.status(400).json({
                success: false,
                message: validationError
            });
        }

        const {
            description,
            type,
            category,
            amount,
            transaction_date,
            notes
        } = req.body;

        const sql = `
            UPDATE financial_transactions
            SET
                description = ?,
                type = ?,
                category = ?,
                amount = ?,
                transaction_date = ?,
                notes = ?
            WHERE id = ?
        `;

        const values = [
            description.trim(),
            type,
            category.trim(),
            Number(amount),
            transaction_date,
            typeof notes === "string" ? notes.trim() || null : null,
            req.params.id
        ];

        const finishUpdate = () => {
            logActivity(
                req,
                "UPDATE",
                "Finance",
                `Updated ${type} transaction: ${description.trim()} - Amount: ${Number(amount)} (ID: ${req.params.id})`
            );

            return res.json({
                success: true,
                message: "Transaction updated successfully."
            });
        };

        db.query(sql, values, (error, result) => {
            if (error) {
                return sendDatabaseError(
                    res,
                    error,
                    "Update transaction error:"
                );
            }

            if (!result.affectedRows) {
                return db.query(
                    "SELECT id FROM financial_transactions WHERE id = ? LIMIT 1",
                    [req.params.id],
                    (checkError, rows) => {
                        if (checkError) {
                            return sendDatabaseError(
                                res,
                                checkError,
                                "Verify transaction error:"
                            );
                        }

                        if (!rows.length) {
                            return res.status(404).json({
                                success: false,
                                message: "Transaction not found."
                            });
                        }

                        return finishUpdate();
                    }
                );
            }

            return finishUpdate();
        });
    }
);

// ==========================================
// DELETE TRANSACTION
// ==========================================

router.delete(
    "/transactions/:id",
    authorize("finance.delete"),
    (req, res) => {
        db.query(
            "SELECT description, type, amount FROM financial_transactions WHERE id = ? LIMIT 1",
            [req.params.id],
            (findError, rows) => {
                if (findError) {
                    return sendDatabaseError(
                        res,
                        findError,
                        "Find transaction error:"
                    );
                }

                if (!rows.length) {
                    return res.status(404).json({
                        success: false,
                        message: "Transaction not found."
                    });
                }

                const transaction = rows[0];

                db.query(
                    "DELETE FROM financial_transactions WHERE id = ?",
                    [req.params.id],
                    (error, result) => {
                        if (error) {
                            return sendDatabaseError(
                                res,
                                error,
                                "Delete transaction error:"
                            );
                        }

                        if (!result.affectedRows) {
                            return res.status(404).json({
                                success: false,
                                message: "Transaction not found."
                            });
                        }

                        logActivity(
                            req,
                            "DELETE",
                            "Finance",
                            `Deleted ${transaction.type} transaction: ${transaction.description} - Amount: ${transaction.amount} (ID: ${req.params.id})`
                        );

                        return res.json({
                            success: true,
                            message: "Transaction deleted successfully."
                        });
                    }
                );
            }
        );
    }
);

// ==========================================
// CREATE INVOICE
// ==========================================

router.post(
    "/invoices",
    authorize("finance.create"),
    (req, res) => {
        const validationError = validateInvoice(req.body);

        if (validationError) {
            return res.status(400).json({
                success: false,
                message: validationError
            });
        }

        const {
            client_name,
            description,
            amount,
            due_date
        } = req.body;

        db.query(
            `INSERT INTO invoices (
                client_name,
                description,
                amount,
                due_date
            )
            VALUES (?, ?, ?, ?)`,
            [
                client_name.trim(),
                description.trim(),
                Number(amount),
                due_date
            ],
            (error, result) => {
                if (error) {
                    return sendDatabaseError(
                        res,
                        error,
                        "Create invoice error:"
                    );
                }

                const invoiceCode =
                    `INV-${String(result.insertId).padStart(4, "0")}`;

                db.query(
                    "UPDATE invoices SET invoice_code = ? WHERE id = ?",
                    [invoiceCode, result.insertId],
                    updateError => {
                        if (updateError) {
                            console.error(
                                "Set invoice code error:",
                                updateError.message
                            );

                            return res.status(500).json({
                                success: false,
                                message: "Invoice created, but its code could not be assigned.",
                                id: result.insertId
                            });
                        }

                        logActivity(
                            req,
                            "CREATE",
                            "Finance",
                            `Created invoice: ${invoiceCode} for ${client_name.trim()} - Amount: ${Number(amount)}`
                        );

                        return res.status(201).json({
                            success: true,
                            message: "Invoice created successfully.",
                            id: result.insertId,
                            invoice_code: invoiceCode
                        });
                    }
                );
            }
        );
    }
);

// ==========================================
// RECORD INVOICE PAYMENT
// ==========================================

router.post(
    "/invoices/:id/payments",
    authorize("finance.edit"),
    (req, res) => {
        const amount = Number(req.body.amount);

        if (!isValidAmount(req.body.amount)) {
            return res.status(400).json({
                success: false,
                message: "Enter a valid payment amount."
            });
        }

        db.query(
            `SELECT id, invoice_code, client_name, amount, paid_amount
             FROM invoices
             WHERE id = ?
             LIMIT 1`,
            [req.params.id],
            (error, rows) => {
                if (error) {
                    return sendDatabaseError(
                        res,
                        error,
                        "Invoice payment lookup error:"
                    );
                }

                if (!rows.length) {
                    return res.status(404).json({
                        success: false,
                        message: "Invoice not found."
                    });
                }

                const invoice = rows[0];

                const remaining =
                    Number(invoice.amount) -
                    Number(invoice.paid_amount);

                if (remaining <= 0) {
                    return res.status(400).json({
                        success: false,
                        message: "This invoice has already been fully paid."
                    });
                }

                if (amount > remaining) {
                    return res.status(400).json({
                        success: false,
                        message: "Payment exceeds the outstanding invoice amount."
                    });
                }

                const newPaidAmount =
                    Number(invoice.paid_amount) + amount;

                const newStatus =
                    newPaidAmount >= Number(invoice.amount)
                        ? "Paid"
                        : "Partially Paid";

                db.query(
                    `UPDATE invoices
                     SET paid_amount = ?, status = ?
                     WHERE id = ?`,
                    [
                        newPaidAmount,
                        newStatus,
                        invoice.id
                    ],
                    updateError => {
                        if (updateError) {
                            return sendDatabaseError(
                                res,
                                updateError,
                                "Record invoice payment error:"
                            );
                        }

                        logActivity(
                            req,
                            "PAYMENT",
                            "Finance",
                            `Recorded payment: ${amount} for invoice ${invoice.invoice_code || invoice.id} - Client: ${invoice.client_name}. New paid amount: ${newPaidAmount}`
                        );

                        return res.json({
                            success: true,
                            message: "Payment recorded successfully.",
                            paid_amount: newPaidAmount,
                            status: newStatus
                        });
                    }
                );
            }
        );
    }
);

module.exports = router;
