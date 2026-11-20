import { useCallback, useEffect, useState } from 'react';
import api from './api';

const chip = {
  display: 'inline-block',
  padding: '2px 8px',
  borderRadius: 999,
  fontSize: 12,
  border: '1px solid currentColor',
};

const time = (value) =>
  value ? new Date(value).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : '';

const vitalsText = (t) => {
  const parts = [];
  if (t.temperature != null) parts.push(`Temp ${t.temperature}°C`);
  if (t.systolic != null && t.diastolic != null) parts.push(`BP ${t.systolic}/${t.diastolic}`);
  if (t.pulse != null) parts.push(`Pulse ${t.pulse}`);
  if (t.oxygen != null) parts.push(`O₂ ${t.oxygen}%`);
  if (t.weight != null) parts.push(`${t.weight} kg`);
  return parts.join(' · ');
};

function WaitingRoom() {
  const [data, setData] = useState({ current: [], waiting: [], finished: 0, noShows: 0, busy: false });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const response = await api.get('/api/queue/doctor');
      setData(response.data);
      setError('');
    } catch (err) {
      setError(err.response?.data?.message || 'Could not load the waiting room.');
    }
  }, []);

  useEffect(() => {
    load();
    const timer = setInterval(load, 10000);
    return () => clearInterval(timer);
  }, [load]);

  const act = async (url) => {
    setBusy(true);
    try {
      await api.put(url);
      setError('');
      await load();
    } catch (err) {
      setError(err.response?.data?.message || 'That did not work. Please try again.');
      load();
    } finally {
      setBusy(false);
    }
  };

  const who = (t) => (
    <>
      <strong>{t.ticketNumber}</strong> · {t.patientName}
      {t.patientNumber ? ` (${t.patientNumber})` : ''}{' '}
      {t.emergency && <span style={{ ...chip, color: '#c62828' }}>Emergency</span>}
    </>
  );

  const details = (t) => (
    <div style={{ fontSize: 13, marginTop: 4 }}>
      <div className="muted">
        {t.reason ? `Reason: ${t.reason}` : 'No reason given'}
        {t.joinedAt ? ` · Joined ${time(t.joinedAt)}` : ''}
      </div>
      <div>{vitalsText(t) || <span className="muted">Vitals not recorded</span>}</div>
      {t.alerts && t.alerts.length > 0 && (
        <div style={{ marginTop: 4, display: 'flex', flexWrap: 'wrap', gap: 4 }}>
          {t.alerts.map((a) => (
            <span key={a} style={{ ...chip, color: t.critical ? '#c62828' : '#b26a00' }}>{a}</span>
          ))}
        </div>
      )}
      {t.allergies && <div style={{ color: '#c62828', marginTop: 4 }}>Allergies: {t.allergies}</div>}
    </div>
  );

  return (
    <div>
      <div className="page-head">
        <h1>Waiting room</h1>
        <p>
          Everyone waiting to see a doctor today. Press Call next when you are free; the patient is then yours.
          This list refreshes by itself.
        </p>
      </div>

      {error && <p className="alert alert-error" role="alert">{error}</p>}

      <div className="stat-grid">
        <div className="stat-card"><span className="stat-value">{data.waiting.length}</span><span className="stat-label">Waiting</span></div>
        <div className="stat-card"><span className="stat-value">{data.finished}</span><span className="stat-label">Seen by you today</span></div>
        <div className="stat-card"><span className="stat-value">{data.noShows}</span><span className="stat-label">No-shows</span></div>
      </div>

      <div className="list-head" style={{ marginTop: 24 }}>
        <h2>With you now</h2>
      </div>
      {data.current.length === 0 && <p className="muted">You have no patient right now.</p>}
      {data.current.map((t) => (
        <div key={t.id} className="notif-item is-unread">
          <div>{who(t)} <span style={chip}>{t.status === 'CALLED' ? 'Called' : 'In consultation'}</span></div>
          {details(t)}
          <div className="row-actions" style={{ marginTop: 8 }}>
            {t.status === 'CALLED' && (
              <button className="btn btn-primary btn-sm" disabled={busy} onClick={() => act(`/api/queue/${t.id}/start`)}>
                Start consultation
              </button>
            )}
            {t.status === 'IN_CONSULTATION' && (
              <button className="btn btn-primary btn-sm" disabled={busy} onClick={() => act(`/api/queue/${t.id}/done`)}>
                Done
              </button>
            )}
            {t.status === 'CALLED' && (
              <button className="btn btn-quiet btn-sm" disabled={busy} onClick={() => act(`/api/queue/${t.id}/no-show`)}>
                No-show
              </button>
            )}
          </div>
        </div>
      ))}

      <div className="list-head" style={{ marginTop: 24 }}>
        <h2>Waiting</h2>
        <button
          type="button"
          className="btn btn-primary btn-sm"
          disabled={busy || data.busy || data.waiting.length === 0}
          onClick={() => act('/api/queue/call-next')}
          title={data.busy ? 'Finish with your current patient first' : ''}
        >
          Call next
        </button>
      </div>
      {data.busy && data.waiting.length > 0 && (
        <p className="muted">Finish with your current patient before calling the next one.</p>
      )}
      {data.waiting.length === 0 && <p className="muted">Nobody is waiting.</p>}
      {data.waiting.map((t, index) => (
        <div key={t.id} className="notif-item">
          <div>{index + 1}. {who(t)}</div>
          {details(t)}
          <div className="row-actions" style={{ marginTop: 8 }}>
            <button className="btn btn-quiet btn-sm" disabled={busy || data.busy} onClick={() => act(`/api/queue/${t.id}/call`)}>
              Call this patient
            </button>
            <button className="btn btn-quiet btn-sm" disabled={busy} onClick={() => act(`/api/queue/${t.id}/no-show`)}>
              No-show
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}

export default WaitingRoom;