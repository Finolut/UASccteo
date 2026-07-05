/**
 * =====================================================================
 * TokoKita — Auth Service
 * =====================================================================
 * Bertanggung jawab atas autentikasi pengguna dan penerbitan JWT.
 * Menggunakan algoritma asimetris RS256:
 *   - Private Key: digunakan untuk MENANDATANGANI token (hanya Auth Service)
 *   - Public Key : digunakan untuk MEMVERIFIKASI token (oleh API Gateway)
 *
 * Ini adalah implementasi inti dari Stateless Session Management.
 * API Gateway TIDAK perlu memanggil Auth Service setiap request —
 * cukup verifikasi signature JWT menggunakan Public Key secara lokal.
 * =====================================================================
 */

const express = require('express');
const jwt = require('jsonwebtoken');
const { generateKeyPairSync } = require('crypto');

const app = express();
app.use(express.json());
const PORT = process.env.PORT || 5000;

// ----------------------------------------------------------------
// RSA Key Pair Generation (for demo / simulation)
// In production: load from AWS Secrets Manager / HashiCorp Vault
// ----------------------------------------------------------------
console.log('🔑 Generating RSA-2048 key pair for JWT signing...');
const { privateKey, publicKey } = generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' }
});
console.log('✅ RSA key pair generated successfully.');

// ----------------------------------------------------------------
// Mock User Store (in production: query DB dengan hashed password)
// ----------------------------------------------------------------
const USERS = [
    { id: 1, username: 'admin', password: 'admin123', role: 'admin', name: 'Admin TokoKita' },
    { id: 2, username: 'lutfino', password: 'password', role: 'customer', name: 'Lutfino Athallah Pratama' },
    { id: 3, username: 'seller_budi', password: 'budi456', role: 'seller', name: 'Budi Santoso (UMKM)' },
];

// ----------------------------------------------------------------
// Routes
// ----------------------------------------------------------------

/**
 * POST /auth/login
 * Body: { username, password }
 * Returns: { token, type, expiresIn, user }
 *
 * Flow (OAuth 2.0 Resource Owner Password Credentials Grant):
 * 1. Validasi kredensial
 * 2. Buat JWT payload (sub, username, role, iat, exp)
 * 3. Tandatangani dengan Private Key (RS256)
 * 4. Kembalikan token ke client
 */
app.post('/auth/login', (req, res) => {
    const { username, password } = req.body;

    if (!username || !password) {
        return res.status(400).json({ error: 'username and password are required' });
    }

    const user = USERS.find(u => u.username === username && u.password === password);

    if (!user) {
        console.log(`❌ Login failed for user: ${username}`);
        return res.status(401).json({ error: 'Invalid credentials' });
    }

    const payload = {
        sub: user.id,
        username: user.username,
        role: user.role,
        name: user.name,
        iss: 'tokokita-auth-service',
        aud: 'tokokita-api'
    };

    const token = jwt.sign(payload, privateKey, {
        algorithm: 'RS256',
        expiresIn: '1h'
    });

    console.log(`✅ JWT issued for user: ${user.username} (role: ${user.role})`);

    res.json({
        token,
        type: 'Bearer',
        expiresIn: 3600,
        user: {
            id: user.id,
            username: user.username,
            role: user.role,
            name: user.name
        }
    });
});

/**
 * GET /auth/public-key
 * Returns the RSA Public Key in PEM format.
 * API Gateway calls this ONCE at startup to cache the key locally.
 * After that, token validation happens LOCALLY at the Gateway — NO network call needed.
 * This is the essence of STATELESS authentication.
 */
app.get('/auth/public-key', (req, res) => {
    console.log('📤 Public key requested by a downstream service.');
    res.json({ publicKey, algorithm: 'RS256' });
});

/**
 * GET /health
 * Standard health check endpoint for Kubernetes Liveness/Readiness Probes
 */
app.get('/health', (req, res) => {
    res.json({
        status: 'healthy',
        service: 'auth-service',
        timestamp: new Date().toISOString()
    });
});

// ----------------------------------------------------------------
// Server Start
// ----------------------------------------------------------------
app.listen(PORT, () => {
    console.log(`🔐 Auth Service (TokoKita) running on port ${PORT}`);
    console.log(`   POST /auth/login      — Issue JWT`);
    console.log(`   GET  /auth/public-key — Expose Public Key`);
    console.log(`   GET  /health          — Health Check`);
});
