import { useCallback, useEffect, useState } from 'react';
import api from './api';

function MyQueue() {
  const [info, setInfo] = useState(null);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const response = await api.get('/api/queue/mine');
      setInfo(response.data);
      setError('');
    } catch (err) {
      setError(err.response?.data?.message || 'Could not load your queue number.');
    }
  }, []);

  useEffect(() => {
    load();
    const timer = setInterval(load, 8000);
    return () => clearInterval(timer);
  }, [load]);

  if (error) return <p className="alert alert-error" role="alert">{error}</p>;
  if (!info) return <p className="muted">Loading...</p>;

  const waiting = info.inQueue && info.status === 'WAITING';
  const called = info.inQueue && info.status === 'CALLED';

  return (
    <div>
      <div className="page-head">
        <h1>My queue number</h1>
        <p>Your place in the waiting room today. This updates by itself.</p>
      </div>

      {!info.inQueue && (
        <p className="muted">You are not in the queue today. Ask the front desk to add you when you arrive.</p>
      )}

      {info.inQueue && (
        <section className="panel" style={{ textAlign: 'center' }}>
          <div style={{ fontSize: 56, fontWeight: 700, lineHeight: 1.1 }}>{info.ticketNumber}</div>
          {info.emergency && <p style={{ color: '#c62828', fontWeight: 600 }}>Priority (emergency)</p>}

          {waiting && (
            <>
              <p style={{ margin: '8px 0' }}>The next available doctor will see you.</p>
              <p style={{ fontSize: 18 }}>
                {info.peopleAhead === 0
                  ? 'You are next.'
                  : `${info.peopleAhead} ${info.peopleAhead === 1 ? 'person is' : 'people are'} ahead of you.`}
              </p>
              {info.nowServing && <p className="muted">Now serving: {info.nowServing}</p>}
            </>
          )}

          {called && (
            <p className="alert alert-success" style={{ fontSize: 18 }}>
              It is your turn. Please go to {info.doctorName || 'the doctor'} now.
            </p>
          )}
          {info.status === 'IN_CONSULTATION' && (
            <p style={{ fontSize: 18 }}>Your consultation with {info.doctorName || 'the doctor'} is in progress.</p>
          )}
          {info.status === 'DONE' && <p style={{ fontSize: 18 }}>Your visit is finished. Thank you.</p>}
          {info.status === 'NO_SHOW' && (
            <p className="alert alert-error">You were not at the waiting room when called. Please see the front desk.</p>
          )}
        </section>
      )}
    </div>
  );
}

export default MyQueue;