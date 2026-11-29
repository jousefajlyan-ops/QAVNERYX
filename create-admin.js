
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

async function createAdmin() {
    try {
        console.log('QAVNERYX Admin Setup Started');

        const name = await ask('Enter your full name: ');
        const email = await ask('Enter your email: ');
        const password = await ask('Enter password (minimum 12 characters): ');

        console.log('Checking input...');

        if (!name.trim() || !email.trim() || password.length < 12) {
            console.log('Invalid input. Check name, email and password length.');
            return;
        }

        console.log('Creating password hash...');

        const passwordHash = await bcrypt.hash(password, 12);

        console.log('Connecting to database...');

        const sql = `
            INSERT INTO users
            (full_name, email, password_hash, role_id, status)
            VALUES (?, ?, ?, 1, 'Active')
        `;

        db.query(sql, [
            name.trim(),
            email.trim().toLowerCase(),
            passwordHash
        ], (err, result) => {
            if (err) {
                console.log('DATABASE ERROR:', err.message);
            } else {
                console.log('Super Admin created successfully!');
                console.log('Account ID:', result.insertId);
            }

            db.end();
            rl.close();
        });

    } catch (error) {
        console.log('ERROR:', error.message);
        db.end();
        rl.close();
    }
}

createAdmin();

