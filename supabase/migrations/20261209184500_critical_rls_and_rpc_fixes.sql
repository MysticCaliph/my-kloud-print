-- 1. Close critical RLS hole: remove open client-side INSERT policy on public.print_jobs
-- All print jobs are created server-side via service_role in /api/print/submit and /api/admin/manual-order.
DROP POLICY IF EXISTS "Allow print job creation" ON public.print_jobs;

-- 2. Standardize is_operator() to accept both 'operator' and 'admin' roles
CREATE OR REPLACE FUNCTION public.is_operator()
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
BEGIN
  RETURN EXISTS (
    SELECT 1
    FROM public.profiles
    WHERE id = auth.uid()
      AND role IN ('operator', 'admin')
  );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.is_operator() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_operator() TO authenticated, service_role, postgres;

-- 3. Drop unprotected duplicate refund RPC
DROP FUNCTION IF EXISTS public.cancel_and_refund_print_job(uuid);

-- 4. Harden cancel_and_refund_job(p_job_id uuid) with strict operator/admin check
CREATE OR REPLACE FUNCTION public.cancel_and_refund_job(p_job_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_user_id UUID;
  v_wallet_id UUID;
  v_cost_poisha BIGINT;
  v_current_status TEXT;
  v_jwt_role TEXT := coalesce(
    current_setting('request.jwt.claim.role', true),
    (current_setting('request.jwt.claims', true)::jsonb ->> 'role'),
    ''
  );
BEGIN
  IF v_jwt_role <> 'service_role'
     AND current_user NOT IN ('postgres', 'supabase_admin', 'service_role')
     AND NOT public.is_operator() THEN
    RAISE EXCEPTION 'Unauthorized: Operator or admin access is required to cancel and refund jobs.';
  END IF;

  -- Fetch job details and lock row
  SELECT user_id, total_cost_poisha, status
  INTO v_user_id, v_cost_poisha, v_current_status
  FROM public.print_jobs
  WHERE id = p_job_id
  FOR UPDATE;

  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Print job not found.';
  END IF;

  IF LOWER(coalesce(v_current_status, '')) IN ('cancelled', 'canceled') THEN
    RAISE EXCEPTION 'Job is already cancelled.';
  END IF;

  -- Update job status to cancelled
  UPDATE public.print_jobs
  SET status = 'cancelled',
      updated_at = NOW()
  WHERE id = p_job_id;

  -- Refund wallet balance if total_cost_poisha > 0
  IF v_cost_poisha IS NOT NULL AND v_cost_poisha > 0 THEN
    UPDATE public.wallets
    SET balance_poisha = balance_poisha + v_cost_poisha,
        updated_at = NOW()
    WHERE user_id = v_user_id
    RETURNING id INTO v_wallet_id;

    IF v_wallet_id IS NOT NULL THEN
      INSERT INTO public.wallet_ledger (wallet_id, transaction_type, amount_poisha, status)
      VALUES (v_wallet_id, 'CREDIT_REFUND', v_cost_poisha, 'COMPLETED');
    END IF;
  END IF;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.cancel_and_refund_job(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cancel_and_refund_job(uuid) TO authenticated, service_role, postgres;

-- 5. Remove duplicate notification triggers and keep one clean status trigger with type field
DROP TRIGGER IF EXISTS tr_notify_print_job_status ON public.print_jobs;
DROP TRIGGER IF EXISTS tr_notify_wallet_credit ON public.wallet_ledger;

CREATE OR REPLACE FUNCTION public.notify_customer_on_print_job_status_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_status text := upper(coalesce(NEW.status, ''));
  v_old_status text := upper(coalesce(OLD.status, ''));
  v_title text;
  v_message text;
BEGIN
  IF NEW.user_id IS NULL OR v_status = v_old_status THEN
    RETURN NEW;
  END IF;

  IF v_status = 'PRINTED' THEN
    v_title := 'Order Printed (' || coalesce(NEW.token, '') || ')';
    v_message := 'Your print job ' || coalesce(NEW.token, '') || ' has been printed and is ready for handoff/delivery.';
  ELSIF v_status = 'DISPATCHED' THEN
    v_title := 'Order Out for Delivery (' || coalesce(NEW.token, '') || ')';
    v_message := 'Your print job ' || coalesce(NEW.token, '') || ' is out for delivery.';
  ELSIF v_status = 'DELIVERED' THEN
    v_title := 'Order Delivered (' || coalesce(NEW.token, '') || ')';
    v_message := 'Your print job ' || coalesce(NEW.token, '') || ' has been marked as delivered. Thank you for using PrintKloud!';
  ELSIF v_status = 'CANCELLED' THEN
    v_title := 'Order Cancelled & Refunded (' || coalesce(NEW.token, '') || ')';
    v_message := 'Your print job ' || coalesce(NEW.token, '') || ' was cancelled and ৳' || to_char(coalesce(NEW.total_cost_poisha, 0)::numeric / 100.0, 'FM999999990.00') || ' has been refunded to your wallet.';
  ELSE
    RETURN NEW;
  END IF;

  INSERT INTO public.notifications (user_id, title, message, type, is_read)
  VALUES (NEW.user_id, v_title, v_message, 'JOB_STATUS_UPDATE', false);

  RETURN NEW;
EXCEPTION
  WHEN OTHERS THEN
    RETURN NEW;
END;
$$;

-- 6. Tighten execute privileges on internal trigger functions
REVOKE EXECUTE ON FUNCTION public.notify_customer_on_print_job_status_change() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.notify_on_wallet_change() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.prevent_profile_role_escalation() FROM PUBLIC, anon, authenticated;
