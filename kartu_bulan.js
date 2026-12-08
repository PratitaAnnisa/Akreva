/* AKREVA - Laporan: empat kartu statistik di atas ikut filter "Periode Bulan"
   Muat SETELAH laporan.js, usia.js, dan dpjp_laporan.js (sebelum notifikasi.js). */

// Sama seperti renderStats() di laporan.js, tetapi hanya menghitung pasien pada bulan yang dipilih
renderStats = function () {
  const P = db.patients.filter((p) => L.mon === "" || (p.masuk && new Date(p.masuk).getMonth() == L.mon));
  const total = P.length;
  const umum = P.filter((p) => p.jaminan === "Umum").length;
  const bpjs = P.filter((p) => /bpjs|asuransi/i.test(p.jaminan || "")).length;
  const avg = total ? Math.round(P.reduce((a, p) => a + pctOf(p), 0) / total) : 0;
  F("stTotal").textContent = total;
  F("stOk").textContent = umum;
  F("stBad").textContent = bpjs;
  F("stAvg").textContent = avg + "%";
};

// Setiap grafik Laporan digambar ulang (ganti bulan, Refresh, data berubah), kartu ikut diperbarui
const _rlKartu = renderLaporan;
renderLaporan = function () { _rlKartu(); renderStats(); };