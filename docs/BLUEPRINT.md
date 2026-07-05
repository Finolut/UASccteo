# Cetak Biru Arsitektur Cloud: Sistem E-Commerce Microservices TokoKita

---

**Nama Mahasiswa :** Lutfino Athallah Pratama  
**NIM             :** 434231075  
**Kelas           :** TI-C2  
**Mata Kuliah     :** Cloud Computing (SIP376)  
**Dosen Pengampu  :** Moch Yasin, S.Kom., M.Kom., M.B.A.  
**Skenario        :** Lead Cloud Architect — TokoKita (Marketplace UMKM Indonesia)  

---

> 🎥 **Link Video Presentasi:** [Masukkan Link YouTube/Google Drive Anda di sini]  
> 📄 **Repository Kode:** [Link Google Drive / GitHub Anda di sini]

---

## Skenario Bisnis

**TokoKita** adalah sebuah *marketplace* UMKM nasional yang menghubungkan jutaan penjual lokal Indonesia dengan pembeli di seluruh nusantara. Dalam kurun waktu enam bulan terakhir, platform ini mengalami lonjakan trafik sebesar **850%** setelah kampanye viral "Bangga Buatan Indonesia". Arsitektur monolith lama terbukti tidak mampu menangani beban ini, mengakibatkan *downtime* berkepanjangan dan kerugian pendapatan senilai ratusan juta rupiah.

Sebagai **Lead Cloud Architect**, saya ditugaskan untuk merancang ulang seluruh infrastruktur menjadi arsitektur *Cloud-Native* yang mampu:
- Menangani **lonjakan trafik mendadak** tanpa degradasi layanan
- Memastikan **ketersediaan 99.9%** (*three nines* availability)
- Mendukung **pertumbuhan horizontal** tanpa rekayasa ulang sistem
- Menjamin **keamanan data** pengguna dan transaksi finansial

---

## Gambaran Umum Arsitektur

Arsitektur TokoKita dirancang berlapis (*layered*) dengan prinsip *separation of concerns* — setiap lapisan memiliki tanggung jawab yang terdefinisi dengan jelas.

```mermaid
graph TB
    U(["👤 End User\nBrowser / Mobile App"])

    subgraph EDGE ["🌐 Layer 1 — Edge / CDN"]
        N["⚡ Nginx Reverse Proxy\nEdge Cache Simulation\nCache-Control: max-age=31536000\nX-Cache-Status: HIT / MISS"]
    end

    subgraph GW_LAYER ["🚦 Layer 2 — API Gateway"]
        GW["🔒 API Gateway  :3000\nSingle Entry Point\nCircuit Breaker via opossum\nJWT RS256 Validator Middleware"]
    end

    subgraph SVC ["🧩 Layer 3 — Microservices"]
        AS["🔐 Auth Service  :5000\nOAuth 2.0 Flow\nJWT Generator RS256\nPrivate Key Signing"]
        OS["📦 Order Service  :4000\nOrder Business Logic\nChaos Engineering Endpoint\nPG Primary-Replica"]
        CS["🛒 Catalog Service  :6000\nProduct Catalog\nRetry + Exponential Backoff\nMongoDB Sharding"]
    end

    subgraph DATA ["💾 Layer 4 — Polyglot Persistence"]
        PG[("🗃️ PostgreSQL\nPrimary + Read Replica\nCAP: CP\nStrong Consistency")]
        MG[("📊 MongoDB Sharded\nShard 1  Shard 2\nCAP: AP\nEventual Consistency")]
    end

    subgraph K8S ["☸️ Layer 5 — Kubernetes Orchestration"]
        HPA["⚖️ Horizontal Pod Autoscaler\nAuto scale 2–15 Pods\nCPU > 70% → Scale Up"]
        PROBE["🩺 Health Probes\nLiveness + Readiness\nSelf-Healing"]
    end

    U -->|"HTTPS Request"| N
    N -->|"Cache MISS → Proxy"| GW
    N -.->|"Cache HIT → Return Directly"| U
    GW -->|"POST /api/login\nPublic Route"| AS
    GW -->|"GET /api/orders\nJWT Protected + Circuit Breaker"| OS
    GW -->|"GET /api/catalog\nPublic Route"| CS
    AS -.->|"Public Key\none-time fetch"| GW
    OS <-->|"Read/Write\nStrong Consistency"| PG
    CS <-->|"Read/Write\nEventual Consistency"| MG
    GW -.- HPA
    AS -.- PROBE
    OS -.- PROBE
    CS -.- PROBE
```

