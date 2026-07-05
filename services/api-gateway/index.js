/**
 * =====================================================================
 * TokoKita — API Gateway (Enhanced)
 * =====================================================================
 * Bertindak sebagai Single Entry Point untuk seluruh ekosistem microservice.
 * Menggabungkan tiga pola utama:
 *
 *  1. JWT RS256 Validation Middleware (Stateless Authentication)
 *     → Memvalidasi token secara lokal menggunakan Public Key yang di-cache.
 *     → TIDAK ada network call ke Auth Service per request (stateless!).
 *
 *  2. Circuit Breaker Pattern (via opossum)
 *     → Mencegah cascading failure ke Order Service.
 *     → State: CLOSED → OPEN → HALF-OPEN → CLOSED
 *
 *  3. Proxy Routing ke semua downstream microservices.
 * =====================================================================
 */

const express = require('express');
const axios = require('axios');
const CircuitBreaker = require('opossum');
const jwt = require('jsonwebtoken');

const app = express();
app.use(express.json());
const PORT = process.env.PORT || 3000;

const ORDER_SERVICE_URL = process.env.ORDER_SERVICE_URL || 'http://localhost:4000';
const AUTH_SERVICE_URL = process.env.AUTH_SERVICE_URL || 'http://localhost:5000';
const CATALOG_SERVICE_URL = process.env.CATALOG_SERVICE_URL || 'http://localhost:6000';

// ----------------------------------------------------------------
// [1] Public Key Cache — Stateless JWT Validation
// ----------------------------------------------------------------
// API Gateway mengambil Public Key dari Auth Service SEKALI saja saat startup,
// lalu menyimpannya di memori. Setelah itu, setiap JWT dapat divalidasi
// secara LOKAL tanpa network call ke Auth Service.
// Inilah inti dari "Stateless" di OAuth 2.0 / JWT Architecture.
// ----------------------------------------------------------------
let cachedPublicKey = null;

const getPublicKey = async () => {
    if (cachedPublicKey) return cachedPublicKey;

    console.log('🔑 Fetching Public Key from Auth Service (one-time operation)...');
    const response = await axios.get(`${AUTH_SERVICE_URL}/auth/public-key`, { timeout: 5000 });
    cachedPublicKey = response.data.publicKey;
    console.log('✅ Public Key cached. Future JWT validations are now STATELESS (no network call).');
    return cachedPublicKey;
};

// ----------------------------------------------------------------
// [2] JWT Validation Middleware
// ----------------------------------------------------------------
const verifyJWT = async (req, res, next) => {
    const authHeader = req.headers['authorization'];

    if (!authHeader || !authHeader.startsWith('Bearer ')) {
        return res.status(401).json({
            error: 'Authorization header missing.',
            hint: 'Include: Authorization: Bearer <your_jwt_token>',
            status: 'UNAUTHORIZED'
        });
    }

    const token = authHeader.split(' ')[1];

    try {
        const publicKey = await getPublicKey();
        // Validasi LOKAL — tidak ada network call! Ini yang disebut Stateless.
        const decoded = jwt.verify(token, publicKey, { algorithms: ['RS256'] });
        req.user = decoded;
        console.log(`✅ [Gateway] JWT valid → user: "${decoded.username}" | role: "${decoded.role}"`);
        next();
    } catch (err) {
        console.log(`❌ [Gateway] JWT validation failed: ${err.message}`);
        return res.status(401).json({
            error: 'Invalid or expired JWT token.',
            detail: err.message,
            status: 'UNAUTHORIZED'
        });
    }
};

// ----------------------------------------------------------------
// [3] Circuit Breaker — Order Service
// ----------------------------------------------------------------
const fetchOrders = async () => {
    const response = await axios.get(`${ORDER_SERVICE_URL}/orders`, { timeout: 3000 });
    return response.data;
};

const breakerOptions = {
    timeout: 3000,  // 3s timeout triggers failure
    errorThresholdPercentage: 50,   // 50% error rate trips the breaker
    resetTimeout: 10000  // After 10s, try HALF-OPEN state
};

const breaker = new CircuitBreaker(fetchOrders, breakerOptions);

// Fallback: respons langsung saat Circuit Breaker OPEN
breaker.fallback(() => ({
    message: 'Order Service is currently unavailable. Returning cached fallback data.',
    orders: [{ id: 99, item: '[FALLBACK] Cached Order', amount: 0 }],
    status: 'FALLBACK_ACTIVATED',
    circuitState: 'OPEN'
}));

// Log state transitions (sangat berguna untuk demo video)
breaker.on('open', () => console.log('🔴 CIRCUIT BREAKER → OPEN: Blocking all requests to Order Service. Fast-failing.'));
breaker.on('halfOpen', () => console.log('🟡 CIRCUIT BREAKER → HALF-OPEN: Sending probe request to Order Service...'));
breaker.on('close', () => console.log('🟢 CIRCUIT BREAKER → CLOSED: Order Service is healthy. Traffic resumed.'));
breaker.on('success', () => console.log('✅ Order Service call succeeded.'));
breaker.on('timeout', () => console.log('⏱️  Order Service call timed out.'));
breaker.on('reject', () => console.log('🚫 Request rejected by open Circuit Breaker (fast fail).'));

