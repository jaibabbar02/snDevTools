import axios from 'axios';
import { get, isAuthenticated } from './session.js';
import open from 'open';

export default async function createUpdateSet(name) {
    if (!isAuthenticated()) {
        console.log('You must login first using: snDevTools login');
        process.exit(1);
    }

    const { instance, username, password } = get();

    try {
        const response = await axios.post(
            `${instance}/api/now/table/sys_update_set`,
            {
                name,
            },
            {
                auth: { username, password },
                headers: { 'Content-Type': 'application/json' }
            }
        );

        if (response.status === 201) {
            const sys_id = response.data.result.sys_id;
            const url = `${instance}/sys_update_set.do?sys_id=${sys_id}`;
            console.log(`Update Set '${name}' created successfully.`);
            // console.log(`${url}`);

            await open(url);
        } else {
            console.log('Unexpected response:', response.status);
        }
    } catch (err) {
        console.log('Error creating update set:', err.response?.data || err.message);
    }
}
