
const express = require("express");
const router = express.Router();

const db = require("../db");
const multer = require("multer");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const logActivity = require("../middleware/activityLogger");

const uploadDir = path.join(__dirname, "../uploads/documents");

if (!fs.existsSync(uploadDir)) {
    fs.mkdirSync(uploadDir, { recursive: true });
}

// ==========================================
// DATABASE HELPER
// ==========================================

function queryAsync(sql, params = []) {
    return new Promise((resolve, reject) => {
        db.query(sql, params, (error, results) => {
            if (error) reject(error);
            else resolve(results);
        });
    });
}

// ==========================================
// CONSTANTS
// ==========================================

const allowedCategories = [
    "Contracts",
    "Reports",
    "Invoices",
    "Policies",
    "Other"
];

const MAX_FILE_SIZE = 20 * 1024 * 1024;

// ==========================================
// FILE STORAGE
// ==========================================

const storage = multer.diskStorage({
    destination: (req, file, cb) => {
        cb(null, uploadDir);
    },

    filename: (req, file, cb) => {
        const extension = path.extname(file.originalname);
        cb(null, crypto.randomUUID() + extension);
    }
});

const upload = multer({
    storage,
    limits: {
        fileSize: MAX_FILE_SIZE
    }
});

// ==========================================
// FILE HELPERS
// ==========================================

function removeFile(filename) {
    if (!filename) return;

    const safeName = path.basename(filename);
    const filePath = path.join(uploadDir, safeName);

    try {
        if (fs.existsSync(filePath)) {
            fs.unlinkSync(filePath);
        }
    } catch (error) {
        console.error("File removal error:", error);
    }
}

function getStoredFilePath(filename) {
    if (!filename) return null;

    return path.join(uploadDir, path.basename(filename));
}

function validId(value) {
    const id = Number(value);
    return Number.isInteger(id) && id > 0 ? id : null;
}

function validateDocumentFields(body) {
    const documentName = String(body.documentName || "").trim();
    const category = String(body.category || "");
    const description = String(body.description || "");

    if (!documentName || documentName.length > 120) {
        return {
            error: "Document name is required (maximum 120 characters)."
        };
    }

    if (!allowedCategories.includes(category)) {
        return {
            error: "Invalid document category."
        };
    }

    if (description.length > 500) {
        return {
            error: "Description is too long."
        };
    }

    return {
        documentName,
        category,
        description
    };
}

// ==========================================
// GET: ALL DOCUMENTS + STATISTICS
// ==========================================

router.get("/", async (req, res) => {
    try {
        const documents = await queryAsync(
            `SELECT
                id,
                document_name,
                original_filename,
                mime_type,
                file_size,
                category,
                description,
                created_at
             FROM documents
             ORDER BY id DESC`
        );

        const stats = await queryAsync(`
            SELECT
                COUNT(*) AS totalDocuments,
                COALESCE(SUM(category = 'Contracts'), 0) AS contractsCount,
                COALESCE(SUM(category = 'Reports'), 0) AS reportsCount,
                COALESCE(SUM(file_size), 0) AS storageUsed
            FROM documents
        `);

        res.json({
            success: true,
            documents,
            stats: stats[0]
        });

    } catch (error) {
        console.error("Documents GET Error:", error);

        res.status(500).json({
            success: false,
            message: "Failed to load documents."
        });
    }
});

// ==========================================
// POST: UPLOAD DOCUMENT
// ==========================================

