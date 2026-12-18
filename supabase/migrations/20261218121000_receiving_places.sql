-- Editable Receiving / Pickup Places managed from the Admin Panel
CREATE TABLE IF NOT EXISTS public.receiving_places (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  label text NOT NULL,
  is_active boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_receiving_places_sort
  ON public.receiving_places (sort_order ASC, created_at ASC);

ALTER TABLE public.receiving_places ENABLE ROW LEVEL SECURITY;

-- Anyone (customers & visitors) can view active receiving places; operators see all
DROP POLICY IF EXISTS "Public can view active receiving places" ON public.receiving_places;
CREATE POLICY "Public can view active receiving places"
  ON public.receiving_places
  FOR SELECT
  TO anon, authenticated
  USING (is_active = true OR public.is_operator());

-- Only operators/admins can insert, update, or delete receiving places
DROP POLICY IF EXISTS "Operators manage receiving places" ON public.receiving_places;
CREATE POLICY "Operators manage receiving places"
  ON public.receiving_places
  FOR ALL
  TO authenticated
  USING (public.is_operator())
  WITH CHECK (public.is_operator());

-- Seed default receiving places only if table is empty
INSERT INTO public.receiving_places (label, is_active, sort_order)
SELECT v.label, true, v.sort_order
FROM (
  VALUES
    ('Get the printed copy next class (8:00 AM - 9:40 AM)', 1),
    ('Receive from DR MA Rashid Hall (8:00 PM - 8:30 PM)', 2),
    ('Pick up from Laboratory School or Mohona Shop (Anytime)', 3)
) AS v(label, sort_order)
WHERE NOT EXISTS (SELECT 1 FROM public.receiving_places);
