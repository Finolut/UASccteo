# TokoKita — Cloud Architecture Blueprint & Simulation

**Mahasiswa**: Lutfino Athallah Pratama | **NIM**: 434231075 | **Kelas**: TI-C2  
**Mata Kuliah**: Cloud Computing (SIP376) | **Dosen**: Moch Yasin, S.Kom., M.Kom., M.B.A.

> 🛒 **TokoKita** — Marketplace UMKM Indonesia | Cloud-Native Microservices Architecture

---

## Struktur Proyek

```
UAS/
├── docker-compose.yml          ← Jalankan semua service sekaligus
├── k8s/                        ← Kubernetes Manifests
│   ├── namespace.yaml
│   ├── api-gateway-deployment.yaml
│   ├── auth-service-deployment.yaml
│   ├── order-service-deployment.yaml
│   ├── catalog-service-deployment.yaml
│   └── hpa.yaml               ← Horizontal Pod Autoscaler
├── services/
│   ├── nginx/
│   │   └── nginx.conf         ← CDN Edge Cache Configuration
│   ├── api-gateway/           ← Circuit Breaker + JWT Validator (Port 3000)
│   ├── auth-service/          ← JWT RS256 Generator (Port 5000)
│   ├── order-service/         ← Order Logic + Chaos Endpoint (Port 4000)
│   └── catalog-service/       ← Retry Pattern + Products (Port 6000)
└── docs/
    ├── BLUEPRINT.md           ← Cetak Biru Arsitektur (PDF-kan ini!)
    ├── JUSTIFIKASI_ILMIAH.md  ← Analisis Ilmiah (25% Rubrik)
    └── PRESENTATION_SCRIPT.md ← Naskah Video Presentasi
```

---

## Cara Menjalankan (Untuk Demo Video)

### Prasyarat
- **Docker Desktop** sudah berjalan

### Langkah 1 — Jalankan Semua Service

```bash
docker-compose up --build
```

Tunggu hingga semua service muncul di log:
```
tokokita-auth-service    | 🔐 Auth Service (TokoKita) running on port 5000
tokokita-order-service   | 📦 Order Service running on port 4000
tokokita-catalog-service | 🛒 Catalog Service (TokoKita) running on port 6000
tokokita-api-gateway     | 🚀 TokoKita API Gateway running on port 3000
tokokita-nginx           | (nginx ready)
```

---

## Demo Endpoint (Terminal 2)

### 🔐 Demo 1: Auth Flow (JWT RS256)

```bash
# Step 1: Login → Dapatkan JWT
curl -X POST http://localhost:3000/api/login \
  -H "Content-Type: application/json" \
  -d '{"username":"lutfino","password":"password"}'

# Simpan token dari response, contoh:
TOKEN="eyJhbGciOiJSUzI1NiIs..."

# Step 2: Akses endpoint terproteksi dengan JWT
curl http://localhost:3000/api/orders \
  -H "Authorization: Bearer $TOKEN"

# Step 3: Coba tanpa token → 401 Unauthorized
curl http://localhost:3000/api/orders
```

### 🛒 Demo 2: Catalog + Retry Pattern

```bash
# Request normal catalog (lihat log Retry Pattern di Terminal 1)
curl http://localhost:3000/api/catalog

# Aktifkan chaos mode Catalog (tingkatkan fault rate)
curl -X POST http://localhost:3000/api/chaos/catalog/toggle

# Request lagi → lihat Retry Pattern bekerja di log!
curl http://localhost:3000/api/catalog

# Matikan chaos
curl -X POST http://localhost:3000/api/chaos/catalog/toggle
```

### 🔴 Demo 3: Circuit Breaker (Demo Utama)

```bash
# 1. Request normal (Circuit Breaker: CLOSED ✅)
curl http://localhost:3000/api/orders -H "Authorization: Bearer $TOKEN"

# 2. Aktifkan chaos Order Service
curl -X POST http://localhost:3000/api/chaos/orders/toggle

# 3. Tembak request berulang → Circuit Breaker TERBUKA!
#    Lihat Terminal 1: "🔴 CIRCUIT BREAKER IS OPEN"
curl http://localhost:3000/api/orders -H "Authorization: Bearer $TOKEN"
curl http://localhost:3000/api/orders -H "Authorization: Bearer $TOKEN"
curl http://localhost:3000/api/orders -H "Authorization: Bearer $TOKEN"

# 4. Cek state Circuit Breaker
curl http://localhost:3000/api/circuit-state

# 5. Tunggu 10 detik → HALF-OPEN, lalu matikan chaos
curl -X POST http://localhost:3000/api/chaos/orders/toggle

# 6. Request lagi → "🟢 CIRCUIT BREAKER IS CLOSED" — Pulih!
curl http://localhost:3000/api/orders -H "Authorization: Bearer $TOKEN"
```

---

## Export Blueprint ke PDF

1. Buka `docs/BLUEPRINT.md` di VS Code
2. **Tambahkan link video** Anda di baris yang bertuliskan `[Masukkan Link YouTube...]`
3. Install ekstensi **Markdown PDF** (`yzane.markdown-pdf`)
4. Klik kanan → **Markdown PDF: Export (pdf)**
5. File PDF siap dikumpulkan!

> ⚠️ **Penting**: Pastikan semua link Google Docs dan video bisa dibuka di mode incognito sebelum submit.

---

## Port Summary

| Service | Port Lokal | URL |
|---|---|---|
| Nginx (Edge/CDN) | 80 | http://localhost |
| API Gateway | 3000 | http://localhost:3000 |
| Auth Service | 5000 | http://localhost:5000 |
| Order Service | 4000 | http://localhost:4000 |
| Catalog Service | 6000 | http://localhost:6000 |
