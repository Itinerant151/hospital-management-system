import { useEffect, useState } from 'react';
import { FaceDetector, FilesetResolver } from '@mediapipe/tasks-vision';

// The checker loads from your own server first (public/mediapipe), then falls back to the internet.
const SOURCES = [
  {
    wasm: '/mediapipe/wasm',
    model: '/mediapipe/blaze_face_short_range.tflite',
  },
  {
    wasm: 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm',
    model:
      'https://storage.googleapis.com/mediapipe-models/face_detector/blaze_face_short_range/float16/1/blaze_face_short_range.tflite',
  },
];
const LOAD_TIMEOUT_MS = 20000;
const MAX_DETECT_SIDE = 960;

// 35 x 45 mm at 300 dpi
const OUT_W = 413;
const OUT_H = 531;
const MIN_CROP_W = 280;
const MIN_CROP_H = 360;
const MAX_FILE_BYTES = 8 * 1024 * 1024;

let detectorPromise = null;

function withTimeout(promise, ms) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout')), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      }
    );
  });
}

async function createDetector(source) {
  const vision = await FilesetResolver.forVisionTasks(source.wasm);
  return FaceDetector.createFromOptions(vision, {
    baseOptions: { modelAssetPath: source.model, delegate: 'CPU' },
    runningMode: 'IMAGE',
    minDetectionConfidence: 0.6,
  });
}

function loadDetector() {
  if (!detectorPromise) {
    detectorPromise = (async () => {
      for (const source of SOURCES) {
        try {
          return await withTimeout(createDetector(source), LOAD_TIMEOUT_MS);
        } catch (e) {
          // try the next source
        }
      }
      throw new Error('detector');
    })().catch((err) => {
      detectorPromise = null;
      throw err;
    });
  }
  return detectorPromise;
}

function loadImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('read'));
    };
    img.src = url;
  });
}

// Works out a passport-shaped crop (35:45) around the face, with room for the head and shoulders
function planCrop(box, imgW, imgH) {
  let h = box.height / 0.45;
  let w = (h * 35) / 45;
  const scale = Math.min(1, imgW / w, imgH / h);
  h *= scale;
  w *= scale;
  const faceCx = box.originX + box.width / 2;
  const faceCy = box.originY + box.height / 2;
  const x = Math.min(Math.max(0, faceCx - w / 2), imgW - w);
  const y = Math.min(Math.max(0, faceCy - 0.46 * h), imgH - h);
  return { x, y, w, h };
}

// Samples the edges of the photo (not the shoulders) and checks they are light and plain
function backgroundProblem(canvas) {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const w = canvas.width;
  const h = canvas.height;
  const strip = Math.round(w * 0.06);
  const regions = [
    [0, 0, strip, Math.round(h * 0.55)],
    [w - strip, 0, strip, Math.round(h * 0.55)],
    [0, 0, w, Math.round(h * 0.06)],
  ];
  let sum = 0;
  let sumSq = 0;
  let count = 0;
  for (const [x, y, rw, rh] of regions) {
    const { data } = ctx.getImageData(x, y, rw, rh);
    for (let i = 0; i < data.length; i += 4) {
      const lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
      sum += lum;
      sumSq += lum * lum;
      count += 1;
    }
  }
  const mean = sum / count;
  const sd = Math.sqrt(Math.max(0, sumSq / count - mean * mean));
  if (mean < 165) return 'The background is too dark. Stand in front of a plain white or light wall.';
  if (sd > 40) return 'The background is not plain. Stand in front of a plain wall with nothing behind you.';
  return '';
}

// Runs the passport checks on the cropped photo and returns one line per check
function evaluate(detections, canvas) {
  const results = [];
  const faces = detections.length;
  results.push({
    ok: faces === 1,
    label: 'One face, clearly visible',
    problem: faces === 0 ? 'The face is not clear. Use a sharper, brighter photo.' : 'Only one person should be in the photo.',
  });
  if (faces !== 1) return results;

  const detection = detections[0];
  const box = detection.boundingBox;
  const faceH = box.height / OUT_H;
  const cx = (box.originX + box.width / 2) / OUT_W;
  const cy = (box.originY + box.height / 2) / OUT_H;
  const framingOk = faceH >= 0.32 && faceH <= 0.62 && Math.abs(cx - 0.5) <= 0.08 && cy >= 0.36 && cy <= 0.6;
  results.push({
    ok: framingOk,
    label: 'Head and shoulders, centred',
    problem:
      faceH < 0.32
        ? 'The face is too small. Move closer.'
        : faceH > 0.62
          ? 'Too close. Step back so your shoulders show.'
          : 'Centre your face in the photo with some space around the head.',
  });

  const points = detection.keypoints || [];
  let straightOk = true;
  if (points.length >= 3) {
    const [a, b, nose] = points;
    const left = a.x < b.x ? a : b;
    const right = a.x < b.x ? b : a;
    const tilt = Math.abs((Math.atan2((right.y - left.y) * OUT_H, (right.x - left.x) * OUT_W) * 180) / Math.PI);
    const span = right.x - left.x;
    const noseRatio = span > 0 ? (nose.x - left.x) / span : 0.5;
    straightOk = tilt <= 8 && noseRatio >= 0.3 && noseRatio <= 0.7;
  }
  results.push({
    ok: straightOk,
    label: 'Looking straight at the camera',
    problem: 'Face the camera straight on, with your head level.',
  });

  const background = backgroundProblem(canvas);
  results.push({ ok: !background, label: 'Plain, light background', problem: background });
  return results;
}