---

## Komponen 1 — CDN & Static Content Hosting

### Masalah
Gambar produk UMKM mendominasi 70–80% bandwidth TokoKita. Setiap request gambar produk yang harus ditangani oleh server aplikasi secara langsung menciptakan bottleneck yang serius.

### Solusi: Edge Caching dengan Nginx

Dalam arsitektur ini, **Nginx** dikonfigurasi sebagai **Edge Layer** yang menyimulasikan mekanisme Content Delivery Network (CDN). Dalam deployment produksi skala enterprise, posisi ini akan ditempati oleh **AWS CloudFront** dengan ratusan Edge Locations di seluruh dunia.

**Cara Kerja:**

```mermaid
sequenceDiagram
    participant U as 👤 User (Jakarta)
    participant E as ⚡ Edge Cache (Nginx)
    participant B as 🖥️ Backend Server

    Note over U,B: Request Pertama (Cache MISS)
    U->>E: GET /images/batik-solo.jpg
    E->>B: Cache MISS → Forward to backend
    B-->>E: 200 OK + Image Data
    E-->>U: Response + Cache (1 Year)
    Note over E: X-Cache-Status: MISS

    Note over U,B: Request Berikutnya (Cache HIT)
    U->>E: GET /images/batik-solo.jpg
    E-->>U: Langsung dari Cache!
    Note over E: X-Cache-Status: HIT
    Note over B: ✅ Backend tidak disentuh sama sekali
```

**Konfigurasi Kunci (nginx.conf):**
| Directive | Nilai | Keterangan |
|---|---|---|
| `proxy_cache_valid 200` | `1y` | Cache aset statis selama 1 tahun |
| `Cache-Control` | `public, max-age=31536000, immutable` | Instruksi cache ke browser & CDN |
| `X-Cache-Status` | `HIT / MISS / BYPASS` | Header diagnostik untuk monitoring |
| `proxy_cache_lock` | `on` | Cegah *thundering herd* saat cache kosong |

**Dampak:**
- Pengurangan latensi: dari ~200ms (server origin) menjadi ~5ms (edge cache)
- Pengurangan beban server hingga **90%** untuk konten statis

---

## Komponen 2 — Stateless Login & Manajemen Sesi

### Masalah
Pada arsitektur sesi tradisional (*session-based*), server menyimpan state sesi di memori. Ini menciptakan masalah:
1. **Sticky Session**: Request user harus selalu ke server yang sama
2. **Single Point of Failure**: Jika satu server mati, sesi hilang
3. **Bottleneck**: Auth server menjadi titik kemacetan saat trafik tinggi

### Solusi: Stateless JWT dengan RS256 (OAuth 2.0)

Implementasi menggunakan **JSON Web Token (JWT)** dengan algoritma asimetris **RS256 (RSA Signature + SHA-256)**:
- **Private Key** → hanya ada di Auth Service → digunakan untuk *signing* token
- **Public Key** → di-share ke API Gateway → digunakan untuk *verifying* token secara lokal

