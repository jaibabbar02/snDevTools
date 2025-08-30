// logout.js
import { clear } from './session.js';

export default function logout() {
  clear();
  console.log('Logged out successfully. Credentials removed.');
}
