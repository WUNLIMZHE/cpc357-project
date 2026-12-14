// Firebase setup for live mode. Values come from .env (see .env.example).
import { initializeApp } from 'firebase/app'
import { getAuth } from 'firebase/auth'
import { getFirestore } from 'firebase/firestore'

const env = import.meta.env

const app = initializeApp({
  apiKey: env.VITE_FIREBASE_API_KEY,
  authDomain: env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: env.VITE_FIREBASE_PROJECT_ID,
  appId: env.VITE_FIREBASE_APP_ID,
})

export const db = getFirestore(app)
export const firebaseAuth = getAuth(app)
export const API_URL = env.VITE_API_URL.replace(/\/$/, '')
