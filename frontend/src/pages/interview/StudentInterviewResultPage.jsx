import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import InterviewShell from './InterviewShell'
import { api, API, PAGE, fmtDate } from './interviewApi'

export default function StudentInterviewResultPage() {
  const { id } = useParams()
  const [data, setData] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => {
    api(`${API.student}/${id}/result`)
      .then(setData)
      .catch((e) => setError(e.message))
  }, [id])

  return (
    <InterviewShell role="student">
      <main className="iv-card">
        {error ? (
          <p className="iv-status iv-error">{error}</p>
        ) : !data ? (
          <p className="iv-status">Loading...</p>
        ) : (
          <>
            <section className="iv-header">
              <div>
                <h1>{data.interview.title}</h1>
                <p>
                  {data.interview.role} · completed {fmtDate(data.session.endedAt)}
                </p>
              </div>
              <Link to={PAGE.student} className="iv-btn-secondary">Back</Link>
            </section>

            <section className="iv-stats">
              <div className="iv-stat"><span>AI score</span><b>{data.session.aiScore ?? '-'}</b></div>
              <div className="iv-stat">
                <span>Professor marks</span>
                <b>{data.session.professorMarks ?? 'Pending'}</b>
              </div>
            </section>

            {data.session.aiFeedback && (
              <div className="iv-feedback">
                <b>AI feedback</b>
                <p style={{ whiteSpace: 'pre-line' }}>{data.session.aiFeedback}</p>
              </div>
            )}

            <h3 className="iv-gap">Transcript</h3>
            <div className="iv-transcript">
              {data.session.transcript.map((t, i) => (
                <div key={i} className={`iv-bubble ${t.role === 'ai' ? 'iv-ai' : 'iv-me'}`}>
                  <span>{t.role === 'ai' ? 'Interviewer' : 'You'}</span>
                  {t.text}
                </div>
              ))}
            </div>
          </>
        )}
      </main>
    </InterviewShell>
  )
}