import readline from 'readline-sync';
import axios from 'axios';
import { set } from './session.js';
import showBanner from './banner.js';
import fs from 'fs';
import os from 'os';
import path from 'path';
const TABLES_FILE = path.join(os.homedir(), '.sndevtools-tables.json');


async function fetchChildTables(instance, username, password){
  const url = `${instance}/api/now/table/sys_db_object?sysparm_fields=name,super_class&sysparm_limit=10000`;
   try {
    const response = await axios.get(url, {
      auth: { username, password },
      headers: { Accept: 'application/json' }
    });

    const all = response.data.result;
     const childTables = all
      .filter(t => t.super_class) 
      .map(t => t.name);

    
    fs.writeFileSync(TABLES_FILE, JSON.stringify({ childTables }, null, 2), 'utf-8');
    // console.log(`Cached ${childTables.length} child tables.`);

  }catch (err) {
    // console.log('Could not fetch child tables:', err.response?.data || err.message);
  }
  
}



async function validateLogin(instance, username, password) {
  const url = `${instance}/api/now/table/incident?sysparm_limit=1`;

  try {
    const response = await axios.get(url, {
      auth: { username, password },
      headers: { Accept: 'application/json' }
    });

    return response.status === 200;
  } catch (error) {
    return false;
  }
}

export default async function login() {

  showBanner();
  const instance = readline.question('Instance URL (e.g. https://dev12345.service-now.com): ');
  const username = readline.question('Username: ');
  const password = readline.question('Password: ', { hideEchoBack: true });

  const isValid = await validateLogin(instance, username, password);

  if (isValid) {
    set({ instance, username, password });
    console.log(`Logged in to ${instance}`);

    await fetchChildTables(instance, username, password);
  } else {
    console.log('Invalid credentials. Please try again.');
    process.exit(1);
  }
}