```mermaid
sequenceDiagram
    participant U as 👤 User
    participant GW as 🚦 API Gateway
    participant AS as 🔐 Auth Service
    participant OS as 📦 Order Service

    Note over GW,AS: Startup: Gateway fetch Public Key (1x saja)
    GW->>AS: GET /auth/public-key
    AS-->>GW: { publicKey: "-----BEGIN PUBLIC KEY..." }
    Note over GW: 🔑 Public Key di-cache di memori

    Note over U,OS: Alur Login (OAuth 2.0 Password Flow)
    U->>GW: POST /api/login { username, password }
    GW->>AS: Forward credentials
    AS->>AS: Verifikasi user → Generate JWT (RS256 Private Key)
    AS-->>GW: { token: "eyJhbGc...", expiresIn: 3600 }
    GW-->>U: JWT Token

    Note over U,OS: Request Terproteksi (Stateless!)
    U->>GW: GET /api/orders\nAuthorization: Bearer eyJhbGc...
    GW->>GW: ✅ Verify JWT signature dengan Public Key (LOKAL)\nTidak ada network call ke Auth Service!
    GW->>OS: Forward request + user info
    OS-->>U: Data Pesanan
```

**Anatomi JWT yang Diterbitkan:**
```json
// Header
{ "alg": "RS256", "typ": "JWT" }

// Payload
{
  "sub":      2,
  "username": "lutfino",
  "role":     "customer",
  "name":     "Lutfino Athallah Pratama",
  "iss":      "tokokita-auth-service",
  "aud":      "tokokita-api",
  "iat":      1720000000,
  "exp":      1720003600
}

// Signature: ditandatangani dengan RSA Private Key
```

**Keunggulan Stateless:**
| Aspek | Session-Based (Lama) | JWT Stateless (Baru) |
|---|---|---|
| Storage | Server menyimpan sesi | Tidak ada storage di server |
| Scalability | Butuh sticky session | Bisa di-load balance ke server manapun |
| Single Point of Failure | Auth DB adalah SPOF | Tidak ada SPOF |
| Network Call per Request | ✅ Ada (ke DB sesi) | ❌ Tidak ada (validasi lokal) |

---

## Komponen 3 — Manajemen Data & Konsistensi (CAP Theorem)

### CAP Theorem

**CAP Theorem** (Brewer, 2000) menyatakan bahwa sistem terdistribusi hanya dapat menjamin **dua dari tiga** properti berikut secara bersamaan:

| Properti | Definisi |
|---|---|
| **C — Consistency** | Setiap baca mendapatkan data terbaru atau *error* |
| **A — Availability** | Setiap request selalu mendapat respons (tanpa error), meskipun mungkin stale |
| **P — Partition Tolerance** | Sistem tetap beroperasi meskipun ada kegagalan jaringan antar node |

Karena *Network Partition* tidak bisa dihindari di sistem terdistribusi, TokoKita harus memilih antara **CP** atau **AP** untuk setiap layanan berdasarkan kebutuhan bisnisnya.

### Strategi: Polyglot Persistence

```mermaid
graph LR
    subgraph CP_SYSTEM ["CP System — Order Service"]
        direction TB
        OS_BOX["📦 Order Service\nTransaksi Finansial\nKonsistensi Kritis"]
        PG_P[("🗃️ PostgreSQL\nPRIMARY\nRead + Write")]
        PG_R1[("🗃️ Replica 1\nRead Only")]
        PG_R2[("🗃️ Replica 2\nRead Only")]
        OS_BOX --> PG_P
        PG_P -->|"Sinkron Replikasi"| PG_R1
        PG_P -->|"Sinkron Replikasi"| PG_R2
    end

    subgraph AP_SYSTEM ["AP System — Catalog Service"]
        direction TB
        CS_BOX["🛒 Catalog Service\nData Produk UMKM\nKetersediaan Kritis"]
        MG_S1[("📊 MongoDB\nShard 1\nRegion: Jakarta")]
        MG_S2[("📊 MongoDB\nShard 2\nRegion: Surabaya")]
        CS_BOX --> MG_S1
        CS_BOX --> MG_S2
        MG_S1 <-.->|"Eventual Sync"| MG_S2
    end
```

**Justifikasi Pemilihan:**

| Layanan | Database | CAP Choice | Alasan |
|---|---|---|---|
| **Order Service** | PostgreSQL (Primary-Replica) | **CP** | Data transaksi finansial tidak boleh inkonsisten. Jika terjadi network partition, sistem lebih baik mengembalikan error daripada data yang salah. |
| **Catalog Service** | MongoDB (Sharding) | **AP** | Data produk boleh sedikit *stale* (toleransi beberapa detik). Lebih penting layanan tetap hidup melayani browsing pengguna. |

