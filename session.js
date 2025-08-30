// let credentials = {
//   instance: null,
//   username: null,
//   password: null
// };

// export function set(instance, user, pass) {
//   credentials.instance = instance;
//   credentials.username = user;
//   credentials.password = pass;
// }

// export function get() {
//   return credentials;
// }

// export function isAuthenticated() {
//   return !!(credentials.instance && credentials.username && credentials.password);
// }


import fs from 'fs';
import path from 'path';
import os from 'os';

const SESSION_FILE = path.join(os.homedir(), '.sndevsession.json');

export function set(data) {
  fs.writeFileSync(SESSION_FILE, JSON.stringify(data), 'utf-8');
}

export function get() {
  if (!fs.existsSync(SESSION_FILE)) return null;
  const content = fs.readFileSync(SESSION_FILE, 'utf-8');
  return JSON.parse(content);
}

export function isAuthenticated() {
  return !!get();
}

export function clear() {
  if (fs.existsSync(SESSION_FILE)) fs.unlinkSync(SESSION_FILE);
}
