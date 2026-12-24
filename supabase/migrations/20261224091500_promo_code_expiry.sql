-- Add optional expiration timestamp to promo_codes
ALTER TABLE public.promo_codes
  ADD COLUMN IF NOT EXISTS expires_at timestamptz NULL;

CREATE INDEX IF NOT EXISTS idx_promo_codes_expires_at
  ON public.promo_codes (expires_at)
  WHERE expires_at IS NOT NULL;
