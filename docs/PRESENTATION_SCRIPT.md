# Naskah Video Presentasi TokoKita (7–12 Menit)

> **Nama**: Lutfino Athallah Pratama | **NIM**: 434231075 | **Kelas**: TI-C2  
> **Catatan**: Rekam wajah menggunakan webcam. Share screen yang menampilkan Blueprint atau Terminal.  
> **Estimasi Durasi**: ~9–10 menit jika diikuti sesuai panduan waktu.

---

## PERSIAPAN SEBELUM REKAM

**Buka dua terminal:**
- **Terminal 1**: Jalankan `docker-compose up --build` — biarkan berjalan, tampilkan log-nya
- **Terminal 2**: Siapkan untuk perintah `curl`

**Buka di browser/tab terpisah:**
- File `docs/BLUEPRINT.md` (render di VS Code Preview atau browser)

---

## BAGIAN 1 — Pembukaan & Skenario (± 1 Menit)

*(Tampilkan: Judul presentasi / slide pembuka / nama Anda di layar)*

> "Halo, saya **Lutfino Athallah Pratama**, NIM **434231075**, kelas **TI-C2**.
>
> Pada presentasi ini, saya akan memaparkan cetak biru arsitektur cloud untuk **TokoKita** — sebuah *marketplace* UMKM Indonesia yang dalam enam bulan terakhir mengalami **lonjakan trafik 850%** setelah kampanye viral 'Bangga Buatan Indonesia'.
>
> Arsitektur monolith lama tidak mampu menangani beban ini dan menyebabkan *downtime* berulang. Sebagai Lead Cloud Architect, tugas saya adalah merancang ulang sistem ini menjadi arsitektur *Cloud-Native* yang tangguh, aman, dan efisien.
>
> Rancangan ini mencakup 6 komponen wajib, dievaluasi menggunakan AWS Well-Architected Framework."

---

## BAGIAN 2 — CDN & Static Content Hosting (± 1 Menit)

*(Tampilkan: Bagian Komponen 1 di Blueprint — diagram sequence CDN)*

> "Komponen pertama: **CDN dan pengelolaan konten statis**.
>
> Gambar produk UMKM mendominasi 70–80% bandwidth TokoKita. Untuk mengatasi ini, saya menempatkan lapisan **Nginx** sebagai *Edge Layer* yang menyimulasikan Content Delivery Network.
>
> Cara kerjanya: request pertama dari user diteruskan ke server (*Cache MISS*). Nginx menyimpan hasilnya. Request berikutnya langsung dilayani dari cache (*Cache HIT*) — tanpa menyentuh server sama sekali.
>
> Saya mengkonfigurasi `Cache-Control: public, max-age=31536000, immutable` — artinya gambar di-cache selama satu tahun. Header `X-Cache-Status` yang saya tambahkan memungkinkan kita melihat apakah response berasal dari cache atau server asli.
>
> Dampaknya: latensi turun dari ~200ms ke ~5ms. Beban server turun hingga 90% untuk konten statis."

---

## BAGIAN 3 — Stateless Login & Manajemen Sesi (± 1.5 Menit)

*(Tampilkan: Diagram Sequence Auth Flow di Blueprint)*

> "Komponen kedua: **Stateless Login dengan JWT RS256**.
>
> Pada arsitektur sesi tradisional, server menyimpan state sesi di database — ini menciptakan bottleneck dan single point of failure. Saya menggantinya dengan **JSON Web Token** menggunakan algoritma asimetris **RS256**.
>
> Konsepnya: Auth Service memiliki **Private Key** — digunakan untuk *menandatangani* token. API Gateway memiliki **Public Key** — digunakan untuk *memverifikasi* token secara lokal.
>
> Alurnya: User login → Auth Service generate JWT → User kirim JWT di setiap request → Gateway verifikasi langsung menggunakan Public Key — **tanpa network call ke Auth Service!** Inilah esensi Stateless.
>
> Sekarang saya demonstrasikan:"

*(Buka Terminal 2)*

```bash
# Langkah 1: Login dan dapatkan JWT
curl -X POST http://localhost:3000/api/login \
  -H "Content-Type: application/json" \
  -d '{"username":"lutfino","password":"password"}'
```

> "Kita mendapat token JWT. Sekarang gunakan token ini untuk request terproteksi:"

