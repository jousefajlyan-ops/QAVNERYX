
const express = require("express");
const router = express.Router();
const db = require("../db");

function queryAsync(sql, params = []) {
    return new Promise((resolve, reject) => {
        db.query(sql, params, (error, results) => {
            if (error) reject(error);
            else resolve(results);
        });
    });
}

router.get("/", async (req, res) => {
    try {
        const [
            employeeStats,
            projectStats,
            departmentStats,
            latestProjects,
            financialStats,
            monthlyFinancials,
            recentTransactions,
            recentProjects
        ] = await Promise.all([
            queryAsync(`
                SELECT
                    COUNT(*) AS totalEmployees,
                    COALESCE(SUM(status = 'Active'), 0) AS activeEmployees,
                    COALESCE(SUM(status = 'On Leave'), 0) AS employeesOnLeave,
                    COALESCE(SUM(status = 'Inactive'), 0) AS inactiveEmployees
                FROM employees
            `),

            queryAsync(`
                SELECT
                    COUNT(*) AS totalProjects,
                    COALESCE(SUM(status = 'In Progress'), 0) AS activeProjects,
                    COALESCE(SUM(status = 'Completed'), 0) AS completedProjects,
                    COALESCE(SUM(status = 'Planning'), 0) AS planningProjects,
                    COALESCE(SUM(status = 'On Hold'), 0) AS onHoldProjects,
                    COALESCE(SUM(budget), 0) AS totalProjectBudgets
                FROM projects
            `),

            queryAsync(`
                SELECT
                    COUNT(*) AS totalDepartments,
                    COALESCE(SUM(status = 'Active'), 0) AS activeDepartments,
                    COALESCE(SUM(status = 'Inactive'), 0) AS inactiveDepartments
                FROM departments
            `),

            queryAsync(`
                SELECT
                    id, project_name, client_name, manager_name,
                    start_date, deadline, budget, priority, status, progress
                FROM projects
                ORDER BY created_at DESC
                LIMIT 6
            `),

            queryAsync(`
                SELECT
                    COALESCE(SUM(CASE WHEN type = 'income' THEN amount ELSE 0 END), 0) AS revenue,
                    COALESCE(SUM(CASE WHEN type = 'expense' THEN amount ELSE 0 END), 0) AS expenses,
                    COUNT(*) AS totalTransactions
                FROM financial_transactions
            `),

            queryAsync(`
                SELECT
                    DATE_FORMAT(months.month_date, '%Y-%m') AS month,
                    DATE_FORMAT(months.month_date, '%b') AS monthLabel,
                    COALESCE(SUM(CASE WHEN ft.type = 'income' THEN ft.amount ELSE 0 END), 0) AS income,
                    COALESCE(SUM(CASE WHEN ft.type = 'expense' THEN ft.amount ELSE 0 END), 0) AS expenses
                FROM (
                    SELECT
                        DATE_FORMAT(
                            DATE_SUB(CURDATE(), INTERVAL seq.month_offset MONTH),
                            '%Y-%m-01'
                        ) AS month_date
                    FROM (
                        SELECT 0 AS month_offset
                        UNION ALL SELECT 1
                        UNION ALL SELECT 2
                        UNION ALL SELECT 3
                        UNION ALL SELECT 4
                        UNION ALL SELECT 5
                    ) AS seq
                ) AS months
                LEFT JOIN financial_transactions ft
                    ON DATE_FORMAT(ft.transaction_date, '%Y-%m') =
                       DATE_FORMAT(months.month_date, '%Y-%m')
                GROUP BY months.month_date
                ORDER BY months.month_date ASC
            `),

            queryAsync(`
                SELECT
                    id,
                    description AS title,
                    type AS activity_type,
                    amount,
                    transaction_date AS activity_date
                FROM financial_transactions
                ORDER BY transaction_date DESC, id DESC
                LIMIT 10
            `),

            queryAsync(`
                SELECT
                    id,
                    project_name AS title,
                    'project' AS activity_type,
                    created_at AS activity_date
                FROM projects
                ORDER BY created_at DESC
                LIMIT 10
            `)
        ]);

        const activities = [
            ...recentTransactions,
            ...recentProjects
        ]
            .sort((a, b) =>
                new Date(b.activity_date) - new Date(a.activity_date)
            )
            .slice(0, 8);

        const financial = financialStats[0] || {
            revenue: 0,
            expenses: 0,
            totalTransactions: 0
        };

        return res.json({
            success: true,
            statistics: {
                employees: employeeStats[0],
                projects: projectStats[0],
                departments: departmentStats[0]
            },
            revenue: Number(financial.revenue),
            expenses: Number(financial.expenses),
            totalTransactions: Number(financial.totalTransactions),
            monthlyFinancials,
            latestProjects,
            recentActivities: activities,
            financialDataAvailable: true,
            activityDataAvailable: activities.length > 0
        });

    } catch (error) {
        console.error("Dashboard API Error:", error);

        return res.status(500).json({
            success: false,
            message: "Could not load dashboard data."
        });
    }
});

module.exports = router;
