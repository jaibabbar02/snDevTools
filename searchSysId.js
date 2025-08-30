import axios from 'axios';
import { get, isAuthenticated } from './session.js';
import fs from 'fs';
import os from 'os';
import path from 'path';
import logUpdate from 'log-update';
import chalk from 'chalk';
import open from 'open';

export default async function seachSysId(sys_id) {
    if (!isAuthenticated()) {
        console.log('You must login first using: snDevTools login');
        process.exit(1);
    }

    const { instance, username, password } = get();

    
    const popularTables = [
        'incident',
        'sc_task',
        'sc_req_item',
        'change_request',
        'problem',
        'sysauto',
        'sys_script_include',
        'sys_script',
        'sys_script_client',
        'sys_ui_policy',
        'sys_transform_map'
    ];

   
    function printRecord(tableName, recordData) {
        const fieldNames = Object.keys(recordData);
        const allFields = ['table', ...fieldNames];
        const longestFieldLength = Math.max(...allFields.map(f => f.length));

      
        {
            const paddedField = 'table'.padEnd(longestFieldLength, ' ');
            const fieldText = chalk.hex('#4CAF50').bold(paddedField);
            const valueText = chalk.white(tableName);
            console.log(`${fieldText} : ${valueText}`);
        }

       
        for (const [field, value] of Object.entries(recordData)) {
            const paddedField = field.padEnd(longestFieldLength, ' ');
            const fieldText = chalk.hex('#4CAF50').bold(paddedField);
            const displayValue =
                value === null || value === ''
                    ? chalk.gray('<empty>')
                    : typeof value === 'object'
                        ? JSON.stringify(value)
                        : value;
            console.log(`${fieldText} : ${displayValue}`);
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
                        auth: { username, password },
                        headers: { Accept: 'application/json' }
                    });
                    return { table, res };
                } catch (err) {
                    const status = err.response?.status;
                    const message = err.response?.data?.error?.message || '';
                    if (status === 404 || status === 403 ||
                        (typeof message === 'string' && message.toLowerCase().startsWith('invalid table'))) {
                        return null;
                    }
                    console.log(`Error searching in ${table}:`, err.response?.data || err.message);
                    return null;
                }
            });

            const results = await Promise.all(promises);

            for (const result of results) {
                if (result && result.res?.status === 200 && result.res.data.result) {
                    logUpdate.clear();
                    console.log(`Found in table: ${chalk.hex('#4CAF50').bold(result.table)}`);
                    printRecord(result.table, result.res.data.result);

                    const recordUrl = `${instance}/${result.table}.do?sys_id=${sys_id}`;
                    setTimeout(() => open(recordUrl), 2000);
                    return true;
                }
            }
        }
        return false;
    }

    // ---- Search in popular tables first ----
    const foundInPopular = await searchInTables(popularTables);
    if (foundInPopular) return;

    logUpdate.clear();

    //  ---- Load cached child tables ----
    const TABLES_FILE = path.join(os.homedir(), '.sndevtools-tables.json');
    if (!fs.existsSync(TABLES_FILE)) {
        console.log('No table cache found. Please login again.');
        process.exit(1);
    }
    const { childTables } = JSON.parse(fs.readFileSync(TABLES_FILE, 'utf-8'));
    const tablesToSearch = childTables.filter(t => !popularTables.includes(t));

    // ---- Search in cached child tables ----
    const foundInChildren = await searchInTables(tablesToSearch);
    if (foundInChildren) return;

    logUpdate.clear();
    console.log(`Record with sys_id ${sys_id} not found in any table.`);
}
