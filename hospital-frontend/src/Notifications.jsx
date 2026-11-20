import { useState, useEffect } from 'react';
import api from './api';

// Reminders: shown here instead of being emailed anywhere.
// Admins see their own alerts (such as passport photos waiting for approval) plus the full system log
// and a manual "generate now" trigger; everyone else sees their own inbox and can mark items as read.
function Notifications() {
  const [reminders, setReminders] = useState([]);
  const [alerts, setAlerts] = useState([]);
  const [message, setMessage] = useState('');
  const role = localStorage.getItem('role');
  const username = localStorage.getItem('username');
  const isAdmin = role === 'ADMIN';

  useEffect(() => {
    fetchReminders();
  }, []);

  const fetchReminders = async () => {
    try {
      if (isAdmin) {
        const response = await api.get('/api/reminders');
        setReminders(response.data);
        if (username) {
          const mine = await api.get(`/api/reminders/inbox/${encodeURIComponent(username)}`);
          setAlerts(mine.data.filter((r) => !r.read));
        }
      } else if (username) {
        const response = await api.get(`/api/reminders/inbox/${encodeURIComponent(username)}`);
        setReminders(response.data);
      }
    } catch (e) {
      // keep whatever is already on screen
    }
  };

  const generateNow = async () => {
    setMessage('');
    const response = await api.post('/api/reminders/generate');
    setMessage(response.data);
    fetchReminders();
  };

  const markRead = async (id) => {
    await api.put(`/api/reminders/${id}/read`);
    fetchReminders();
  };

  const formatSent = (value) =>
    new Date(value).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' });

  return (
    <div>
      <div className="page-head">
        <h1>{isAdmin ? 'Notifications' : 'Notifications'}</h1>
        <p>
          {isAdmin
            ? 'Things that need your attention, and the system-wide reminder log.'
            : 'Reminders about your upcoming appointments.'}
        </p>
      </div>

      {isAdmin && (
        <>
          <div className="list-head">
            <h2>Needs your attention</h2>
            <span className="count">{alerts.length} unread</span>
          </div>
          {alerts.length === 0 && <p className="muted">Nothing needs your attention right now.</p>}
          {alerts.map((r) => (
            <div key={r.id} className="notif-item is-unread">
              <div>{r.message}</div>
              <div className="notif-meta">{formatSent(r.sentAt)}</div>
              <button
                type="button"
                className="btn btn-quiet btn-sm"
                style={{ marginTop: '8px' }}
                onClick={() => markRead(r.id)}
              >
                Mark as read
              </button>
            </div>
          ))}

          <section className="panel" style={{ marginTop: '24px' }}>
            <button type="button" className="btn btn-primary" onClick={generateNow}>
              Generate reminders now
            </button>
            {message && (
              <p className="alert alert-success" style={{ marginTop: '12px', marginBottom: 0 }}>
                {message}
              </p>
            )}
          </section>
        </>
      )}

      <div className="list-head">
        <h2>{isAdmin ? 'Reminder log' : 'Your inbox'}</h2>
        <span className="count">
          {reminders.length} {reminders.length === 1 ? 'reminder' : 'reminders'}
        </span>
      </div>

      {reminders.length === 0 && <p className="muted">No reminders yet.</p>}

      {reminders.map((r) => (
        <div key={r.id} className={`notif-item${!r.read ? ' is-unread' : ''}`}>
          <div>{r.message}</div>
          <div className="notif-meta">
            {r.recipientRole} · {r.recipientEmail} · {formatSent(r.sentAt)}
          </div>
          {!isAdmin && !r.read && (
            <button
              type="button"
              className="btn btn-quiet btn-sm"
              style={{ marginTop: '8px' }}
              onClick={() => markRead(r.id)}
            >
              Mark as read
            </button>
          )}
        </div>
      ))}
    </div>
  );
}

export default Notifications;