
require('dotenv').config();

const bcrypt = require('bcryptjs');
const db = require('./db');
const readline = require('readline');

const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout
});

function ask(question) {
    return new Promise(resolve => rl.question(question, resolve));
}

async function resetAdmin() {
    try {
        const email = (await ask('Enter Super Admin email: '))
            .trim()
            .toLowerCase();

        const password = await ask('Enter new password (minimum 12 characters): ');

        if (!email || password.length < 12) {
            console.log('Invalid email or password length.');
            return;
        }

        const passwordHash = await bcrypt.hash(password, 12);

        db.query(
            `UPDATE users
             SET password_hash = ?, status = 'Active'
             WHERE email = ? AND role_id = 1`,
            [passwordHash, email],
            (err, result) => {
                if (err) {
                    console.log('Database error:', err.message);
                } else if (result.affectedRows === 0) {
                    console.log('No Super Admin account found with this email.');
                } else {
                    console.log('Super Admin password reset successfully.');
                }

                db.end();
                rl.close();
            }
        );
    } catch (error) {
        console.log('Error:', error.message);
        db.end();
        rl.close();
    }
}

resetAdmin();
