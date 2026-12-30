
import fs from 'fs';
import path from 'path';
import os from 'os';
import axios from 'axios';

const SESSION_FILE = path.join(os.homedir(), '.sndevsession.json');
let cachedSession = null;

export function get() {
  if (cachedSession) return cachedSession;
  if (!fs.existsSync(SESSION_FILE)) return null;
  try {
    cachedSession = JSON.parse(fs.readFileSync(SESSION_FILE, 'utf-8'));
    return cachedSession;
  } catch (e) {
    return null;
  }
}

export function set(data) {
  const sessionData = { 
    ...data, 
    fetchedAt: Date.now() 
  };
  fs.writeFileSync(SESSION_FILE, JSON.stringify(sessionData, null, 2), 'utf-8');
  cachedSession = sessionData;
}

export function clear() {
  if (fs.existsSync(SESSION_FILE)) fs.unlinkSync(SESSION_FILE);
  cachedSession = null;
}

// This is the function the error says is missing
export function isAuthenticated() {
  const session = get();
  if (!session) return false;

  if (session.authType === 'basic') {
    return !!(session.instance && session.username && session.password);
  }

  if (session.authType === 'oauth') {
    return !!(session.instance && session.accessToken);
  }

  return false;
}

export function getAuthConfig() {
  const session = get();
  if (!session) return null;

  if (session.authType === 'basic') {
    return { 
      auth: { username: session.username, password: session.password }, 
      headers: { Accept: 'application/json' } 
    };
  }

  if (session.authType === 'oauth') {
    return { 
      headers: { 
        Authorization: `Bearer ${session.accessToken}`, 
        Accept: 'application/json' 
      } 
    };
  }

  return null;
}

// Speed-optimized token refresh
export async function ensureValidToken() {
  const session = get();
  if (!session || session.authType !== 'oauth' || !session.fetchedAt) return;

  const ageInSeconds = (Date.now() - session.fetchedAt) / 1000;
  // If token is older than 25 mins (1500s), refresh it
  if (ageInSeconds < 1500) return;

  if (!session.clientId || !session.refreshToken) return;

  try {
    const params = new URLSearchParams({
      grant_type: 'refresh_token',
      client_id: session.clientId,
      refresh_token: session.refreshToken
    });
    if (session.clientSecret) params.set('client_secret', session.clientSecret);

    const res = await axios.post(`${session.instance}/oauth_token.do`, params);
    
    set({
      ...session,
      accessToken: res.data.access_token,
      refreshToken: res.data.refresh_token || session.refreshToken,
      fetchedAt: Date.now()
    });
  } catch (err) {
    // If refresh fails, we don't exit, we just let the next request fail and force a login
    return;
  }
}