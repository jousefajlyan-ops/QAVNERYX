
const express = require('express');
const router = express.Router();
const db = require('../db');

function queryAsync(sql, params = []) {
    return new Promise((resolve, reject) => {
        db.query(sql, params, (error, results) => {
            if (error) reject(error);
            else resolve(results);
        });
    });
}

function getPeriod(value) {
    const allowed = ['all', '30', '90', '365'];
    return allowed.includes(value) ? value : 'all';
}

function getDateCondition(period, column) {
    if (period === 'all') return { sql: '', params: [] };

    return {
        sql: ` AND ${column} >= DATE_SUB(CURDATE(), INTERVAL ? DAY)`,
        params: [Number(period)]
    };
}

// GET ANALYTICS DATA
router.get('/', async (req, res) => {
    try {
        const period = getPeriod(req.query.period || 'all');

        const transactionDate = getDateCondition(period, 'transaction_date');
        const projectDate = getDateCondition(period, 'created_at');

        const [
            financialSummary,
            expenseBreakdown,
            monthlyFinancials,
            projectSummary,
            projectStatuses,
            employees,
            departments,
            clients,
            inventory,
            purchases,
            recentTransactions
        ] = await Promise.all([
            queryAsync(`
                SELECT
                    COALESCE(SUM(
                        CASE WHEN type = 'income' THEN amount ELSE 0 END
                    ), 0) AS revenue,
                    COALESCE(SUM(
                        CASE WHEN type = 'expense' THEN amount ELSE 0 END
                    ), 0) AS expenses
                FROM financial_transactions
                WHERE 1 = 1 ${transactionDate.sql}
            `, transactionDate.params),

            queryAsync(`
                SELECT
                    category,
                    COALESCE(SUM(amount), 0) AS total
                FROM financial_transactions
                WHERE type = 'expense' ${transactionDate.sql}
                GROUP BY category
                ORDER BY total DESC
            `, transactionDate.params),

            queryAsync(`
                SELECT
                    DATE_FORMAT(transaction_date, '%Y-%m') AS month,
                    COALESCE(SUM(
                        CASE WHEN type = 'income' THEN amount ELSE 0 END
                    ), 0) AS revenue,
                    COALESCE(SUM(
                        CASE WHEN type = 'expense' THEN amount ELSE 0 END
                    ), 0) AS expenses
                FROM financial_transactions
                WHERE transaction_date >= DATE_SUB(CURDATE(), INTERVAL 6 MONTH)
                GROUP BY DATE_FORMAT(transaction_date, '%Y-%m')
                ORDER BY month ASC
            `),

            queryAsync(`
                SELECT
                    COUNT(*) AS total,
                    SUM(CASE WHEN status NOT IN ('Completed', 'Cancelled')
                        THEN 1 ELSE 0 END) AS active
                FROM projects
                WHERE 1 = 1 ${projectDate.sql}
            `, projectDate.params),

            queryAsync(`
                SELECT status, COUNT(*) AS total
                FROM projects
                WHERE 1 = 1 ${projectDate.sql}
                GROUP BY status
            `, projectDate.params),

            queryAsync('SELECT COUNT(*) AS total FROM employees'),
            queryAsync('SELECT COUNT(*) AS total FROM departments'),
            queryAsync('SELECT COUNT(*) AS total FROM clients'),
            queryAsync('SELECT COUNT(*) AS total FROM inventory_products'),
            queryAsync(`
                SELECT
                    COUNT(*) AS total,
                    COALESCE(SUM(amount), 0) AS amount
                FROM purchase_orders
            `),

            queryAsync(`
                SELECT
                    id,
                    description,
                    type,
                    category,
                    amount,
                    transaction_date
                FROM financial_transactions
                WHERE 1 = 1 ${transactionDate.sql}
                ORDER BY transaction_date DESC, id DESC
                LIMIT 10
            `, transactionDate.params)
        ]);

        const revenue = Number(financialSummary[0].revenue || 0);
        const expenses = Number(financialSummary[0].expenses || 0);

        res.json({
            success: true,
            period,

            financial: {
                revenue,
                expenses,
                balance: revenue - expenses
            },

            expenseBreakdown: expenseBreakdown.map(item => ({
                category: item.category || 'Other',
                total: Number(item.total || 0)
            })),

            monthlyFinancials: monthlyFinancials.map(item => ({
                month: item.month,
                revenue: Number(item.revenue || 0),
                expenses: Number(item.expenses || 0)
            })),

            projects: {
                total: Number(projectSummary[0].total || 0),
                active: Number(projectSummary[0].active || 0),
                statuses: projectStatuses.map(item => ({
                    status: item.status,
                    total: Number(item.total || 0)
                }))
            },

            operations: {
                employees: Number(employees[0].total || 0),
                departments: Number(departments[0].total || 0),
                clients: Number(clients[0].total || 0),
                inventory: Number(inventory[0].total || 0),
                purchases: Number(purchases[0].total || 0)
            },

            recentTransactions: recentTransactions.map(item => ({
                ...item,
                amount: Number(item.amount || 0)
            }))
        });

    } catch (error) {
        console.error('Analytics error:', error);

        res.status(500).json({
            success: false,
            message: 'Failed to load analytics data.',
            error: process.env.NODE_ENV === 'development'
                ? error.message
                : undefined
        });
    }
});

module.exports = router;