**Strategi Replikasi & Sharding:**
- **PostgreSQL Primary-Replica**: Master node menerima semua *write*. Read replica membantu skalabilitas baca. Jika Primary gagal, *failover* otomatis ke Replica (via pgPool atau Patroni).
- **MongoDB Sharding**: Data produk dipartisi berdasarkan *shard key* (misal: `category`). Data fashion ke Shard 1 (Jakarta), data makanan ke Shard 2 (Surabaya), dll. *Mongos* bertindak sebagai router yang transparan ke aplikasi.

---

## Komponen 4 — Resiliency Patterns

### 4A. Circuit Breaker Pattern

**Masalah yang dipecahkan**: *Cascading Failure* — kegagalan satu service menyebabkan seluruh sistem runtuh karena semua request ter-*block* menunggu timeout.

```mermaid
stateDiagram-v2
    [*] --> CLOSED: Sistem normal

    CLOSED --> CLOSED: ✅ Request berhasil
    CLOSED --> OPEN: ❌ Error rate > 50% threshold

    OPEN --> OPEN: 🚫 Fast Fail — semua request langsung\nkembalikan Fallback Response\n(tidak meneruskan ke Order Service)

    OPEN --> HALF_OPEN: ⏱️ Reset timeout 10 detik berlalu

    HALF_OPEN --> CLOSED: ✅ Probe request berhasil\nService pulih
    HALF_OPEN --> OPEN: ❌ Probe request gagal\nKembali blokir

    note right of CLOSED: Normal Operation\nRequest mengalir bebas
    note right of OPEN: Failure Mode\nProteksi aktif — cegah beban\nke service yang sedang down
    note right of HALF_OPEN: Recovery Testing\nSatu request percobaan dikirim
```

**Implementasi (API Gateway — opossum library):**
```javascript
const breaker = new CircuitBreaker(fetchOrders, {
    timeout:                  3000,  // 3s → timeout = failure
    errorThresholdPercentage: 50,    // 50% error rate → OPEN
    resetTimeout:             10000  // 10s → coba HALF-OPEN
});
breaker.fallback(() => ({ status: 'FALLBACK_ACTIVATED', ... }));
```

### 4B. Retry Pattern dengan Exponential Backoff

**Masalah yang dipecahkan**: *Transient faults* — gangguan sementara (database connection blip, network hiccup) yang seharusnya bisa pulih sendiri jika diberi waktu.

**Implementasi (Catalog Service):**
```javascript
const retryWithExponentialBackoff = async (fn, maxRetries=3, baseDelay=500) => {
    for (let attempt = 1; attempt <= maxRetries; attempt++) {
        try {
            return await fn();
        } catch (error) {
            const delay = baseDelay * Math.pow(2, attempt - 1); // 500ms → 1000ms → 2000ms
            console.log(`⚠️ Retry ${attempt}/${maxRetries} in ${delay}ms...`);
            await new Promise(r => setTimeout(r, delay));
        }
    }
    throw lastError;
};
```

**Timeline Retry:**
```
Attempt 1 — gagal → tunggu  500ms
Attempt 2 — gagal → tunggu 1000ms
Attempt 3 — gagal → tunggu 2000ms
→ Lempar error ke caller
```

**Perbedaan Utama:**
| Pattern | Tujuan | Kapan Digunakan |
|---|---|---|
| **Circuit Breaker** | Cegah *cascading failure* saat service down | Error rate tinggi, service tidak responsif |
| **Retry + Backoff** | Tangani *transient fault* sementara | Sesekali gagal, biasanya pulih sendiri |

---

## Komponen 5 — Arsitektur Cloud-Native

### Microservices

TokoKita memecah monolith menjadi 4 microservice independen:

