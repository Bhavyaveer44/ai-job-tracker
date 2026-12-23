const crypto = require('crypto');
const express = require('express');
const authMiddleware = require('../middleware/auth');
const supabase = require('../db/supabase');
const { MAX_BATCH, importApplications } = require('../services/applicationImport');

const router = express.Router();
const DEMO_EMAIL = 'demo@jobtracker.com';

const hashKey = key => crypto.createHash('sha256').update(key).digest('hex');

function sendError(res, err) {
  console.error('Gmail sync error:', err.message);
  const missingTable = ['42P01', 'PGRST205'].includes(err.code);
  res.status(500).json({
    error: missingTable
      ? 'Gmail sync is not set up yet: run server/migrations/create_gmail_sync.sql in Supabase'
      : 'Gmail sync failed',
  });
}

// Called by the user's own Google Apps Script. The sync key can only add
// applications; it cannot read or change anything in the tracker.
router.post('/applications', async (req, res) => {
  const key = req.headers.authorization?.split(' ')[1];
  if (!key) return res.status(401).json({ error: 'No sync key provided' });

  try {
    const { data: connection, error } = await supabase
      .from('gmail_sync_connections')
      .select('user_id')
      .eq('key_hash', hashKey(key))
      .maybeSingle();
    if (error) throw error;
    if (!connection) return res.status(401).json({ error: 'Invalid sync key' });

    const applications = req.body?.applications;
    if (!Array.isArray(applications) || applications.length > MAX_BATCH) {
      return res.status(400).json({ error: `applications must be a list of at most ${MAX_BATCH}` });
    }

    const result = await importApplications(supabase, connection.user_id, applications);

    const { error: updateError } = await supabase
      .from('gmail_sync_connections')
      .update({ last_sync_at: new Date().toISOString() })
      .eq('user_id', connection.user_id);
    if (updateError) throw updateError;

    res.json(result);
  } catch (err) {
    sendError(res, err);
  }
});

// Everything below is for the signed-in user.
router.use(authMiddleware);

router.get('/', async (req, res) => {
  try {
    const { data, error } = await supabase
      .from('gmail_sync_connections')
      .select('created_at, last_sync_at')
      .eq('user_id', req.userId)
      .maybeSingle();
    if (error) throw error;
    res.json({
      connected: Boolean(data),
      createdAt: data?.created_at || null,
      lastSyncAt: data?.last_sync_at || null,
    });
  } catch (err) {
    sendError(res, err);
  }
});

// Creates a key, replacing any earlier one. It is shown once and never stored.
router.post('/key', async (req, res) => {
  try {
    const { data: user, error: userError } = await supabase
      .from('users')
      .select('email')
      .eq('id', req.userId)
      .maybeSingle();
    if (userError) throw userError;
    if (!user || user.email === DEMO_EMAIL) {
      return res.status(403).json({ error: 'Gmail sync is not available in the shared demo account' });
    }

    const key = `jts_${crypto.randomBytes(32).toString('hex')}`;
    const { error } = await supabase
      .from('gmail_sync_connections')
      .upsert({
        user_id: req.userId,
        key_hash: hashKey(key),
        created_at: new Date().toISOString(),
        last_sync_at: null,
      }, { onConflict: 'user_id' });
    if (error) throw error;
    res.status(201).json({ key });
  } catch (err) {
    sendError(res, err);
  }
});

router.delete('/', async (req, res) => {
  try {
    const { error } = await supabase
      .from('gmail_sync_connections')
      .delete()
      .eq('user_id', req.userId);
    if (error) throw error;
    res.json({ connected: false });
  } catch (err) {
    sendError(res, err);
  }
});

module.exports = router;
