/* AKREVA - Laporan: kelengkapan berkas rekam medis per DPJP
   Muat SETELAH laporan.js dan usia.js (sebelum notifikasi.js). */

// sisipkan tepat di atas "Indikator Pelayanan Rumah Sakit"
$("#s-ind").insertAdjacentHTML("beforebegin",
  sec("dpjp", "Status Kelengkapan Berkas Rekam Medis per DPJP",
    `<p class="geo-note" id="dpjp-note" style="margin:0 0 14px"></p>`));
$("#s-dpjp .rp-chart").style.height = "auto"; // tinggi diatur otomatis sesuai jumlah DPJP

function buildDpjp() {
  const P = db.patients.filter((p) => L.mon === "" || (p.masuk && new Date(p.masuk).getMonth() == L.mon));
  const T = {};
  P.forEach((p) => {
    const k = p.dpjp || "(DPJP belum dipilih)";
    const o = T[k] || (T[k] = { n: 0, ok: 0, sum: 0 });
    o.n++; o.sum += pctOf(p); if (isComplete(p)) o.ok++;
  });
  // urut: rata-rata kelengkapan terendah di atas, supaya yang perlu ditindaklanjuti terlihat dulu
  const list = Object.entries(T)
    .map(([nama, o]) => ({ nama, n: o.n, ok: o.ok, bad: o.n - o.ok, avg: Math.round(o.sum / o.n) }))
    .sort((a, b) => a.avg - b.avg || b.n - a.n);

  F("c-dpjp").parentElement.style.height = Math.max(260, list.length * 46 + 110) + "px";

  DATA.dpjp = {
    title: "Kelengkapan Pengisian Berkas Berdasarkan DPJP",
    head: ["DPJP", "Total Pasien", "Lengkap", "Tidak Lengkap", "Rata-rata Kelengkapan"],
    rows: list.map((d) => [d.nama, d.n, d.ok, d.bad, d.avg + "%"]),
    cfg: {
      type: "bar",
      data: {
        labels: list.map((d) => d.nama),
        datasets: [
          { label: "Lengkap", data: list.map((d) => d.ok), backgroundColor: "#10b981" },
          { label: "Tidak Lengkap", data: list.map((d) => d.bad), backgroundColor: "#f43f5e" },
        ],
      },
      options: {
        indexAxis: "y",
        scales: {
          x: { stacked: true, beginAtZero: true, ticks: { precision: 0 } },
          y: { stacked: true, ticks: { autoSkip: false } },
        },
      },
    },
  };
}

const _rlDpjp = renderLaporan;
renderLaporan = function () { buildDpjp(); _rlDpjp(); };