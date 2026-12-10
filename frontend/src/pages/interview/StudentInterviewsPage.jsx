import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import InterviewShell from './InterviewShell'
import { api, API, PAGE, fmtDate } from './interviewApi'

const BADGE = {
  pending: ['iv-badge-blue', 'Not started'],
  in_progress: ['iv-badge-amber', 'In progress'],
  completed: ['iv-badge-green', 'Completed'],
  expired: ['iv-badge-gray', 'Expired'],
}

export default function StudentInterviewsPage() {
  const [interviews, setInterviews] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    api(API.student)
      .then((d) => setInterviews(d.interviews))
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false))
  }, [])

  return (
    <InterviewShell role="student">
      <main className="iv-card">
        <section className="iv-header">
          <div>
            <h1>AI Interviews</h1>
            <p>Interviews assigned to your department. You need a camera and microphone.</p>
          </div>
        </section>

        {loading ? (
          <p className="iv-status">Loading...</p>
        ) : error ? (
          <p className="iv-status iv-error">{error}</p>
        ) : interviews.length === 0 ? (
          <div className="iv-empty">
            <h2>No interviews assigned</h2>
            <p>When your professor assigns one, it will appear here.</p>
          </div>
        ) : (
          <div className="iv-table-card">
            <table className="iv-table">
              <thead>
                <tr>
                  <th>Interview</th>
                  <th>Professor</th>
                  <th>Due</th>
                  <th className="iv-center">Status</th>
                  <th className="iv-center">Score</th>
                  <th className="iv-center">Action</th>
                </tr>
              </thead>
              <tbody>
                {interviews.map((iv) => {
                  const [cls, label] = BADGE[iv.state]
                  const finalScore = iv.professorMarks ?? iv.aiScore
                  return (
                    <tr key={iv._id} className="iv-row-hover">
                      <td>
                        <div className="iv-title">{iv.title}</div>
                        <div className="iv-meta">
                          {iv.role} · {iv.difficulty} · {iv.numQuestions} questions
                        </div>
                      </td>
                      <td>{iv.professorId?.name || '-'}</td>
                      <td>{fmtDate(iv.dueDate)}</td>
                      <td className="iv-center">
                        <span className={`iv-badge ${cls}`}>{label}</span>
                      </td>
                      <td className="iv-center">{finalScore ?? '-'}</td>
                      <td className="iv-center">
                        {iv.state === 'completed' ? (
                          <Link to={`${PAGE.student}/${iv._id}/result`} className="iv-btn iv-btn-light">
                            View result
                          </Link>
                        ) : iv.state === 'expired' ? (
                          '-'
                        ) : (
                          <Link to={`${PAGE.student}/${iv._id}/room`} className="iv-btn-primary iv-small">
                            {iv.state === 'in_progress' ? 'Resume' : 'Start'}
                          </Link>
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </main>
    </InterviewShell>
  )
}