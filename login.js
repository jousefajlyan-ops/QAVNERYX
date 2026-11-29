
const API_URL = 'http://localhost:5000/api/auth/login';

const form = document.getElementById('loginForm');
const emailInput = document.getElementById('email');
const passwordInput = document.getElementById('password');
const message = document.getElementById('loginMessage');
const loginButton = document.getElementById('loginButton');
const togglePassword = document.getElementById('togglePassword');

togglePassword.addEventListener('click', () => {
    const showing = passwordInput.type === 'text';
    passwordInput.type = showing ? 'password' : 'text';
    togglePassword.textContent = showing ? 'Show' : 'Hide';
});

form.addEventListener('submit', async (event) => {
    event.preventDefault();

    message.textContent = '';
    loginButton.disabled = true;
    loginButton.querySelector('span').textContent = 'Signing in...';

    try {
        const response = await fetch(API_URL, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({
                email: emailInput.value.trim(),
                password: passwordInput.value
            })
        });

        const result = await response.json();

        if (!response.ok || !result.success) {
            throw new Error(result.message || 'Login failed.');
        }

        sessionStorage.setItem('qavneryx_token', result.token);
        sessionStorage.setItem('qavneryx_user', JSON.stringify(result.user));

        window.location.href = 'index.html';

    } catch (error) {
        message.textContent = error.message === 'Failed to fetch'
            ? 'Cannot connect to the server. Please try again.'
            : error.message;

        loginButton.disabled = false;
        loginButton.querySelector('span').textContent = 'Sign In';
    }
});