// ----------------------------------------------------------------
// [4] Routes
// ----------------------------------------------------------------

/** ROOT — API Info */
app.get('/', (req, res) => {
    res.json({
        service: 'TokoKita API Gateway',
        version: '2.0',
        description: 'Cloud-Native API Gateway with Circuit Breaker + Stateless JWT',
        endpoints: {
            public: [
                'POST /api/login           — Authenticate and get JWT',
                'GET  /api/catalog         — Browse UMKM product catalog (Eventual Consistency)',
                'GET  /api/circuit-state   — View Circuit Breaker state',
                'GET  /health              — Health check'
            ],
            protected: [
                'GET  /api/orders          — Get orders (requires Bearer JWT)'
            ],
            demo: [
                'POST /api/chaos/orders/toggle   — Toggle Order Service failure (Circuit Breaker demo)',
                'POST /api/chaos/catalog/toggle  — Toggle Catalog Service failure (Retry Pattern demo)'
            ]
        }
    });
});

/** POST /api/login — Proxy to Auth Service (Public) */
app.post('/api/login', async (req, res) => {
    try {
        console.log(`[Gateway] → Proxying login request to Auth Service`);
        const response = await axios.post(`${AUTH_SERVICE_URL}/auth/login`, req.body, { timeout: 5000 });
        res.json(response.data);
    } catch (err) {
        const status = err.response?.status || 503;
        res.status(status).json(err.response?.data || { error: 'Auth Service unavailable', status: 'SERVICE_ERROR' });
    }
});

/** GET /api/orders — Protected by JWT, guarded by Circuit Breaker */
app.get('/api/orders', verifyJWT, async (req, res) => {
    try {
        console.log(`[Gateway] → Routing to Order Service for user: "${req.user.username}"`);
        const data = await breaker.fire();
        res.json({ ...data, requestedBy: req.user.username });
    } catch (err) {
        res.status(500).json({ error: err.message, status: 'ERROR' });
    }
});

/** GET /api/catalog — Public (AP system: high availability) */
app.get('/api/catalog', async (req, res) => {
    try {
        console.log(`[Gateway] → Routing to Catalog Service`);
        const response = await axios.get(`${CATALOG_SERVICE_URL}/catalog/products`, { timeout: 10000 });
        res.json(response.data);
    } catch (err) {
        res.status(503).json({ error: 'Catalog Service unavailable', status: 'SERVICE_ERROR' });
    }
});

/** GET /api/circuit-state — Show Circuit Breaker state (for demo) */
app.get('/api/circuit-state', (req, res) => {
    res.json({
        circuitBreaker: {
            state: breaker.opened ? 'OPEN' : breaker.halfOpen ? 'HALF-OPEN' : 'CLOSED',
            isClosed: breaker.closed,
            isOpen: breaker.opened,
            isHalfOpen: breaker.halfOpen
        },
        description: {
            CLOSED: '✅ Normal — Requests flow through to Order Service',
            HALF_OPEN: '🟡 Testing — Sending probe request to check recovery',
            OPEN: '🔴 Blocked — Order Service failing, returning fallback immediately'
        }
    });
});

/** POST /api/chaos/orders/toggle — Trigger Order Service failure for demo */
app.post('/api/chaos/orders/toggle', async (req, res) => {
    try {
        const response = await axios.post(`${ORDER_SERVICE_URL}/chaos/toggle`, {}, { timeout: 3000 });
        res.json({ proxied: response.data, note: 'Watch Terminal 1 for Circuit Breaker state changes' });
    } catch (err) {
        res.status(503).json({ error: err.message });
    }
});

/** POST /api/chaos/catalog/toggle — Trigger Catalog failure for Retry Pattern demo */
app.post('/api/chaos/catalog/toggle', async (req, res) => {
    try {
        const response = await axios.post(`${CATALOG_SERVICE_URL}/catalog/chaos/toggle`, {}, { timeout: 3000 });
        res.json({ proxied: response.data, note: 'Call GET /api/catalog to see Retry Pattern in logs' });
    } catch (err) {
        res.status(503).json({ error: err.message });
    }
});

/** GET /health — Health Check (for Kubernetes Liveness Probe) */
app.get('/health', (req, res) => {
    res.json({
        status: 'healthy',
        service: 'api-gateway',
        timestamp: new Date().toISOString(),
        publicKeyCached: !!cachedPublicKey
    });
});

// ----------------------------------------------------------------
// Server Start
// ----------------------------------------------------------------
app.listen(PORT, () => {
    console.log(`🚀 TokoKita API Gateway running on port ${PORT}`);
    console.log(`   POST /api/login               — Login (get JWT)`);
    console.log(`   GET  /api/orders              — Orders [JWT Protected + Circuit Breaker]`);
    console.log(`   GET  /api/catalog             — Catalog [Retry Pattern demo]`);
    console.log(`   GET  /api/circuit-state       — Circuit Breaker status`);
    console.log(`   POST /api/chaos/orders/toggle — Toggle Order failure`);
    console.log(`   GET  /health                  — Health Check`);

    // Pre-fetch public key in background (non-blocking)
    setTimeout(() => {
        getPublicKey().catch(e => console.warn(`⚠️  Could not pre-cache Public Key: ${e.message} (will retry on first request)`));
    }, 3000);
});
