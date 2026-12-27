-- 1. Add flat admin cashback/discount tracking to print_jobs
ALTER TABLE public.print_jobs
  ADD COLUMN IF NOT EXISTS admin_discount_poisha bigint NOT NULL DEFAULT 0 CHECK (admin_discount_poisha >= 0),
  ADD COLUMN IF NOT EXISTS admin_discount_label text NULL;

-- 2. Replace admin_edit_print_job RPC with support for flat cashback/off, stamp text edits,
-- optional order acceptance status update, atomic wallet refund/deduction, and customer notification.
DROP FUNCTION IF EXISTS public.admin_edit_print_job(
  uuid, integer, text, text, integer, integer, text, text, text, integer, bigint, bigint
);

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
  p_total_cost_poisha bigint,
  p_customer_name text DEFAULT NULL,
  p_customer_phone text DEFAULT NULL,
  p_admin_discount_poisha bigint DEFAULT 0,
  p_admin_discount_label text DEFAULT NULL,
  p_new_status text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_user_id uuid;
  v_token text;
  v_old_cost_poisha bigint;
  v_old_admin_discount_poisha bigint;
  v_current_status text;
  v_delta_poisha bigint;
  v_wallet_id uuid;
  v_balance_poisha bigint;
  v_safe_admin_discount bigint := GREATEST(0, COALESCE(p_admin_discount_poisha, 0));
  v_safe_total_cost bigint := GREATEST(0, COALESCE(p_total_cost_poisha, 0));
  v_ledger_type text;
  v_refund_label text;
  v_target_status text := NULLIF(TRIM(COALESCE(p_new_status, '')), '');
BEGIN
  -- Lock target print_jobs row
  SELECT user_id, token, total_cost_poisha, COALESCE(admin_discount_poisha, 0), status
  INTO v_user_id, v_token, v_old_cost_poisha, v_old_admin_discount_poisha, v_current_status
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
  v_delta_poisha := v_safe_total_cost - v_old_cost_poisha;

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

      v_ledger_type := CASE
        WHEN v_safe_admin_discount > v_old_admin_discount_poisha THEN 'CREDIT_CASHBACK'
        ELSE 'CREDIT_ORDER_EDIT'
      END;

      INSERT INTO public.wallet_ledger (wallet_id, transaction_type, amount_poisha, status)
      VALUES (v_wallet_id, v_ledger_type, ABS(v_delta_poisha), 'COMPLETED');

      -- Notify customer that cashback / discount refund was credited to their wallet
      v_refund_label := COALESCE(NULLIF(TRIM(COALESCE(p_admin_discount_label, '')), ''), 'Cashback / Order Discount');
      BEGIN
        INSERT INTO public.notifications (user_id, title, message, type, is_read)
        VALUES (
          v_user_id,
          'Cashback Credited (' || COALESCE(v_token, '') || ')',
          '৳' || to_char(ABS(v_delta_poisha)::numeric / 100.0, 'FM999999990.00') ||
          ' (' || v_refund_label || ') has been sent back to your PrintKloud wallet for order ' ||
          COALESCE(v_token, '') || '.',
          'WALLET_CASHBACK',
          false
        );
      EXCEPTION
        WHEN OTHERS THEN
          NULL;
      END;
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
      customer_name = COALESCE(NULLIF(TRIM(COALESCE(p_customer_name, '')), ''), customer_name),
      customer_phone = COALESCE(NULLIF(TRIM(COALESCE(p_customer_phone, '')), ''), customer_phone),
      discount_percent = p_discount_percent,
      discount_poisha = p_discount_poisha,
      admin_discount_poisha = v_safe_admin_discount,
      admin_discount_label = CASE
        WHEN v_safe_admin_discount > 0 THEN NULLIF(TRIM(COALESCE(p_admin_discount_label, '')), '')
        ELSE NULL
      END,
      total_cost_poisha = v_safe_total_cost,
      status = COALESCE(v_target_status, status),
      updated_at = NOW()
  WHERE id = p_job_id;

  RETURN jsonb_build_object(
    'old_total_poisha', v_old_cost_poisha,
    'new_total_poisha', v_safe_total_cost,
    'delta_poisha', v_delta_poisha,
    'user_id', v_user_id,
    'wallet_adjusted', (v_user_id IS NOT NULL AND v_delta_poisha <> 0)
  );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.admin_edit_print_job(
  uuid, integer, text, text, integer, integer, text, text, text, integer, bigint, bigint,
  text, text, bigint, text, text
) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.admin_edit_print_job(
  uuid, integer, text, text, integer, integer, text, text, text, integer, bigint, bigint,
  text, text, bigint, text, text
) TO service_role, postgres;
