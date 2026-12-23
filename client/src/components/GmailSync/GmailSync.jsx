import { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import {
  apiUrl,
  createGmailSyncKey,
  disconnectGmailSync,
  getGmailSync,
} from '../../api/gmailSync';
import scriptTemplate from '../../gmailSync/Code.gs?raw';
import manifest from '../../gmailSync/appsscript.json?raw';
import './GmailSync.css';

// Google's servers run the script, so they must be able to reach the tracker.
const isLocal = /^https?:\/\/(localhost|127\.|\[::1\])/.test(apiUrl);

const errorText = error => error.response?.data?.error || 'Could not reach the tracker server';

const formatTime = value => new Date(value).toLocaleString(undefined, {
  dateStyle: 'medium', timeStyle: 'short',
});

export default function GmailSync({ onClose }) {
  const [status, setStatus] = useState(null);
  const [error, setError] = useState('');
  const [script, setScript] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    getGmailSync().then(setStatus).catch(err => setError(errorText(err)));
  }, []);

  const connect = async () => {
    if (status.connected && !window.confirm(
      'Create a new key? The script you set up earlier stops working until you replace its code.',
    )) return;

    setBusy(true);
    setError('');
    try {
      const key = await createGmailSyncKey();
      setScript(scriptTemplate.replace('__API_URL__', apiUrl).replace('__SYNC_KEY__', key));
      setStatus({ connected: true, lastSyncAt: null });
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const disconnect = async () => {
    if (!window.confirm('Turn off Gmail tracking? Jobs already on your board stay there.')) return;
    setBusy(true);
    try {
      setStatus(await disconnectGmailSync());
      setScript('');
      toast.success('Gmail tracking is off');
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const copy = async (text, name) => {
    try {
      await navigator.clipboard.writeText(text);
      toast.success(`${name} copied`);
    } catch {
      toast.error('Your browser blocked copying. Allow clipboard access and try again.');
    }
  };

  return (
    <div className="gmail-sync-overlay">
      <div className="gmail-sync" role="dialog" aria-modal="true" aria-labelledby="gmail-sync-title">
        <header>
          <h3 id="gmail-sync-title">Track applications from Gmail</h3>
          <button onClick={onClose} aria-label="Close">×</button>
        </header>

        <p>
          When a job site or employer emails you an application confirmation, the job is added to
          your board. The first run also adds your last two years.
        </p>
        <p className="gmail-sync-note">
          A small script in your own Google account does this with <strong>read-only</strong> access.
          It searches only for application confirmations and sends the tracker the company, role,
          date and source. Email text never leaves your Google account.
        </p>

        {error && <p className="gmail-sync-note warning" role="alert">{error}</p>}
        {!status && !error && <p>Checking your connection…</p>}

        {status && !script && (
          <>
            <p>
              <strong>{status.connected ? 'Connected.' : 'Not connected yet.'}</strong>{' '}
              {status.connected && (status.lastSyncAt
                ? `Last application received: ${formatTime(status.lastSyncAt)}.`
                : 'The script has not contacted the tracker yet.')}
            </p>
            {isLocal && (
              <p className="gmail-sync-note warning">
                This tracker is running on your computer, which Google cannot reach. Open the
                deployed site to connect Gmail.
              </p>
            )}
            <div className="gmail-sync-actions">
              <button className="primary" onClick={connect} disabled={busy || isLocal}>
                {status.connected ? 'Create a new key' : 'Connect Gmail'}
              </button>
              {status.connected && (
                <button onClick={disconnect} disabled={busy}>Turn off</button>
              )}
            </div>
          </>
        )}

        {script && (
          <>
            <ol>
              <li>
                Open <a href="https://script.google.com/home/projects/create" target="_blank" rel="noopener noreferrer">a new Google Apps Script project</a> with
                the Google account that gets your job emails.
              </li>
              <li>
                Replace everything in <strong>Code.gs</strong> with this code. It contains your
                private key, so do not share it.<br />
                <button className="primary" onClick={() => copy(script, 'Code')}>Copy code</button>
              </li>
              <li>
                In <strong>Project Settings</strong> (the gear), tick “Show appsscript.json manifest
                file in editor”. Back in the editor, replace everything in{' '}
                <strong>appsscript.json</strong>. This is what limits Gmail to read-only.<br />
                <button className="primary" onClick={() => copy(manifest, 'Permissions file')}>
                  Copy permissions file
                </button>
              </li>
              <li>
                Save, open Code.gs, pick <strong>previewApplications</strong> at the top and press
                Run. Google asks for permission and warns that the app is unverified, because it is
                your own private script: choose Advanced, then continue. The log lists what it
                found. Nothing is sent yet.
              </li>
              <li>
                If the list looks right, pick <strong>startTracking</strong> and press Run. Your
                past applications appear on the board, and new ones follow about every 15 minutes.
              </li>
            </ol>
            <p>The code is shown only now. If you lose it, create a new key here.</p>
            <div className="gmail-sync-actions">
              <button onClick={onClose}>Done</button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
