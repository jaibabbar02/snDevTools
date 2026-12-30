import axios from 'axios';
// import { get, isAuthenticated } from './session.js';
import { get, isAuthenticated, ensureValidToken } from './session.js';
import fs from 'fs';
import os from 'os';
import path from 'path';
import logUpdate from 'log-update';
import chalk from 'chalk';
import open from 'open';
import https from 'https'; // Added this

// 1. THE SPEED FIX: Keep connections warm so we don't SSL handshake 50 times/batch
const keepAliveAgent = new https.Agent({ 
    keepAlive: true, 
    maxSockets: 100 
});

export default async function seachSysId(sys_id) {
    if (!isAuthenticated()) {
        console.log('You must login first using: snDevTools login');
        process.exit(1);
    }

    await ensureValidToken();

    const session = get();
    const { instance } = session;

    // Build base config once
    const requestConfig = {
        httpsAgent: keepAliveAgent, // Injecting the keep-alive agent here
        headers: { 
            'Accept': 'application/json',
            'X-No-Response-Wait': 'true',
            'Cache-Control': 'no-cache'
        }
    };
    
    if (session.authType === 'oauth') {
        requestConfig.headers.Authorization = `Bearer ${session.accessToken}`;
    } else {
        requestConfig.auth = { username: session.username, password: session.password };
    }

    const popularTables = [
        'incident', 'sc_task', 'sc_req_item', 'change_request', 'problem',
        'sysauto', 'sys_script_include', 'sys_script', 'sys_script_client',
        'sys_ui_policy', 'sys_transform_map'
    ];

    function printRecord(tableName, recordData) {
        const fieldNames = Object.keys(recordData);
        const longestFieldLength = Math.max(...['table', ...fieldNames].map(f => f.length));
        console.log(`${chalk.hex('#4CAF50').bold('table'.padEnd(longestFieldLength))} : ${chalk.white(tableName)}`);

        for (const [field, value] of Object.entries(recordData)) {
            const paddedField = field.padEnd(longestFieldLength, ' ');
            const displayValue = value === null || value === '' ? chalk.gray('<empty>') :
                                 typeof value === 'object' ? JSON.stringify(value) : value;
            console.log(`${chalk.hex('#62D84E').bold(paddedField)} : ${displayValue}`);
        }
    }

    async function searchInTables(tables) {
        const batchSize = 50;
        for (let i = 0; i < tables.length; i += batchSize) {
            const batch = tables.slice(i, i + batchSize);

            const promises = batch.map(async (table) => {
                logUpdate(`Searching sys_id in table: ${table}`);
                try {
                    const res = await axios.get(`${instance}/api/now/table/${table}/${sys_id}`, {
                        ...requestConfig,
                        params: {
                            sysparm_limit: 1,
                            sysparm_fields: 'sys_id' // Quick check first
                        }
                    });
                    
                    // If found, we do one more request to get the full record data
                    if (res.status === 200 && res.data.result) {
                        const fullRecord = await axios.get(`${instance}/api/now/table/${table}/${sys_id}`, requestConfig);
                        return { table, res: fullRecord };
                    }
                    return null;
                } catch (err) {
                    return null;
                }
            });

            const results = await Promise.all(promises);

            for (const result of results) {
                if (result && result.res?.status === 200 && result.res.data.result) {
                    logUpdate.clear();
                    console.log(`Found in table: ${chalk.hex('#62D84E').bold(result.table)}`);
                    printRecord(result.table, result.res.data.result);
                    setTimeout(() => open(`${instance}/${result.table}.do?sys_id=${sys_id}`), 2000);
                    return true;
                }
            }
        }
        return false;
    }

    if (await searchInTables(popularTables)) return;
    logUpdate.clear();

    const TABLES_FILE = path.join(os.homedir(), '.sndev_child_tables.json');
    if (!fs.existsSync(TABLES_FILE)) {
        console.log('No table cache found. Please login again.');
        process.exit(1);
    }
    const { childTables } = JSON.parse(fs.readFileSync(TABLES_FILE, 'utf-8'));
    const tablesToSearch = childTables.filter(t => !popularTables.includes(t));

    if (await searchInTables(tablesToSearch)) return;

    logUpdate.clear();
    console.log(`Record with sys_id ${sys_id} not found.`);
}

