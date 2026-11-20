import { useEffect, useState } from 'react';
import api from './api';
import PatientDetailsForm from './PatientDetailsForm';
import { useConfirm } from './ConfirmDialog';
import { formatNaira } from './currency';
import Receipt from './Receipt';
import { statusBadge, statusLabel, claimLabel, lastReceipt } from './billingHelpers';

// Username and email only: the system generates the temporary password
const EMPTY_ACCOUNT = { username: '', email: '' };

// Escapes text before it goes into the printed slip
const escapeHtml = (value) =>
  String(value).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function EmergencyPatients() {
  const confirm = useConfirm();
  const role = localStorage.getItem('role');
  const [patients, setPatients] = useState([]);
  const [selected, setSelected] = useState(null);
  const [bills, setBills] = useState([]);
  const [visits, setVisits] = useState([]);
  const [showForm, setShowForm] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [receipt, setReceipt] = useState(null); // { billId, payment }

  // Account offer: step is 'closed', 'ask' (Yes / Not now) or 'form' (username and email)
  const [accountInfo, setAccountInfo] = useState(null);
  const [accountTarget, setAccountTarget] = useState(null);
  const [accountStep, setAccountStep] = useState('closed');
  const [accountForm, setAccountForm] = useState(EMPTY_ACCOUNT);
  const [accountError, setAccountError] = useState('');

  // The generated login details, shown once: { name, username, password }
  const [credentials, setCredentials] = useState(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => { loadPatients(); }, []);

  const loadPatients = async () => {
    const response = await api.get('/patients/emergency');
    setPatients(response.data);
  };

  const openRecord = async (patient) => {
    setSelected(patient);
    setShowForm(false);
    setMessage('');
    setError('');
    setCredentials(null);
    setAccountStep('closed');
    setAccountError('');
    setAccountInfo(null);
    const [billResponse, visitResponse, accountResponse] = await Promise.all([
      api.get(`/api/bills/patient/${patient.id}`),
      api.get('/api/visitation'),
      api.get(`/patients/${patient.id}/account`),
    ]);
    setBills(billResponse.data);
    setVisits(visitResponse.data.filter((visit) => visit.patientId === patient.id));
    setAccountInfo(accountResponse.data);
  };

  const saveRecord = async (data) => {
    await api.put(`/patients/${selected.id}/medical-profile`, data);
    setMessage('Emergency patient record updated. The changes are now shared with authorized staff.');
    setShowForm(false);
    await loadPatients();
    const refreshed = (await api.get(`/patients/${selected.id}`)).data;
    setSelected(refreshed);
  };

  const createRecord = async (data) => {
    const response = await api.post('/patients/emergency', data);
    const created = response.data;
    setShowForm(false);
    await loadPatients();
    openRecord(created);
    setMessage(`Emergency patient created with hospital ID ${created.patientNumber}.`);
    // Ask whether this patient should also get a login account
    setAccountTarget(created);
    setAccountForm({ ...EMPTY_ACCOUNT, email: created.email || '' });
    setAccountStep('ask');
  };

  const startAccountForm = () => {
    setAccountTarget(selected);
    setAccountForm({ ...EMPTY_ACCOUNT, email: selected?.email || '' });
    setAccountError('');
    setAccountStep('form');
  };

  const submitAccount = async (e) => {
    e.preventDefault();
    setAccountError('');
    try {
      const response = await api.post(`/patients/${accountTarget.id}/account`, accountForm);
      setAccountInfo({ hasAccount: true, username: response.data.username, temporaryPassword: true });
      setCredentials({
        name: accountTarget.name,
        username: response.data.username,
        password: response.data.temporaryPassword,
      });
      setCopied(false);
      setMessage(`Account created for ${accountTarget.name}.`);
      setAccountStep('closed');
      setAccountForm(EMPTY_ACCOUNT);
      await loadPatients();
      const refreshed = (await api.get(`/patients/${accountTarget.id}`)).data;
      setSelected(refreshed);
    } catch (err) {
      setAccountError(err.response?.data?.message || 'Could not create the account.');
    }
  };

  // Makes a new temporary password when the first one was lost (only while the patient has not changed it)
  const newTemporaryPassword = async () => {
    setError('');
    const ok = await confirm(
      `Generate a new temporary password for ${selected.name}? The old one will stop working.`,
      { title: 'New temporary password', confirmLabel: 'Generate', danger: false }
    );
    if (!ok) return;
    try {
      const response = await api.put(`/patients/${selected.id}/account`);
      setCredentials({
        name: selected.name,
        username: response.data.username,
        password: response.data.temporaryPassword,
      });
      setCopied(false);
      setMessage('');
    } catch (err) {
      setError(err.response?.data?.message || 'Could not generate a new password.');
    }
  };

  const copyPassword = async () => {
    try {
      await navigator.clipboard.writeText(credentials.password);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch (err) {
      window.alert('Could not copy automatically. Select the password and copy it by hand.');
    }
  };

  const printSlip = () => {
    const win = window.open('', '_blank', 'width=480,height=600');
    if (!win) {
      window.alert('Allow pop-ups to print the slip, or copy the password instead.');
      return;
    }
    win.document.write(`<!doctype html>
<html>
<head>
  <title>MediCore login slip</title>
  <style>
    body { font-family: Arial, Helvetica, sans-serif; padding: 28px; color: #111; }
    h1 { margin: 0 0 4px; font-size: 22px; }
    .sub { color: #555; margin: 0 0 22px; }
    .row { margin: 14px 0; }
    .label { display: block; font-size: 12px; text-transform: uppercase; letter-spacing: 1px; color: #555; }
    .value { font-size: 20px; font-weight: 700; }
    .password { font-family: Consolas, monospace; font-size: 28px; letter-spacing: 3px; }
    .note { margin-top: 26px; font-size: 13px; color: #333; border-top: 1px solid #bbb; padding-top: 12px; }
  </style>
</head>
<body>
  <h1>MediCore</h1>
  <p class="sub">Patient login details</p>
  <div class="row"><span class="label">Patient</span><span class="value">${escapeHtml(credentials.name)}</span></div>
  <div class="row"><span class="label">Username</span><span class="value">${escapeHtml(credentials.username)}</span></div>
  <div class="row"><span class="label">Temporary password</span><span class="value password">${escapeHtml(credentials.password)}</span></div>
  <div class="row"><span class="label">Log in at</span><span class="value">${escapeHtml(window.location.origin)}</span></div>
  <p class="note">You will be asked to choose your own password the first time you log in. Keep this slip safe until then, and do not share it.</p>
</body>
</html>`);
    win.document.close();
    win.focus();
    win.print();
  };

  // Takes the whole remaining balance in cash, then shows the receipt
  const payBalance = async (bill) => {
    const response = await api.post(`/api/bills/${bill.id}/pay`, { method: 'Cash' });
    await openRecord(selected);
    setReceipt({ billId: response.data.id, payment: lastReceipt(response.data) });
  };

  return (
    <div>
      <div className="page-head">
        <h1>Emergency Patients</h1>
        <p>Patients without hospital accounts can still have a complete medical record, billing history and visitation record.</p>
      </div>

      {(role === 'ADMIN' || role === 'DOCTOR' || role === 'RECEPTIONIST') && (
        <section className="panel">
          <div className="list-head">
            <h2>Emergency intake</h2>
            <button className="btn btn-primary" type="button" onClick={() => { setSelected(null); setCredentials(null); setAccountStep('closed'); setShowForm(true); }}>
              + Register emergency patient
            </button>
          </div>
          {showForm && !selected && <PatientDetailsForm onSave={createRecord} onCancel={() => setShowForm(false)} showStaffFields />}
        </section>
      )}

      {message && <p className="alert alert-success">{message}</p>}
      {error && <p className="alert alert-error" role="alert">{error}</p>}

      {credentials && (
        <section className="panel prompt-card" aria-label="Temporary login details">
          <h2 className="panel-title">Login details for {credentials.name}</h2>
          <p className="muted">Give these to the patient now. The password is shown only this once.</p>
          <div className="info-grid">
            <div><span className="label">Username</span>{credentials.username}</div>
            <div>
              <span className="label">Temporary password</span>
              <code style={{ fontSize: '1.5rem', fontWeight: 700, letterSpacing: '2px' }}>{credentials.password}</code>
            </div>
          </div>
          <p className="muted">The patient will be asked to choose their own password the first time they log in.</p>
          <div className="row-actions">
            <button type="button" className="btn btn-primary" onClick={copyPassword}>
              {copied ? 'Copied' : 'Copy password'}
            </button>
            <button type="button" className="btn btn-quiet" onClick={printSlip}>Print slip</button>
            <button type="button" className="btn btn-quiet" onClick={() => setCredentials(null)}>Done</button>
          </div>
        </section>
      )}

      {accountStep !== 'closed' && accountTarget && (
        <section className="panel prompt-card" aria-label="Create patient account">
          <h2 className="panel-title">Give {accountTarget.name} an account?</h2>
          {accountStep === 'ask' ? (
            <>
              <p className="muted">
                With an account, the patient can log in to see their profile, appointments, bills and visit requests.
                You can also do this later from the patient's record.
              </p>
              <div className="row-actions">
                <button type="button" className="btn btn-primary" onClick={() => setAccountStep('form')}>
                  Yes, create an account
                </button>
                <button type="button" className="btn btn-quiet" onClick={() => setAccountStep('closed')}>
                  Not now
                </button>
              </div>
            </>
          ) : (
            <form className="form-grid" onSubmit={submitAccount} noValidate>
              <label className="field">
                <span>Username</span>
                <input
                  type="text"
                  autoComplete="off"
                  value={accountForm.username}
                  onChange={(e) => setAccountForm({ ...accountForm, username: e.target.value })}
                />
                <small className="field-hint">3 to 30 letters, numbers, dots, dashes or underscores.</small>
              </label>
              <label className="field">
                <span>Email</span>
                <input
                  type="email"
                  autoComplete="off"
                  value={accountForm.email}
                  onChange={(e) => setAccountForm({ ...accountForm, email: e.target.value })}
                />
                <small className="field-hint">Becomes the patient's account email. It is used if they forget their password.</small>
              </label>
              <p className="muted field-full" style={{ margin: 0 }}>
                A temporary password is generated automatically and shown once after the account is created.
              </p>
              <div className="form-actions">
                <button type="submit" className="btn btn-primary">Create account</button>
                <button type="button" className="btn btn-quiet" onClick={() => setAccountStep('closed')}>Cancel</button>
              </div>
            </form>
          )}
          {accountError && (
            <p className="alert alert-error" role="alert" style={{ marginTop: '16px', marginBottom: 0 }}>
              {accountError}
            </p>
          )}
        </section>
      )}

      <div className="list-head"><h2>Emergency records</h2><span className="count">{patients.length} patient{patients.length === 1 ? '' : 's'}</span></div>
      <div className="table-wrap">
        <table>
          <thead><tr><th>Hospital ID</th><th>Name</th><th>Age</th><th>Blood group</th><th>Diagnosis</th><th>Actions</th></tr></thead>
          <tbody>
            {patients.length === 0 && <tr><td className="empty" colSpan="6">No emergency patients registered yet.</td></tr>}
            {patients.map((patient) => (
              <tr key={patient.id}>
                <td>{patient.patientNumber || '—'}</td><td>{patient.name}</td><td>{patient.age}</td>
                <td>{patient.bloodGroup || '—'} {patient.rhFactor || ''}</td>
                <td>{patient.diagnosis || 'Not recorded'}</td>
                <td><button className="btn btn-quiet btn-sm" type="button" onClick={() => openRecord(patient)}>View record</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {selected && (
        <section className="panel" style={{ marginTop: '24px' }}>
          <div className="list-head">
            <div>
              <h2>{selected.name}</h2>
              <p className="muted">
                Hospital ID: {selected.patientNumber || '—'} ·{' '}
                {accountInfo?.hasAccount ? `Has an account (${accountInfo.username})` : 'Emergency / no account'}
                {accountInfo?.hasAccount && (
                  <>
                    {' '}·{' '}
                    {accountInfo.temporaryPassword
                      ? <span className="badge badge-partial">Temporary password: not changed yet</span>
                      : <span className="badge badge-completed">Password set by the patient</span>}
                  </>
                )}
              </p>
            </div>
            <div className="row-actions">
              {accountInfo && !accountInfo.hasAccount && accountStep === 'closed' && (
                <button className="btn btn-primary btn-sm" type="button" onClick={startAccountForm}>
                  Give this patient an account
                </button>
              )}
              {accountInfo?.hasAccount && accountInfo.temporaryPassword && (
                <button className="btn btn-quiet btn-sm" type="button" onClick={newTemporaryPassword}>
                  Generate new temporary password
                </button>
              )}
              <button className="btn btn-quiet btn-sm" type="button" onClick={() => setShowForm(!showForm)}>{showForm ? 'Close editor' : 'Edit medical record'}</button>
            </div>
          </div>
          {showForm ? <PatientDetailsForm patient={selected} onSave={saveRecord} onCancel={() => setShowForm(false)} showStaffFields /> : (
            <>
              <div className="info-grid">
                <div><span className="label">Medical history</span>{selected.medicalHistory || 'Not recorded'}</div>
                <div><span className="label">Allergies</span>{selected.allergies || 'None recorded'}</div>
                <div><span className="label">Disabilities</span>{selected.disabilities || 'None recorded'}</div>
                <div><span className="label">Emergency contact</span>{selected.emergencyContactName || 'Not recorded'} {selected.emergencyContactPhone || ''}</div>
                <div><span className="label">Insurance</span>{selected.insuranceProvider || 'Not recorded'} {selected.insuranceNumber || ''}</div>
                <div><span className="label">Clinical notes</span>{selected.notes || 'None recorded'}</div>
              </div>

              <div className="list-head" style={{ marginTop: '24px' }}><h3>Payment status</h3></div>
              <div className="table-wrap"><table><thead><tr><th>Bill</th><th>Total</th><th>HMO</th><th>Balance</th><th>Status</th><th>Action</th></tr></thead><tbody>
                {bills.length === 0 && <tr><td className="empty" colSpan="6">No bills for this patient.</td></tr>}
                {bills.map((bill) => (
                  <tr key={bill.id}>
                    <td>{bill.items?.map((item) => item.description).join(', ')}</td>
                    <td>{formatNaira(bill.total)}</td>
                    <td>{bill.hmoCoveredAmount > 0 ? `${bill.hmoProvider}: ${formatNaira(bill.hmoCoveredAmount)} (${claimLabel(bill.claimStatus)})` : <span className="muted">None</span>}</td>
                    <td>{formatNaira(bill.balance)}</td>
                    <td><span className={statusBadge(bill.status)}>{statusLabel(bill.status)}</span></td>
                    <td>
                      <div className="row-actions">
                        {bill.balance > 0 && (role === 'ADMIN' || role === 'RECEPTIONIST') && <button className="btn btn-primary btn-sm" onClick={() => payBalance(bill)}>Pay balance</button>}
                        {lastReceipt(bill) && <button className="btn btn-quiet btn-sm" onClick={() => setReceipt({ billId: bill.id, payment: lastReceipt(bill) })}>Receipt</button>}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody></table></div>

              <div className="list-head" style={{ marginTop: '24px' }}><h3>Visitations</h3></div>
              <div className="table-wrap"><table><thead><tr><th>Visitor</th><th>Relation</th><th>Date</th><th>Time</th><th>Status</th></tr></thead><tbody>
                {visits.length === 0 && <tr><td className="empty" colSpan="5">No visitation records.</td></tr>}
                {visits.map((visit) => <tr key={visit.id}><td>{visit.visitorName}</td><td>{visit.relation || '—'}</td><td>{visit.visitDate}</td><td>{visit.timeSlot}</td><td>{visit.status}</td></tr>)}
              </tbody></table></div>
            </>
          )}
        </section>
      )}
      {receipt && <Receipt billId={receipt.billId} paymentNumber={receipt.payment} onClose={() => setReceipt(null)} />}
    </div>
  );
}

export default EmergencyPatients;