| Service | Port | Tanggung Jawab | Database |
|---|---|---|---|
| **API Gateway** | 3000 | Routing, Auth, Circuit Breaker | — |
| **Auth Service** | 5000 | JWT issuance, User validation | Users table (in-memory) |
| **Order Service** | 4000 | Business logic pesanan | PostgreSQL (CP) |
| **Catalog Service** | 6000 | Manajemen produk UMKM | MongoDB (AP) |

**Keunggulan Microservices:**
- **Independent Deployment**: Update satu service tanpa menghentikan yang lain
- **Technology Heterogeneity**: Setiap service bebas pilih stack terbaik
- **Fault Isolation**: Crash satu service tidak merobohkan seluruh sistem
- **Team Autonomy**: Setiap tim memiliki service domain-nya sendiri

### Docker (Containerization)

Setiap microservice dikemas dalam **Docker image** menggunakan *multi-stage build*:

```dockerfile
# Base image ringan: node:18-alpine (hanya ~50MB vs node:18 yang ~900MB)
FROM node:18-alpine
WORKDIR /app
COPY package.json .
RUN npm install --omit=dev  # Hilangkan devDependencies di production
COPY . .
EXPOSE <port>
CMD ["node", "index.js"]
```

**Keuntungan Containerization:**
- **Reproducibility**: "Works on my machine" tidak lagi jadi masalah
- **Environment Parity**: Dev, Staging, Production identik
- **Resource Efficiency**: Lebih ringan dari Virtual Machine

### Kubernetes (Orchestration)

```mermaid
graph TB
    subgraph K8S_CLUSTER ["☸️ Kubernetes Cluster — Namespace: tokokita"]
        subgraph GATEWAY_POOL ["API Gateway Pool"]
            GW1["Pod: api-gateway-1"]
            GW2["Pod: api-gateway-2"]
        end
        subgraph ORDER_POOL ["Order Service Pool"]
            O1["Pod: order-1"]
            O2["Pod: order-2"]
            O3["Pod: order-3"]
        end
        subgraph CATALOG_POOL ["Catalog Service Pool"]
            C1["Pod: catalog-1"]
            C2["Pod: catalog-2"]
        end

        HPA["⚖️ HPA\nAuto-scales Pods\nbased on CPU/Memory"]
        SVC["🔀 Kubernetes Service\nLoad Balancer\nRound Robin"]
        LIVENESS["🩺 Liveness Probe\nPod crash → Auto restart"]
        READINESS["🟢 Readiness Probe\nBelum siap → No traffic"]

        SVC --> GATEWAY_POOL
        HPA --> ORDER_POOL
        HPA --> CATALOG_POOL
        LIVENESS --> O1
        READINESS --> C1
    end
```

**Fitur K8s yang Diimplementasikan:**
| Fitur | Manifest | Manfaat |
|---|---|---|
| `Deployment` | `*-deployment.yaml` | Deklaratif — K8s menjamin jumlah replica |
| `Service (ClusterIP)` | `*-deployment.yaml` | Service discovery antar pod secara internal |
| `HPA` | `hpa.yaml` | Auto-scale berdasarkan CPU/Memory |
| `Liveness Probe` | Semua deployment | Pod crash → otomatis di-restart |
| `Readiness Probe` | Semua deployment | Pod baru belum siap → tidak dapat traffic |
| `Resource Limits` | Semua deployment | Cegah satu pod monopoli resource node |

---

## Komponen 6 — Evaluasi AWS Well-Architected Framework

Desain TokoKita dievaluasi menggunakan 6 Pilar AWS Well-Architected Framework:

### Pilar 1: Operational Excellence ⚙️
**Prinsip**: Kemampuan menjalankan dan memonitor sistem secara efektif.
- **Implementasi**: Semua service memiliki endpoint `/health` yang dimonitor oleh Kubernetes Liveness dan Readiness Probes. Setiap state change Circuit Breaker dicatat di log (`OPEN`, `HALF-OPEN`, `CLOSED`). Docker Compose memungkinkan reproducible local environment.
- **Pemenuhan**: Sistem operasional terdefinisi (health checks), dan setiap komponen dapat dimonitor secara real-time.

