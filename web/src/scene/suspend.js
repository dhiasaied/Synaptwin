// Minimal Suspense cache: one promise per key, thrown until it settles.
const cache = new Map()

export function suspend(key, load) {
  let entry = cache.get(key)
  if (!entry) {
    entry = {}
    entry.promise = load().then(
      (value) => Object.assign(entry, { value, done: true }),
      (error) => Object.assign(entry, { error, done: true }),
    )
    cache.set(key, entry)
  }
  if (!entry.done) throw entry.promise
  if (entry.error) {
    cache.delete(key) // the next visit may try again
    throw entry.error
  }
  return entry.value
}
