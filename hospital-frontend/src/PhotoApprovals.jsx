import { useEffect, useState } from 'react';
import api from './api';
import { formatDateTime } from './format';

const REASONS = [
  'Face not clearly visible',
  'Background is not plain or light',
  'Not facing the camera',
  'Hat, sunglasses or something covering the face',
  'More than one person',
  'Not a passport-style photo',
  'Other',
];

// The queue of uploaded passport photos waiting for approval (admin and reception)
export default function PhotoApprovals() {
  const [items, setItems] = useState(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [rejectingKey, setRejectingKey] = useState('');
  const [choice, setChoice] = useState('');
  const [note, setNote] = useState('');

  const keyOf = (item) => `${item.ownerType}:${item.ownerId}`;

  const load = async () => {
    try {
      const response = await api.get('/api/id-cards/photos/pending');
      setItems(response.data);
      setError('');
    } catch (err) {
      setError(err.response?.data?.message || 'Could not load the photos.');
    }
  };

  useEffect(() => {
    load();
  }, []);

  const approve = async (item) => {
    setError('');
    setMessage('');
    try {
      await api.put(`/api/id-cards/photos/${item.ownerType}/${item.ownerId}/approve`);
      setMessage(`Approved. The photo is now on ${item.name}'s card.`);
    } catch (err) {
      setError(err.response?.data?.message || 'Could not approve the photo.');
    }
    load();
  };

  const startReject = (item) => {
    setError('');
    setMessage('');
    setRejectingKey(keyOf(item));
    setChoice('');
    setNote('');
  };

  const reject = async (item) => {
    setError('');
    const extra = note.trim();
    const reason = choice === 'Other' ? extra : [choice, extra].filter(Boolean).join(': ');
    if (!reason) {
      setError('Write a short reason so the person knows what to fix.');
      return;
    }
    try {
      await api.put(`/api/id-cards/photos/${item.ownerType}/${item.ownerId}/reject`, { reason });
      setMessage(`Rejected. ${item.name} will see the reason.`);
      setRejectingKey('');
    } catch (err) {
      setError(err.response?.data?.message || 'Could not reject the photo.');
    }
    load();
  };

  if (items === null && !error) return <div className="idc-hint">Loading photos...</div>;

  return (
    <div>
      {message && <div className="idc-ok">{message}</div>}
      {error && <div className="idc-error">{error}</div>}
      {items && items.length === 0 && <div className="idc-hint">No photos are waiting for approval.</div>}

      {(items || []).map((item) => (
        <div className="idc-queue-item" key={keyOf(item)}>
          <img className="idc-queue-photo" src={item.image} alt={`Passport photo of ${item.name}`} />
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontWeight: 700 }}>{item.name}</div>
            <div className="idc-hint" style={{ margin: '2px 0 8px' }}>
              {item.label} · uploaded by {item.uploadedBy || 'unknown'}
              {item.uploadedAt ? ` · ${formatDateTime(item.uploadedAt)}` : ''}
            </div>

            {rejectingKey === keyOf(item) ? (
              <div>
                <select className="idc-select" value={choice} onChange={(e) => setChoice(e.target.value)}>
                  <option value="">Select a reason</option>
                  {REASONS.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
                <input
                  className="idc-select"
                  type="text"
                  maxLength={150}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder={choice === 'Other' ? 'Reason (required)' : 'Extra note (optional)'}
                />
                <div className="idc-actions" style={{ marginTop: 0 }}>
                  <button type="button" className="idc-btn idc-btn-danger" onClick={() => reject(item)}>
                    Reject
                  </button>
                  <button type="button" className="idc-btn" onClick={() => setRejectingKey('')}>
                    Cancel
                  </button>
                </div>
              </div>
            ) : (
              <div className="idc-actions" style={{ marginTop: 0 }}>
                <button type="button" className="idc-btn idc-btn-primary" onClick={() => approve(item)}>
                  Approve
                </button>
                <button type="button" className="idc-btn" onClick={() => startReject(item)}>
                  Reject
                </button>
              </div>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}