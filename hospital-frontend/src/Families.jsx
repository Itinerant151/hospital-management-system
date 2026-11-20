import { useCallback, useEffect, useState } from 'react';
import api from './api';
import { formatNaira } from './currency';
import { useConfirm } from './ConfirmDialog';

const RELATIONSHIPS = ['Spouse', 'Child', 'Parent', 'Sibling', 'Other'];
const EMPTY_PLAN = { name: '', provider: '', policy: '', percent: '' };

function Families() {
  const confirm = useConfirm();
  const [list, setList] = useState([]);
  const [patients, setPatients] = useState([]);
  const [detail, setDetail] = useState(null);
  const [plan, setPlan] = useState(EMPTY_PLAN);
  const [newName, setNewName] = useState('');
  const [newHead, setNewHead] = useState('');
  const [addPatient, setAddPatient] = useState('');
  const [addRelationship, setAddRelationship] = useState('Child');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const loadList = useCallback(async () => {
    try {
      const response = await api.get('/api/frontdesk/families');
      setList(response.data);
    } catch (err) {
      setError(err.response?.data?.message || 'Could not load the families.');
    }
  }, []);

  useEffect(() => {
    loadList();
    api.get('/patients').then((r) => setPatients(r.data)).catch(() => {});
  }, [loadList]);

  const showDetail = (data) => {
    setDetail(data);
    setPlan({
      name: data.name || '',
      provider: data.hmoProvider || '',
      policy: data.hmoPolicyNumber || '',
      percent: data.hmoCoveragePercent ? String(data.hmoCoveragePercent) : '',
    });
  };

  const fail = (err, fallback) => setError(err.response?.data?.message || fallback);

  const run = async (work) => {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await work();
    } finally {
      setBusy(false);
    }
  };

  const openFamily = (id) =>
    run(async () => {
      try {
        const response = await api.get(`/api/frontdesk/families/${id}`);
        showDetail(response.data);
      } catch (err) {
        fail(err, 'Could not open the family.');
      }
    });

  const createFamily = (event) => {
    event.preventDefault();
    return run(async () => {
      try {
        const response = await api.post('/api/frontdesk/families', { name: newName, headPatientId: newHead });
        setNewName('');
        setNewHead('');
        showDetail(response.data);
        setMessage('Family created. Add the other members below.');
        loadList();
      } catch (err) {
        fail(err, 'Could not create the family.');
      }
    });
  };

  const savePlan = (event) => {
    event.preventDefault();
    return run(async () => {
      try {
        const response = await api.put(`/api/frontdesk/families/${detail.id}`, {
          name: plan.name,
          hmoProvider: plan.provider,
          hmoPolicyNumber: plan.policy,
          hmoCoveragePercent: plan.percent === '' ? 0 : plan.percent,
        });
        showDetail(response.data);
        setMessage('Family details saved.');
        loadList();
      } catch (err) {
        fail(err, 'Could not save the family.');
      }
    });
  };

  const addMember = (event) => {
    event.preventDefault();
    return run(async () => {
      try {
        const response = await api.post(`/api/frontdesk/families/${detail.id}/members`, {
          patientId: addPatient,
          relationship: addRelationship,
        });
        showDetail(response.data);
        setAddPatient('');
        setMessage('Member added.');
        loadList();
      } catch (err) {
        fail(err, 'Could not add the member.');
      }
    });
  };

  const removeMember = async (member) => {
    if (!(await confirm(`Remove ${member.name} from this family?`))) return;
    run(async () => {
      try {
        const response = await api.delete(`/api/frontdesk/families/${detail.id}/members/${member.patientId}`);
        showDetail(response.data);
        setMessage(`${member.name} was removed.`);
        loadList();
      } catch (err) {
        fail(err, 'Could not remove the member.');
      }
    });
  };

  const makeHead = (member) =>
    run(async () => {
      try {
        const response = await api.put(`/api/frontdesk/families/${detail.id}`, { headPatientId: member.patientId });
        showDetail(response.data);
        setMessage(`${member.name} is now the head of the family.`);
        loadList();
      } catch (err) {
        fail(err, 'Could not change the head.');
      }
    });

  const applyPlan = (member) =>
    run(async () => {
      try {
        const response = await api.post(
          `/api/frontdesk/families/${detail.id}/members/${member.patientId}/apply-plan`
        );
        setMessage(`${member.name}: ${response.data.message}`);
        const refreshed = await api.get(`/api/frontdesk/families/${detail.id}`);
        showDetail(refreshed.data);
      } catch (err) {
        fail(err, 'Could not apply the family plan.');
      }
    });

  const dissolve = async () => {
    if (!(await confirm(`Dissolve the ${detail.name} family? Existing bills are not changed.`))) return;
    run(async () => {
      try {
        await api.delete(`/api/frontdesk/families/${detail.id}`);
        setDetail(null);
        setMessage('Family removed.');
        loadList();
      } catch (err) {
        fail(err, 'Could not remove the family.');
      }
    });
  };

  // Patients who are not in a family yet
  const taken = new Set(list.flatMap((f) => f.memberIds || []));
  const available = patients
    .filter((p) => !taken.has(p.id))
    .sort((a, b) => String(a.name).localeCompare(String(b.name)));

  const patientLabel = (p) => `${p.patientNumber ? `${p.patientNumber} · ` : ''}${p.name}`;

  return (
    <div>
      <div className="page-head">
        <h1>Families</h1>
        <p>
          Link family members together and give them one HMO plan. The plan can then be put on any
          member's bill with one click.
        </p>
      </div>

      {message && <p className="alert alert-success">{message}</p>}
      {error && <p className="alert alert-error" role="alert">{error}</p>}

      <section className="panel">
        <h2 className="panel-title">New family</h2>
        <form onSubmit={createFamily} style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          <input
            type="text"
            placeholder="Family name, e.g. Adeyemi family"
            maxLength={80}
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            required
          />
          <select value={newHead} onChange={(e) => setNewHead(e.target.value)} required>
            <option value="">Head of the family</option>
            {available.map((p) => (
              <option key={p.id} value={p.id}>{patientLabel(p)}</option>
            ))}
          </select>
          <button type="submit" className="btn btn-primary" disabled={busy}>Create family</button>
        </form>
      </section>

      {detail && (
        <section className="panel" style={{ marginTop: 16 }}>
          <div className="list-head">
            <h2 className="panel-title">{detail.name}</h2>
            <div className="row-actions">
              <button type="button" className="btn btn-danger btn-sm" onClick={dissolve}>Dissolve family</button>
              <button type="button" className="btn btn-quiet btn-sm" onClick={() => setDetail(null)}>Close</button>
            </div>
          </div>

          <h3 style={{ marginBottom: 8 }}>Family HMO plan</h3>
          <form onSubmit={savePlan} style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'flex-end' }}>
            <label style={{ display: 'flex', flexDirection: 'column', fontSize: 13, gap: 2 }}>
              Family name
              <input type="text" maxLength={80} value={plan.name} onChange={(e) => setPlan({ ...plan, name: e.target.value })} />
            </label>
            <label style={{ display: 'flex', flexDirection: 'column', fontSize: 13, gap: 2 }}>
              HMO provider
              <input type="text" maxLength={120} value={plan.provider} onChange={(e) => setPlan({ ...plan, provider: e.target.value })} />
            </label>
            <label style={{ display: 'flex', flexDirection: 'column', fontSize: 13, gap: 2 }}>
              Policy number
              <input type="text" maxLength={60} value={plan.policy} onChange={(e) => setPlan({ ...plan, policy: e.target.value })} />
            </label>
            <label style={{ display: 'flex', flexDirection: 'column', fontSize: 13, gap: 2 }}>
              Coverage (%)
              <input
                type="number"
                min="0"
                max="100"
                step="any"
                style={{ width: 100 }}
                value={plan.percent}
                onChange={(e) => setPlan({ ...plan, percent: e.target.value })}
              />
            </label>
            <button type="submit" className="btn btn-primary" disabled={busy}>Save</button>
          </form>
          <p className="muted" style={{ fontSize: 13 }}>
            {detail.hasPlan
              ? `Current plan: ${detail.hmoProvider}, policy ${detail.hmoPolicyNumber}, covers ${detail.hmoCoveragePercent}%.`
              : 'No HMO plan yet. Leave the coverage empty to remove a plan.'}
          </p>

          <h3 style={{ margin: '16px 0 8px' }}>Members</h3>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Patient</th>
                  <th>Relationship</th>
                  <th>Bills</th>
                  <th>HMO covers</th>
                  <th>Owes</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {detail.members.map((m) => (
                  <tr key={m.patientId}>
                    <td>{m.patientNumber ? `${m.patientNumber} · ` : ''}{m.name}</td>
                    <td>{m.relationship}</td>
                    <td>{m.billCount ? formatNaira(m.billTotal) : <span className="muted">No bill</span>}</td>
                    <td>{formatNaira(m.hmoCovers || 0)}</td>
                    <td>{formatNaira(m.balance || 0)}</td>
                    <td>
                      <div className="row-actions">
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          disabled={busy || !detail.hasPlan}
                          title={detail.hasPlan ? '' : 'Set the family HMO plan first'}
                          onClick={() => applyPlan(m)}
                        >
                          Apply family plan
                        </button>
                        {!m.head && (
                          <>
                            <button type="button" className="btn btn-quiet btn-sm" disabled={busy} onClick={() => makeHead(m)}>
                              Make head
                            </button>
                            <button type="button" className="btn btn-quiet btn-sm" disabled={busy} onClick={() => removeMember(m)}>
                              Remove
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <form onSubmit={addMember} style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 12 }}>
            <select value={addPatient} onChange={(e) => setAddPatient(e.target.value)} required>
              <option value="">Add a member</option>
              {available.map((p) => (
                <option key={p.id} value={p.id}>{patientLabel(p)}</option>
              ))}
            </select>
            <select value={addRelationship} onChange={(e) => setAddRelationship(e.target.value)}>
              {RELATIONSHIPS.map((r) => (
                <option key={r}>{r}</option>
              ))}
            </select>
            <button type="submit" className="btn btn-quiet" disabled={busy}>Add to family</button>
          </form>
        </section>
      )}

      <div className="list-head" style={{ marginTop: 24 }}>
        <h2>All families</h2>
        <span className="count">{list.length} {list.length === 1 ? 'family' : 'families'}</span>
      </div>
      <div className="table-wrap">
        <table>
          <thead>
            <tr><th>Family</th><th>Head</th><th>Members</th><th>HMO plan</th><th>Actions</th></tr>
          </thead>
          <tbody>
            {list.length === 0 && <tr><td className="empty" colSpan="5">No families yet.</td></tr>}
            {list.map((f) => (
              <tr key={f.id}>
                <td>{f.name}</td>
                <td>{f.headName}</td>
                <td>{f.memberCount}</td>
                <td>
                  {f.hasPlan ? `${f.hmoProvider} · ${f.hmoCoveragePercent}%` : <span className="muted">No plan</span>}
                </td>
                <td>
                  <button type="button" className="btn btn-quiet btn-sm" onClick={() => openFamily(f.id)}>
                    Open
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export default Families;