router.post("/", upload.single("file"), async (req, res) => {
    let uploadedFilename = null;

    try {
        if (!req.file) {
            return res.status(400).json({
                success: false,
                message: "Please select a file."
            });
        }

        uploadedFilename = req.file.filename;

        const validation = validateDocumentFields(req.body);

        if (validation.error) {
            removeFile(uploadedFilename);

            return res.status(400).json({
                success: false,
                message: validation.error
            });
        }

        const {
            documentName,
            category,
            description
        } = validation;

        const result = await queryAsync(
            `INSERT INTO documents
            (
                document_name,
                original_filename,
                stored_filename,
                file_path,
                mime_type,
                file_size,
                category,
                description
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
            [
                documentName,
                req.file.originalname,
                uploadedFilename,
                uploadedFilename,
                req.file.mimetype,
                req.file.size,
                category,
                description
            ]
        );

        logActivity(
            req,
            "CREATE",
            "Documents",
            `Uploaded document: ${documentName} (${category}), ID: ${result.insertId}`
        );

        res.status(201).json({
            success: true,
            message: "Document uploaded successfully.",
            id: result.insertId
        });

    } catch (error) {
        if (uploadedFilename) {
            removeFile(uploadedFilename);
        }

        console.error("Documents POST Error:", error);

        res.status(500).json({
            success: false,
            message: "Failed to upload document."
        });
    }
});

// ==========================================
// GET: VIEW DOCUMENT
// PDF AND SAFE IMAGE TYPES CAN BE PREVIEWED
// ==========================================

router.get("/:id/view", async (req, res) => {
    try {
        const id = validId(req.params.id);

        if (!id) {
            return res.status(400).json({
                success: false,
                message: "Invalid document ID."
            });
        }

        const rows = await queryAsync(
            "SELECT * FROM documents WHERE id = ?",
            [id]
        );

        if (!rows.length) {
            return res.status(404).json({
                success: false,
                message: "Document not found."
            });
        }

        const document = rows[0];
        const filePath = getStoredFilePath(document.stored_filename);

        if (!filePath || !fs.existsSync(filePath)) {
            return res.status(404).json({
                success: false,
                message: "File is missing from storage."
            });
        }

        const previewTypes = [
            "application/pdf",
            "image/jpeg",
            "image/png",
            "image/gif",
            "image/webp"
        ];

        const mimeType = String(document.mime_type || "")
            .toLowerCase();

        res.setHeader("X-Content-Type-Options", "nosniff");

        if (previewTypes.includes(mimeType)) {
            res.setHeader("Content-Type", mimeType);
            res.setHeader(
                "Content-Disposition",
                "inline; filename*=UTF-8''" +
                encodeURIComponent(document.original_filename)
            );

            return res.sendFile(filePath);
        }

        // Other file types are downloaded instead of rendered.
        return res.download(
            filePath,
            document.original_filename
        );

    } catch (error) {
        console.error("Document View Error:", error);

        res.status(500).json({
            success: false,
            message: "Failed to open document."
        });
    }
});

// ==========================================
// GET: DOWNLOAD DOCUMENT
// ==========================================

router.get("/:id/download", async (req, res) => {
    try {
        const id = validId(req.params.id);

        if (!id) {
            return res.status(400).json({
                success: false,
                message: "Invalid document ID."
            });
        }

        const rows = await queryAsync(
            "SELECT * FROM documents WHERE id = ?",
            [id]
        );

        if (!rows.length) {
            return res.status(404).json({
                success: false,
                message: "Document not found."
            });
        }

        const document = rows[0];
        const filePath = getStoredFilePath(document.stored_filename);

        if (!filePath || !fs.existsSync(filePath)) {
            return res.status(404).json({
                success: false,
                message: "File is missing from storage."
            });
        }

        res.download(filePath, document.original_filename);

    } catch (error) {
        console.error("Document Download Error:", error);

        res.status(500).json({
            success: false,
            message: "Failed to download document."
        });
    }
});

// ==========================================
// PUT: EDIT DOCUMENT
// OPTIONAL FILE REPLACEMENT
// ==========================================

router.put("/:id", upload.single("file"), async (req, res) => {
    let newFilename = null;

    try {
        const id = validId(req.params.id);

        if (!id) {
            if (req.file) removeFile(req.file.filename);

            return res.status(400).json({
                success: false,
                message: "Invalid document ID."
            });
        }

        if (req.file) {
            newFilename = req.file.filename;
        }

        const rows = await queryAsync(
            "SELECT * FROM documents WHERE id = ?",
            [id]
        );

        if (!rows.length) {
            if (newFilename) removeFile(newFilename);

            return res.status(404).json({
                success: false,
                message: "Document not found."
            });
        }

        const validation = validateDocumentFields(req.body);

        if (validation.error) {
            if (newFilename) removeFile(newFilename);

            return res.status(400).json({
                success: false,
                message: validation.error
            });
        }

        const oldDocument = rows[0];

        const {
            documentName,
            category,
            description
        } = validation;

        if (req.file) {
            await queryAsync(
                `UPDATE documents
                 SET document_name = ?,
                     original_filename = ?,
                     stored_filename = ?,
                     file_path = ?,
                     mime_type = ?,
                     file_size = ?,
                     category = ?,
                     description = ?
                 WHERE id = ?`,
                [
                    documentName,
                    req.file.originalname,
                    newFilename,
                    newFilename,
                    req.file.mimetype,
                    req.file.size,
                    category,
                    description,
                    id
                ]
            );

            // Remove old file only after database update succeeds.
            removeFile(oldDocument.stored_filename);

        } else {
            await queryAsync(
                `UPDATE documents
                 SET document_name = ?,
                     category = ?,
                     description = ?
                 WHERE id = ?`,
                [
                    documentName,
                    category,
                    description,
                    id
                ]
            );
        }

        logActivity(
            req,
            "UPDATE",
            "Documents",
            `Updated document: ${documentName} (${category}), ID: ${id}${req.file ? " - File replaced" : ""}`
        );

        res.json({
            success: true,
            message: "Document updated successfully."
        });

    } catch (error) {
        if (newFilename) {
            removeFile(newFilename);
        }

        console.error("Documents PUT Error:", error);

        res.status(500).json({
            success: false,
            message: "Failed to update document."
        });
    }
});

// ==========================================
// DELETE: DOCUMENT + STORED FILE
// ==========================================

router.delete("/:id", async (req, res) => {
    try {
        const id = validId(req.params.id);

        if (!id) {
            return res.status(400).json({
                success: false,
                message: "Invalid document ID."
            });
        }

        const rows = await queryAsync(
            "SELECT document_name, category, stored_filename FROM documents WHERE id = ?",
            [id]
        );

        if (!rows.length) {
            return res.status(404).json({
                success: false,
                message: "Document not found."
            });
        }

        await queryAsync(
            "DELETE FROM documents WHERE id = ?",
            [id]
        );

        removeFile(rows[0].stored_filename);

        logActivity(
            req,
            "DELETE",
            "Documents",
            `Deleted document: ${rows[0].document_name} (${rows[0].category}), ID: ${id}`
        );

        res.json({
            success: true,
            message: "Document deleted successfully."
        });

    } catch (error) {
        console.error("Documents DELETE Error:", error);

        res.status(500).json({
            success: false,
            message: "Failed to delete document."
        });
    }
});

// ==========================================
// MULTER ERROR HANDLING
// ==========================================

router.use((error, req, res, next) => {
    if (error instanceof multer.MulterError) {
        const message =
            error.code === "LIMIT_FILE_SIZE"
                ? "File size must not exceed 20 MB."
                : error.message;

        return res.status(400).json({
            success: false,
            message
        });
    }

    next(error);
});

module.exports = router;