```bash
# Langkah 2: Akses endpoint terproteksi dengan JWT
curl http://localhost:3000/api/orders \
  -H "Authorization: Bearer <TOKEN_DARI_LANGKAH_1>"
```

> "Berhasil! Dan jika kita tidak menyertakan token:"

```bash
curl http://localhost:3000/api/orders
# Output: 401 Unauthorized
```

> "Sistem menolak request tanpa token yang valid."

---

## BAGIAN 4 — Manajemen Data & CAP Theorem (± 1.5 Menit)

*(Tampilkan: Bagian Komponen 3 di Blueprint — diagram Polyglot Persistence)*

> "Komponen ketiga: **Manajemen Data berbasis CAP Theorem**.
>
> CAP Theorem menyatakan bahwa sistem terdistribusi hanya bisa menjamin dua dari tiga: *Consistency*, *Availability*, dan *Partition Tolerance*. Karena Partition Tolerance tidak bisa dihindari di dunia nyata, kita harus memilih antara Consistency atau Availability.
>
> Saya menerapkan strategi **Polyglot Persistence** — database yang berbeda untuk kebutuhan yang berbeda:
>
> **Pertama, Order Service menggunakan PostgreSQL dengan Replikasi Primary-Replica.** Ini adalah sistem **CP** — mengutamakan konsistensi. Data transaksi finansial tidak boleh inkonsisten. Jika node Primary gagal, Replica siap mengambil alih. Write hanya ke Primary, read bisa dari Replica untuk skalabilitas.
>
> **Kedua, Catalog Service menggunakan MongoDB dengan Sharding.** Ini adalah sistem **AP** — mengutamakan ketersediaan. Data produk boleh sedikit stale beberapa ratus milidetik — yang penting layanan browsing tetap hidup. Data dipartisi berdasarkan kategori ke shard berbeda di lokasi berbeda."

*(Tunjukkan data catalog yang kembali)*

```bash
curl http://localhost:3000/api/catalog
# Lihat respons dengan "consistencyModel": "EVENTUAL_CONSISTENCY"
```

---

## BAGIAN 5 — Resiliency Patterns — DEMO UTAMA (± 2.5 Menit)

*(Tampilkan: Diagram State Circuit Breaker di Blueprint + Terminal 1)*

> "Komponen keempat — dan ini yang paling menarik untuk didemonstrasikan: **Resiliency Patterns**.
>
> Saya mengimplementasikan **dua pattern** sekaligus:
>
> **Circuit Breaker** di API Gateway untuk proteksi dari *cascading failure*. Bayangkan Order Service down — tanpa Circuit Breaker, semua request akan *hang* menunggu timeout, membebani seluruh sistem. Dengan Circuit Breaker, setelah threshold error terlampaui, semua request langsung mendapat *fallback response* dalam hitungan milidetik.
>
> **Retry Pattern + Exponential Backoff** di Catalog Service untuk menangani gangguan sementara pada koneksi database. Jika gagal, sistem coba lagi: tunggu 500ms, lalu 1000ms, lalu 2000ms — sebelum menyerah.
>
> Mari kita lihat Circuit Breaker beraksi:"

*(Terminal 1 terlihat — sistem running normal)*

> "Sistem sedang berjalan normal — Circuit Breaker dalam state CLOSED:"

```bash
# Di Terminal 2 — Normal request
curl http://localhost:3000/api/orders -H "Authorization: Bearer <TOKEN>"
# Output normal: data pesanan
```

> "Sekarang saya aktifkan chaos mode — simulasi Order Service gagal:"

```bash
curl -X POST http://localhost:3000/api/chaos/orders/toggle
```

> "Perhatikan Terminal 1. Sekarang kita tembak request berulang:"

```bash
# Ulangi beberapa kali — saksikan Circuit Breaker bekerja!
curl http://localhost:3000/api/orders -H "Authorization: Bearer <TOKEN>"
curl http://localhost:3000/api/orders -H "Authorization: Bearer <TOKEN>"
curl http://localhost:3000/api/orders -H "Authorization: Bearer <TOKEN>"
```

> "Di Terminal 1, kita lihat log: '🔴 CIRCUIT BREAKER IS OPEN'. Gateway tidak lagi meneruskan request ke Order Service — langsung kembalikan fallback response. Ini mencegah cascading failure ke seluruh sistem!
>
> Sekarang cek state Circuit Breaker:"

