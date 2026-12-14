import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import InterviewShell from './InterviewShell'
import { api, API, PAGE, fmtDate } from './interviewApi'

const SpeechRecognitionAPI =
  typeof window !== 'undefined' && (window.SpeechRecognition || window.webkitSpeechRecognition)

const pickMimeType = () =>
  ['video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4'].find(
    (t) => window.MediaRecorder && MediaRecorder.isTypeSupported(t)
  )

// Upload straight to Cloudinary with progress (the backend only signs the request)
function uploadToCloudinary(sig, blob, onProgress) {
  return new Promise((resolve, reject) => {
    const fd = new FormData()
    fd.append('file', blob, 'interview.webm')
    fd.append('api_key', sig.apiKey)
    fd.append('timestamp', sig.timestamp)
    fd.append('public_id', sig.publicId)
    fd.append('signature', sig.signature)

    const xhr = new XMLHttpRequest()
    xhr.open('POST', sig.uploadUrl)
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress(Math.round((e.loaded / e.total) * 100))
    }
    xhr.onload = () => {
      try {
        const json = JSON.parse(xhr.responseText)
        if (xhr.status < 300 && json.secure_url) resolve(json.secure_url)
        else reject(new Error(json.error?.message || 'Video upload failed.'))
      } catch {
        reject(new Error('Video upload failed.'))
      }
    }
    xhr.onerror = () => reject(new Error('Network error while uploading the video.'))
    xhr.send(fd)
  })
}

