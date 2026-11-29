
const express = require("express");
const router = express.Router();
const db = require("../db");
const logActivity = require("../middleware/activityLogger");

function queryAsync(sql, params = []) {
    return new Promise((resolve, reject) => {
        db.query(sql, params, (error, results) => {
            if (error) reject(error);
            else resolve(results);
        });
    });
}

const allowedStatuses = [
    "Pending",
    "Approved",
    "Received",
    "Cancelled"
];

function validatePurchase(data) {
    const {
        supplier,
        reference,
        orderDate,
        deliveryDate,
        amount,
        status
    } = data;

    if (
        !supplier?.trim() ||
        !reference?.trim() ||
        !orderDate ||
        !deliveryDate ||
        amount === undefined ||
        !allowedStatuses.includes(status || "Pending")
    ) {
        return "Please provide all required purchase details.";
    }

    if (!Number.isFinite(Number(amount)) || Number(amount) <= 0) {
        return "Amount must be greater than zero.";
    }

    if (
        !/^\d{4}-\d{2}-\d{2}$/.test(orderDate) ||
        !/^\d{4}-\d{2}-\d{2}$/.test(deliveryDate)
    ) {
        return "Invalid date format.";
    }

    return null;
}

// GET: All purchases and statistics
router.get("/", async (req, res) => {
    try {
        const purchases = await queryAsync(
            "SELECT * FROM purchase_orders ORDER BY id DESC"
        );

        const stats = await queryAsync(`
            SELECT
                COUNT(*) AS totalOrders,
                SUM(status = 'Pending') AS pendingOrders,
                SUM(status = 'Received') AS receivedOrders,
                COALESCE(SUM(amount), 0) AS totalSpending
            FROM purchase_orders
        `);

        res.json({
            success: true,
            purchases,
            stats: stats[0]
        });
    } catch (error) {
        console.error("Purchases GET Error:", error);
        res.status(500).json({
            success: false,
            message: "Failed to load purchases."
        });
    }
});

// POST: Create purchase
router.post("/", async (req, res) => {
    try {
        const errorMessage = validatePurchase(req.body);

        if (errorMessage) {
            return res.status(400).json({
                success: false,
                message: errorMessage
            });
        }

        const {
            supplier,
            reference,
            orderDate,
            deliveryDate,
            amount,
            status = "Pending",
            notes = ""
        } = req.body;

        const result = await queryAsync(
            `INSERT INTO purchase_orders
            (order_number, supplier, order_date, delivery_date, amount, status, notes)
            VALUES (?, ?, ?, ?, ?, ?, ?)`,
            [
                reference.trim(),
                supplier.trim(),
                orderDate,
                deliveryDate,
                Number(amount),
                status,
                notes
            ]
        );

        logActivity(
            req,
            "CREATE",
            "Purchases",
            `Created purchase order: ${reference.trim()} for ${supplier.trim()}, Amount: ${Number(amount)}, ID: ${result.insertId}`
        );

        res.status(201).json({
            success: true,
            message: "Purchase order created successfully.",
            id: result.insertId
        });
    } catch (error) {
        if (error.code === "ER_DUP_ENTRY") {
            return res.status(409).json({
                success: false,
                message: "This reference number already exists."
            });
        }

        console.error("Purchases POST Error:", error);
        res.status(500).json({
            success: false,
            message: "Failed to create purchase order."
        });
    }
});

// PUT: Update purchase
router.put("/:id", async (req, res) => {
    try {
        const id = Number(req.params.id);

        if (!Number.isInteger(id) || id <= 0) {
            return res.status(400).json({
                success: false,
                message: "Invalid purchase ID."
            });
        }

        const errorMessage = validatePurchase(req.body);

        if (errorMessage) {
            return res.status(400).json({
                success: false,
                message: errorMessage
            });
        }

        const {
            supplier,
            reference,
            orderDate,
            deliveryDate,
            amount,
            status = "Pending",
            notes = ""
        } = req.body;

        const result = await queryAsync(
            `UPDATE purchase_orders SET
                order_number = ?,
                supplier = ?,
                order_date = ?,
                delivery_date = ?,
                amount = ?,
                status = ?,
                notes = ?
            WHERE id = ?`,
            [
                reference.trim(),
                supplier.trim(),
                orderDate,
                deliveryDate,
                Number(amount),
                status,
                notes,
                id
            ]
        );

        if (result.affectedRows === 0) {
            const existing = await queryAsync(
                "SELECT id FROM purchase_orders WHERE id = ?",
                [id]
            );

            if (!existing.length) {
                return res.status(404).json({
                    success: false,
                    message: "Purchase order not found."
                });
            }
        }

        logActivity(
            req,
            "UPDATE",
            "Purchases",
            `Updated purchase order: ${reference.trim()} for ${supplier.trim()}, Status: ${status}, ID: ${id}`
        );

        res.json({
            success: true,
            message: "Purchase order updated successfully."
        });
    } catch (error) {
        if (error.code === "ER_DUP_ENTRY") {
            return res.status(409).json({
                success: false,
                message: "This reference number already exists."
            });
        }

        console.error("Purchases PUT Error:", error);
        res.status(500).json({
            success: false,
            message: "Failed to update purchase order."
        });
    }
});

// DELETE: Remove purchase
router.delete("/:id", async (req, res) => {
    try {
        const id = Number(req.params.id);

        if (!Number.isInteger(id) || id <= 0) {
            return res.status(400).json({
                success: false,
                message: "Invalid purchase ID."
            });
        }

        const existing = await queryAsync(
            "SELECT order_number, supplier FROM purchase_orders WHERE id = ?",
            [id]
        );

        if (existing.length === 0) {
            return res.status(404).json({
                success: false,
                message: "Purchase order not found."
            });
        }

        const purchase = existing[0];

        const result = await queryAsync(
            "DELETE FROM purchase_orders WHERE id = ?",
            [id]
        );

        if (result.affectedRows === 0) {
            return res.status(404).json({
                success: false,
                message: "Purchase order not found."
            });
        }

        logActivity(
            req,
            "DELETE",
            "Purchases",
            `Deleted purchase order: ${purchase.order_number} for ${purchase.supplier}, ID: ${id}`
        );

        res.json({
            success: true,
            message: "Purchase order deleted successfully."
        });
    } catch (error) {
        console.error("Purchases DELETE Error:", error);
        res.status(500).json({
            success: false,
            message: "Failed to delete purchase order."
        });
    }
});

module.exports = router;
