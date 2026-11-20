import { lazy, Suspense, useState, useEffect } from 'react';
import axios from 'axios';
import IdCard from './IdCard';
import PhotoApprovals from './PhotoApprovals';
import './IdCard.css';

// The photo checker is only loaded when someone opens the upload panel
const PassportPhotoUpload = lazy(() => import('./PassportPhotoUpload'));

// Change this if your backend runs on a different address
const API = `${import.meta.env.VITE_API_URL || 'http://localhost:8080'}/api/id-cards`;

function authHeader() {
  return { headers: { Authorization: `Bearer ${localStorage.getItem('token')}` } };
}

export default function IdCardLauncher({ role }) {
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState('me'); // 'me' | 'patient' | 'staff' | 'photos'
  const [list, setList] = useState([]);
  const [selected, setSelected] = useState('');
  const [card, setCard] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [uploading, setUploading] = useState(false);

  const canBrowsePatients = role === 'ADMIN' || role === 'RECEPTIONIST';
  const canBrowseStaff = role === 'ADMIN';
  const canReviewPhotos = role === 'ADMIN' || role === 'RECEPTIONIST';

  // Where the card is loaded from, and where a photo for this card is uploaded
  const cardUrl =
    mode === 'me' ? `${API}/me`
    : mode === 'patient' && selected ? `${API}/patient/${selected}`
    : mode === 'staff' && selected ? `${API}/staff/${selected}`
    : '';
  const photoUrl =
    mode === 'me' ? `${API}/photo/me`
    : mode === 'patient' && selected ? `${API}/photo/patient/${selected}`
    : '';
  const canChangePhoto = Boolean(card && photoUrl) && (mode === 'me' || canBrowsePatients);

  const loadCard = (url) => {
    setError('');
    axios
      .get(url, authHeader())
      .then((res) => setCard(res.data))
      .catch(() => {
        setCard(null);
        setError('Could not load the ID card.');
      });
  };

  useEffect(() => {
    if (!open) return;
    setCard(null);
    setError('');
    setNotice('');
    setSelected('');
    setList([]);
    setUploading(false);
    if (mode === 'me') {
      loadCard(`${API}/me`);
      return;
    }
    if (mode === 'photos') return;
    axios
      .get(`${API}/${mode === 'patient' ? 'patients' : 'staff'}`, authHeader())
      .then((res) => setList(res.data))
      .catch(() => setError('Could not load the list.'));
  }, [open, mode]);

  const handleSelect = (e) => {
    const id = e.target.value;
    setSelected(id);
    setNotice('');
    setUploading(false);
    if (id) {
      loadCard(`${API}/${mode}/${id}`);
    } else {
      setCard(null);
    }
  };

  const handleClose = () => {
    setOpen(false);
    setMode('me');
    setUploading(false);
  };

  // Called by the upload panel. If it fails, the panel shows the server's message.
  const uploadPhoto = async (image) => {
    const response = await axios.post(photoUrl, { image }, authHeader());
    setUploading(false);
    setNotice(response.data.message || 'Photo uploaded.');
    loadCard(cardUrl);
  };

  const removePhoto = async () => {
    if (!window.confirm('Remove the photo from this card?')) return;
    setError('');
    try {
      await axios.delete(photoUrl, authHeader());
      setNotice('Photo removed.');
      loadCard(cardUrl);
    } catch (err) {
      setError(err.response?.data?.message || 'Could not remove the photo.');
    }
  };

  return (
    <>
      <button className="idc-fab" onClick={() => setOpen(true)}>ID Card</button>

      {open && (
        <div className="idc-overlay" onClick={handleClose}>
          <div className="idc-modal" onClick={(e) => e.stopPropagation()}>
            <div className="idc-modal-top">
              <h3>ID Card</h3>
              <button className="idc-close" onClick={handleClose}>&times;</button>
            </div>

            {(canBrowsePatients || canBrowseStaff) && (
              <div className="idc-tabs">
                <button className={`idc-tab ${mode === 'me' ? 'active' : ''}`} onClick={() => setMode('me')}>My card</button>
                {canBrowsePatients && (
                  <button className={`idc-tab ${mode === 'patient' ? 'active' : ''}`} onClick={() => setMode('patient')}>Patients</button>
                )}
                {canBrowseStaff && (
                  <button className={`idc-tab ${mode === 'staff' ? 'active' : ''}`} onClick={() => setMode('staff')}>Staff</button>
                )}
                {canReviewPhotos && (
                  <button className={`idc-tab ${mode === 'photos' ? 'active' : ''}`} onClick={() => setMode('photos')}>Photos</button>
                )}
              </div>
            )}

            {mode === 'photos' ? (
              <PhotoApprovals />
            ) : (
              <>
                {mode !== 'me' && (
                  <select className="idc-select" value={selected} onChange={handleSelect}>
                    <option value="">
                      {mode === 'patient' ? 'Select a patient' : 'Select a staff member'}
                    </option>
                    {list.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.patientNumber ? `${item.patientNumber} · ` : ''}{item.name}{item.role ? ` (${item.role})` : ''}
                      </option>
                    ))}
                  </select>
                )}

                {error && <div className="idc-error">{error}</div>}
                {mode !== 'me' && !card && !error && (
                  <div className="idc-hint">Choose someone from the list to see their card.</div>
                )}

                <div className="idc-print-area">
                  <IdCard card={card} />
                </div>

                {card && card.photoStatus === 'PENDING' && (
                  <div className="idc-status">
                    Photo awaiting approval. The card keeps its current photo until it is approved.
                  </div>
                )}
                {card && card.photoStatus === 'REJECTED' && (
                  <div className="idc-status idc-status-bad">
                    Photo rejected{card.photoNote ? `: ${card.photoNote}` : ''}. Please upload a new one.
                  </div>
                )}
                {notice && <div className="idc-ok">{notice}</div>}

                {canChangePhoto && !uploading && (
                  <div className="idc-actions">
                    <button
                      type="button"
                      className="idc-btn"
                      onClick={() => {
                        setNotice('');
                        setUploading(true);
                      }}
                    >
                      {card.photo ? 'Change photo' : 'Upload passport photo'}
                    </button>
                    {card.photoStatus && card.photoStatus !== 'NONE' && (
                      <button type="button" className="idc-btn" onClick={removePhoto}>
                        Remove photo
                      </button>
                    )}
                  </div>
                )}

                {canChangePhoto && uploading && (
                  <Suspense fallback={<div className="idc-hint">Loading the photo checker...</div>}>
                    <PassportPhotoUpload
                      subject={card.name}
                      onSubmit={uploadPhoto}
                      onCancel={() => setUploading(false)}
                    />
                  </Suspense>
                )}

                <button className="idc-print-btn" disabled={!card} onClick={() => window.print()}>
                  Print card
                </button>
              </>
            )}
          </div>
        </div>
      )}
    </>
  );
}