export default function StudentInterviewRoomPage() {
  const { id } = useParams()
  const navigate = useNavigate()

  const [info, setInfo] = useState(null) // { interview, status }
  const [error, setError] = useState('')
  // intro | starting | ai_speaking | answering | submitting | finishing | uploading | upload_failed
  const [phase, setPhase] = useState('intro')
  const [consent, setConsent] = useState(false)
  const [question, setQuestion] = useState('')
  const [progress, setProgress] = useState({ no: 0, total: 0 })
  const [answerText, setAnswerText] = useState('')
  const [interim, setInterim] = useState('')
  const [listening, setListening] = useState(false)
  const [uploadPct, setUploadPct] = useState(0)
  const [slow, setSlow] = useState(false)

  const videoRef = useRef(null)
  const streamRef = useRef(null)
  const recorderRef = useRef(null)
  const chunksRef = useRef([])
  const blobRef = useRef(null)
  const recognitionRef = useRef(null)
  const wantListenRef = useRef(false)
  const sessionIdRef = useRef(null)
  const activeRef = useRef(true) // false after unmount

  // ---------- load interview info ----------
  useEffect(() => {
    api(`${API.student}/${id}`)
      .then((d) => {
        if (d.status === 'completed') navigate(`${PAGE.student}/${id}/result`, { replace: true })
        else setInfo(d)
      })
      .catch((e) => setError(e.message))
  }, [id, navigate])

  // ---------- cleanup ----------
  useEffect(() => {
    activeRef.current = true
    return () => {
      activeRef.current = false
      wantListenRef.current = false
      try { recognitionRef.current?.abort() } catch { /* ignore */ }
      window.speechSynthesis?.cancel()
      if (recorderRef.current && recorderRef.current.state !== 'inactive') {
        try { recorderRef.current.stop() } catch { /* ignore */ }
      }
      streamRef.current?.getTracks().forEach((t) => t.stop())
    }
  }, [])

  // show a hint if the AI is slow to answer
  useEffect(() => {
    setSlow(false)
    if (phase !== 'starting' && phase !== 'submitting' && phase !== 'finishing') return undefined
    const t = setTimeout(() => setSlow(true), 8000)
    return () => clearTimeout(t)
  }, [phase])

  // warn before leaving mid-interview
  useEffect(() => {
    const busy = ['ai_speaking', 'answering', 'submitting', 'finishing', 'uploading'].includes(phase)
    if (!busy) return undefined
    const h = (e) => { e.preventDefault(); e.returnValue = '' }
    window.addEventListener('beforeunload', h)
    return () => window.removeEventListener('beforeunload', h)
  }, [phase])

  // ---------- speech: AI talks ----------
  const speak = useCallback((text) => {
    if (!('speechSynthesis' in window)) return Promise.resolve()
    return new Promise((resolve) => {
      window.speechSynthesis.cancel()
      const u = new SpeechSynthesisUtterance(text)
      u.rate = 1
      u.onend = resolve
      u.onerror = resolve
      window.speechSynthesis.speak(u)
    })
  }, [])

  const askQuestion = useCallback(
    async (q, no, total) => {
      setQuestion(q)
      setProgress({ no, total })
      setAnswerText('')
      setInterim('')
      setPhase('ai_speaking')
      await speak(q)
      if (activeRef.current) setPhase((p) => (p === 'ai_speaking' ? 'answering' : p))
    },
    [speak]
  )

  const skipSpeaking = () => {
    window.speechSynthesis?.cancel()
    setPhase('answering')
  }

  // ---------- speech: student talks ----------
  const stopListening = useCallback(() => {
    wantListenRef.current = false
    try { recognitionRef.current?.stop() } catch { /* ignore */ }
    setListening(false)
    setInterim('')
  }, [])

  const startListening = useCallback(() => {
    if (!SpeechRecognitionAPI) return
    wantListenRef.current = true

    const rec = new SpeechRecognitionAPI()
    rec.continuous = true
    rec.interimResults = true
    rec.lang = 'en-US'

    rec.onresult = (e) => {
      let finalPart = ''
      let interimPart = ''
      for (let i = e.resultIndex; i < e.results.length; i += 1) {
        const r = e.results[i]
        if (r.isFinal) finalPart += r[0].transcript
        else interimPart += r[0].transcript
      }
      if (finalPart) setAnswerText((prev) => `${prev} ${finalPart}`.trim())
      setInterim(interimPart)
    }
    rec.onerror = (e) => {
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') {
        wantListenRef.current = false
        setError('Microphone / speech recognition is blocked. You can type your answer instead.')
      }
    }
    rec.onend = () => {
      // Chrome stops after silence; restart while the student still wants to talk
      if (wantListenRef.current && activeRef.current) {
        try { rec.start() } catch { setListening(false) }
      } else {
        setListening(false)
      }
    }

    recognitionRef.current = rec
    try {
      rec.start()
      setListening(true)
    } catch {
      setListening(false)
    }
  }, [])

  // ---------- recording ----------
  const stopRecording = () =>
    new Promise((resolve) => {
      const rec = recorderRef.current
      if (!rec || rec.state === 'inactive') return resolve()
      rec.onstop = () => resolve()
      rec.stop()
      return undefined
    })

  const uploadRecording = useCallback(async () => {
    setPhase('uploading')
    setUploadPct(0)
    setError('')
    try {
      if (blobRef.current && blobRef.current.size > 0) {
        const sig = await api(`${API.student}/sessions/${sessionIdRef.current}/video-signature`)
        const url = await uploadToCloudinary(sig, blobRef.current, setUploadPct)
        await api(`${API.student}/sessions/${sessionIdRef.current}/video`, {
          method: 'POST',
          body: { videoUrl: url },
        })
      }
      if (activeRef.current) navigate(`${PAGE.student}/${id}/result`, { replace: true })
    } catch (e) {
      if (activeRef.current) {
        setError(e.message)
        setPhase('upload_failed')
      }
    }
  }, [id, navigate])

  const finishInterview = useCallback(async () => {
    setPhase('finishing')
    window.speechSynthesis?.cancel()
    await stopRecording()
    streamRef.current?.getTracks().forEach((t) => t.stop())
    const type = recorderRef.current?.mimeType || 'video/webm'
    blobRef.current = new Blob(chunksRef.current, { type })
    await uploadRecording()
  }, [uploadRecording])

  // ---------- start ----------
  const startInterview = async () => {
    setError('')
    setPhase('starting')
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true })
      streamRef.current = stream
      if (videoRef.current) {
        videoRef.current.srcObject = stream
        videoRef.current.play().catch(() => {})
      }

      if (window.MediaRecorder) {
        const mimeType = pickMimeType()
        const rec = new MediaRecorder(stream, {
          ...(mimeType ? { mimeType } : {}),
          videoBitsPerSecond: 800000, // keeps files small (~6 MB / minute)
        })
        chunksRef.current = []
        rec.ondataavailable = (e) => {
          if (e.data && e.data.size > 0) chunksRef.current.push(e.data)
        }
        rec.start(1000)
        recorderRef.current = rec
      }

      const r = await api(`${API.student}/${id}/start`, { method: 'POST' })
      sessionIdRef.current = r.sessionId
      await askQuestion(r.question, r.questionNo, r.total)
    } catch (e) {
      streamRef.current?.getTracks().forEach((t) => t.stop())
      setPhase('intro')
      setError(
        e.name === 'NotAllowedError' || e.name === 'NotFoundError'
          ? 'Camera and microphone access is required. Allow it in your browser and try again.'
          : e.message
      )
    }
  }

  // ---------- submit answer ----------
  // After a timeout / error the server may already have moved on, so we ask the
  // server where we are instead of blindly sending the same answer again.
  const resyncFromServer = async () => {
    const st = await api(`${API.student}/sessions/${sessionIdRef.current}/state`)
    if (st.done) {
      await finishInterview()
      return true
    }
    if (st.question && st.questionNo !== progress.no) {
      await askQuestion(st.question, st.questionNo, st.total)
      return true
    }
    return false // same question still waiting (or AI step pending): student can retry
  }

  const submitAnswer = async () => {
    const text = answerText.trim()
    if (!text) return
    stopListening()
    setError('')
    setPhase('submitting')
    try {
      const r = await api(`${API.student}/sessions/${sessionIdRef.current}/answer`, {
        method: 'POST',
        body: { text, questionNo: progress.no },
      })
      if (r.done) await finishInterview()
      else await askQuestion(r.question, r.questionNo, r.total)
    } catch (e) {
      try {
        if (await resyncFromServer()) return
      } catch {
        /* ignore, show the original error below */
      }
      setError(e.message)
      setPhase('answering') // answer text is kept, student can retry
    }
  }

  // ---------- render ----------
  if (error && !info) {
    return (
      <InterviewShell>
        <main className="iv-card">
          <p className="iv-status iv-error">{error}</p>
          <Link to={PAGE.student} className="iv-btn-secondary">Back</Link>
        </main>
      </InterviewShell>
    )
  }
  if (!info) {
    return (
      <InterviewShell>
        <main className="iv-card"><p className="iv-status">Loading...</p></main>
      </InterviewShell>
    )
  }

  const { interview } = info
  const inInterview = ['ai_speaking', 'answering', 'submitting'].includes(phase)

  return (
    <InterviewShell>
      <main className="iv-card">
        <section className="iv-header">
          <div>
            <h1>{interview.title}</h1>
            <p>{interview.role} · {interview.difficulty} · {interview.numQuestions} questions · due {fmtDate(interview.dueDate)}</p>
          </div>
          {phase === 'intro' && <Link to={PAGE.student} className="iv-btn-secondary">Back</Link>}
        </section>

        {error && <p className="iv-status iv-error">{error}</p>}

        {info.status === 'expired' ? (
          <div className="iv-empty"><h2>This interview is past its due date.</h2></div>
        ) : (
          <div className="iv-room">
            {/* ---------- camera ---------- */}
            <div className="iv-camera">
              <video ref={videoRef} muted playsInline className="iv-video" />
              {phase === 'intro' && <div className="iv-camera-placeholder">Camera preview starts when you begin</div>}
              {inInterview && <span className="iv-rec">● REC</span>}
            </div>

            {/* ---------- right panel ---------- */}
            <div className="iv-panel">
              {phase === 'intro' && (
                <>
                  <h3>Before you start</h3>
                  <ul className="iv-tips">
                    <li>Use Chrome or Edge for voice answers (other browsers: type your answers).</li>
                    <li>Allow camera and microphone when asked, in a quiet place.</li>
                    <li>The AI asks {interview.numQuestions} questions, one at a time. Your video is recorded.</li>
                    <li>You get one attempt. If you refresh, you resume at the current question.</li>
                  </ul>
                  {!SpeechRecognitionAPI && (
                    <p className="iv-status">Voice recognition is not supported in this browser. You can type your answers.</p>
                  )}
                  <label className="iv-consent">
                    <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
                    I agree that my camera, microphone and answers are recorded and shared with my professor, HOD and admin.
                  </label>
                  <button className="iv-btn-primary" disabled={!consent} onClick={startInterview}>
                    Start interview
                  </button>
                </>
              )}

              {phase === 'starting' && (
                <p className="iv-status">
                  Starting camera and preparing your first question...
                  {slow && ' The AI is taking longer than usual, please wait a little more.'}
                </p>
              )}

              {inInterview && (
                <>
                  <div className="iv-progress">Question {progress.no} of {progress.total}</div>
                  <div className="iv-question">{question}</div>

                  {phase === 'ai_speaking' && (
                    <button className="iv-btn-secondary" onClick={skipSpeaking}>
                      Interviewer is speaking... (skip)
                    </button>
                  )}

                  {phase !== 'ai_speaking' && (
                    <>
                      <textarea
                        className="iv-input"
                        rows={5}
                        placeholder="Speak with the microphone button, or type your answer here..."
                        value={answerText}
                        onChange={(e) => setAnswerText(e.target.value)}
                        disabled={phase === 'submitting'}
                      />
                      {interim && <p className="iv-meta"><i>{interim}</i></p>}

                      <div className="iv-form-actions">
                        {SpeechRecognitionAPI && (
                          <button
                            type="button"
                            className={listening ? 'iv-btn-danger' : 'iv-btn-light'}
                            onClick={listening ? stopListening : startListening}
                            disabled={phase === 'submitting'}
                          >
                            {listening ? '■ Stop microphone' : '🎤 Speak answer'}
                          </button>
                        )}
                        <button
                          type="button"
                          className="iv-btn-primary"
                          onClick={submitAnswer}
                          disabled={!answerText.trim() || phase === 'submitting'}
                        >
                          {phase === 'submitting' ? 'Sending...' : 'Submit answer'}
                        </button>
                      </div>
                    </>
                  )}
                </>
              )}

              {phase === 'finishing' && (
                <p className="iv-status">
                  Interview complete. Evaluating and saving your recording...
                  {slow && ' This can take up to a minute.'}
                </p>
              )}

              {phase === 'uploading' && (
                <div>
                  <p className="iv-status">Uploading your recording... {uploadPct}%</p>
                  <div className="iv-bar"><div style={{ width: `${uploadPct}%` }} /></div>
                  <p className="iv-meta">Please keep this page open.</p>
                </div>
              )}

              {phase === 'upload_failed' && (
                <div>
                  <p className="iv-status">Your answers are saved, but the video upload failed.</p>
                  <div className="iv-form-actions">
                    <button className="iv-btn-primary" onClick={uploadRecording}>Retry upload</button>
                    <Link to={`${PAGE.student}/${id}/result`} className="iv-btn-secondary">Skip video</Link>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </main>
    </InterviewShell>
  )
}