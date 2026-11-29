
const express = require("express");
const db = require("../db");
const logActivity = require("../middleware/activityLogger");

const router = express.Router();

// MySQL callback connection converted to Promise
function queryAsync(sql, params = []) {
    return new Promise((resolve, reject) => {
        db.query(sql, params, (error, results, fields) => {
            if (error) {
                reject(error);
            } else {
                resolve([results, fields]);
            }
        });
    });
}

// Validate product fields
function validateProduct(body) {
    const {
        name,
        sku,
        category,
        quantity,
        minimum_stock,
        unit_price
    } = body;

    if (
        typeof name !== "string" ||
        !name.trim() ||
        typeof sku !== "string" ||
        !sku.trim() ||
        typeof category !== "string" ||
        !category.trim() ||
        quantity === undefined ||
        minimum_stock === undefined ||
        unit_price === undefined
    ) {
        return "All product fields are required.";
    }

    const qty = Number(quantity);
    const minimum = Number(minimum_stock);
    const price = Number(unit_price);

    if (
        !Number.isInteger(qty) ||
        qty < 0 ||
        !Number.isInteger(minimum) ||
        minimum < 0 ||
        !Number.isFinite(price) ||
        price < 0
    ) {
        return "Invalid quantity, minimum stock, or unit price.";
    }

    return null;
}

// GET: All products and inventory statistics
router.get("/", async (req, res, next) => {
    try {
        const [products] = await queryAsync(`
            SELECT
                id,
                name,
                sku,
                category,
                quantity,
                minimum_stock,
                unit_price,
                created_at,
                updated_at
            FROM inventory_products
            ORDER BY id DESC
        `);

        const [stats] = await queryAsync(`
            SELECT
                COUNT(*) AS totalProducts,
                COALESCE(SUM(quantity), 0) AS totalUnits,
                COALESCE(SUM(
                    CASE
                        WHEN quantity > 0
                        AND quantity <= minimum_stock
                        THEN 1 ELSE 0
                    END
                ), 0) AS lowStock,
                COALESCE(SUM(
                    CASE
                        WHEN quantity = 0
                        THEN 1 ELSE 0
                    END
                ), 0) AS outOfStock
            FROM inventory_products
        `);

        res.json({
            success: true,
            products,
            statistics: stats[0]
        });

    } catch (error) {
        next(error);
    }
});

// POST: Add product
router.post("/", async (req, res, next) => {
    try {
        const validationError = validateProduct(req.body);

        if (validationError) {
            return res.status(400).json({
                success: false,
                message: validationError
            });
        }

        const {
            name,
            sku,
            category,
            quantity,
            minimum_stock,
            unit_price
        } = req.body;

        const [result] = await queryAsync(
            `INSERT INTO inventory_products
            (name, sku, category, quantity, minimum_stock, unit_price)
            VALUES (?, ?, ?, ?, ?, ?)`,
            [
                name.trim(),
                sku.trim(),
                category.trim(),
                Number(quantity),
                Number(minimum_stock),
                Number(unit_price)
            ]
        );

        logActivity(
            req,
            "CREATE",
            "Inventory",
            `Added product: ${name.trim()} (SKU: ${sku.trim()}, ID: ${result.insertId})`
        );

        res.status(201).json({
            success: true,
            message: "Product added successfully.",
            productId: result.insertId
        });

    } catch (error) {
        if (error.code === "ER_DUP_ENTRY") {
            return res.status(409).json({
                success: false,
                message: "This SKU already exists."
            });
        }

        next(error);
    }
});

// PUT: Update product
router.put("/:id", async (req, res, next) => {
    try {
        const id = Number(req.params.id);

        if (!Number.isInteger(id) || id <= 0) {
            return res.status(400).json({
                success: false,
                message: "Invalid product ID."
            });
        }

        const validationError = validateProduct(req.body);

        if (validationError) {
            return res.status(400).json({
                success: false,
                message: validationError
            });
        }

        const {
            name,
            sku,
            category,
            quantity,
            minimum_stock,
            unit_price
        } = req.body;

        const [result] = await queryAsync(
            `UPDATE inventory_products
            SET
                name = ?,
                sku = ?,
                category = ?,
                quantity = ?,
                minimum_stock = ?,
                unit_price = ?
            WHERE id = ?`,
            [
                name.trim(),
                sku.trim(),
                category.trim(),
                Number(quantity),
                Number(minimum_stock),
                Number(unit_price),
                id
            ]
        );

        if (result.affectedRows === 0) {
            const [existing] = await queryAsync(
                "SELECT id FROM inventory_products WHERE id = ?",
                [id]
            );

            if (existing.length === 0) {
                return res.status(404).json({
                    success: false,
                    message: "Product not found."
                });
            }
        }

        logActivity(
            req,
            "UPDATE",
            "Inventory",
            `Updated product: ${name.trim()} (SKU: ${sku.trim()}, ID: ${id})`
        );

        res.json({
            success: true,
            message: "Product updated successfully."
        });

    } catch (error) {
        if (error.code === "ER_DUP_ENTRY") {
            return res.status(409).json({
                success: false,
                message: "This SKU already exists."
            });
        }

        next(error);
    }
});

// DELETE: Remove product
router.delete("/:id", async (req, res, next) => {
    try {
        const id = Number(req.params.id);

        if (!Number.isInteger(id) || id <= 0) {
            return res.status(400).json({
                success: false,
                message: "Invalid product ID."
            });
        }

        const [products] = await queryAsync(
            "SELECT name, sku FROM inventory_products WHERE id = ?",
            [id]
        );

        if (products.length === 0) {
            return res.status(404).json({
                success: false,
                message: "Product not found."
            });
        }

        const product = products[0];

        const [result] = await queryAsync(
            "DELETE FROM inventory_products WHERE id = ?",
            [id]
        );

        if (result.affectedRows === 0) {
            return res.status(404).json({
                success: false,
                message: "Product not found."
            });
        }

        logActivity(
            req,
            "DELETE",
            "Inventory",
            `Deleted product: ${product.name} (SKU: ${product.sku}, ID: ${id})`
        );

        res.json({
            success: true,
            message: "Product deleted successfully."
        });

    } catch (error) {
        next(error);
    }
});

module.exports = router;
