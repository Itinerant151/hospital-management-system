import { useCallback, useEffect, useState } from 'react';
import api from './api';

const chip = {
  display: 'inline-block',
  padding: '2px 8px',
  borderRadius: 999,
  fontSize: 12,
  border: '1px solid currentColor',
};

const STATUS = {
  WAITING: 'Waiting',
  CALLED: 'Called',
  IN_CONSULTATION: 'In consultation',
  DONE: 'Done',
  NO_SHOW: 'No-show',
};

const EMPTY_VITALS = {
  temperature: '',
  systolic: '',
  diastolic: '',
  pulse: '',
  oxygen: '',
  weight: '',
  allergies: '',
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

function VitalsFields({ values, onChange }) {
  const set = (key) => (event) => onChange({ ...values, [key]: event.target.value });
  const box = (key, label, width = 100) => (
    <label style={{ display: 'flex', flexDirection: 'column', fontSize: 13, gap: 2 }}>
      {label}
      <input type="number" step="any" value={values[key]} onChange={set(key)} style={{ width }} />
    </label>
  );
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'flex-end' }}>
      {box('temperature', 'Temp (°C)')}
      {box('systolic', 'BP top')}
      {box('diastolic', 'BP bottom')}
      {box('pulse', 'Pulse (bpm)')}
      {box('oxygen', 'Oxygen (%)')}
      {box('weight', 'Weight (kg)')}
      <label style={{ display: 'flex', flexDirection: 'column', fontSize: 13, gap: 2 }}>
        Allergies
        <input
          type="text"
          maxLength={300}
          placeholder="e.g. penicillin"
          value={values.allergies}
          onChange={set('allergies')}
          style={{ width: 200 }}
        />
      </label>
    </div>
  );
}

