const express = require('express');
const authMiddleware = require('../middleware/auth');
const supabase = require('../db/supabase');
const {
  ATS_PROVIDERS,
  isValidBoardIdentifier,
} = require('../services/ats');
const {
  toApplicationRecord,
  toDiscoveryRecord,
} = require('../services/discoveries');
const { searchSources } = require('../services/search');

const router = express.Router();
const DISCOVERY_STATUSES = new Set(['new', 'saved', 'dismissed']);
const LIST_STATUSES = new Set(['new', 'saved', 'dismissed', 'applied']);
const MAX_DISCOVERY_SOURCES = 10;

router.use(authMiddleware);

router.get('/sources', async (req, res) => {
  try {
    const { data, error } = await supabase
      .from('discovery_sources')
      .select('id, provider, board_identifier, display_name, created_at')
      .eq('user_id', req.userId)
      .order('created_at', { ascending: false });

    if (error) {
      console.error('Job discovery source load failed:', error.message);
      return res.status(500).json({ error: 'Failed to load company boards' });
    }

    res.json(data);
  } catch (error) {
    console.error('Job discovery source load failed:', error.message);
    res.status(500).json({ error: 'Failed to load company boards' });
  }
});

router.post('/sources', async (req, res) => {
  const provider = req.body?.provider;
  const rawBoardIdentifier = req.body?.boardIdentifier;
  const rawDisplayName = req.body?.displayName;
  const boardIdentifier = typeof rawBoardIdentifier === 'string'
    ? rawBoardIdentifier.trim()
    : '';
  const displayName = typeof rawDisplayName === 'string'
    ? rawDisplayName.trim()
    : '';

  if (!ATS_PROVIDERS.has(provider)) {
    return res.status(400).json({ error: 'Choose Greenhouse, Lever, or Ashby' });
  }
  if (!isValidBoardIdentifier(boardIdentifier)) {
    return res.status(400).json({ error: 'Enter a valid company board identifier, not a URL' });
  }
  if (displayName.length > 100) {
    return res.status(400).json({ error: 'Board name must be 100 characters or fewer' });
  }

  try {
    const { count, error: countError } = await supabase
      .from('discovery_sources')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', req.userId);

    if (countError) {
      console.error('Job discovery source count failed:', countError.message);
      return res.status(500).json({ error: 'Failed to add company board' });
    }
    if (count >= MAX_DISCOVERY_SOURCES) {
      return res.status(400).json({ error: `You can add up to ${MAX_DISCOVERY_SOURCES} company boards` });
    }

    const { data, error } = await supabase
      .from('discovery_sources')
      .insert({
        user_id: req.userId,
        provider,
        board_identifier: boardIdentifier,
        display_name: displayName,
      })
      .select('id, provider, board_identifier, display_name, created_at')
      .single();

    if (error?.code === '23505') {
      return res.status(409).json({ error: 'This company board is already connected' });
    }
    if (error) {
      console.error('Job discovery source create failed:', error.message);
      return res.status(500).json({ error: 'Failed to add company board' });
    }

    res.status(201).json(data);
  } catch (error) {
    console.error('Job discovery source create failed:', error.message);
    res.status(500).json({ error: 'Failed to add company board' });
  }
});

router.delete('/sources/:id', async (req, res) => {
  try {
    const { data, error } = await supabase
      .from('discovery_sources')
      .delete()
      .eq('id', req.params.id)
      .eq('user_id', req.userId)
      .select('id')
      .maybeSingle();

    if (error) {
      console.error('Job discovery source delete failed:', error.message);
      return res.status(500).json({ error: 'Failed to remove company board' });
    }
    if (!data) return res.status(404).json({ error: 'Company board not found' });

    res.json({ message: 'Company board removed' });
  } catch (error) {
    console.error('Job discovery source delete failed:', error.message);
    res.status(500).json({ error: 'Failed to remove company board' });
  }
});

router.get('/', async (req, res) => {
  const status = req.query.status;
  if (status && !LIST_STATUSES.has(status)) {
    return res.status(400).json({ error: 'Invalid discovery status' });
  }

  try {
    let query = supabase
      .from('job_discoveries')
      .select('*')
      .eq('user_id', req.userId)
      .order('last_seen_at', { ascending: false })
      .limit(100);

    if (status) query = query.eq('status', status);

    const { data, error } = await query;
    if (error) {
      console.error('Job discovery load failed:', error.message);
      return res.status(500).json({ error: 'Failed to load discovered jobs' });
    }

    res.json(data);
  } catch (error) {
    console.error('Job discovery load failed:', error.message);
    res.status(500).json({ error: 'Failed to load discovered jobs' });
  }
});

