
"use strict";

const API_BASE = "http://localhost:5000/api";
const $ = selector => document.querySelector(selector);

let dashboardData = {
    statistics: {
        employees: {},
        projects: {},
        departments: {}
    },
    revenue: 0,
    expenses: 0,
    monthlyFinancials: [],
    latestProjects: [],
    recentActivities: []
};

let financialChart = null;

/* =========================================
   API CONNECTION
========================================= */

function getToken() {
    return sessionStorage.getItem("qavneryx_token");
}

async function apiRequest(endpoint) {
    const token = getToken();

    if (!token) {
        sessionStorage.removeItem("qavneryx_user");
        window.location.href = "login.html";
        throw new Error("Authentication required.");
    }

    const response = await fetch(`${API_BASE}${endpoint}`, {
        method: "GET",
        headers: {
            "Authorization": `Bearer ${token}`
        }
    });

    let result;

    try {
        result = await response.json();
    } catch {
        throw new Error("Invalid server response.");
    }

    if (response.status === 401) {
        sessionStorage.removeItem("qavneryx_token");
        sessionStorage.removeItem("qavneryx_user");
        window.location.href = "login.html";
        throw new Error("Session expired.");
    }

    if (!response.ok || result.success === false) {
        throw new Error(
            result.message || `Request failed: ${response.status}`
        );
    }

    return result;
}

async function loadDashboardData() {
    const result = await apiRequest("/dashboard");

    if (!result.statistics) {
        throw new Error("Dashboard statistics are missing.");
    }

    dashboardData = {
        statistics: result.statistics,
        revenue: Number(result.revenue) || 0,
        expenses: Number(result.expenses) || 0,
        totalTransactions: Number(result.totalTransactions) || 0,
        monthlyFinancials: Array.isArray(result.monthlyFinancials)
            ? result.monthlyFinancials
            : [],
        latestProjects: Array.isArray(result.latestProjects)
            ? result.latestProjects
            : [],
        recentActivities: Array.isArray(result.recentActivities)
            ? result.recentActivities
            : []
    };
}

/* =========================================
   HELPERS
========================================= */

function formatMoney(value) {
    return new Intl.NumberFormat("en-EG", {
        style: "currency",
        currency: "EGP",
        minimumFractionDigits: 2,
        maximumFractionDigits: 2
    }).format(Number(value) || 0);
}

function formatDate(value) {
    if (!value) return "Date not set";

    const date = new Date(value);

    if (Number.isNaN(date.getTime())) {
        return "Date not set";
    }

    return date.toLocaleDateString("en-GB", {
        day: "2-digit",
        month: "short",
        year: "numeric"
    });
}

function relativeDate(value) {
    if (!value) return "Date unavailable";

    const date = new Date(value);

    if (Number.isNaN(date.getTime())) {
        return "Date unavailable";
    }

    const minutes = Math.floor(
        (Date.now() - date.getTime()) / 60000
    );

    if (minutes < 0) return formatDate(value);
    if (minutes < 1) return "Just now";
    if (minutes < 60) return `${minutes} min ago`;

    const hours = Math.floor(minutes / 60);

    if (hours < 24) return `${hours} hr ago`;

    const days = Math.floor(hours / 24);

    if (days === 1) return "Yesterday";
    if (days < 7) return `${days} days ago`;

    return formatDate(value);
}

function escapeHTML(value) {
    return String(value ?? "").replace(/[&<>"']/g, character => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#039;"
    })[character]);
}

function normalizeStatus(value) {
    return String(value || "")
        .trim()
        .toLowerCase()
        .replace(/[_-]+/g, " ");
}

function setText(selector, value) {
    const element = $(selector);

    if (element) {
        element.textContent = value;
    }
}

function getProjectProgress(project) {
    return Math.min(
        100,
        Math.max(0, Number(project.progress) || 0)
    );
}

/* =========================================
   DATE
========================================= */

function updateDate() {
    setText(
        "#currentDate",
        new Date().toLocaleDateString("en-US", {
            weekday: "short",
            day: "numeric",
            month: "long",
            year: "numeric"
        })
    );
}

/* =========================================
   STATISTICS
========================================= */

