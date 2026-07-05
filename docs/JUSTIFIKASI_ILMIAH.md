# Justifikasi & Analisis Ilmiah Arsitektur Cloud TokoKita

---

**Nama Mahasiswa :** Lutfino Athallah Pratama  
**NIM             :** 434231075  
**Kelas           :** TI-C2  
**Mata Kuliah     :** Cloud Computing (SIP376)  
**Dosen Pengampu  :** Moch Yasin, S.Kom., M.Kom., M.B.A.  

---

## 1. Pendahuluan

Dokumen ini menyajikan justifikasi ilmiah dan analisis mendalam atas setiap keputusan arsitektur yang dibuat dalam perancangan infrastruktur cloud **TokoKita** — sebuah *marketplace* UMKM Indonesia yang mengalami lonjakan trafik 850%. Setiap keputusan didasarkan pada prinsip-prinsip ilmiah yang mapan dalam disiplin ilmu Sistem Terdistribusi dan Cloud Computing.

Struktur analisis mengikuti pendekatan **Architecture Decision Record (ADR)**: untuk setiap komponen, didefinisikan *konteks*, *opsi yang dipertimbangkan*, *keputusan yang diambil*, dan *konsekuensi* dari keputusan tersebut.

---

## 2. Analisis CAP Theorem & Strategi Database

### 2.1 Fondasi Teoritis

**CAP Theorem**, yang dibuktikan secara formal oleh Gilbert & Lynch (2002) berdasarkan konjektur Brewer (2000), menetapkan bahwa dalam sistem terdistribusi yang mengalami *Network Partition*, sistem hanya dapat memilih antara **Consistency (C)** atau **Availability (A)** — tidak bisa keduanya secara bersamaan.

Secara formal:
> *"In a distributed system, it is impossible to simultaneously provide all three of the following guarantees: Consistency, Availability, and Partition Tolerance."* (Gilbert & Lynch, 2002)

Karena **Partition Tolerance (P)** adalah sebuah keniscayaan di sistem jaringan nyata (packet loss, latency, node failure selalu bisa terjadi), maka pilihan praktisnya adalah:
- **CP System**: Prioritaskan konsistensi, korbankan ketersediaan saat partisi
- **AP System**: Prioritaskan ketersediaan, toleransi *eventual inconsistency*

### 2.2 Justifikasi Pemilihan per Layanan

#### Order Service → CP System (PostgreSQL Primary-Replica)

**Konteks**: Data pesanan mengandung informasi transaksi finansial — jumlah uang yang dibayarkan, status pengiriman, dan inventori yang dikurangi.

**Analisis Risiko Inkonsistensi**:
- Jika User A dan User B membeli produk terakhir secara bersamaan dari dua node yang tidak sinkron → kedua transaksi bisa sukses → *overselling* → kerugian finansial dan reputasi bisnis.
- Inkonsistensi data pesanan bisa berarti pengguna dua kali di-charge, atau pesanan tidak tercatat.

**Keputusan**: CP System — *consistency* > *availability*.

> *"For financial transactions, the cost of inconsistency (double-charging, overselling) vastly exceeds the cost of temporary unavailability."* — Martin Fowler, *NoSQL Distilled* (2012)

**Implementasi**:
- **PostgreSQL** dengan replikasi sinkron (Primary → Replica).
- Write operations → Primary (hanya satu node yang menerima write = konsistensi terjaga).
- Read operations → Replica (skalabilitas baca tanpa menambah beban Primary).
- Saat Primary gagal → *failover* ke Replica dalam hitungan detik.

**Trade-off yang Diterima**: Jika terjadi network partition, sistem akan mengembalikan *error* (503) daripada membaca data stale. Ini dianggap acceptable karena pengguna lebih baik tahu sistem sedang bermasalah daripada menerima informasi pesanan yang salah.

#### Catalog Service → AP System (MongoDB Sharding)

**Konteks**: Data katalog produk UMKM berisi daftar produk, harga, dan deskripsi. Data ini dibaca jutaan kali sehari namun diperbarui relatif jarang.

