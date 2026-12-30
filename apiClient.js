import axios from 'axios';
import { get } from './session.js';

export function apiGet(url) {
  const session = get();
  if (!session) {
    throw new Error('Not authenticated');
  }

  if (session.authType === 'basic') {
    return axios.get(url, {
      auth: {
        username: session.username,
        password: session.password
      },
      headers: { Accept: 'application/json' }
    });
  }

  if (session.authType === 'oauth') {
    return axios.get(url, {
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${session.accessToken}`
      }
    });
  }

  throw new Error('Unknown auth type');
}
