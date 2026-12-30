# sndevtools

A command line tool for ServiceNow developers. It can look up a record by sys_id, create update sets, and answer questions about your instance in plain English through a built-in, read-only MCP server.

## Install

    npm install -g sndevtools

Or run it without installing: `npx -y sndevtools --help`

Requires Node.js 20 or newer.

## Commands

| Command | What it does |
|---|---|
| `sndevtools login` | Log in with basic auth or OAuth and save the session |
| `sndevtools find <sys_id>` | Find which table a sys_id belongs to and print the record |
| `sndevtools ups "<name>"` | Create an update set and open it in your browser |
| `sndevtools logout` | Delete the saved session |
| `sndevtools ask "<question>"` | Ask a question in plain English (needs an Anthropic API key) |
| `sndevtools mcp` | Start the MCP server so an AI app can query your instance |

## Ask in plain English

    export SN_INSTANCE=dev12345 SN_USER=your_user SN_PASSWORD='your_password'
    export ANTHROPIC_API_KEY='your_key'
    sndevtools ask "how many incidents are there per priority?"

`ask` starts the MCP server in the background, lets Claude pick the tools it needs, and prints the answer in the terminal. It uses your own Anthropic API credits. With the default model (Haiku) a question typically costs well under one cent. Use `-m sonnet` for a larger model and `--max-rounds` to limit the number of tool calls. Add `--use-session` to use the instance from `sndevtools login` instead of the environment variables.

Your API key is only used for the request to Anthropic. It is not passed to the MCP server process.

## Use with Claude (MCP)

Add this to your Claude Desktop config file (`claude_desktop_config.json`), then restart the app:

    {
      "mcpServers": {
        "sndevtools": {
          "command": "npx",
          "args": ["-y", "sndevtools", "mcp"],
          "env": {
            "SN_INSTANCE": "dev12345",
            "SN_USER": "your_user",
            "SN_PASSWORD": "your_password"
          }
        }
      }
    }

If the app cannot find `npx`, use the full path to it (run `which npx` to see it).

The server offers five read-only tools:

| Tool | What it does |
|---|---|
| `query_records` | Query any table with an encoded query |
| `get_record` | Fetch one record by table and sys_id |
| `aggregate` | Counts, sums and averages, optionally grouped |
| `describe_table` | List a table's fields, including inherited ones |
| `search_code` | Search script includes, business rules, client scripts and UI actions |

## Security notes

- `mcp` and `ask` are read-only. The server only sends GET requests.
- Query results are sent to the AI model that answers your question. Do not point it at an instance whose data you cannot share.
- Use a dedicated user with only the roles it needs.
- `login` with basic auth saves the password in plain text in `~/.sndevsession.json`. Run `sndevtools logout` when you are done.
- If you see `UNABLE_TO_GET_ISSUER_CERT_LOCALLY` behind a corporate proxy that inspects HTTPS traffic, run with `NODE_OPTIONS=--use-system-ca`.

## License

MIT