**Analisis Risiko Inkonsistensi**:
- Jika harga produk di satu shard belum sinkron (misalnya 200ms lag), pengguna melihat harga lama → *Eventual Consistency*.
- Risiko ini sangat rendah: harga yang "stale" beberapa ratus milidetik tidak merugikan secara signifikan.

**Keputusan**: AP System — *availability* > *consistency*.

**Implementasi MongoDB Sharding**:
- **Shard Key**: `category` — produk dipartisi berdasarkan kategori.
- **Shard 1 (Jakarta)**: Kategori Fashion, Aksesori, Instrumen.
- **Shard 2 (Surabaya)**: Kategori Makanan, Kesehatan, Kerajinan.
- **Mongos (Query Router)**: Menentukan shard mana yang harus dihubungi — transparan bagi aplikasi.

**Trade-off yang Diterima**: Data produk mungkin tidak real-time di seluruh shard. Pengguna di sisi lain bisa melihat stok "150" padahal sudah "145". Ini diterima karena dampak bisnisnya minimal dibanding ketersediaan sistem yang lebih penting.

### 2.3 Perbandingan Trade-off

| Kriteria | PostgreSQL (CP) | MongoDB Sharding (AP) |
|---|---|---|
| Konsistensi | STRONG — ACID Transactions | EVENTUAL — Async replication |
| Ketersediaan saat Partisi | Mungkin reject writes | Tetap melayani (bisa stale) |
| Skalabilitas Tulis | Vertikal (scale-up Primary) | Horizontal (tambah shard) |
| Query Kompleks | Excellent (JOIN, transactions) | Terbatas (no cross-shard JOIN) |
| Use Case Ideal | Transaksi finansial | Read-heavy, high-volume catalog |

---

## 3. Justifikasi Stateless Authentication (JWT RS256 vs Alternatif)

### 3.1 Opsi yang Dipertimbangkan

| Opsi | Deskripsi | Kekurangan |
|---|---|---|
| **Server-Side Session** | Server simpan session ID di Redis/DB | Redis menjadi SPOF; butuh sticky session atau session store terpusat |
| **JWT Simetris (HS256)** | Satu secret key untuk sign + verify | Semua service yang perlu verify harus punya secret key → secret menyebar → attack surface besar |
| **JWT Asimetris (RS256)** ✅ | Private key untuk sign, Public key untuk verify | Kompleksitas awal lebih tinggi, namun lebih aman |
| **OAuth 2.0 + Third Party IdP** | Delegasi ke Google/Okta | Dependensi eksternal; overkill untuk scope ini |

### 3.2 Mengapa RS256 Dipilih

**Prinsip Keamanan yang Dipenuhi**:

1. **Least Privilege**: Hanya Auth Service yang memegang Private Key. Service lain (Order, Catalog) hanya perlu Public Key untuk verifikasi — mereka tidak bisa menerbitkan token baru.

2. **Non-Repudiation**: Tanda tangan RSA membuktikan secara kriptografis bahwa token diterbitkan oleh Auth Service yang sah. Tidak bisa dipalsukan tanpa Private Key.

3. **Separation of Concerns**: Pemisahan tanggung jawab signing (Auth Service) dari verifikasi (Gateway, atau bahkan service lain) memungkinkan skalabilitas independen.

**Analisis Kriptografis RS256**:
- Menggunakan **RSA** (Rivest-Shamir-Adleman) dengan modulus 2048-bit.
- Keamanan berdasarkan kesulitan faktorisasi bilangan besar (NP-Hard problem).
- Kunci 2048-bit saat ini dianggap aman hingga minimal tahun 2030 (NIST SP 800-57).
- **SHA-256** digunakan sebagai hash function untuk message digest.

### 3.3 Mekanisme Stateless

Kunci inovasi adalah: API Gateway **tidak perlu memanggil Auth Service untuk setiap request**. Ini karena:

1. JWT payload berisi semua informasi yang dibutuhkan (`sub`, `role`, `username`).
2. Validitas token dapat diverifikasi secara lokal menggunakan Public Key.
3. Expiry time (`exp`) tertanam di dalam token — tidak perlu query database.