```bash
curl http://localhost:3000/api/circuit-state
```

> "Tunggu sekitar 10 detik — Circuit Breaker pindah ke HALF-OPEN, mengirim probe request. Sekarang matikan chaos mode:"

```bash
curl -X POST http://localhost:3000/api/chaos/orders/toggle
```

> "Dan lihat Terminal 1: '🟢 CIRCUIT BREAKER IS CLOSED' — sistem pulih otomatis!"

---

## BAGIAN 6 — Arsitektur Cloud-Native (± 1 Menit)

*(Tampilkan: docker-compose.yml atau k8s/ folder di VS Code)*

> "Komponen kelima: **Arsitektur Cloud-Native**.
>
> Seluruh sistem ini menggunakan tiga pilar Cloud-Native:
>
> **Microservices** — Monolith dipecah menjadi empat layanan independen: API Gateway, Auth Service, Order Service, dan Catalog Service. Setiap service memiliki domain yang jelas dan bisa di-deploy, di-scale, dan di-update secara independen.
>
> **Docker** — Setiap service dikemas dalam container menggunakan image Alpine yang ringan (~50MB vs 900MB image standar). File `docker-compose.yml` memungkinkan menjalankan seluruh platform dengan satu perintah.
>
> **Kubernetes** — Manifest K8s yang saya siapkan di folder `/k8s` mencakup: `Deployment` untuk declarative state management, `Service` untuk service discovery, `HPA` untuk auto-scaling berdasarkan CPU dan memory, serta Liveness dan Readiness Probes untuk self-healing otomatis.
>
> Dengan HPA, saat trafik melonjak pada flash sale, Catalog Service bisa scale dari 2 pod ke 15 pod secara otomatis — dan kembali ke 2 pod saat sepi. Ini yang membuat biaya efisien."

---

## BAGIAN 7 — AWS Well-Architected Framework & Penutup (± 1 Menit)

*(Tampilkan: Bagian Komponen 6 di Blueprint — tabel 6 pilar)*

> "Komponen keenam: **Evaluasi AWS Well-Architected Framework**.
>
> Arsitektur TokoKita dinilai memenuhi keenam pilar:
>
> Satu, **Operational Excellence** — health check endpoint di setiap service, dimonitor Kubernetes Probes secara otomatis.
>
> Dua, **Security** — JWT RS256 dengan Private Key terisolasi di Auth Service. Komunikasi internal via jaringan Docker yang tidak terekspos ke internet.
>
> Tiga, **Reliability** — Circuit Breaker, replikasi database PostgreSQL, dan multi-replica Kubernetes memastikan tidak ada single point of failure.
>
> Empat, **Performance Efficiency** — Nginx edge cache mengurangi latensi 40×. JWT stateless menghilangkan auth network roundtrip.
>
> Lima, **Cost Optimization** — HPA memastikan resource digunakan sesuai kebutuhan aktual, bukan over-provisioned.
>
> Enam, **Sustainability** — Node.js asynchronous dan auto-scaling mengurangi pemborosan energi komputasi.
>
> ---
>
> Demikian presentasi cetak biru arsitektur cloud **TokoKita**. Dari CDN edge caching, stateless JWT authentication, polyglot persistence berbasis CAP Theorem, dual resiliency patterns, hingga full Kubernetes orchestration — semuanya dirancang untuk menjawab tantangan lonjakan trafik dengan cara yang scalable, aman, dan cost-efficient.
>
> Terima kasih. Saya Lutfino Athallah Pratama, NIM 434231075."

---

## CHECKLIST SEBELUM SUBMIT

- [ ] Video durasi 7–12 menit ✓
- [ ] Wajah terlihat di webcam ✓  
- [ ] Semua 6 komponen dibahas ✓
- [ ] Demo Circuit Breaker dilakukan ✓
- [ ] Demo JWT login dilakukan ✓
- [ ] Diagram Blueprint terlihat di layar ✓
- [ ] Upload ke YouTube (Unlisted/Public) atau Google Drive ✓
- [ ] Link video ditempel di BLUEPRINT.md sebelum export PDF ✓
- [ ] Cek file bisa dibuka di mode incognito ✓
