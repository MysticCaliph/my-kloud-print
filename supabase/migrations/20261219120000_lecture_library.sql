-- Class Lectures Library (Telegram Topics -> Courses -> Pre-uploaded PDF Files)

-- 1. Singleton settings table for Telegram Lectures Channel / Forum Supergroup
-- Strictly server-side (service_role only — no anon/authenticated RLS policies)
CREATE TABLE IF NOT EXISTS public.lecture_settings (
  id integer PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  telegram_bot_token text,
  telegram_chat_id text,
  telegram_chat_title text,
  last_seen_chat_id text,
  last_seen_chat_title text,
  webhook_secret text NOT NULL DEFAULT replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  webhook_url text,
  webhook_connected_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO public.lecture_settings (id)
VALUES (1)
ON CONFLICT (id) DO NOTHING;

ALTER TABLE public.lecture_settings ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.lecture_settings FROM anon, authenticated;
DROP POLICY IF EXISTS "Operators manage lecture settings" ON public.lecture_settings;

-- 2. Course Topics (mapped 1:1 to Telegram Forum Topics)
CREATE TABLE IF NOT EXISTS public.lecture_topics (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  telegram_chat_id text NOT NULL,
  telegram_thread_id bigint NOT NULL DEFAULT 0,
  course_name text NOT NULL,
  is_active boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (telegram_chat_id, telegram_thread_id)
);

CREATE INDEX IF NOT EXISTS idx_lecture_topics_active_sort
  ON public.lecture_topics (is_active, sort_order ASC, course_name ASC);

ALTER TABLE public.lecture_topics ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public can view active lecture topics" ON public.lecture_topics;
CREATE POLICY "Public can view active lecture topics"
  ON public.lecture_topics
  FOR SELECT
  TO anon, authenticated
  USING (is_active = true OR public.is_operator());

DROP POLICY IF EXISTS "Operators manage lecture topics" ON public.lecture_topics;
CREATE POLICY "Operators manage lecture topics"
  ON public.lecture_topics
  FOR ALL
  TO authenticated
  USING (public.is_operator())
  WITH CHECK (public.is_operator());

-- 3. Pre-uploaded Lecture PDF Files inside each Course Topic
CREATE TABLE IF NOT EXISTS public.lecture_files (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  topic_id uuid NOT NULL REFERENCES public.lecture_topics(id) ON DELETE CASCADE,
  telegram_chat_id text NOT NULL,
  telegram_thread_id bigint NOT NULL DEFAULT 0,
  telegram_message_id bigint NOT NULL,
  telegram_file_id text NOT NULL,
  telegram_file_unique_id text NOT NULL,
  title text NOT NULL,
  original_filename text NOT NULL,
  caption text,
  file_size_bytes bigint NOT NULL DEFAULT 0 CHECK (file_size_bytes >= 0),
  page_count integer CHECK (page_count IS NULL OR page_count > 0),
  mime_type text NOT NULL DEFAULT 'application/pdf',
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (telegram_chat_id, telegram_message_id)
);

CREATE INDEX IF NOT EXISTS idx_lecture_files_topic_created
  ON public.lecture_files (topic_id, is_active, created_at DESC);

ALTER TABLE public.lecture_files ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public can view active lecture files" ON public.lecture_files;
CREATE POLICY "Public can view active lecture files"
  ON public.lecture_files
  FOR SELECT
  TO anon, authenticated
  USING (
    public.is_operator()
    OR (
      is_active = true
      AND EXISTS (
        SELECT 1
        FROM public.lecture_topics t
        WHERE t.id = lecture_files.topic_id
          AND t.is_active = true
      )
    )
  );

DROP POLICY IF EXISTS "Operators manage lecture files" ON public.lecture_files;
CREATE POLICY "Operators manage lecture files"
  ON public.lecture_files
  FOR ALL
  TO authenticated
  USING (public.is_operator())
  WITH CHECK (public.is_operator());

-- 4. Allow LIBRARY upload_method and link print_jobs to lecture_files
ALTER TABLE public.print_jobs
  DROP CONSTRAINT IF EXISTS print_jobs_upload_method_check;

ALTER TABLE public.print_jobs
  ADD CONSTRAINT print_jobs_upload_method_check
  CHECK (upload_method IN ('DIRECT', 'WHATSAPP', 'TELEGRAM', 'LIBRARY'));

ALTER TABLE public.print_jobs
  ADD COLUMN IF NOT EXISTS lecture_file_id uuid REFERENCES public.lecture_files(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_print_jobs_lecture_file_id
  ON public.print_jobs (lecture_file_id)
  WHERE lecture_file_id IS NOT NULL;
