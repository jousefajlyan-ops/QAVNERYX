
const rolePermissions = {
    "Super Admin": ["*"],

    "Admin": [
        "employees.view",
        "employees.create",
        "employees.edit",
        "employees.delete",
        "departments.view",
        "departments.create",
        "departments.edit",
        "departments.delete",
        "projects.view",
        "projects.create",
        "projects.edit",
        "projects.delete",
        "clients.view",
        "clients.create",
        "clients.edit",
        "clients.delete",
        "finance.view",
        "inventory.view",
        "inventory.create",
        "inventory.edit",
        "inventory.delete",
        "purchases.view",
        "purchases.create",
        "purchases.edit",
        "purchases.delete",
        "documents.view",
        "documents.create",
        "documents.edit",
        "documents.delete",
        "analytics.view",
        "communication.view",
        "communication.create",
        "communication.edit",
        "communication.delete",
        "settings.view",
        "settings.edit",
        "help.view",
        "help.create"
    ],

    "Manager": [
        "employees.view",
        "departments.view",
        "projects.view",
        "projects.create",
        "projects.edit",
        "clients.view",
        "inventory.view",
        "documents.view",
        "analytics.view",
        "communication.view",
        "communication.create",
        "help.view",
        "help.create"
    ],

    "HR": [
        "employees.view",
        "employees.create",
        "employees.edit",
        "employees.delete",
        "departments.view",
        "departments.create",
        "departments.edit",
        "documents.view",
        "documents.create",
        "communication.view",
        "communication.create",
        "help.view",
        "help.create"
    ],

    "Finance": [
        "finance.view",
        "inventory.view",
        "purchases.view",
        "purchases.create",
        "purchases.edit",
        "documents.view",
        "analytics.view",
        "help.view",
        "help.create"
    ],

    "Employee": [
        "communication.view",
        "help.view",
        "help.create"
    ]
};

function authorize(...requiredPermissions) {
    return (req, res, next) => {
        if (!req.user || !req.user.role) {
            return res.status(401).json({
                success: false,
                message: "Authentication required."
            });
        }

        const role = req.user.role;
        const permissions = rolePermissions[role] || [];

        if (permissions.includes("*")) {
            return next();
        }

        const hasPermission = requiredPermissions.every(permission =>
            permissions.includes(permission)
        );

        if (!hasPermission) {
            return res.status(403).json({
                success: false,
                message: "You do not have permission to perform this action."
            });
        }

        next();
    };
}

module.exports = authorize;