function updateStatistics() {
    const employees = dashboardData.statistics.employees || {};
    const projects = dashboardData.statistics.projects || {};

    setText(
        "#dashboardRevenue",
        formatMoney(dashboardData.revenue)
    );

    setText(
        "#dashboardExpenses",
        formatMoney(dashboardData.expenses)
    );

    setText(
        "#dashboardTotalEmployees",
        Number(employees.totalEmployees || 0).toLocaleString("en-US")
    );

    setText(
        "#dashboardActiveProjects",
        Number(projects.activeProjects || 0).toLocaleString("en-US")
    );
}

/* =========================================
   FINANCIAL CHART
========================================= */

function renderFinancialOverview() {
    const container = $(".chart-placeholder");

    if (!container) return;

    if (typeof Chart === "undefined") {
        container.innerHTML = `
            <div class="dashboard-empty">
                Chart library could not be loaded.
            </div>
        `;
        return;
    }

    let canvas = $("#dashboardFinancialChart");

    if (!canvas) {
        container.innerHTML = `
            <canvas id="dashboardFinancialChart"
                    aria-label="Monthly income and expenses chart">
            </canvas>
        `;

        canvas = $("#dashboardFinancialChart");
    }

    if (financialChart) {
        financialChart.destroy();
        financialChart = null;
    }

    const months = dashboardData.monthlyFinancials;

    financialChart = new Chart(canvas, {
        type: "bar",
        data: {
            labels: months.map(item => item.monthLabel || item.month),
            datasets: [
                {
                    label: "Income",
                    data: months.map(item => Number(item.income) || 0),
                    backgroundColor: "#3b82f6",
                    borderRadius: 6,
                    borderSkipped: false
                },
                {
                    label: "Expenses",
                    data: months.map(item => Number(item.expenses) || 0),
                    backgroundColor: "#f59e0b",
                    borderRadius: 6,
                    borderSkipped: false
                }
            ]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            interaction: {
                intersect: false,
                mode: "index"
            },
            plugins: {
                legend: {
                    display: false
                },
                tooltip: {
                    callbacks: {
                        label: context =>
                            `${context.dataset.label}: ${formatMoney(context.raw)}`
                    }
                }
            },
            scales: {
                x: {
                    grid: {
                        display: false
                    }
                },
                y: {
                    beginAtZero: true,
                    ticks: {
                        callback: value =>
                            new Intl.NumberFormat("en-EG", {
                                notation: "compact"
                            }).format(value)
                    }
                }
            }
        }
    });
}

/* =========================================
   PROJECT TABLE
========================================= */

function getProjectStatusClass(status) {
    const normalized = normalizeStatus(status);

    if (normalized === "in progress") return "status-in-progress";
    if (normalized === "completed") return "status-completed";
    if (normalized === "on hold") return "status-on-hold";
    if (normalized === "planning") return "status-planning";

    return "status-other";
}

function renderProjectTable() {
    const tbody = $(".projects-panel tbody");

    if (!tbody) return;

    const projects = dashboardData.latestProjects;

    if (projects.length === 0) {
        tbody.innerHTML = `
            <tr>
                <td colspan="6" class="dashboard-empty">
                    No projects found. Add a project to see it here.
                </td>
            </tr>
        `;
        return;
    }

    tbody.innerHTML = projects.slice(0, 6).map(project => {
        const progress = getProjectProgress(project);
        const status = project.status || "Planning";

        return `
            <tr>
                <td>${escapeHTML(project.project_name || "Untitled Project")}</td>
                <td>${escapeHTML(project.client_name || "—")}</td>
                <td>${escapeHTML(project.manager_name || "—")}</td>
                <td class="progress-cell">
                    <div class="progress-info">
                        <span>Progress</span>
                        <strong>${progress}%</strong>
                    </div>
                    <div class="progress-track">
                        <div class="progress-fill"
                             style="width:${progress}%"></div>
                    </div>
                </td>
                <td>${escapeHTML(formatDate(project.deadline))}</td>
                <td>
                    <span class="status-pill ${getProjectStatusClass(status)}">
                        ${escapeHTML(status)}
                    </span>
                </td>
            </tr>
        `;
    }).join("");
}