export default function PassportPhotoUpload({ subject, onSubmit, onCancel }) {
  const [busy, setBusy] = useState(false);
  const [engine, setEngine] = useState('loading'); // loading | ready | failed
  const [problem, setProblem] = useState('');
  const [checks, setChecks] = useState([]);
  const [preview, setPreview] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Start loading the photo checker as soon as this box opens, so it is ready by the time a photo is picked
  useEffect(() => {
    let active = true;
    loadDetector()
      .then(() => active && setEngine('ready'))
      .catch(() => active && setEngine('failed'));
    return () => {
      active = false;
    };
  }, []);

  const handleFile = async (event) => {
    const file = event.target.files && event.target.files[0];
    event.target.value = '';
    setProblem('');
    setChecks([]);
    setPreview('');
    if (!file) return;

    if (!['image/jpeg', 'image/png'].includes(file.type)) {
      setProblem('Only JPEG or PNG photos are accepted.');
      return;
    }
    if (file.size > MAX_FILE_BYTES) {
      setProblem('That file is too large. Choose a photo under 8 MB.');
      return;
    }

    setBusy(true);
    try {
      const img = await loadImage(file);
      const detector = await loadDetector();
      setEngine('ready');

      // Detect on a smaller copy of the photo, which is much faster than a full-size phone photo
      const scale = Math.min(1, MAX_DETECT_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
      const work = document.createElement('canvas');
      work.width = Math.max(1, Math.round(img.naturalWidth * scale));
      work.height = Math.max(1, Math.round(img.naturalHeight * scale));
      work.getContext('2d').drawImage(img, 0, 0, work.width, work.height);

      const first = detector.detect(work).detections;
      if (first.length === 0) {
        setProblem('No face was found. Face the camera in good light, with nothing covering your face.');
        return;
      }
      if (first.length > 1) {
        setProblem('More than one face was found. Only one person should be in a passport photo.');
        return;
      }

      const crop = planCrop(first[0].boundingBox, work.width, work.height);
      // Convert the crop back to the original photo so the final picture keeps full quality
      const src = { x: crop.x / scale, y: crop.y / scale, w: crop.w / scale, h: crop.h / scale };
      if (src.w < MIN_CROP_W || src.h < MIN_CROP_H) {
        setProblem('The photo resolution is too low. Use a larger, sharper photo taken closer to the camera.');
        return;
      }

      const canvas = document.createElement('canvas');
      canvas.width = OUT_W;
      canvas.height = OUT_H;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, OUT_W, OUT_H);
      ctx.drawImage(img, src.x, src.y, src.w, src.h, 0, 0, OUT_W, OUT_H);

      const results = evaluate(detector.detect(canvas).detections, canvas);
      setChecks(results);
      if (results.every((c) => c.ok)) {
        setPreview(canvas.toDataURL('image/jpeg', 0.92));
      }
    } catch (err) {
      setEngine(err.message === 'detector' ? 'failed' : engine);
      setProblem(
        err.message === 'detector'
          ? 'The photo checker could not load. Check your internet connection and try again.'
          : 'That file could not be read as a photo.'
      );
    } finally {
      setBusy(false);
    }
  };

  const submit = async () => {
    setSubmitting(true);
    setProblem('');
    try {
      await onSubmit(preview);
    } catch (err) {
      setProblem(err.response?.data?.message || 'Could not upload the photo.');
      setSubmitting(false);
    }
  };

  return (
    <div className="idc-upload">
      <h4>Passport photo{subject ? ` for ${subject}` : ''}</h4>
      <ul className="idc-guide">
        <li>Head and shoulders, facing the camera straight on, eyes open</li>
        <li>Plain white or light background, even lighting, no shadows</li>
        <li>Only one person, no hat or sunglasses, nothing covering the face</li>
        <li>A recent, clear JPEG or PNG photo (not a screenshot or a scanned document)</li>
      </ul>

      <input type="file" accept="image/jpeg,image/png" onChange={handleFile} disabled={busy || submitting} />

      {engine === 'loading' && !busy && <div className="idc-hint">Preparing the photo checker...</div>}
      {busy && (
        <div className="idc-hint">
          {engine === 'ready' ? 'Checking the photo...' : 'Loading the photo checker (first time only)...'}
        </div>
      )}
      {problem && (
        <div className="idc-error" role="alert">
          {problem}
        </div>
      )}

      {checks.length > 0 && (
        <ul className="idc-checks">
          {checks.map((c) => (
            <li key={c.label} className={c.ok ? 'idc-check-ok' : 'idc-check-bad'}>
              {c.ok ? '✓' : '✗'} {c.label}
              {!c.ok && c.problem ? `: ${c.problem}` : ''}
            </li>
          ))}
        </ul>
      )}

      {preview && <img className="idc-preview" src={preview} alt="Cropped passport photo preview" />}

      <div className="idc-actions">
        <button
          type="button"
          className="idc-btn idc-btn-primary"
          disabled={!preview || busy || submitting}
          onClick={submit}
        >
          {submitting ? 'Uploading...' : 'Use this photo'}
        </button>
        <button type="button" className="idc-btn" onClick={onCancel} disabled={submitting}>
          Cancel
        </button>
      </div>
    </div>
  );
}