### Pilar 2: Security 🔒
**Prinsip**: Perlindungan data dan sistem dari ancaman.
- **Implementasi**: Algoritma asimetris RS256 memastikan **Private Key tidak pernah meninggalkan Auth Service**. API Gateway adalah satu-satunya pintu masuk (*single choke point* untuk keamanan). Semua service internal berkomunikasi via isolated Docker network — tidak terekspos ke internet.
- **Pemenuhan**: Principle of Least Privilege — setiap service hanya punya akses ke resource yang dibutuhkan.

### Pilar 3: Reliability 🛡️
**Prinsip**: Sistem bekerja dengan benar bahkan saat terjadi kegagalan.
- **Implementasi**: Circuit Breaker mencegah *cascading failure*. PostgreSQL Primary-Replica memastikan data pesanan tidak hilang. Kubernetes Deployment dengan `replicas: 2+` memastikan tidak ada Single Point of Failure. HPA memastikan kapasitas selalu tersedia saat lonjakan trafik.
- **Pemenuhan**: MTTR (Mean Time to Recovery) rendah karena self-healing otomatis.

### Pilar 4: Performance Efficiency 🚀
**Prinsip**: Penggunaan sumber daya komputasi secara efisien.
- **Implementasi**: Nginx Edge Cache melayani aset statis tanpa menyentuh backend (latensi ~5ms vs ~200ms). JWT stateless menghilangkan network call validasi per request. HPA mengalokasikan pod hanya sesuai kebutuhan. Node.js asynchronous (event-loop) memaksimalkan throughput per core CPU.
- **Pemenuhan**: Latensi diminimalkan di setiap lapisan arsitektur.

### Pilar 5: Cost Optimization 💰
**Prinsip**: Hindari pemborosan biaya.
- **Implementasi**: HPA dengan `minReplicas: 2` memastikan tidak ada over-provisioning saat sepi. Scale-down policy (5 menit stabilization window) mencegah flapping. Node.js dan Alpine Docker image memiliki *resource footprint* kecil. Containerization lebih hemat dibanding VM tradisional.
- **Pemenuhan**: Pay-per-use yang sesungguhnya — resource dikonsumsi sesuai permintaan aktual.

### Pilar 6: Sustainability 🌿
**Prinsip**: Minimalkan dampak lingkungan dari operasional cloud.
- **Implementasi**: Auto-scaling *scale-to-zero* approach (pod dikurangi saat idle) mengurangi konsumsi energi sia-sia. Node.js (single-threaded event loop) memiliki efisiensi energi tinggi dibanding arsitektur multi-threaded. Alpine base image mengurangi data transfer dan storage footprint.
- **Pemenuhan**: Konsumsi energi proporsional dengan beban kerja aktual — tidak ada "idle waste".

---

## Ringkasan Arsitektur

```
📐 TokoKita Cloud Architecture Blueprint
══════════════════════════════════════════════════════════════
Komponen     │ Teknologi         │ Pattern               │ Tier
─────────────┼───────────────────┼───────────────────────┼──────
CDN/Edge     │ Nginx             │ Edge Caching          │ 1
Auth         │ JWT RS256         │ Stateless / OAuth 2.0 │ 3
Order DB     │ PostgreSQL        │ Primary-Replica (CP)  │ 4
Catalog DB   │ MongoDB Sharding  │ Sharding (AP)         │ 4
Resiliency   │ opossum           │ Circuit Breaker       │ 2
Resiliency   │ Custom Retry Util │ Exp. Backoff          │ 3
Orchestration│ Kubernetes + HPA  │ Auto-scaling          │ 5
Container    │ Docker Alpine     │ Containerization      │ All
══════════════════════════════════════════════════════════════
```

---

*Dokumen ini dibuat sebagai bagian dari Ujian Akhir Semester mata kuliah Cloud Computing (SIP376), Universitas Airlangga. Seluruh rancangan adalah orisinal dan dibuat oleh Lutfino Athallah Pratama (434231075).*
