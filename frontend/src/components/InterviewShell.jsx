import './interview.css'

// Pages already get their navbar from your app (Navbar / StudentLayout),
// so this only provides the page wrapper.
export default function InterviewShell({ children }) {
  return <div className="iv-page">{children}</div>
}