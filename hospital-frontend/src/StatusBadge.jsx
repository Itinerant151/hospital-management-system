// Appointment requests waiting for the admin, and requests the admin turned down
const LABELS = { Pending: 'Awaiting approval' };
const COLOURS = {
  Pending: { background: '#fff4d6', color: '#7a5200' },
  Rejected: { background: '#fde7e7', color: '#9b1c1c' },
};

function StatusBadge({ status }) {
  const key = (status || 'unknown').toLowerCase();
  return (
    <span className={`badge badge-${key}`} style={COLOURS[status]}>
      {LABELS[status] || status || 'Unknown'}
    </span>
  );
}

export default StatusBadge;