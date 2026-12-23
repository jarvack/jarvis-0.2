// The webcam, off until it's switched on in Settings and only while the dashboard is up. It does two things: notices someone
// sitting down (a face finder that runs on this PC; it can't tell who), and takes one picture when they ask Jarvis to look.
// Nothing is recorded or kept. The light in the bar shows whenever it's on, and pressing it turns it off.
const AWAY = 3; // minutes without a face before coming back counts
export function camera({ tell, toast, light }) {
  const video = document.createElement('video'); video.muted = true; video.playsInline = true;
  let stream = null, starting = null, finder = null, timer = 0, busy = false, hits = 0, seen = 0, greet = true;
  try { seen = Number(localStorage.getItem('seen')) || 0; } catch { /* no storage */ }
  const show = () => { light.hidden = !stream; };

  async function find() {
    if (finder) return finder;
    await new Promise((ok, no) => { const s = document.createElement('script'); s.src = 'vendor/face/face-api.js'; s.onload = ok; s.onerror = no; document.head.append(s); });
    const f = window.faceapi; await f.tf.setBackend('webgl').catch(() => false); await f.tf.ready(); await f.nets.tinyFaceDetector.loadFromUri('vendor/face');
    const how = new f.TinyFaceDetectorOptions({ inputSize: 320, scoreThreshold: 0.35 }), small = document.createElement('canvas'); small.width = small.height = 320;
    // The middle of the picture, square: someone at their desk is there, and it makes the face bigger.
    return (finder = async () => { const h = video.videoHeight, x = (video.videoWidth - h) / 2; small.getContext('2d').drawImage(video, x, 0, h, h, 0, 0, 320, 320); return !!(await f.detectSingleFace(small, how)); });
  }
  async function look() {
    if (!stream || busy || !greet || video.readyState < 2) return;
    busy = true;
    try {
      const near = await (await find())();
      // Two in a row: one alone can be a coat on a chair.
      hits = near ? hits + 1 : 0;
      if (hits >= 2) { const away = seen ? (Date.now() - seen) / 60_000 : AWAY; if (away >= AWAY) tell('seen', { away: Math.min(1e5, Math.round(away)) }); seen = Date.now(); try { localStorage.setItem('seen', String(seen)); } catch { /* no storage */ } }
    } catch (e) { console.error('face', e); greet = false; } finally { busy = false; }
  }
  function off() { clearInterval(timer); for (const t of stream?.getTracks() ?? []) t.stop(); stream = null; video.srcObject = null; show(); }
  function on() {
    return starting ??= (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 10, max: 15 } } });
        stream.getVideoTracks()[0].addEventListener('ended', off); video.srcObject = stream; await video.play(); timer = setInterval(look, 1500); show();
      } catch (e) { off(); toast(e?.name === 'NotAllowedError' ? 'Windows or this window said no to the camera. Check Settings, Privacy, Camera.' : e?.name === 'NotFoundError' ? 'I can’t find a camera on this PC.' : 'Another app is using the camera.', true); throw e; } finally { starting = null; }
    })();
  }
  let tried = false;
  return {
    /** What the settings say. Asked once each time it's switched on, not over and over. */
    update(want, greeting) { greet = greeting; if (!want) { tried = false; if (stream) off(); } else if (!stream && !tried) { tried = true; on().catch(() => {}); } },
    /** One picture, for "what am I holding?". */
    async look(id) {
      let jpeg = null;
      try { if (!stream) await on(); for (let i = 0; i < 30 && video.readyState < 2; i++) await new Promise((r) => setTimeout(r, 100)); const c = document.createElement('canvas'), k = Math.min(1, 1280 / video.videoWidth); c.width = Math.round(video.videoWidth * k); c.height = Math.round(video.videoHeight * k); c.getContext('2d').drawImage(video, 0, 0, c.width, c.height); jpeg = c.toDataURL('image/jpeg', 0.85).split(',')[1]; } catch { /* said already */ }
      tell('eye', { id, jpeg });
    },
  };
}
