import { useEffect, useState } from 'react';
import api from './api';
import { formatNaira } from './currency';

function MyFamily() {
  const [info, setInfo] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    api
      .get('/account/family')
      .then((response) => setInfo(response.data))
      .catch((err) => setError(err.response?.data?.message || 'Could not load your family.'));
  }, []);

  if (error) return <p className="alert alert-error" role="alert">{error}</p>;
  if (!info) return <p className="muted">Loading...</p>;

  if (!info.hasFamily) {
    return (
      <div>
        <div className="page-head">
          <h1>My family</h1>
          <p>Family accounts link relatives together under one HMO plan.</p>
        </div>
        <p className="muted">You are not part of a family account. Ask the front desk if you would like one set up.</p>
      </div>
    );
  }

  const owed = info.isHead ? info.members.reduce((sum, m) => sum + (m.balance || 0), 0) : 0;

  return (
    <div>
      <div className="page-head">
        <h1>{info.familyName}</h1>
        <p>
          {info.isHead
            ? 'You are the head of this family. You can see what each member owes.'
            : `The head of this family is ${info.headName}.`}
        </p>
      </div>

      <section className="panel">
        <h2 className="panel-title">Family HMO plan</h2>
        {info.hasPlan ? (
          <p>
            {info.hmoProvider} · policy {info.hmoPolicyNumber} · covers {info.hmoCoveragePercent}% of a bill
            once the front desk applies it and the HMO approves the claim.
          </p>
        ) : (
          <p className="muted">This family has no HMO plan yet.</p>
        )}
      </section>

      <div className="list-head" style={{ marginTop: 24 }}>
        <h2>Members</h2>
        {info.isHead && <span className="count">Total owed {formatNaira(owed)}</span>}
      </div>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Name</th>
              <th>Relationship</th>
              {info.isHead && <th>Bills</th>}
              {info.isHead && <th>HMO covers</th>}
              {info.isHead && <th>Owes</th>}
            </tr>
          </thead>
          <tbody>
            {info.members.map((m) => (
              <tr key={m.patientId}>
                <td>{m.name}</td>
                <td>{m.relationship}</td>
                {info.isHead && <td>{m.billCount ? formatNaira(m.billTotal) : <span className="muted">No bill</span>}</td>}
                {info.isHead && <td>{formatNaira(m.hmoCovers || 0)}</td>}
                {info.isHead && <td>{formatNaira(m.balance || 0)}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {info.isHead && (
        <p className="muted" style={{ fontSize: 13 }}>
          Each person pays their own bill from their own account, or at the front desk.
        </p>
      )}
    </div>
  );
}

export default MyFamily;