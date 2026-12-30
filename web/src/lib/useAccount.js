import { create } from 'zustand'
import { api } from './api.js'

export const useAccount = create((set) => ({
  user: undefined, // undefined: not checked yet, null: signed out
  problem: '',
  check: async () => {
    try {
      set({ user: await api.me(), problem: '' })
    } catch (error) {
      set({ user: null, problem: error.status === 401 ? '' : error.message })
    }
  },
  signOut: async () => {
    await api.signOut().catch(() => {})
    set({ user: null })
  },
}))
