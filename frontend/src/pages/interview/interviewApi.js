// Small fetch helper used by all AI Interview pages
export const API = {
  professor: '/api/professor/interviews',
  student: '/api/student/interviews',
  hod: '/api/hod/interviews',
  admin: '/api/admin/interviews',
}

// React page paths (same /<role>/... convention as the rest of your app)
export const PAGE = {
  professor: '/professor/interviews',
  student: '/student/interviews',
  hod: '/hod/interviews',
  admin: '/admin/interviews',
}

export async function api(path, { method = 'GET', body, timeoutMs = 70000 } = {}) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)

  let res
  try {
    res = await fetch(path, {
      method,
      credentials: 'include',
      signal: controller.signal,
      headers: {
        Accept: 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    })
  } catch (e) {
    throw new Error(
      e.name === 'AbortError'
        ? 'The server took too long to respond. Please try again.'
        : 'Network error. Check your connection and try again.'
    )
  } finally {
    clearTimeout(timer)
  }

  if (res.status === 401) {
    window.location.href = '/login'
    throw new Error('Please log in again.')
  }

  const text = await res.text()
  let data = {}
  try {
    data = text ? JSON.parse(text) : {}
  } catch {
    /* non-JSON response */
  }

  if (!res.ok) {
    throw new Error(data.error || (res.status === 403 ? 'Access denied.' : 'Request failed.'))
  }
  return data
}

export const fmtDate = (d) => (d ? new Date(d).toLocaleString() : '-')