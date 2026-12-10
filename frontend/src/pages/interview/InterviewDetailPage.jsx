import { Fragment, useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import InterviewShell from './InterviewShell'
import { api, API, PAGE, fmtDate } from './interviewApi'

// role = "professor" | "hod" | "admin"
export default function InterviewDetailPage({ role }) {
  const { id } = useParams()
  const [data, setData] = useState(null)
  const [open, setOpen] = useState(null) // session id being viewed
  const [marks, setMarks] = useState({})
  const [error, setError] = useState('')
  const [note, setNote] = useState('')

  const load = () =>
    api(`${API[role]}/${id}`)
      .then(setData)
      .catch((e) => setError(e.message))

  useEffect(() => {
    load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, role])

  const saveMarks = async (sid) => {
    setNote('')
    setError('')
    try {
      await api(`${API.professor}/sessions/${sid}/marks`, {
        method: 'POST',
        body: { marks: Number(marks[sid]) },
      })
      setNote('Marks saved and the student was notified.')
      load()
    } catch (e) {
      setError(e.message)
    }
  }

  if (error && !data) {
    return (
      <InterviewShell role={role}>
        <main className="iv-card"><p className="iv-status iv-error">{error}</p></main>
      </InterviewShell>
    )
  }
  if (!data) {
    return (
      <InterviewShell role={role}>
        <main className="iv-card"><p className="iv-status">Loading...</p></main>
      </InterviewShell>
    )
  }

  const { interview, sessions, notStarted } = data

  return (
    <InterviewShell role={role}>
      <main className="iv-card">
        <section className="iv-header">
          <div>
            <h1>{interview.title}</h1>
            <p>
              {interview.role} · {interview.difficulty} · {interview.numQuestions} questions ·{' '}
              {interview.departmentId?.name} · due {fmtDate(interview.dueDate)}
            </p>
            {interview.prompt && role !== 'hod' && (
              <p className="iv-prompt"><b>AI instructions:</b> {interview.prompt}</p>
            )}
          </div>
          <Link to={PAGE[role]} className="iv-btn-secondary">Back</Link>
        </section>

        {note && <p className="iv-status">{note}</p>}
        {error && <p className="iv-status iv-error">{error}</p>}

        {sessions.length === 0 ? (
          <div className="iv-empty"><h2>No student has started yet</h2></div>
        ) : (
          <div className="iv-table-card">
            <table className="iv-table">
              <thead>
                <tr>
                  <th>Student</th>
                  <th>Status</th>
                  <th className="iv-center">AI score</th>
                  <th className="iv-center">Final marks</th>
                  <th className="iv-center">Details</th>
                </tr>
              </thead>
              <tbody>
                {sessions.map((s) => (
                  <Fragment key={s._id}>
                    <tr className="iv-row-hover">
                      <td>
                        <div className="iv-title">{s.studentId?.name}</div>
                        <div className="iv-meta">{s.studentId?.email}</div>
                      </td>
                      <td>
                        <span className={`iv-badge ${s.status === 'completed' ? 'iv-badge-green' : 'iv-badge-amber'}`}>
                          {s.status === 'completed' ? 'Completed' : 'In progress'}
                        </span>
                      </td>
                      <td className="iv-center">{s.aiScore ?? '-'}</td>
                      <td className="iv-center">{s.professorMarks ?? '-'}</td>
                      <td className="iv-center">
                        <button
                          type="button"
                          className="iv-btn iv-btn-light"
                          onClick={() => setOpen(open === s._id ? null : s._id)}
                        >
                          {open === s._id ? 'Hide' : 'View'}
                        </button>
                      </td>
                    </tr>

                    {open === s._id && (
                      <tr>
                        <td colSpan={5}>
                          <div className="iv-detail">
                            {s.videoUrl ? (
                              <video className="iv-video-player" src={s.videoUrl} controls preload="metadata" />
                            ) : (
                              <p className="iv-meta">No video recording available.</p>
                            )}

                            {s.aiFeedback && (
                              <div className="iv-feedback">
                                <b>AI feedback</b>
                                <p>{s.aiFeedback}</p>
                              </div>
                            )}

                            <div className="iv-transcript">
                              {s.transcript.map((t, i) => (
                                <div key={i} className={`iv-bubble ${t.role === 'ai' ? 'iv-ai' : 'iv-me'}`}>
                                  <span>{t.role === 'ai' ? 'Interviewer' : 'Student'}</span>
                                  {t.text}
                                </div>
                              ))}
                            </div>

                            {role === 'professor' && s.status === 'completed' && (
                              <div className="iv-marks">
                                <label>
                                  Final marks (0-100)
                                  <input
                                    type="number" min="0" max="100" className="iv-input"
                                    value={marks[s._id] ?? s.professorMarks ?? s.aiScore ?? ''}
                                    onChange={(e) => setMarks((m) => ({ ...m, [s._id]: e.target.value }))}
                                  />
                                </label>
                                <button type="button" className="iv-btn-primary" onClick={() => saveMarks(s._id)}>
                                  Save marks
                                </button>
                              </div>
                            )}
                          </div>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {notStarted.length > 0 && (
          <section className="iv-gap">
            <h3>Not started ({notStarted.length})</h3>
            <p className="iv-meta">{notStarted.map((s) => s.name).join(', ')}</p>
          </section>
        )}
      </main>
    </InterviewShell>
  )
}