Ini menghilangkan *authentication bottleneck* yang menjadi Achilles' heel arsitektur sesi tradisional.

> *"JWTs are self-contained — they carry all the information necessary to verify themselves. This eliminates the need for a centralized session store, making authentication truly stateless and horizontally scalable."* — IETF RFC 7519 (JWT Standard)

---

## 4. Analisis Resiliency Patterns

### 4.1 Circuit Breaker Pattern

**Latar Belakang Teoritis**:

Circuit Breaker dipopulerkan oleh Michael Nygard dalam bukunya *"Release It!"* (2007) dan kemudian diadopsi secara luas dalam ekosistem microservices. Polanya terinspirasi dari *electrical circuit breaker* — ketika arus berlebih, pemutus sirkuit "terbuka" untuk melindungi sistem.

**Tiga State Machine**:

```
CLOSED (Normal) → [Error rate > threshold] → OPEN (Protected)
                                                    ↓
                          HALF-OPEN (Testing) ← [Timeout berlalu]
                              ↙               ↘
               [Success] CLOSED          OPEN [Failure]
```

**Keuntungan Matematis**:

Tanpa Circuit Breaker: jika Order Service timeout dalam 30 detik, dan ada 100 concurrent requests, sistem akan menahan 100 × 30s = **3000 detik** thread time sia-sia, merobohkan seluruh platform.

Dengan Circuit Breaker: setelah threshold terlampaui, semua request langsung mendapat *fallback response* dalam < 1ms. Tidak ada thread yang diblok.

**Konfigurasi TokoKita**:
- `timeout: 3000ms` — jika Order Service tidak responsif dalam 3 detik → failure
- `errorThresholdPercentage: 50` — jika 50% request gagal → buka circuit
- `resetTimeout: 10000ms` — setelah 10 detik, coba half-open

### 4.2 Retry Pattern + Exponential Backoff

**Latar Belakang Teoritis**:

*Transient faults* — kegagalan sementara yang sembuh sendiri — adalah kenormalan di sistem terdistribusi. Contoh: koneksi database terputus sesaat karena network jitter, atau pod baru belum sepenuhnya ready.

**Mengapa Exponential Backoff?**

*Linear retry* (coba lagi setiap 1 detik) bisa memperparah masalah: jika 1000 client melakukan retry secara bersamaan pada interval yang sama, mereka menciptakan *thundering herd* yang justru menyebabkan server semakin kewalahan.

*Exponential Backoff* menyebarkan retry over time:
- Attempt 1: tunggu 500ms
- Attempt 2: tunggu 1000ms
- Attempt 3: tunggu 2000ms
- (Opsional) Jitter tambahan: randomisasi ±10% delay untuk cegah thundering herd

Rumus: `delay = baseDelay × 2^(attempt-1) + randomJitter`

**Kapan Menggunakan Masing-masing**:

| Situasi | Pattern yang Tepat |
|---|---|
| Service downstream down total | Circuit Breaker (bukan retry!) |
| Koneksi DB sesekali putus | Retry + Backoff |
| External API rate limiting | Retry + Backoff + Respect `Retry-After` header |
| Cascade failure sudah terjadi | Circuit Breaker untuk isolasi |

**Kombinasi Ideal**: Retry digunakan *di dalam* service untuk panggilan database. Circuit Breaker digunakan *di gateway* untuk panggilan antar service. Dua lapisan proteksi yang saling melengkapi.

---

## 5. Justifikasi Arsitektur Cloud-Native

### 5.1 Microservices vs Monolith

**Konteks TokoKita**: Pada skala kecil, monolith lebih sederhana. Namun pada skala TokoKita dengan:
- 10+ tim developer
- Ribuan deployment per bulan
- Beban yang sangat heterogen per domain

...microservices menjadi pilihan yang justified.

**Analisis Trade-off**:

| Dimensi | Monolith | Microservices |
|---|---|---|
| Kompleksitas awal | Rendah | Tinggi (network, service discovery) |
| Fault isolation | Buruk (crash = semua down) | Excellent |
| Skalabilitas independen | Tidak bisa | Bisa (scale hanya service yang butuh) |
| Deployment | Deploy seluruh app | Deploy service yang berubah saja |
| Overhead operasional | Rendah | Tinggi (Kubernetes, monitoring) |
| Team autonomy | Rendah (semua kerjakan codebase sama) | Tinggi |
| Cocok untuk | Tim kecil, produk baru | Tim besar, sistem matang |

**Keputusan**: Untuk TokoKita yang sudah memiliki beban terbukti dan multiple tim, transisi ke microservices justified. Overhead Kubernetes sepadan dengan benefit fault isolation dan independent scalability.

### 5.2 Docker: Mengapa Containerization?

**Masalah yang Dipecahkan**: *"Works on my machine"* syndrome — kode yang berjalan di laptop developer gagal di production karena perbedaan dependency versi, OS, atau konfigurasi environment.

**Keunggulan Docker atas Alternatif**:

| Solusi | Isolasi | Resource Usage | Startup Time |
|---|---|---|---|
| Bare Metal | Tidak ada | Optimal | Cepat |
| Virtual Machine | Excellent | Berat (full OS per VM) | Lambat (menit) |
| **Container (Docker)** | Baik (namespace + cgroup) | Ringan (shared kernel) | Cepat (detik) |

Docker menggunakan **Linux namespaces** (isolasi proses, jaringan, filesystem) dan **cgroups** (resource limiting) — containerization tanpa overhead VM.

### 5.3 Kubernetes: Justifikasi Orchestration

**Mengapa Kubernetes dan bukan Docker Swarm atau ECS?**

| Fitur | Kubernetes | Docker Swarm | AWS ECS |
|---|---|---|---|
| Auto-scaling (HPA) | ✅ Native | ❌ Manual | ✅ (AWS hanya) |
| Self-healing | ✅ Excellent | ✅ Baik | ✅ |
| Community/Ecosystem | Terbesar | Kecil | Medium |
| Vendor Lock-in | ✅ Tidak ada | ✅ Tidak ada | ❌ AWS terikat |
| Kompleksitas | Tinggi | Rendah | Medium |

Kubernetes dipilih karena **portabilitas** (dapat dijalankan di AWS EKS, GKE, AKS, atau on-premise), ekosistem yang matang, dan kemampuan HPA yang kritis untuk efisiensi biaya TokoKita.

---

## 6. Evaluasi AWS Well-Architected Framework — Justifikasi Detail

### Pilar 1: Operational Excellence
**Desain Keputusan**: Semua service mengimplementasikan health check endpoint `/health` yang secara otomatis dimonitor oleh Kubernetes Liveness dan Readiness Probes.

**Justifikasi**: Tanpa health check yang tepat, Kubernetes tidak bisa membedakan antara "pod berjalan tapi crashed" dengan "pod berjalan dan sehat". Liveness Probe memastikan pod yang hang di-restart; Readiness Probe memastikan traffic baru tidak dikirim ke pod yang belum siap.

### Pilar 2: Security
**Desain Keputusan**: JWT RS256 dengan Private Key terisolasi di Auth Service; komunikasi internal via Docker network yang tidak terekspos ke internet.

**Justifikasi**: Mengikuti prinsip **Defense in Depth** — keamanan berlapis:
1. Layer 1: Nginx memfilter request format yang tidak valid
2. Layer 2: JWT memvalidasi identitas user
3. Layer 3: Internal network mengisolasi service-to-service calls

### Pilar 3: Reliability
**Desain Keputusan**: Circuit Breaker + PostgreSQL Replica + multiple Kubernetes replicas.

**Justifikasi**: Sistem dirancang untuk gagal dengan anggun (*fail gracefully*). Tidak ada Single Point of Failure:
- Gateway down → Kubernetes restart dalam detik (Liveness Probe)
- Order Service down → Circuit Breaker aktif, fallback response
- Primary DB down → Failover ke Replica

