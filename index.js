#!/usr/bin/env node

import { Command } from 'commander';
import login from './login.js';
import showBanner from './banner.js';
import createUpdateSet from './updateSet.js';
import logout from './logout.js';
import searchSysId from './searchSysId.js';

const program = new Command();

program
  .name('snDevTools')
  .description('ServiceNow CLI')
  .version('1.0.0');


program
  .command('login')
  .description('Login and store credentials in memory')
  .action(login);


program
 .command('ups <name>')
 .description('Creates update set with the given name')
 .action(createUpdateSet)

program
 .command('find <sys_id>')
 .description('Finds a sys_id and returns all the data related to that record')
 .action(searchSysId)

program
 .command('logout')
 .description('Lets the user logout')
 .action(logout)


program.parse(process.argv);
