#!/usr/bin/env node

import { Command } from 'commander';
import { login } from './login.js';
import showBanner from './banner.js';
import createUpdateSet from './updateSet.js';
import logout from './logout.js';
import searchSysId from './searchSysId.js';

const program = new Command();

program.name('sndevtools').description('ServiceNow CLI').version('1.2.0');

program.command('login').description('Login and store credentials').action(login);

program.command('ups <n>').description('Create update set').action(createUpdateSet);

program.command('find <sys_id>').description('Find sys_id record').action(searchSysId);

program.command('logout').description('Logout').action(logout);

program
  .command('mcp')
  .description('Start a read-only MCP server so Claude can query your instance')
  .option('--use-session', 'use the instance saved by `sndevtools login` instead of SN_INSTANCE, SN_USER and SN_PASSWORD')
  .action(async (opts) => {
    const { startMcpServer } = await import('./mcp/server.js');
    await startMcpServer({ useSession: Boolean(opts.useSession) });
  });

program
  .command('ask <question...>')
  .description('Ask a question in plain English about your instance (read-only, needs ANTHROPIC_API_KEY)')
  .option('-m, --model <name>', 'haiku (default), sonnet, or a full model id')
  .option('--use-session', 'use the instance saved by `sndevtools login` instead of SN_INSTANCE, SN_USER and SN_PASSWORD')
  .option('-y, --yes', 'skip the confirmation when using the saved login')
  .option('--max-rounds <n>', 'maximum number of tool-use steps', '8')
  .action(async (question, opts) => {
    const { default: ask } = await import('./ask.js');
    await ask(question, opts);
  });

program.parse(process.argv);
