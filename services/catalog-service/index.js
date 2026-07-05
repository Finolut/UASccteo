/**
 * =====================================================================
 * TokoKita — Catalog Service
 * =====================================================================
 * Mengelola katalog produk UMKM Indonesia dengan pendekatan:
 *   - Database: MongoDB (Sharded) → AP system (CAP Theorem)
 *   - Consistency Model: EVENTUAL CONSISTENCY
 *   - Resiliency: RETRY PATTERN + EXPONENTIAL BACKOFF
 *
 * Retry Pattern memastikan gangguan sementara (transient fault) pada
 * koneksi database tidak langsung menyebabkan error ke user.
 * Sistem akan mencoba kembali dengan jeda waktu yang terus bertambah
 * (1× delay → 2× delay → 4× delay) sebelum menyerah.
 * =====================================================================
 */

const express = require('express');
const app = express();
const PORT = process.env.PORT || 6000;

// ----------------------------------------------------------------
// Retry Utility: Exponential Backoff
// ----------------------------------------------------------------
/**
 * Executes an async function with retry logic and exponential backoff.
 * @param {Function} fn        — The async operation to retry
 * @param {number}   maxRetries — Maximum number of attempts
 * @param {number}   baseDelay  — Initial delay in ms (doubles each retry)
 */
const retryWithExponentialBackoff = async (fn, maxRetries = 3, baseDelay = 500) => {
    let lastError;

    for (let attempt = 1; attempt <= maxRetries; attempt++) {
        try {
            const result = await fn();
            if (attempt > 1) {
                console.log(`✅ Retry succeeded on attempt ${attempt}`);
            }
            return result;
        } catch (error) {
            lastError = error;
            const delay = baseDelay * Math.pow(2, attempt - 1); // 500ms, 1000ms, 2000ms
            console.log(`⚠️  [Retry ${attempt}/${maxRetries}] Failed: "${error.message}". Retrying in ${delay}ms...`);

            if (attempt < maxRetries) {
                await new Promise(resolve => setTimeout(resolve, delay));
            }
        }
    }

    console.error(`❌ All ${maxRetries} retry attempts exhausted.`);
    throw lastError;
};

// ----------------------------------------------------------------
// Simulated MongoDB / Data Store (Sharded — AP System)
// ----------------------------------------------------------------
const PRODUCT_CATALOG = [
    { id: 'P001', name: 'Batik Tulis Solo Premium',      price: 450000,  stock: 150, category: 'Fashion',    seller: 'Bu Sari Craft', rating: 4.8 },
    { id: 'P002', name: 'Tas Anyam Rotan Lombok',        price: 125000,  stock: 300, category: 'Aksesori',   seller: 'Lombok Craft Co', rating: 4.6 },
    { id: 'P003', name: 'Kopi Robusta Flores Arabica',   price: 80000,   stock: 500, category: 'Makanan',    seller: 'Flores Coffee Farm', rating: 4.9 },
    { id: 'P004', name: 'Keramik Lombok Handmade',       price: 220000,  stock: 75,  category: 'Kerajinan',  seller: 'NTB Artisan', rating: 4.7 },
    { id: 'P005', name: 'Tenun Ikat Sumba Original',     price: 780000,  stock: 30,  category: 'Fashion',    seller: 'Sumba Weavers', rating: 4.9 },
    { id: 'P006', name: 'Sambal Pecel Bu Tinuk',         price: 35000,   stock: 1000,category: 'Makanan',    seller: 'Dapur Bu Tinuk', rating: 4.5 },
    { id: 'P007', name: 'Gitar Akustik Jepara Mahoni',   price: 1500000, stock: 25,  category: 'Instrumen',  seller: 'Jepara Guitar House', rating: 4.8 },
    { id: 'P008', name: 'Minyak Kelapa VCO Sulawesi',    price: 65000,   stock: 800, category: 'Kesehatan',  seller: 'Sulawesi Pure', rating: 4.6 },
];

