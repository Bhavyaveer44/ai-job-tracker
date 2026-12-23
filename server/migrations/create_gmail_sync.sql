-- Automatic application tracking from Gmail.
-- Run this once in the Supabase SQL Editor, after create_job_discoveries.sql.

-- One connection key per user. Only a hash of the key is stored.
CREATE TABLE IF NOT EXISTS public.gmail_sync_connections (
  user_id UUID PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
  key_hash TEXT NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_sync_at TIMESTAMPTZ
);

-- Which emails were already handled, so a job you delete is not added again.
-- Holds Gmail message ids only, never email content.
CREATE TABLE IF NOT EXISTS public.application_imports (
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  message_id TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, message_id)
);

-- Only the API server (service-role key) may use these tables.
ALTER TABLE public.gmail_sync_connections ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.application_imports ENABLE ROW LEVEL SECURITY;
