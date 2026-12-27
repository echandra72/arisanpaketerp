-- 009_add_consumer_coordinates.sql
-- Tambah kolom koordinat geografis (latitude & longitude, WGS84) pada profil konsumen

ALTER TABLE public.consumers
  ADD COLUMN IF NOT EXISTS latitude DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS longitude DOUBLE PRECISION;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'chk_consumers_latitude_range'
      AND conrelid = 'public.consumers'::regclass
  ) THEN
    ALTER TABLE public.consumers
      ADD CONSTRAINT chk_consumers_latitude_range
      CHECK (latitude IS NULL OR (latitude >= -90 AND latitude <= 90));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'chk_consumers_longitude_range'
      AND conrelid = 'public.consumers'::regclass
  ) THEN
    ALTER TABLE public.consumers
      ADD CONSTRAINT chk_consumers_longitude_range
      CHECK (longitude IS NULL OR (longitude >= -180 AND longitude <= 180));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'chk_consumers_coords_pair'
      AND conrelid = 'public.consumers'::regclass
  ) THEN
    ALTER TABLE public.consumers
      ADD CONSTRAINT chk_consumers_coords_pair
      CHECK ((latitude IS NULL) = (longitude IS NULL));
  END IF;
END $$;

COMMENT ON COLUMN public.consumers.latitude IS 'Koordinat lintang lokasi konsumen (WGS84, -90 s/d 90)';
COMMENT ON COLUMN public.consumers.longitude IS 'Koordinat bujur lokasi konsumen (WGS84, -180 s/d 180)';