// Simulated transient database fault (30% failure rate — untuk demo Retry Pattern)
let transientFaultChance = 0.3;

const fetchProductsFromDB = async () => {
    // Simulate network latency to MongoDB
    await new Promise(resolve => setTimeout(resolve, 100 + Math.random() * 200));

    // Simulate transient fault (connection timeout, etc.)
    if (Math.random() < transientFaultChance) {
        throw new Error('MongoDB connection timeout (simulated transient fault)');
    }

    // Simulate eventual consistency — data "shard" might be slightly stale
    return PRODUCT_CATALOG;
};

// ----------------------------------------------------------------
// Routes
// ----------------------------------------------------------------

/**
 * GET /catalog/products
 * Returns product catalog. Uses Retry Pattern internally to handle DB transient faults.
 * Demonstrates: AP System (CAP Theorem) + Eventual Consistency + Retry Pattern
 */
app.get('/catalog/products', async (req, res) => {
    const startTime = Date.now();
    console.log('🔍 [Catalog] Fetching products — applying Retry Pattern...');

    try {
        const products = await retryWithExponentialBackoff(fetchProductsFromDB, 3, 500);
        const elapsed = Date.now() - startTime;

        res.json({
            products,
            meta: {
                count:           products.length,
                database:        'MongoDB (Sharded Cluster)',
                consistencyModel: 'EVENTUAL_CONSISTENCY',
                capClassification: 'AP (Availability + Partition Tolerance)',
                elapsed:         `${elapsed}ms`,
                note:            'Data may be slightly stale due to shard synchronization lag'
            },
            status: 'SUCCESS'
        });
    } catch (error) {
        const elapsed = Date.now() - startTime;
        res.status(503).json({
            error:   'Catalog database unavailable after all retry attempts',
            detail:  error.message,
            elapsed: `${elapsed}ms`,
            status:  'FAILED_AFTER_RETRIES'
        });
    }
});

/**
 * GET /catalog/products/:id
 * Returns a single product.
 */
app.get('/catalog/products/:id', async (req, res) => {
    try {
        const products = await retryWithExponentialBackoff(fetchProductsFromDB, 3, 500);
        const product = products.find(p => p.id === req.params.id);

        if (!product) {
            return res.status(404).json({ error: `Product ${req.params.id} not found`, status: 'NOT_FOUND' });
        }
        res.json({ product, status: 'SUCCESS' });
    } catch (error) {
        res.status(503).json({ error: error.message, status: 'FAILED' });
    }
});

/**
 * POST /catalog/chaos/toggle
 * Toggles the transient fault chance for demo purposes.
 */
app.post('/catalog/chaos/toggle', (req, res) => {
    transientFaultChance = transientFaultChance > 0 ? 0 : 0.95;
    console.log(`☠️  Catalog Chaos Mode: ${transientFaultChance > 0 ? `ON (${transientFaultChance * 100}% fault rate)` : 'OFF'}`);
    res.json({
        message:            `Catalog fault simulation: ${transientFaultChance > 0 ? 'ENABLED' : 'DISABLED'}`,
        transientFaultChance,
        retryDemonstration: 'Send GET /catalog/products to see Retry Pattern in action'
    });
});

/**
 * GET /health
 */
app.get('/health', (req, res) => {
    res.json({ status: 'healthy', service: 'catalog-service', timestamp: new Date().toISOString() });
});

// ----------------------------------------------------------------
// Server Start
// ----------------------------------------------------------------
app.listen(PORT, () => {
    console.log(`🛒 Catalog Service (TokoKita) running on port ${PORT}`);
    console.log(`   GET  /catalog/products       — List all products (with Retry)`);
    console.log(`   GET  /catalog/products/:id   — Get single product`);
    console.log(`   POST /catalog/chaos/toggle   — Toggle fault simulation`);
    console.log(`   GET  /health                 — Health Check`);
});
