import { useState, useEffect, useMemo } from 'react';
import api from './api';
import { formatDateTime } from './format';
import { formatNaira } from './currency';
import { ALL_SLOTS, allowedTimes, describeSchedule } from './visiting';
import { todayLagos, nowTimeLagos, futureSlots, pastDateMessage } from './dates';
import SearchFilter from './SearchFilter';
import StatusBadge from './StatusBadge';
import { useConfirm } from './ConfirmDialog';

const REJECT_REASONS = [
  'Doctor not available at that time',
  "This doctor's field doesn't match the reason for the visit",
  'Other',
];

function Appointments() {
  const confirm = useConfirm();
  const role = localStorage.getItem('role');
  // Only reception staff book on behalf of patients. Administrators can view and manage, but not book.
  const canBook = role === 'RECEPTIONIST';
  const isAdmin = role === 'ADMIN';

  const [appointments, setAppointments] = useState([]);
  const [filtered, setFiltered] = useState([]);
  const [patients, setPatients] = useState([]);
  const [doctors, setDoctors] = useState([]);
  const [visitingList, setVisitingList] = useState([]);

  const [patientId, setPatientId] = useState('');
  const [doctorId, setDoctorId] = useState('');
  const [date, setDate] = useState('');
  const [time, setTime] = useState('');
  const [reason, setReason] = useState('');
  const [bookedTimes, setBookedTimes] = useState([]);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  // Feedback for check-in, approvals and status changes
  const [actionError, setActionError] = useState('');
  const [actionMessage, setActionMessage] = useState('');

  // Rejecting a request: which one, and the reason the admin picks
  const [rejectingId, setRejectingId] = useState(null);
  const [rejectChoice, setRejectChoice] = useState('');
  const [rejectNote, setRejectNote] = useState('');

  useEffect(() => {
    fetchAppointments();
    fetchPatients();
    fetchDoctors();
    fetchVisiting();
  }, []);

  useEffect(() => {
    if (canBook && doctorId && date && !pastDateMessage(date)) {
      fetchAvailability();
    } else {
      setBookedTimes([]);
    }
  }, [doctorId, date]);

  const fetchAppointments = async () => {
    const response = await api.get('/appointments');
    setAppointments(response.data);
  };

  const fetchPatients = async () => {
    const response = await api.get('/patients');
    setPatients(response.data);
  };

  const fetchDoctors = async () => {
    const response = await api.get('/doctors');
    setDoctors(response.data);
  };

  const fetchVisiting = async () => {
    const response = await api.get('/api/visiting-doctors');
    setVisitingList(response.data);
  };

  const fetchAvailability = async () => {
    const response = await api.get('/appointments/availability', {
      params: { doctorId, date },
    });
    setBookedTimes(response.data);
  };

  // A visiting doctor only offers the hours in their weekly schedule
  const visiting = visitingList.find((v) => v.doctorId === doctorId);
  const selectedDoctor = doctors.find((d) => d.id === doctorId);
  const dateError = pastDateMessage(date);
  const scheduled = visiting ? allowedTimes(visiting, date) : ALL_SLOTS;
  // For today, hours that have already passed are not offered
  const slots = futureSlots(scheduled, date);
  const noVisitingHours = Boolean(visiting && date && !dateError && scheduled.length === 0);
  const noTimesLeftToday = Boolean(date && !dateError && scheduled.length > 0 && slots.length === 0);

  const addAppointment = async (e) => {
    e.preventDefault();
    setError('');
    setMessage('');
    if (dateError) {
      setError(dateError);
      return;
    }
    try {
      await api.post('/appointments', {
        patientId,
        doctorId,
        appointmentDate: `${date}T${time}`,
        reason,
        status: 'Scheduled',
      });
      setPatientId('');
      setDoctorId('');
      setDate('');
      setTime('');
      setReason('');
      setMessage('Appointment booked.');
      fetchAppointments();
    } catch (err) {
      setError(err.response?.data?.message || 'Could not book appointment. That time may already be taken.');
    }
  };

  const deleteAppointment = async (id) => {
    if (!(await confirm('Delete this appointment? This cannot be undone.'))) return;
    await api.delete(`/appointments/${id}`);
    fetchAppointments();
  };

  const updateStatus = async (id, newStatus) => {
    setActionError('');
    setActionMessage('');
    try {
      await api.put(`/appointments/${id}/status`, { status: newStatus });
    } catch (err) {
      setActionError(err.response?.data?.message || 'Could not change the status.');
    }
    fetchAppointments();
  };

  const cancelAppointment = async (id) => {
    if (!(await confirm('Cancel this appointment? The time slot will become available again.'))) return;
    await updateStatus(id, 'Cancelled');
  };

  // Confirms the patient came, so the consultation can be billed
  const checkIn = async (appt) => {
    setActionError('');
    setActionMessage('');
    try {
      await api.put(`/appointments/${appt.id}/check-in`);
      setActionMessage(`${getPatientName(appt.patientId)} has been checked in.`);
    } catch (err) {
      setActionError(err.response?.data?.message || 'Could not check the patient in.');
    }
    fetchAppointments();
  };

  // Approving a patient's request turns it into a normal scheduled appointment
  const approve = async (appt) => {
    setActionError('');
    setActionMessage('');
    try {
      await api.put(`/appointments/${appt.id}/approve`);
      setActionMessage(`Approved. ${getPatientName(appt.patientId)} has been notified.`);
    } catch (err) {
      setActionError(err.response?.data?.message || 'Could not approve the request.');
    }
    fetchAppointments();
  };

  const startReject = (appt) => {
    setActionError('');
    setActionMessage('');
    setRejectingId(appt.id);
    setRejectChoice('');
    setRejectNote('');
  };

  const closeReject = () => {
    setRejectingId(null);
    setRejectChoice('');
    setRejectNote('');
  };

  const submitReject = async (e) => {
    e.preventDefault();
    setActionError('');
    setActionMessage('');
    const note = rejectNote.trim();
    const text = rejectChoice === 'Other' ? note : [rejectChoice, note].filter(Boolean).join(': ');
    if (!text) {
      setActionError('Write a short reason for the patient.');
      return;
    }
    const target = appointments.find((a) => a.id === rejectingId);
    try {
      await api.put(`/appointments/${rejectingId}/reject`, { reason: text });
      setActionMessage(`Rejected. ${target ? getPatientName(target.patientId) : 'The patient'} has been told why.`);
      closeReject();
    } catch (err) {
      setActionError(err.response?.data?.message || 'Could not reject the request.');
    }
    fetchAppointments();
  };

  // Check-in is possible on the day of the appointment or later, once it has been approved
  const canCheckIn = (appt) =>
    !appt.attendanceConfirmed &&
    appt.status !== 'Cancelled' &&
    appt.status !== 'Pending' &&
    appt.status !== 'Rejected' &&
    (appt.appointmentDate || '').slice(0, 10) <= todayLagos();

  const getPatientName = (id) => {
    const patient = patients.find((p) => p.id === id);
    return patient ? patient.name : 'Unknown';
  };

  const getDoctorName = (id) => {
    const doctor = doctors.find((d) => d.id === id);
    return doctor ? doctor.name : 'Unknown';
  };

  const getDoctorField = (id) => {
    const doctor = doctors.find((d) => d.id === id);
    return doctor ? doctor.specialization : '';
  };

  // What the admin needs to know about the doctor's availability for a request
  const availabilityNote = (appt) => {
    const v = visitingList.find((item) => item.doctorId === appt.doctorId);
    if (!v) return { text: 'Regular doctor', warn: false };
    const day = (appt.appointmentDate || '').slice(0, 10);
    const hour = (appt.appointmentDate || '').slice(11, 16);
    const base = `Visiting: ${describeSchedule(v.schedule)}`;
    if (!v.active) return { text: `${base}. Bookings are paused`, warn: true };
    if (allowedTimes(v, day).includes(hour)) return { text: `${base}. Within visiting hours`, warn: false };
    return { text: `${base}. Outside visiting hours`, warn: true };
  };

  const timePassed = (appt) =>
    (appt.appointmentDate || '').slice(0, 16) < `${todayLagos()}T${nowTimeLagos()}`;

  const pending = useMemo(
    () =>
      appointments
        .filter((a) => a.status === 'Pending')
        .sort((a, b) => (a.appointmentDate || '').localeCompare(b.appointmentDate || '')),
    [appointments]
  );
  const rejecting = appointments.find((a) => a.id === rejectingId);

  // Memoised so the search box does not re-run on every render
  const searchable = useMemo(
    () =>
      appointments.map((a) => ({
        ...a,
        patientName: patients.find((p) => p.id === a.patientId)?.name || 'Unknown',
        doctorName: doctors.find((d) => d.id === a.doctorId)?.name || 'Unknown',
      })),
    [appointments, patients, doctors]
  );

  return (
    <div>
      <div className="page-head">
        <h1>Appointments</h1>
        <p>
          {canBook
            ? 'Book appointments for patients, check them in when they arrive, and track their status. Only patients who are checked in are charged the consultation fee.'
            : 'Approve or reject appointment requests from patients, and see every appointment and its status. Only patients who are checked in are charged the consultation fee.'}
        </p>
      </div>

      {actionMessage && <p className="alert alert-success">{actionMessage}</p>}
      {actionError && <p className="alert alert-error" role="alert">{actionError}</p>}

      {(isAdmin || canBook) && (
        <section className="panel">
          <div className="list-head">
            <h2 className="panel-title">Waiting for approval</h2>
            <span className="count">
              {pending.length} {pending.length === 1 ? 'request' : 'requests'}
            </span>
          </div>
          <p className="muted" style={{ marginTop: 0 }}>
            {isAdmin
              ? "Check that the reason for the visit matches the doctor's field and that the doctor is available at that time."
              : 'Patients ask for appointments themselves. The administrator approves or rejects each request.'}
          </p>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Patient</th>
                  <th>Doctor</th>
                  <th>Date and time</th>
                  <th>Reason for visit</th>
                  <th>Doctor availability</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {pending.length === 0 && (
                  <tr>
                    <td className="empty" colSpan="6">
                      No requests are waiting.
                    </td>
                  </tr>
                )}
                {pending.map((appt) => {
                  const note = availabilityNote(appt);
                  const passed = timePassed(appt);
                  return (
                    <tr key={appt.id}>
                      <td>{getPatientName(appt.patientId)}</td>
                      <td>
                        {getDoctorName(appt.doctorId)}
                        <br />
                        <span className="muted">{getDoctorField(appt.doctorId)}</span>
                      </td>
                      <td>{formatDateTime(appt.appointmentDate)}</td>
                      <td>{appt.reason}</td>
                      <td>
                        <span className={note.warn ? 'field-error' : 'muted'}>{note.text}</span>
                        {passed && <div className="field-error">That time has already passed</div>}
                      </td>
                      <td>
                        {isAdmin ? (
                          <div className="row-actions">
                            <button
                              type="button"
                              className="btn btn-primary btn-sm"
                              disabled={passed}
                              onClick={() => approve(appt)}
                            >
                              Approve
                            </button>
                            <button
                              type="button"
                              className="btn btn-danger btn-sm"
                              onClick={() => startReject(appt)}
                            >
                              Reject
                            </button>
                          </div>
                        ) : (
                          <span className="muted">Waiting for the administrator</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {isAdmin && rejecting && (
            <form className="form-grid" onSubmit={submitReject} style={{ marginTop: '18px' }}>
              <label className="field">
                <span>Why are you rejecting {getPatientName(rejecting.patientId)}'s request?</span>
                <select value={rejectChoice} onChange={(e) => setRejectChoice(e.target.value)} required>
                  <option value="">Select a reason</option>
                  {REJECT_REASONS.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>Note for the patient {rejectChoice === 'Other' ? '(required)' : '(optional)'}</span>
                <input
                  type="text"
                  maxLength={200}
                  value={rejectNote}
                  onChange={(e) => setRejectNote(e.target.value)}
                  placeholder="For example: Dr Ada visits on Mondays, please try that day"
                />
              </label>
              <div className="form-actions">
                <button type="submit" className="btn btn-danger">
                  Reject request
                </button>
                <button type="button" className="btn btn-quiet" onClick={closeReject}>
                  Cancel
                </button>
              </div>
            </form>
          )}
        </section>
      )}

      {canBook && (
        <section className="panel">
          <h2 className="panel-title">Book an appointment</h2>
          <form className="form-grid" onSubmit={addAppointment}>
            <label className="field">
              <span>Patient</span>
              <select value={patientId} onChange={(e) => setPatientId(e.target.value)} required>
                <option value="">Select a patient</option>
                {patients.map((patient) => (
                  <option key={patient.id} value={patient.id}>
                    {patient.name}
                  </option>
                ))}
              </select>
            </label>

            <label className="field">
              <span>Doctor</span>
              <select
                value={doctorId}
                onChange={(e) => {
                  setDoctorId(e.target.value);
                  setTime('');
                }}
                required
              >
                <option value="">Select a doctor</option>
                {doctors.map((doctor) => {
                  const v = visitingList.find((item) => item.doctorId === doctor.id);
                  return (
                    <option key={doctor.id} value={doctor.id} disabled={Boolean(v && !v.active)}>
                      {doctor.name} ({doctor.specialization}){v ? (v.active ? ' - Visiting' : ' - Visiting, paused') : ''}
                    </option>
                  );
                })}
              </select>
            </label>

            <label className="field">
              <span>Date</span>
              <input
                type="date"
                min={todayLagos()}
                value={date}
                onChange={(e) => {
                  setDate(e.target.value);
                  setTime('');
                }}
                aria-invalid={dateError ? 'true' : undefined}
                required
              />
              {dateError && (
                <small className="field-error" role="alert">
                  {dateError}
                </small>
              )}
            </label>

            <label className="field">
              <span>Time</span>
              <select
                value={time}
                onChange={(e) => setTime(e.target.value)}
                required
                disabled={!doctorId || !date || Boolean(dateError) || noVisitingHours || noTimesLeftToday}
              >
                <option value="">
                  {noVisitingHours
                    ? 'This doctor does not visit on that day'
                    : noTimesLeftToday
                      ? 'No times left today. Pick another day'
                      : doctorId && date && !dateError
                        ? 'Select a time'
                        : 'Pick a doctor and date first'}
                </option>
                {slots.map((slot) => (
                  <option key={slot} value={slot} disabled={bookedTimes.includes(slot)}>
                    {slot} {bookedTimes.includes(slot) ? '(Booked)' : ''}
                  </option>
                ))}
              </select>
            </label>

            <label className="field">
              <span>Reason for visit</span>
              <input type="text" value={reason} onChange={(e) => setReason(e.target.value)} required />
            </label>

            <div className="form-actions">
              <button type="submit" className="btn btn-primary">
                Book appointment
              </button>
            </div>
          </form>
          <p className="muted" style={{ marginTop: '14px', marginBottom: 0 }}>
            Appointments you book here are confirmed straight away. Only requests that patients make themselves wait for approval.
          </p>
          {visiting && (
            <p className="muted" style={{ marginTop: '8px', marginBottom: 0 }}>
              Visiting doctor. Available: {describeSchedule(visiting.schedule)}. The consultation fee of{' '}
              {formatNaira(visiting.consultationFee)} is added to the patient's bill once the patient is checked in.
            </p>
          )}
          {!visiting && selectedDoctor && (
            <p className="muted" style={{ marginTop: '8px', marginBottom: 0 }}>
              {selectedDoctor.consultationFee > 0
                ? `The consultation fee of ${formatNaira(selectedDoctor.consultationFee)} is added to the patient's bill once the patient is checked in.`
                : 'No consultation fee is set for this doctor yet, so nothing will be billed for this visit.'}
            </p>
          )}
          {error && (
            <p className="alert alert-error" role="alert" style={{ marginTop: '16px', marginBottom: 0 }}>
              {error}
            </p>
          )}
          {message && (
            <p className="alert alert-success" style={{ marginTop: '16px', marginBottom: 0 }}>
              {message}
            </p>
          )}
        </section>
      )}

      <div className="list-head">
        <h2>All appointments</h2>
        <span className="count">
          {filtered.length} {filtered.length === 1 ? 'appointment' : 'appointments'}
        </span>
      </div>
      <SearchFilter
        data={searchable}
        fields={['patientName', 'doctorName', 'reason', 'status']}
        onFiltered={setFiltered}
        placeholder="Search appointments by patient, doctor, reason or status..."
      />
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Patient</th>
              <th>Doctor</th>
              <th>Date and time</th>
              <th>Reason</th>
              <th>Status</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {filtered.length === 0 && (
              <tr>
                <td className="empty" colSpan="6">
                  No appointments match your search.
                </td>
              </tr>
            )}
            {filtered.map((appt) => (
              <tr key={appt.id}>
                <td>{getPatientName(appt.patientId)}</td>
                <td>{getDoctorName(appt.doctorId)}</td>
                <td>{formatDateTime(appt.appointmentDate)}</td>
                <td>{appt.reason}</td>
                <td>
                  {appt.status === 'Pending' || appt.status === 'Rejected' ? (
                    <>
                      <StatusBadge status={appt.status} />
                      {appt.status === 'Rejected' && appt.decisionNote && (
                        <div className="notif-meta">{appt.decisionNote}</div>
                      )}
                    </>
                  ) : appt.attendanceConfirmed ? (
                    <>
                      <span className="badge badge-completed">Completed</span>
                      <div className="notif-meta">
                        Checked in{appt.checkedInAt ? ` ${formatDateTime(appt.checkedInAt)}` : ''}
                      </div>
                    </>
                  ) : (
                    <select
                      className="status-select"
                      data-status={appt.status}
                      value={appt.status}
                      onChange={(e) => updateStatus(appt.id, e.target.value)}
                      aria-label="Appointment status"
                    >
                      <option value="Scheduled">Scheduled</option>
                      <option value="Completed">Completed</option>
                      <option value="Missed">Missed</option>
                      <option value="Cancelled">Cancelled</option>
                    </select>
                  )}
                </td>
                <td>
                  <div className="row-actions">
                    {canCheckIn(appt) && (
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        title="Confirm the patient came for this appointment"
                        onClick={() => checkIn(appt)}
                      >
                        Check in
                      </button>
                    )}
                    {isAdmin && (
                      <button
                        type="button"
                        className="btn btn-danger btn-sm"
                        onClick={() => deleteAppointment(appt.id)}
                      >
                        Delete
                      </button>
                    )}
                    {canBook && appt.status === 'Scheduled' && !appt.attendanceConfirmed && (
                      <button
                        type="button"
                        className="btn btn-quiet btn-sm"
                        onClick={() => cancelAppointment(appt.id)}
                      >
                        Cancel
                      </button>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export default Appointments;