import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import InterviewShell from './InterviewShell'
import { api, API, PAGE, fmtDate } from './interviewApi'

// role = "professor" | "hod" | "admin"
export default function InterviewListPage({ role }) {
  const [data, setData] = useState(null)
  const [department, setDepartment] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const load = async () => {
    setLoading(true)
    setError('')
    try {
      const q = role === 'admin' && department ? `?department=${department}` : ''
      setData(await api(`${API[role]}${q}`))
    } catch (e) {
      setError(e.message)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [role, department])

  const toggle = async (id) => {
    try {
      await api(`${API.professor}/${id}/toggle`, { method: 'POST' })
      load()
    } catch (e) {
      setError(e.message)
    }
  }

  const interviews = data?.interviews || []

  return (
    <InterviewShell role={role}>
      <main className="iv-card">
        <section className="iv-header">
          <div>
            <h1>AI Interviews</h1>
            <p>
              {role === 'hod' && data?.department ? `Department: ${data.department.name}` : null}
              {role === 'admin' ? 'All departments' : null}
              {role === 'professor' ? 'Interviews you created' : null}
            </p>
          </div>
          {role === 'professor' && (
            <Link to={`${PAGE.professor}/new`} className="iv-btn-primary">
              New AI Interview
            </Link>
          )}
        </section>

        {role === 'hod' && data?.summary && (
          <section className="iv-stats">
            <div className="iv-stat"><span>Interviews</span><b>{data.summary.total}</b></div>
            <div className="iv-stat">
              <span>Avg score</span><b>{data.summary.avgScore ?? '-'}</b>
            </div>
            <div className="iv-stat">
              <span>Avg completion</span><b>{data.summary.avgCompletion}%</b>
            </div>
          </section>
        )}

        {role === 'admin' && data && (
          <>
            <section className="iv-stats">
              <div className="iv-stat"><span>Interviews</span><b>{data.totals.interviews}</b></div>
              <div className="iv-stat"><span>Completed attempts</span><b>{data.totals.completed}</b></div>
            </section>

            <section className="iv-filters">
              <label className="iv-field">
                Filter by department
                <select value={department} onChange={(e) => setDepartment(e.target.value)}>
                  <option value="">All departments</option>
                  {data.departments.map((d) => (
                    <option key={d._id} value={d._id}>{d.name}</option>
                  ))}
                </select>
              </label>
            </section>

            {data.deptSummary.length > 0 && (
              <div className="iv-table-card iv-gap">
                <table className="iv-table">
                  <thead>
                    <tr>
                      <th>Department</th>
                      <th className="iv-center">Interviews</th>
                      <th className="iv-center">Completed</th>
                      <th className="iv-center">Avg score</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.deptSummary.map((d) => (
                      <tr key={d.name} className="iv-row-hover">
                        <td>{d.name}</td>
                        <td className="iv-center">{d.interviews}</td>
                        <td className="iv-center">{d.completed}</td>
                        <td className="iv-center">{d.avgScore ?? '-'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}

        {loading ? (
          <p className="iv-status">Loading interviews...</p>
        ) : error ? (
          <p className="iv-status iv-error">{error}</p>
        ) : interviews.length === 0 ? (
          <div className="iv-empty">
            <h2>No AI interviews yet</h2>
            {role === 'professor' && <p>Create one and your department's students will be notified.</p>}
          </div>
        ) : (
          <div className="iv-table-card">
            <table className="iv-table">
              <thead>
                <tr>
                  <th>Interview</th>
                  {role !== 'professor' && <th>Professor</th>}
                  {role !== 'hod' && <th>Department</th>}
                  <th>Due</th>
                  <th className="iv-center">Completed</th>
                  <th className="iv-center">Avg score</th>
                  <th className="iv-center">Actions</th>
                </tr>
              </thead>
              <tbody>
                {interviews.map((iv) => (
                  <tr key={iv._id} className="iv-row-hover">
                    <td>
                      <div className="iv-title">{iv.title}</div>
                      <div className="iv-meta">
                        {iv.role} · {iv.difficulty} · {iv.numQuestions} questions
                        {!iv.active && ' · disabled'}
                      </div>
                    </td>
                    {role !== 'professor' && <td>{iv.professorId?.name || '-'}</td>}
                    {role !== 'hod' && <td>{iv.departmentId?.name || '-'}</td>}
                    <td>{fmtDate(iv.dueDate)}</td>
                    <td className="iv-center">
                      <span className="iv-badge iv-badge-green">
                        {iv.completed}/{iv.totalStudents}
                      </span>
                    </td>
                    <td className="iv-center">{iv.avgScore ?? '-'}</td>
                    <td className="iv-center iv-actions">
                      <Link to={`${PAGE[role]}/${iv._id}`} className="iv-btn iv-btn-light">
                        View
                      </Link>
                      {role === 'professor' && (
                        <button
                          type="button"
                          className="iv-btn iv-btn-danger"
                          onClick={() => toggle(iv._id)}
                        >
                          {iv.active ? 'Disable' : 'Enable'}
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </main>
    </InterviewShell>
  )
}