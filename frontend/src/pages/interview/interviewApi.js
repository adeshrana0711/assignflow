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

export async function api(path, { method = 'GET', body } = {}) {
  const res = await fetch(path, {
    method,
    credentials: 'include',
    headers: {
      Accept: 'application/json',
      'X-Requested-With': 'XMLHttpRequest',
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  })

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