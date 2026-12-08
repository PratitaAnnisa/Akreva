# Panduan Publikasi & Sinkronisasi Cloud AKREVA

Website ini sudah dilengkapi sinkronisasi cloud (**Supabase**) sehingga:
- Bisa di-hosting publik secara statis (GitHub Pages / Netlify / Vercel).
- Hanya pengguna yang tahu **username & kata sandi** (`admin` / `admin123` atau akun aktif dari Manajemen Pengguna) yang bisa masuk.
- Data pasien, berkas PDF, daftar dokter, manajemen pengguna, log aktivitas, dan profil RS **otomatis selaras antar semua perangkat**.

---

## Langkah 1 — Siapkan Database Cloud Gratis (Supabase)

1. Buka [https://supabase.com](https://supabase.com) dan masuk (bisa pakai akun GitHub).
2. Klik **New Project**, isi nama proyek (misal `akreva-db`), buat password database, pilih region terdekat (misal **Singapore**), lalu tunggu ~1 menit hingga proyek aktif.
3. Di menu kiri, buka **SQL Editor** → **New query**.
4. Salin seluruh isi file [supabase_setup.sql](supabase_setup.sql), tempel ke SQL Editor, lalu klik **Run**.
5. Buka **Project Settings** (ikon gerigi di kiri bawah) → **API** (atau **Data API** / **API Keys**):
   - Salin **Project URL** (contoh: `https://abcdefghijkl.supabase.co`).
   - Salin **anon / public key**.
6. Buka file [cloud_config.js](cloud_config.js) di folder project ini, lalu isi:
   ```js
   window.AKREVA_CLOUD = {
     SUPABASE_URL: "https://PROJECT-ANDA.supabase.co",
     SUPABASE_ANON_KEY: "ISI_ANON_KEY_ANDA_DI_SINI",
     SYNC_INTERVAL_MS: 5000
   };
   ```

---

## Langkah 2 — Publish Website ke Publik (Gratis)

Pilih salah satu cara berikut:

### Opsi A: GitHub Pages
1. Upload seluruh folder project ini (termasuk `cloud_config.js` yang sudah diisi) ke repository GitHub Anda.
2. Buka **Settings → Pages → Build and deployment → Source: Deploy from a branch** (`main` / `/ (root)`), lalu **Save**.
3. Tunggu 1–2 menit; website Anda langsung online di `https://username.github.io/nama-repo/`.

### Opsi B: Netlify / Vercel
- **Netlify Drop**: buka [https://app.netlify.com/drop](https://app.netlify.com/drop) lalu drag & drop folder project ini untuk langsung mendapatkan link HTTPS publik.
- **Vercel**: hubungkan repo GitHub Anda di [https://vercel.com](https://vercel.com) (framework preset: **Other**, tanpa build command) lalu klik **Deploy**.

---

## Catatan Pengujian Sinkronisasi
1. Buka link website publik di **Perangkat A** (misal laptop), login dengan `admin` / `admin123`.
2. Tambahkan atau edit data pasien (atau unggah berkas PDF).
3. Buka link website yang sama di **Perangkat B** (misal HP atau browser Incognito), login dengan `admin` / `admin123`.
4. Data pasien, log aktivitas, dan preview berkas PDF akan langsung selaras secara otomatis.
