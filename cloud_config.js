/* AKREVA - Konfigurasi Cloud Database (Supabase)
   Isi SUPABASE_URL dan SUPABASE_ANON_KEY dari dashboard Supabase Anda
   (Project Settings -> API) agar website publik menyinkronkan data & PDF
   secara otomatis di semua perangkat.
   Jika masih kosong, aplikasi tetap berjalan memakai penyimpanan lokal browser. */
window.AKREVA_CLOUD = {
  SUPABASE_URL: "https://pqaiptzcnfrpqubukrcx.supabase.co",
  SUPABASE_ANON_KEY: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InBxYWlwdHpjbmZycHF1YnVrcmN4Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTYxMTY4NzcsImV4cCI6MjExMTY5Mjg3N30.7THUulocY5QfedBDkp8wYirYo1_nsX1xOxDUsFcR4GA",
  SYNC_INTERVAL_MS: 5000
};
