CREATE TABLE IF NOT EXISTS public.job_discoveries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  provider TEXT NOT NULL CHECK (provider IN ('adzuna', 'greenhouse', 'lever', 'ashby')),
  provider_job_id TEXT NOT NULL,
  title TEXT NOT NULL,
  company TEXT NOT NULL DEFAULT '',
  location TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  source_url TEXT NOT NULL,
  published_at TIMESTAMPTZ,
  salary_min NUMERIC,
  salary_max NUMERIC,
  contract_type TEXT,
  contract_time TEXT,
  status TEXT NOT NULL DEFAULT 'new'
    CHECK (status IN ('new', 'saved', 'dismissed', 'applied')),
  first_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  applied_at TIMESTAMPTZ,
  application_job_id TEXT,
  CONSTRAINT job_discoveries_provider_job_unique
    UNIQUE (user_id, provider, provider_job_id)
);

CREATE TABLE IF NOT EXISTS public.discovery_sources (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  provider TEXT NOT NULL CHECK (provider IN ('greenhouse', 'lever', 'ashby')),
  board_identifier TEXT NOT NULL,
  display_name TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT discovery_sources_user_provider_board_unique
    UNIQUE (user_id, provider, board_identifier)
);

ALTER TABLE public.job_discoveries
  DROP CONSTRAINT IF EXISTS job_discoveries_provider_check;

ALTER TABLE public.job_discoveries
  ADD CONSTRAINT job_discoveries_provider_check
  CHECK (provider IN ('adzuna', 'greenhouse', 'lever', 'ashby'));

ALTER TABLE public.jobs
  ADD COLUMN IF NOT EXISTS source TEXT,
  ADD COLUMN IF NOT EXISTS source_url TEXT,
  ADD COLUMN IF NOT EXISTS discovery_id UUID
    REFERENCES public.job_discoveries(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS applied_at TIMESTAMPTZ;

CREATE UNIQUE INDEX IF NOT EXISTS jobs_discovery_id_unique
  ON public.jobs (discovery_id);

CREATE INDEX IF NOT EXISTS job_discoveries_user_status_last_seen_idx
  ON public.job_discoveries (user_id, status, last_seen_at DESC);

ALTER TABLE public.job_discoveries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.discovery_sources ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'job_discoveries'
      AND policyname = 'Users can access their own discovered jobs'
  ) THEN
    CREATE POLICY "Users can access their own discovered jobs"
      ON public.job_discoveries
      FOR ALL
      USING (auth.uid() = user_id)
      WITH CHECK (auth.uid() = user_id);
  END IF;
  IF NOT EXISTS (
    SELECT 1
    FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'discovery_sources'
      AND policyname = 'Users can access their own discovery sources'
  ) THEN
    CREATE POLICY "Users can access their own discovery sources"
      ON public.discovery_sources
      FOR ALL
      USING (auth.uid() = user_id)
      WITH CHECK (auth.uid() = user_id);
  END IF;
END
$$;
