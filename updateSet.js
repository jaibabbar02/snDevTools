import axios from 'axios';
import { get, isAuthenticated, getAuthConfig, ensureValidToken } from './session.js';
import open from 'open';

export default async function createUpdateSet(name) {
    if (!isAuthenticated()) {
        console.log('You must login first using: snDevTools login');
        process.exit(1);
    }

    // 1. Refresh token if needed
    await ensureValidToken();

    // 2. Get instance and the correct Auth headers/object
    const session = get();
    const authConfig = getAuthConfig(); 

    try {
        const response = await axios.post(
            `${session.instance}/api/now/table/sys_update_set`,
            { name },
            {
                ...authConfig, // This automatically applies either Basic or OAuth headers
                headers: { 
                    ...authConfig.headers, 
                    'Content-Type': 'application/json' 
                }
            }
        );

        if (response.status === 201) {
            const sys_id = response.data.result.sys_id;
            const url = `${session.instance}/sys_update_set.do?sys_id=${sys_id}`;
            console.log(`Update Set '${name}' created successfully.`);
            await open(url);
        }
    } catch (err) {
        console.log('Error creating update set:', err.response?.data || err.message);
    }
}