function ReceptionQueue() {
  const [rows, setRows] = useState([]);
  const [patients, setPatients] = useState([]);
  const [patientId, setPatientId] = useState('');
  const [reason, setReason] = useState('');
  const [vitals, setVitals] = useState(EMPTY_VITALS);
  const [editing, setEditing] = useState(null);
  const [editValues, setEditValues] = useState(EMPTY_VITALS);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const loadQueue = useCallback(async () => {
    try {
      const response = await api.get('/api/queue/today');
      setRows(response.data);
    } catch (err) {
      setError(err.response?.data?.message || 'Could not load the queue.');
    }
  }, []);

  useEffect(() => {
    loadQueue();
    const timer = setInterval(loadQueue, 10000);
    return () => clearInterval(timer);
  }, [loadQueue]);

  useEffect(() => {
    api.get('/patients').then((r) => setPatients(r.data)).catch(() => {});
  }, []);

  const choosePatient = (id) => {
    setPatientId(id);
    const patient = patients.find((p) => p.id === id);
    setVitals((prev) => ({ ...prev, allergies: patient?.allergies || '' }));
  };

  const join = async (event) => {
    event.preventDefault();
    setMessage('');
    setError('');
    if (!patientId) {
      setError('Choose a patient.');
      return;
    }
    setBusy(true);
    try {
      const response = await api.post('/api/queue/join', { patientId, reason, ...vitals });
      setMessage(`${response.data.patientName} is in the queue. Ticket ${response.data.ticketNumber}.`);
      setPatientId('');
      setReason('');
      setVitals(EMPTY_VITALS);
      loadQueue();
    } catch (err) {
      setError(err.response?.data?.message || 'Could not add to the queue.');
    } finally {
      setBusy(false);
    }
  };

  const act = async (method, url) => {
    setError('');
    setMessage('');
    try {
      await api[method](url);
      loadQueue();
    } catch (err) {
      setError(err.response?.data?.message || 'That did not work. Please try again.');
    }
  };

  const startEdit = (t) => {
    setEditing(t);
    setEditValues({
      temperature: t.temperature ?? '',
      systolic: t.systolic ?? '',
      diastolic: t.diastolic ?? '',
      pulse: t.pulse ?? '',
      oxygen: t.oxygen ?? '',
      weight: t.weight ?? '',
      allergies: t.allergies || '',
    });
    setMessage('');
    setError('');
  };

  const saveEdit = async () => {
    setBusy(true);
    setError('');
    try {
      await api.put(`/api/frontdesk/queue/${editing.id}/vitals`, editValues);
      setMessage(`Vitals saved for ${editing.patientName}.`);
      setEditing(null);
      loadQueue();
    } catch (err) {
      setError(err.response?.data?.message || 'Could not save the vitals.');
    } finally {
      setBusy(false);
    }
  };

  const sortedPatients = [...patients].sort((a, b) => String(a.name).localeCompare(String(b.name)));

  return (
    <div>
      <div className="page-head">
        <h1>Waiting room</h1>
        <p>
          Add a patient to the queue and record their vitals. The next free doctor calls the next patient.
          Emergency patients go to the front.
        </p>
      </div>

      <section className="panel">
        <form onSubmit={join}>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 12 }}>
            <select value={patientId} onChange={(e) => choosePatient(e.target.value)}>
              <option value="">Select patient</option>
              {sortedPatients.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.patientNumber ? `${p.patientNumber} · ` : ''}{p.name}
                </option>
              ))}
            </select>
            <input
              type="text"
              placeholder="Reason for visit"
              maxLength={200}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </div>
          <p className="muted" style={{ margin: '0 0 8px' }}>Triage vitals (optional)</p>
          <VitalsFields values={vitals} onChange={setVitals} />
          <div style={{ marginTop: 12 }}>
            <button type="submit" className="btn btn-primary" disabled={busy}>
              Add to queue
            </button>
          </div>
        </form>
        {message && <p className="alert alert-success" style={{ marginTop: 12, marginBottom: 0 }}>{message}</p>}
        {error && <p className="alert alert-error" role="alert" style={{ marginTop: 12, marginBottom: 0 }}>{error}</p>}
      </section>

      {editing && (
        <section className="panel" style={{ marginTop: 16 }}>
          <div className="list-head">
            <h2 className="panel-title">
              Vitals: {editing.ticketNumber} · {editing.patientName}
            </h2>
            <button type="button" className="btn btn-quiet btn-sm" onClick={() => setEditing(null)}>
              Close
            </button>
          </div>
          <VitalsFields values={editValues} onChange={setEditValues} />
          <div style={{ marginTop: 12 }}>
            <button type="button" className="btn btn-primary" disabled={busy} onClick={saveEdit}>
              Save vitals
            </button>
          </div>
        </section>
      )}

      <div className="list-head" style={{ marginTop: 24 }}>
        <h2>Today's queue</h2>
        <span className="count">{rows.length} {rows.length === 1 ? 'ticket' : 'tickets'}</span>
      </div>

      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Ticket</th>
              <th>Patient</th>
              <th>Vitals</th>
              <th>Doctor</th>
              <th>Joined</th>
              <th>Status</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && <tr><td className="empty" colSpan="7">Nobody in the queue yet.</td></tr>}
            {rows.map((t) => (
              <tr key={t.id}>
                <td><strong>{t.ticketNumber}</strong></td>
                <td>
                  {t.patientName}{t.patientNumber ? ` (${t.patientNumber})` : ''}{' '}
                  {t.emergency && <span style={{ ...chip, color: '#c62828' }}>Emergency</span>}
                  {t.allergies && <div className="muted" style={{ fontSize: 12 }}>Allergies: {t.allergies}</div>}
                </td>
                <td>
                  {vitalsText(t) || <span className="muted">Not recorded</span>}
                  {t.alerts && t.alerts.length > 0 && (
                    <div style={{ marginTop: 4, display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                      {t.alerts.map((a) => (
                        <span key={a} style={{ ...chip, color: t.critical ? '#c62828' : '#b26a00' }}>{a}</span>
                      ))}
                    </div>
                  )}
                </td>
                <td>{t.doctorName || <span className="muted">Next available</span>}</td>
                <td>{time(t.joinedAt)}</td>
                <td>{STATUS[t.status] || t.status}</td>
                <td>
                  {(t.status === 'WAITING' || t.status === 'CALLED') && (
                    <div className="row-actions">
                      <button className="btn btn-quiet btn-sm" onClick={() => startEdit(t)}>
                        Vitals
                      </button>
                      <button className="btn btn-quiet btn-sm" onClick={() => act('put', `/api/queue/${t.id}/no-show`)}>
                        No-show
                      </button>
                      <button className="btn btn-quiet btn-sm" onClick={() => act('delete', `/api/queue/${t.id}`)}>
                        Remove
                      </button>
                    </div>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export default ReceptionQueue;