/* =========================================
   RECENT ACTIVITY
========================================= */

function getActivityDetails(activity) {
    if (activity.activity_type === "income") {
        return {
            label: "Income transaction",
            icon: "trending-up",
            amount: formatMoney(activity.amount)
        };
    }

    if (activity.activity_type === "expense") {
        return {
            label: "Expense transaction",
            icon: "trending-down",
            amount: formatMoney(activity.amount)
        };
    }

    return {
        label: "Project created",
        icon: "folder-kanban",
        amount: ""
    };
}

function renderRecentActivity() {
    const container = $(".activity-list");

    if (!container) return;

    const activities = dashboardData.recentActivities;

    setText("#activityCount", String(activities.length));

    if (activities.length === 0) {
        container.innerHTML = `
            <div class="activity-empty">
                No recent activity available.
            </div>
        `;
        return;
    }

    container.innerHTML = activities.map(activity => {
        const details = getActivityDetails(activity);

        return `
            <div class="activity-item">
                <div class="activity-icon">
                    <i data-lucide="${details.icon}"></i>
                </div>

                <div class="activity-content">
                    <strong>${escapeHTML(activity.title || "Activity")}</strong>
                    <span>${escapeHTML(details.label)}</span>
                    <small>${escapeHTML(relativeDate(activity.activity_date))}</small>
                </div>

                ${details.amount
                    ? `<strong class="activity-amount">${escapeHTML(details.amount)}</strong>`
                    : ""}
            </div>
        `;
    }).join("");
}

/* =========================================
   ICONS
========================================= */

function initializeIcons() {
    if (window.lucide) {
        window.lucide.createIcons();
    }
}

/* =========================================
   REFRESH DASHBOARD
========================================= */

async function refreshDashboard() {
    updateDate();

    const refreshButton = $("#refreshDashboard");

    if (refreshButton) {
        refreshButton.disabled = true;
    }

    try {
        await loadDashboardData();

        updateStatistics();
        renderFinancialOverview();
        renderProjectTable();
        renderRecentActivity();

        console.log("QAVNERYX Dashboard loaded successfully.");

    } catch (error) {
        console.error("Dashboard loading error:", error);

        setText("#dashboardTotalEmployees", "—");
        setText("#dashboardActiveProjects", "—");
        setText("#dashboardRevenue", "—");
        setText("#dashboardExpenses", "—");

        const tbody = $(".projects-panel tbody");

        if (tbody) {
            tbody.innerHTML = `
                <tr>
                    <td colspan="6" class="dashboard-empty">
                        ${escapeHTML(error.message)}
                    </td>
                </tr>
            `;
        }

        const chart = $(".chart-placeholder");

        if (chart) {
            chart.innerHTML = `
                <div class="dashboard-empty">
                    Could not load financial overview.
                </div>
            `;
        }

        const activity = $(".activity-list");

        if (activity) {
            activity.innerHTML = `
                <div class="activity-empty">
                    Could not load dashboard activity.
                </div>
            `;
        }

    } finally {
        if (refreshButton) {
            refreshButton.disabled = false;
        }

        initializeIcons();
    }
}

/* =========================================
   SIDEBAR
========================================= */

function setupSidebar() {
    const toggle = $("#menuToggle");
    const sidebar = $("#sidebar");
    const overlay = $("#sidebarOverlay");

    if (!toggle || !sidebar || !overlay) return;

    toggle.addEventListener("click", () => {
        sidebar.classList.toggle("open");
        overlay.classList.toggle("show");
    });

    overlay.addEventListener("click", () => {
        sidebar.classList.remove("open");
        overlay.classList.remove("show");
    });
}

/* =========================================
   INITIALIZATION
========================================= */

document.addEventListener("DOMContentLoaded", () => {
    setupSidebar();
    updateDate();
    refreshDashboard();

    const refreshButton = $("#refreshDashboard");

    if (refreshButton) {
        refreshButton.addEventListener("click", refreshDashboard);
    }
});

window.addEventListener("focus", () => {
    refreshDashboard();
});

window.addEventListener("pageshow", () => {
    refreshDashboard();
});
