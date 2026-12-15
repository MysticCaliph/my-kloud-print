-- Promo / Redeem Codes with Percentage Discount & Per-Account Usage Limits
CREATE TABLE IF NOT EXISTS public.promo_codes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE,
  discount_percent integer NOT NULL CHECK (discount_percent >= 1 AND discount_percent <= 100),
  -- NULL = unlimited uses per account; 1, 5, or any positive integer = max redemptions per account
  max_uses_per_user integer NULL CHECK (max_uses_per_user IS NULL OR max_uses_per_user >= 1),
  is_active boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.promo_code_redemptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  promo_code_id uuid NOT NULL REFERENCES public.promo_codes(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  print_job_id uuid REFERENCES public.print_jobs(id) ON DELETE SET NULL,
  discount_poisha bigint NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_promo_code_redemptions_code_user
  ON public.promo_code_redemptions (promo_code_id, user_id);

CREATE INDEX IF NOT EXISTS idx_promo_code_redemptions_user
  ON public.promo_code_redemptions (user_id);

-- Track applied promo code and discount on print_jobs
ALTER TABLE public.print_jobs
  ADD COLUMN IF NOT EXISTS promo_code text NULL,
  ADD COLUMN IF NOT EXISTS discount_percent integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS discount_poisha bigint NOT NULL DEFAULT 0;

-- Enable RLS
ALTER TABLE public.promo_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.promo_code_redemptions ENABLE ROW LEVEL SECURITY;

-- Operators & admins manage promo codes
DROP POLICY IF EXISTS "Operators manage promo codes" ON public.promo_codes;
CREATE POLICY "Operators manage promo codes"
  ON public.promo_codes
  FOR ALL
  TO authenticated
  USING (public.is_operator())
  WITH CHECK (public.is_operator());

-- Operators view all redemptions; customers can only view their own redemptions
DROP POLICY IF EXISTS "View promo redemptions" ON public.promo_code_redemptions;
CREATE POLICY "View promo redemptions"
  ON public.promo_code_redemptions
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id OR public.is_operator());