router.get('/search', async (req, res) => {
  const what = req.query.what;
  const where = req.query.where || '';
  const page = req.query.page === undefined ? 1 : Number(req.query.page);

  if (typeof what !== 'string' || !what.trim() || what.trim().length > 120) {
    return res.status(400).json({ error: 'A search query of 1 to 120 characters is required' });
  }
  if (typeof where !== 'string' || where.trim().length > 100) {
    return res.status(400).json({ error: 'Location must be 100 characters or fewer' });
  }
  if (!Number.isInteger(page) || page < 1 || page > 100) {
    return res.status(400).json({ error: 'Page must be an integer between 1 and 100' });
  }

  try {
    const { data: sources, error: sourcesError } = await supabase
      .from('discovery_sources')
      .select('provider, board_identifier, display_name')
      .eq('user_id', req.userId);

    if (sourcesError) {
      console.error('Job discovery source load failed:', sourcesError.message);
      return res.status(500).json({ error: 'Failed to load company boards' });
    }

    const hasAdzunaCredentials = Boolean(process.env.ADZUNA_APP_ID && process.env.ADZUNA_APP_KEY);
    if (!hasAdzunaCredentials && sources.length === 0) {
      return res.status(503).json({
        error: 'Add an ATS company board or configure Adzuna credentials to start searching',
      });
    }

    const { jobs, sourceErrors, hasMore } = await searchSources({
      adzuna: hasAdzunaCredentials
        ? { appId: process.env.ADZUNA_APP_ID, appKey: process.env.ADZUNA_APP_KEY }
        : null,
      sources,
      what,
      where,
      page,
    });

    if (jobs.length === 0 && sourceErrors.length > 0) {
      return res.status(502).json({
        error: 'All configured job sources failed',
        sourceErrors,
      });
    }
    if (jobs.length === 0) {
      return res.json({ page, jobs: [], sourceErrors, hasMore });
    }

    const records = jobs.map(job => toDiscoveryRecord(job, req.userId));
    const { data: savedJobs, error: saveError } = await supabase
      .from('job_discoveries')
      .upsert(records, {
        onConflict: 'user_id,provider,provider_job_id',
      })
      .select('*');

    if (saveError) {
      console.error('Job discovery save failed:', saveError.message);
      return res.status(500).json({ error: 'Failed to save discovered jobs' });
    }

    res.json({ page, jobs: savedJobs, sourceErrors, hasMore });
  } catch (error) {
    console.error('Job discovery search failed:', error.message);
    res.status(500).json({ error: 'Job search failed' });
  }
});

router.patch('/:id', async (req, res) => {
  const status = req.body?.status;
  if (!DISCOVERY_STATUSES.has(status)) {
    return res.status(400).json({ error: 'Status must be new, saved, or dismissed' });
  }

  try {
    const { data, error } = await supabase
      .from('job_discoveries')
      .update({ status })
      .eq('id', req.params.id)
      .eq('user_id', req.userId)
      .select()
      .maybeSingle();

    if (error) {
      console.error('Job discovery update failed:', error.message);
      return res.status(500).json({ error: 'Failed to update discovered job' });
    }
    if (!data) return res.status(404).json({ error: 'Discovered job not found' });

    res.json(data);
  } catch (error) {
    console.error('Job discovery update failed:', error.message);
    res.status(500).json({ error: 'Failed to update discovered job' });
  }
});

router.post('/:id/confirm-applied', async (req, res) => {
  try {
    const { data: discovery, error: discoveryError } = await supabase
      .from('job_discoveries')
      .select('*')
      .eq('id', req.params.id)
      .eq('user_id', req.userId)
      .maybeSingle();

    if (discoveryError) {
      console.error('Job discovery lookup failed:', discoveryError.message);
      return res.status(500).json({ error: 'Failed to load discovered job' });
    }
    if (!discovery) return res.status(404).json({ error: 'Discovered job not found' });

    const appliedAt = discovery.applied_at || new Date().toISOString();
    const { data: application, error: applicationError } = await supabase
      .from('jobs')
      .upsert(toApplicationRecord(discovery, req.userId, appliedAt), {
        onConflict: 'discovery_id',
      })
      .select()
      .single();

    if (applicationError) {
      console.error('Application tracking failed:', applicationError.message);
      return res.status(500).json({ error: 'Failed to track application' });
    }

    const { data: updatedDiscovery, error: updateError } = await supabase
      .from('job_discoveries')
      .update({
        status: 'applied',
        application_job_id: application.id,
        applied_at: appliedAt,
      })
      .eq('id', discovery.id)
      .eq('user_id', req.userId)
      .select()
      .single();

    if (updateError) {
      console.error('Job discovery confirmation failed:', updateError.message);
      return res.status(500).json({ error: 'Application tracked but discovery status could not be updated' });
    }

    res.json({ discovery: updatedDiscovery, application });
  } catch (error) {
    console.error('Application tracking failed:', error.message);
    res.status(500).json({ error: 'Failed to track application' });
  }
});

module.exports = router;
