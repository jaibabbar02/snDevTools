// import axios from 'axios';
// import fs from 'fs';
// import path from 'path';
// import os from 'os';
// import readline from 'readline';
// import showBanner from './banner.js';
// import { oauthLogin } from './auth/oauth.js';
// import { set as setSession, getAuthConfig } from './session.js';

// const TABLES_FILE = path.join(os.homedir(), '.sndev_child_tables.json');

// /* -------------------- Utils -------------------- */
// function ask(question) {
//   const rl = readline.createInterface({
//     input: process.stdin,
//     output: process.stdout
//   });

//   return new Promise(resolve =>
//     rl.question(question, answer => {
//       rl.close();
//       resolve(answer.trim());
//     })
//   );
// }

// /* -------------------- Table Cache -------------------- */
// async function fetchChildTables(instance) {
//   const url =
//     `${instance}/api/now/table/sys_db_object` +
//     `?sysparm_fields=name,super_class&sysparm_limit=10000`;

//   try {
//     const response = await axios.get(url, getAuthConfig());

//     const childTables = response.data.result
//       .filter(t => t.super_class)
//       .map(t => t.name);

//     fs.writeFileSync(
//       TABLES_FILE,
//       JSON.stringify({ childTables }, null, 2),
//       'utf-8'
//     );

//     console.log(`Cached ${childTables.length} child tables`);
//   } catch (err) {
//     console.log(
//       'Failed to cache tables:',
//       err.response?.data || err.message
//     );
//   }
// }

// /* -------------------- Login Flow -------------------- */
// export async function login() {
//   showBanner();
//   const loginMethod = (await ask('Login method (basic / oauth): ')).toLowerCase();
//   const instance = await ask('Instance URL: ');

//   if (!instance.startsWith('https://')) {
//     console.error('❌ Instance URL must start with https://');
//     process.exit(1);
//   }

//   /* ---------- BASIC AUTH ---------- */
//   if (loginMethod === 'basic') {
//     const username = await ask('Username: ');
//     const password = await ask('Password: ');

//     try {
//       await axios.get(
//         `${instance}/api/now/table/sys_user?sysparm_limit=1`,
//         {
//           auth: { username, password },
//           headers: { Accept: 'application/json' }
//         }
//       );

//       const session = {
//         authType: 'basic',
//         instance,
//         username,
//         password
//       };
//       setSession(session);

//       console.log(`Logged in to ${instance} using Basic Auth`);
//       await fetchChildTables(instance);
//     } catch (err) {
//       console.error(
//         '❌ Basic authentication failed:',
//         err.response?.data || err.message
//       );
//       process.exit(1);
//     }
//   }

//   /* ---------- OAUTH ---------- */
//   else if (loginMethod === 'oauth') {
//     const clientId = await ask('OAuth Client ID: ');

//     try {
//       const oauthData = await oauthLogin(instance, clientId);

//       const session = {
//         authType: 'oauth',
//         instance,
//         accessToken: oauthData.accessToken,
//         refreshToken: oauthData.refreshToken,
//         expiresAt: oauthData.expiresAt
//       };
//       setSession(session);

//       console.log(`Logged in to ${instance} using OAuth`);
//       await fetchChildTables(instance);
//     } catch (err) {
//       console.error('❌ OAuth login failed:', err.message);
//       process.exit(0);
//     }
//   }

//   /* ---------- INVALID OPTION ---------- */
//   else {
//     console.error('❌ Invalid login method. Use "basic" or "oauth".');
//     process.exit(1);
//   }
// }


















import axios from 'axios';
import fs from 'fs';
import path from 'path';
import os from 'os';
import readline from 'readline';
import showBanner from './banner.js';
import { oauthLogin } from './auth/oauth.js';
import { set as setSession, getAuthConfig } from './session.js';

const TABLES_FILE = path.join(os.homedir(), '.sndev_child_tables.json');

/* -------------------- Utils -------------------- */
function ask(question) {
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout
  });

  return new Promise(resolve => {
    rl.question(question, answer => {
      rl.close(); // close readline immediately
      resolve(answer.trim());
    });
  });
}

/* -------------------- Table Cache -------------------- */
async function fetchChildTables(instance) {
  const url = `${instance}/api/now/table/sys_db_object?sysparm_fields=name,super_class&sysparm_limit=10000`;

  try {
    const response = await axios.get(url, getAuthConfig());
    const childTables = response.data.result
      .filter(t => t.super_class)
      .map(t => t.name);

    fs.writeFileSync(TABLES_FILE, JSON.stringify({ childTables }, null, 2), 'utf-8');

    console.log(`Cached ${childTables.length} child tables`);
    return childTables;
  } catch (err) {
    console.error('Failed to cache tables:', err.response?.data || err.message);
    return [];
  }
}

/* -------------------- Login Flow -------------------- */
export async function login() {
  showBanner();

  const loginMethod = (await ask('Login method (basic / oauth): ')).toLowerCase();
  const instance = await ask('Instance URL: ');

  if (!instance.startsWith('https://')) {
    console.error('❌ Instance URL must start with https://');
    process.exit(1);
  }

  /* ---------- BASIC AUTH ---------- */
  if (loginMethod === 'basic') {
    const username = await ask('Username: ');
    const password = await ask('Password: ');

    try {
      await axios.get(`${instance}/api/now/table/sys_user?sysparm_limit=1`, {
        auth: { username, password },
        headers: { Accept: 'application/json' }
      });

      setSession({ authType: 'basic', instance, username, password });
      console.log(`Logged in to ${instance} using Basic Auth`);

      await fetchChildTables(instance);

      // All done, return to terminal
      process.exit(0);
    } catch (err) {
      console.error('❌ Basic authentication failed:', err.response?.data || err.message);
      process.exit(1);
    }
  }

  /* ---------- OAUTH ---------- */
  else if (loginMethod === 'oauth') {
    const clientId = await ask('OAuth Client ID: ');

    try {
      // oauthLogin must NOT leave any server or readline handles open
      const oauthData = await oauthLogin(instance, clientId);

      setSession({
        authType: 'oauth',
        instance,
        clientId,
        accessToken: oauthData.accessToken,
        refreshToken: oauthData.refreshToken,
        expiresAt: oauthData.expiresAt
      });

      console.log(`Logged in to ${instance} using OAuth`);
      await fetchChildTables(instance);

      // Force exit to terminal
      process.exit(0);
    } catch (err) {
      console.error('❌ OAuth login failed:', err.message);
      process.exit(1);
    }
  }

  /* ---------- INVALID OPTION ---------- */
  else {
    console.error('❌ Invalid login method. Use "basic" or "oauth".');
    process.exit(1);
  }
}
