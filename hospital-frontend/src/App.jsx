import { useState, useEffect, useRef } from 'react';
import Login from './Login';
import Signup from './Signup';
import ForgotPassword from './ForgotPassword';
import ResetPassword from './ResetPassword';
import AdminPage from './AdminPage';
import PatientPage from './PatientPage';
import DoctorPage from './DoctorPage';
import ReceptionistPage from './ReceptionistPage';
import LaboratoryStaffPage from './LaboratoryStaffPage';
import PharmacistPage from './PharmacistPage';
import IdCardLauncher from './IdCardLauncher';
import BackupLauncher from './BackupLauncher';
import VerifyStaff from './VerifyStaff';
import VerifyEmail from './VerifyEmail';

// Patients are signed out after this long with no activity, warned during the last minute.
// Staff are never timed out by the browser: they stay signed in until they log out themselves.
const IDLE_LIMIT_MS = 15 * 60 * 1000;
const IDLE_WARNING_MS = 60 * 1000;
const ACTIVITY_EVENTS = ['mousemove', 'mousedown', 'keydown', 'scroll', 'touchstart'];

// A password reset link looks like http://localhost:5173/?reset=TOKEN
function getResetToken() {
  return new URLSearchParams(window.location.search).get('reset');
}

// A staff verification link looks like http://localhost:5173/?verify=MC-S-1A2B3C
function getVerifyParams() {
  const params = new URLSearchParams(window.location.search);
  return { active: params.has('verify'), code: params.get('verify') || '' };
}

// An email verification link looks like http://localhost:5173/?verifyEmail=TOKEN
function getVerifyEmailParams() {
  const params = new URLSearchParams(window.location.search);
  return { active: params.has('verifyEmail'), token: params.get('verifyEmail') || '' };
}

function App() {
  const [role, setRole] = useState(null);
  const [resetToken] = useState(getResetToken);
  const [verify] = useState(getVerifyParams);
  const [verifyEmail] = useState(getVerifyEmailParams);
  const [view, setView] = useState(() => (getResetToken() ? 'reset' : 'login'));
  const [notice, setNotice] = useState('');
  const [idleSecondsLeft, setIdleSecondsLeft] = useState(null);
  const lastActivity = useRef(Date.now());
  const warningShown = useRef(false);

  useEffect(() => {
    const storedRole = localStorage.getItem('role');
    if (storedRole && !getResetToken()) {
      setRole(storedRole);
    }
  }, []);

  const handleLogout = () => {
    localStorage.removeItem('token');
    localStorage.removeItem('role');
    localStorage.removeItem('username');
    warningShown.current = false;
    setIdleSecondsLeft(null);
    setRole(null);
    setView('login');
  };

  const handleLoginSuccess = (newRole) => {
    setNotice('');
    setRole(newRole);
  };

  const handleResetDone = () => {
    window.history.replaceState({}, '', window.location.pathname);
    localStorage.removeItem('token');
    localStorage.removeItem('role');
    localStorage.removeItem('username');
    setNotice('Password updated. Log in with your new password.');
    setView('login');
  };

  // Automatic sign-out after a period of inactivity. This only applies to patients.
  useEffect(() => {
    if (role !== 'PATIENT') return undefined;

    lastActivity.current = Date.now();
    warningShown.current = false;

    // Once the warning is showing, only the "Stay signed in" button counts as activity
    const markActive = () => {
      if (!warningShown.current) lastActivity.current = Date.now();
    };
    ACTIVITY_EVENTS.forEach((name) => window.addEventListener(name, markActive, { passive: true }));

    const check = () => {
      const idle = Date.now() - lastActivity.current;
      if (idle >= IDLE_LIMIT_MS) {
        handleLogout();
        setNotice('You were signed out because you were inactive for a while. Log in again to continue.');
      } else if (idle >= IDLE_LIMIT_MS - IDLE_WARNING_MS) {
        warningShown.current = true;
        setIdleSecondsLeft(Math.ceil((IDLE_LIMIT_MS - idle) / 1000));
      }
    };

    const timer = setInterval(check, 1000);
    document.addEventListener('visibilitychange', check);

    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', check);
      ACTIVITY_EVENTS.forEach((name) => window.removeEventListener(name, markActive));
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [role]);

  const stayLoggedIn = () => {
    lastActivity.current = Date.now();
    warningShown.current = false;
    setIdleSecondsLeft(null);
  };

  // Public staff verification page (works whether or not you are logged in)
  if (verify.active) {
    return (
      <VerifyStaff
        initialCode={verify.code}
        onBack={() => { window.location.href = window.location.pathname; }}
      />
    );
  }

  // Email verification page (opened from the link we send after signup)
  if (verifyEmail.active) {
    return (
      <VerifyEmail
        initialEmail={verifyEmail.token}
        onDone={() => { window.location.href = window.location.pathname; }}
      />
    );
  }

  // Not logged in: show login, signup or the password reset screens
  if (!role) {
    if (view === 'reset') {
      return <ResetPassword token={resetToken} onDone={handleResetDone} />;
    }
    if (view === 'signup') {
      return <Signup onSignupSuccess={() => setView('login')} />;
    }
    if (view === 'forgot') {
      return <ForgotPassword onBack={() => setView('login')} />;
    }
    return (
      <Login
        notice={notice}
        onLoginSuccess={handleLoginSuccess}
        onShowSignup={() => setView('signup')}
        onShowForgot={() => setView('forgot')}
      />
    );
  }

  // Logged in: every page also gets the ID Card button (and Backup for admin)
  const withExtras = (page) => (
    <>
      {page}
      <IdCardLauncher role={role} />
      {role === 'ADMIN' && <BackupLauncher />}
      {idleSecondsLeft !== null && (
        <div
          role="alertdialog"
          aria-live="assertive"
          style={{
            position: 'fixed',
            bottom: 20,
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 10000,
            display: 'flex',
            alignItems: 'center',
            gap: 12,
            maxWidth: '90vw',
            padding: '12px 16px',
            background: '#fff8e1',
            color: '#5f4300',
            border: '1px solid #f5c542',
            borderRadius: 10,
            boxShadow: '0 6px 24px rgba(0,0,0,0.25)',
          }}
        >
          <span>You will be signed out in {idleSecondsLeft}s because you have been inactive.</span>
          <button type="button" className="btn btn-primary" onClick={stayLoggedIn}>
            Stay signed in
          </button>
        </div>
      )}
    </>
  );

  if (role === 'ADMIN') {
    return withExtras(<AdminPage onLogout={handleLogout} />);
  }

  if (role === 'PATIENT') {
    return withExtras(<PatientPage onLogout={handleLogout} />);
  }

  if (role === 'DOCTOR') {
    return withExtras(<DoctorPage onLogout={handleLogout} />);
  }

  if (role === 'RECEPTIONIST') {
    return withExtras(<ReceptionistPage onLogout={handleLogout} />);
  }

  if (role === 'LAB_STAFF') {
    return withExtras(<LaboratoryStaffPage onLogout={handleLogout} />);
  }

  if (role === 'PHARMACIST') {
    return withExtras(<PharmacistPage onLogout={handleLogout} />);
  }

  handleLogout();
  return null;
}

export default App;