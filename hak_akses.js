/* =====================================================
   AKREVA - Hak akses per peran
   Muat PALING AKHIR, tepat SEBELUM notifikasi.js.
   Ubah aturan di tabel IZIN di bawah ini saja.
   ===================================================== */
(function () {
  // halaman : halaman yang boleh dibuka (beranda, audit, laporan, pengguna)
  // tambah  : boleh Tambah Pasien / Tambah Kunjungan / Import CSV
  // hapus   : boleh menghapus pasien
  // edit    : "penuh"  = semua isian + berkas boleh diubah
  //           "berkas" = hanya berkas yang boleh diubah (diagnosis, kode ICD, dan isian lain dikunci)
  //           "kode"   = diagnosis + kode ICD + berkas boleh diubah (isian lain dikunci)
  //           "tanpakode" = semua boleh diubah KECUALI diagnosis dan kode ICD
  //           "lihat"  = hanya melihat (tidak ada yang bisa diubah)
  // ubah    : (opsional) isian tambahan yang boleh diubah pada mode "berkas"/"kode"/"lihat"
  //           fKondisi = kondisi pulang, fMasuk/fKeluar = tanggal masuk/keluar, fDpjp = DPJP
  // email   : boleh memakai tombol Kirim Email ke DPJP
  const SEMUA = ["beranda", "audit", "laporan"];
  const IZIN = {
    "Admin":         { halaman: [...SEMUA, "pengguna"], tambah: false, hapus: false, edit: "lihat",  email: false },
    "Dokter":        { halaman: SEMUA,                  tambah: false, hapus: false, edit: "penuh",  email: false },
    "Coder":         { halaman: SEMUA,                  tambah: false, hapus: false, edit: "kode",   email: true },
    "Perekam Medis": { halaman: SEMUA,                  tambah: true,  hapus: true,  edit: "penuh",  email: true },
    "Perawat":       { halaman: SEMUA,                  tambah: false, hapus: false, edit: "berkas", email: true, ubah: ["fKondisi", "fMasuk", "fKeluar", "fDpjp"] },
  };
  const s = Auth.user(); if (!s) return;
  const z = IZIN[s.peran] || { halaman: ["audit"], tambah: false, hapus: false, edit: "lihat", email: false }; // peran tak dikenal = hanya lihat
  const tolak = (t) => toast(t || "Anda tidak memiliki izin untuk tindakan ini");

  /* ---------- 1. Menu & halaman ---------- */
  $$(".nav-link").forEach((a) => (a.hidden = !z.halaman.includes(a.dataset.page)));
  F("userBtn").hidden = !z.halaman.includes("pengguna");
  const _showPage = showPage;
  showPage = function (n) {
    if (n !== "pengaturan" && !z.halaman.includes(n)) { // Pengaturan boleh dibuka semua peran
      if (n === "pengguna") tolak("Hanya Administrator yang dapat membuka Manajemen Pengguna"); n = z.halaman[0]; }
    return _showPage(n);
  };
  if (!z.halaman.includes("beranda")) showPage("audit"); // halaman awal bawaan adalah Beranda

  /* ---------- 2. Tombol tambah / import / hapus ---------- */
  if (!z.tambah) { F("addBtn").hidden = true; F("importBtn").hidden = true; }
  const rm = (a) => rowMenu.querySelector(`[data-act="${a}"]`);
  if (!z.tambah && rm("kunjungan")) rm("kunjungan").hidden = true;
  if (!z.hapus && rm("hapus")) rm("hapus").hidden = true;
  if (rm("edit")) rm("edit").textContent = z.edit === "lihat" ? "Lihat Detail" : z.edit === "berkas" ? "Cek Berkas" : z.edit === "kode" ? "Edit" : rm("edit").textContent;
  if (!z.email) F("btnEmail").hidden = true;

  // pengaman kedua: kalau fungsi terpanggil dari tempat lain, tetap ditolak
  const _add = openAdd, _visit = openVisit, _del = askDeletePatient;
  openAdd = function () { if (!z.tambah) return tolak(); aktifkanForm(); return _add.apply(this, arguments); };
  openVisit = function () { if (!z.tambah) return tolak(); aktifkanForm(); return _visit.apply(this, arguments); };
  askDeletePatient = function () { if (!z.hapus) return tolak(); return _del.apply(this, arguments); };

  /* ---------- 3. Form pasien: kunci sesuai peran ---------- */
  const ctrls = () => $$("#formPasien input, #formPasien select, #formPasien textarea").filter((x) => x.id !== "docFile");
  function aktifkanForm() {
    ctrls().forEach((x) => (x.disabled = false));
    F("docList").classList.remove("ro");
    $$('#formPasien [type="submit"]').forEach((b) => (b.hidden = false));
  }
  const _edit = openEdit;
  openEdit = function () {
    aktifkanForm();
    const r = _edit.apply(this, arguments);
    const KODE = ["fDiag", "fIcd"];
    if (z.edit === "tanpakode") {
      ctrls().forEach((x) => (x.disabled = KODE.includes(x.id)));   // hanya diagnosis + kode ICD yang dikunci
      F("pasienSub").textContent = "Diagnosis dan kode ICD dikunci (hanya Coder/Dokter yang dapat mengubahnya)";
    } else if (z.edit !== "penuh") {
      const BOLEH = [...(z.edit === "kode" ? KODE : []), ...(z.edit === "lihat" ? [] : z.ubah || [])];
      ctrls().forEach((x) => (x.disabled = !BOLEH.includes(x.id)));   // kunci semua, kecuali isian yang diizinkan
      if (z.edit === "lihat") {
        F("docList").classList.add("ro");                    // berkas juga dikunci (Preview tetap boleh)
        $$('#formPasien [type="submit"]').forEach((b) => (b.hidden = true));
        F("pasienTitle").textContent = "Rekam Medis Pasien";
        F("pasienSub").textContent = "Anda tidak dapat mengubah data pasien.";
      } else if (z.edit === "kode") {
        F("pasienTitle").textContent = "Rekam Medis Pasien";
        F("pasienSub").textContent = "";
      } else {
        F("pasienTitle").textContent = "Rekam Medis Pasien";
        F("pasienSub").textContent = "";
      }
    }
    return r;
  };
  // klik/ubah pada daftar berkas diblokir di tahap capture (sebelum handler lain), kecuali tombol Preview
  if (z.edit === "lihat") {
    const blok = (e) => {
      if (e.target.closest("[data-preview]")) return;
      if (e.target.closest("[data-val], .doc-x, .doc-chk, [data-upload]")) { e.stopImmediatePropagation(); e.preventDefault(); }
    };
    F("docList").addEventListener("click", blok, true);
    F("docList").addEventListener("change", blok, true);
    F("formPasien").addEventListener("submit", (e) => { e.stopImmediatePropagation(); e.preventDefault(); }, true);
  }
  // tanpa izin penuh, daftar riwayat kunjungan tidak boleh membuka form tambah kunjungan
  if (!z.tambah) { F("visitList").addEventListener("click", (e) => { if (e.target.closest("#visitAdd")) e.stopImmediatePropagation(); }, true); }

  /* ---------- 4. Gaya ---------- */
  document.head.insertAdjacentHTML("beforeend", `<style>
    #docList.ro .doc-chk,#docList.ro .doc-x,#docList.ro .seg,#docList.ro [data-upload]{pointer-events:none;opacity:.55}
    #formPasien :disabled{cursor:not-allowed;opacity:.8}
    ${z.tambah ? "" : "#visitAdd{display:none!important}"}
  </style>`);
})();