Target: **99.9% availability** (downtime maksimal 8.7 jam/tahun).

### Pilar 4: Performance Efficiency
**Desain Keputusan**: Nginx edge caching + JWT stateless + HPA.

**Justifikasi**: Performance dioptimalkan di setiap lapisan:
- **Network**: Edge cache memotong RTT untuk aset statis
- **Compute**: JWT stateless menghilangkan auth DB roundtrip
- **Scale**: HPA memastikan kapasitas selalu match dengan demand

### Pilar 5: Cost Optimization
**Desain Keputusan**: HPA dengan `minReplicas: 2` dan `maxReplicas: 15`.

**Justifikasi**: Model *pay-per-use*. Pada jam 3 pagi (trafik rendah), catalog service berjalan dengan 2 pod. Pada flash sale (trafik puncak), scale ke 15 pod. Perbedaan biaya: ~7× lebih hemat dibanding over-provisioning statis untuk kapasitas puncak.

### Pilar 6: Sustainability
**Desain Keputusan**: Node.js (async I/O) + Alpine images + auto-scaling.

**Justifikasi**: 
- **Node.js**: Model event-loop memungkinkan satu proses menangani ribuan concurrent connections → lebih sedikit server = lebih sedikit energi.
- **Alpine images**: Image 50MB vs 900MB → lebih cepat pull = lebih sedikit bandwidth + energi.
- **Auto-scaling**: Tidak ada idle resource yang membuang energi.

---

## 7. Kesimpulan

Arsitektur TokoKita dibangun di atas fondasi teoritis yang kuat:

1. **CAP Theorem** membimbing pemilihan database yang tepat per domain bisnis
2. **Kriptografi asimetris (RSA/RS256)** memastikan autentikasi yang aman dan skalabel
3. **Circuit Breaker** melindungi dari cascading failure di sistem terdistribusi
4. **Retry + Exponential Backoff** menangani transient faults dengan elegan
5. **Microservices + Docker + Kubernetes** memungkinkan pertumbuhan independen setiap domain

Setiap keputusan arsitektur adalah hasil dari analisis trade-off yang sadar, bukan sekadar mengikuti tren teknologi. Hasilnya adalah sistem yang mampu menangani lonjakan trafik 850% TokoKita dengan tetap menjaga keandalan, keamanan, dan efisiensi biaya.

---

## Referensi

1. Gilbert, S., & Lynch, N. (2002). *Brewer's conjecture and the feasibility of consistent, available, partition-tolerant web services*. ACM SIGACT News, 33(2), 51–59.
2. Brewer, E. A. (2000). *Towards robust distributed systems*. Proceedings of the 19th Annual ACM Symposium on Principles of Distributed Computing (PODC 2000).
3. Nygard, M. T. (2007). *Release It! Design and Deploy Production-Ready Software*. Pragmatic Bookshelf.
4. Fowler, M., & Sadalage, P. J. (2012). *NoSQL Distilled: A Brief Guide to the Emerging World of Polyglot Persistence*. Addison-Wesley.
5. IETF RFC 7519 — Jones, M., Bradley, J., & Sakimura, N. (2015). *JSON Web Token (JWT)*.
6. IETF RFC 6749 — Hardt, D. (2012). *The OAuth 2.0 Authorization Framework*.
7. NIST SP 800-57 Part 1 Rev. 5 — *Recommendation for Key Management*.
8. Newman, S. (2015). *Building Microservices: Designing Fine-Grained Systems*. O'Reilly Media.
9. Amazon Web Services. (2023). *AWS Well-Architected Framework Whitepaper*. AWS Documentation.
10. Burns, B., Grant, B., Oppenheimer, D., Brewer, E., & Wilkes, J. (2016). *Borg, Omega, and Kubernetes*. ACM Queue, 14(1).

---

*Dokumen ini merupakan output rubrik "Justifikasi & Analisis Ilmiah (25%)" untuk UAS Cloud Computing (SIP376), Universitas Airlangga. Lutfino Athallah Pratama — 434231075 — TI-C2.*
