-- =====================================================
-- AKREVA - Setup Database & Storage Supabase (jalankan sekali di SQL Editor)
-- =====================================================

-- 1. Tabel utama untuk sinkronisasi data pasien, pengguna, dokter, log, profil RS, dan notifikasi
CREATE TABLE IF NOT EXISTS public.akreva_sync (
  id TEXT PRIMARY KEY,
  data JSONB NOT NULL DEFAULT '{}'::jsonb,
  rev BIGINT NOT NULL DEFAULT 1,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.akreva_sync ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "akreva_sync_public_access" ON public.akreva_sync;
CREATE POLICY "akreva_sync_public_access"
  ON public.akreva_sync
  FOR ALL
  TO anon, authenticated
  USING (true)
  WITH CHECK (true);

-- Aktifkan Realtime agar perubahan di 1 device langsung muncul di device lain
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'akreva_sync'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.akreva_sync;
  END IF;
END $$;

-- 2. Bucket penyimpanan berkas PDF rekam medis (maksimal 10 MB per berkas)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('akreva-files', 'akreva-files', false, 10485760, ARRAY['application/pdf'])
ON CONFLICT (id) DO UPDATE
SET file_size_limit = 10485760,
    allowed_mime_types = ARRAY['application/pdf'];

DROP POLICY IF EXISTS "akreva_files_public_access" ON storage.objects;
CREATE POLICY "akreva_files_public_access"
  ON storage.objects
  FOR ALL
  TO anon, authenticated
  USING (bucket_id = 'akreva-files')
  WITH CHECK (bucket_id = 'akreva-files');
