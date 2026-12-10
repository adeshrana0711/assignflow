import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import InterviewShell from './InterviewShell'
import { api, API, PAGE } from './interviewApi'

export default function InterviewCreatePage() {
  const navigate = useNavigate()
  const [departments, setDepartments] = useState([])
  const [form, setForm] = useState({
    title: '',
    role: '',
    prompt: '',
    difficulty: 'medium',
    numQuestions: 5,
    dueDate: '',
    departmentId: '',
  })
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    api(`${API.professor}/form-data`)
      .then((d) => {
        setDepartments(d.departments)
        const mine = d.departments.find(
          (x) => x.name.toLowerCase() === (d.defaultDepartmentName || '').toLowerCase()
        )
        setForm((f) => ({ ...f, departmentId: mine?._id || d.departments[0]?._id || '' }))
      })
      .catch((e) => setError(e.message))
  }, [])

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }))

  const submit = async (e) => {
    e.preventDefault()
    setError('')
    setSaving(true)
    try {
      await api(API.professor, {
        method: 'POST',
        body: {
          ...form,
          numQuestions: Number(form.numQuestions),
          dueDate: new Date(form.dueDate).toISOString(),
        },
      })
      navigate(PAGE.professor)
    } catch (err) {
      setError(err.message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <InterviewShell role="professor">
      <main className="iv-form-card">
        <header className="iv-form-header">
          <h1>New AI Interview</h1>
          <p>Describe the role and how the AI should interview. Students of the chosen department are notified.</p>
        </header>

        <form onSubmit={submit} className="iv-form">
          <label>
            Title
            <input className="iv-input" required value={form.title} onChange={set('title')}
              placeholder="Mock interview - Software Developer" />
          </label>

          <label>
            Role / topic
            <input className="iv-input" required value={form.role} onChange={set('role')}
              placeholder="Software Developer" />
          </label>

          <label>
            Instructions for the AI (students cannot see this)
            <textarea className="iv-input" rows={5} value={form.prompt} onChange={set('prompt')}
              placeholder="Focus on data structures, REST APIs and Node.js. Be strict on fundamentals." />
          </label>

          <div className="iv-row">
            <label>
              Department
              <select className="iv-input" required value={form.departmentId} onChange={set('departmentId')}>
                {departments.map((d) => (
                  <option key={d._id} value={d._id}>{d.name}</option>
                ))}
              </select>
            </label>
            <label>
              Difficulty
              <select className="iv-input" value={form.difficulty} onChange={set('difficulty')}>
                <option value="easy">Easy</option>
                <option value="medium">Medium</option>
                <option value="hard">Hard</option>
              </select>
            </label>
          </div>

          <div className="iv-row">
            <label>
              Number of questions (1-15)
              <input className="iv-input" type="number" min="1" max="15" required
                value={form.numQuestions} onChange={set('numQuestions')} />
            </label>
            <label>
              Due date
              <input className="iv-input" type="datetime-local" required
                value={form.dueDate} onChange={set('dueDate')} />
            </label>
          </div>

          {error && <p className="iv-status iv-error">{error}</p>}

          <div className="iv-form-actions">
            <button type="submit" className="iv-btn-primary" disabled={saving}>
              {saving ? 'Creating...' : 'Create & notify students'}
            </button>
            <Link to={PAGE.professor} className="iv-btn-secondary">Cancel</Link>
          </div>
        </form>
      </main>
    </InterviewShell>
  )
}