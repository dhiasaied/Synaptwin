export class ApiError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

async function call(method, path, body) {
  let response
  try {
    response = await fetch(`/api${path}`, {
      method,
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
      credentials: 'same-origin',
    })
  } catch {
    throw new ApiError(0, 'The gateway cannot be reached. Check that it is running, then try again.')
  }
  if (response.status === 204) return null
  const data = await response.json().catch(() => null)
  if (response.ok && data) return data
  if (!data) throw new ApiError(response.status, 'The gateway cannot be reached. Check that it is running, then try again.')
  throw new ApiError(response.status, typeof data.detail === 'string' ? data.detail : readable(data.detail))
}

// Validation errors come as a list with a field path.
function readable(detail) {
  const first = detail?.[0]
  if (!first) return 'Something went wrong. Try again.'
  const field = first.loc?.at(-1)
  if (field === 'password') return 'Use a password of at least 10 characters.'
  if (field === 'email') return 'Enter a valid email address.'
  if (field === 'name') return 'Enter your name.'
  return first.msg
}

export const api = {
  me: () => call('GET', '/me'),
  signUp: (body) => call('POST', '/auth/signup', body),
  signIn: (body) => call('POST', '/auth/signin', body),
  signOut: () => call('POST', '/auth/signout'),
  exercises: () => call('GET', '/exercises'),
  endSession: () => call('DELETE', '/session'),
}
