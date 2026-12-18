-- 1. Add slides_per_page (N-up layout: 1, 2, 4, or 6 slides per printed page) to print_jobs
ALTER TABLE public.print_jobs
  ADD COLUMN IF NOT EXISTS slides_per_page integer NOT NULL DEFAULT 1;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'print_jobs_slides_per_page_check'
      AND conrelid = 'public.print_jobs'::regclass
  ) THEN
    ALTER TABLE public.print_jobs
      ADD CONSTRAINT print_jobs_slides_per_page_check
      CHECK (slides_per_page IN (1, 2, 4, 6));
  END IF;
END $$;

-- 2. Atomic RPC for Admin/Operator Order Editing with Automatic Wallet Difference Adjustment
-- Locked exclusively to service_role (called by /api/admin/edit-order after operator verification).
CREATE OR REPLACE FUNCTION public.admin_edit_print_job(
  p_job_id uuid,
  p_total_pages integer,
  p_paper_size text,
  p_print_side text,
  p_slides_per_page integer,
  p_copies integer,
  p_delivery_option text,
  p_delivery_address text,
  p_delivery_notes text,
  p_discount_percent integer,
  p_discount_poisha bigint,
  p_total_cost_poisha bigint
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_user_id uuid;
  v_old_cost_poisha bigint;
  v_current_status text;
  v_delta_poisha bigint;
  v_wallet_id uuid;
  v_balance_poisha bigint;
BEGIN
  -- Lock target print_jobs row
  SELECT user_id, total_cost_poisha, status
  INTO v_user_id, v_old_cost_poisha, v_current_status
  FROM public.print_jobs
  WHERE id = p_job_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Print job not found.';
  END IF;

  IF LOWER(COALESCE(v_current_status, '')) IN ('cancelled', 'canceled') THEN
    RAISE EXCEPTION 'Cannot edit a cancelled print job.';
  END IF;

  v_old_cost_poisha := COALESCE(v_old_cost_poisha, 0);
  v_delta_poisha := p_total_cost_poisha - v_old_cost_poisha;

  -- Adjust customer wallet atomically if order cost changed
  IF v_user_id IS NOT NULL AND v_delta_poisha <> 0 THEN
    SELECT id, balance_poisha
    INTO v_wallet_id, v_balance_poisha
    FROM public.wallets
    WHERE user_id = v_user_id
    FOR UPDATE;

    IF v_wallet_id IS NULL THEN
      RAISE EXCEPTION 'Customer wallet not found.';
    END IF;

    IF v_delta_poisha > 0 THEN
      IF v_balance_poisha < v_delta_poisha THEN
        RAISE EXCEPTION 'Insufficient customer wallet balance. Available: ৳%, additional required: ৳%.',
          to_char(v_balance_poisha::numeric / 100.0, 'FM999999990.00'),
          to_char(v_delta_poisha::numeric / 100.0, 'FM999999990.00');
      END IF;

      UPDATE public.wallets
      SET balance_poisha = balance_poisha - v_delta_poisha,
          updated_at = NOW()
      WHERE id = v_wallet_id;

      INSERT INTO public.wallet_ledger (wallet_id, transaction_type, amount_poisha, status)
      VALUES (v_wallet_id, 'DEBIT_ORDER_EDIT', v_delta_poisha, 'COMPLETED');
    ELSE
      UPDATE public.wallets
      SET balance_poisha = balance_poisha + ABS(v_delta_poisha),
          updated_at = NOW()
      WHERE id = v_wallet_id;

      INSERT INTO public.wallet_ledger (wallet_id, transaction_type, amount_poisha, status)
      VALUES (v_wallet_id, 'CREDIT_ORDER_EDIT', ABS(v_delta_poisha), 'COMPLETED');
    END IF;
  END IF;

  -- Persist updated print job values
  UPDATE public.print_jobs
  SET total_pages = p_total_pages,
      paper_size = p_paper_size,
      print_side = p_print_side,
      slides_per_page = p_slides_per_page,
      copies = p_copies,
      delivery_option = p_delivery_option,
      delivery_address = NULLIF(TRIM(COALESCE(p_delivery_address, '')), ''),
      delivery_notes = NULLIF(TRIM(COALESCE(p_delivery_notes, '')), ''),
      discount_percent = p_discount_percent,
      discount_poisha = p_discount_poisha,
      total_cost_poisha = p_total_cost_poisha,
      updated_at = NOW()
  WHERE id = p_job_id;

  RETURN jsonb_build_object(
    'old_total_poisha', v_old_cost_poisha,
    'new_total_poisha', p_total_cost_poisha,
    'delta_poisha', v_delta_poisha,
    'user_id', v_user_id
  );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.admin_edit_print_job(
  uuid, integer, text, text, integer, integer, text, text, text, integer, bigint, bigint
) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.admin_edit_print_job(
  uuid, integer, text, text, integer, integer, text, text, text, integer, bigint, bigint
) TO service_role, postgres;
