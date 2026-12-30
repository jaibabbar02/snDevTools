import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import Anthropic from "@anthropic-ai/sdk";
import { fileURLToPath } from "node:url";
import readline from "node:readline/promises";

const MODELS = { haiku: "claude-haiku-5-5", sonnet: "claude-sonnet-5-5" };
// Approximate USD per million tokens [input, output]. Used only for the cost line.
const PRICES = { "claude-haiku-5-5": [0.1, 0.5], "claude-sonnet-5-5": [2, 10] };

const dim = (s) => (process.stderr.isTTY ? `\x1b[2m${s}\x1b[22m` : s);

// Accepts "dev12345", "dev12345.service-now.com" or "https://dev12345.service-now.com"
function normalizeInstance(value) {
  const v = String(value || "").trim().replace(/\/+$/, "");
  if (!v || v.startsWith("http://")) return "";
  if (v.startsWith("https://")) return v;
  if (v.includes(".")) return `https://${v}`;
  return `https://${v}.service-now.com`;
}

async function confirm(question) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stderr });
  try {
    const answer = (await rl.question(question)).trim().toLowerCase();
    return answer === "y" || answer === "yes";
  } finally {
    rl.close();
  }
}

function explainApiError(e, model) {
  const status = e?.status;
  const msg = e?.message || String(e);
  if (status === 401) return "The API key was rejected (401). Check ANTHROPIC_API_KEY.";
  if (status === 400 && /credit balance/i.test(msg)) {
    return "The Console account has no credits (400). Add credits at platform.claude.com/settings/billing.";
  }
  if (status === 404) return `Model '${model}' was not found (404). Try --model with another model name.`;
  if (status === 429) return "Rate limited (429). Wait a moment and try again.";
  return status ? `API error ${status}: ${msg}` : `Request failed: ${msg}`;
}

// Runs one question and returns an exit code (0 = answered).
export async function runAsk(questionParts, opts = {}) {
  const question = Array.isArray(questionParts) ? questionParts.join(" ") : String(questionParts);
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    console.error("ANTHROPIC_API_KEY is not set.");
    console.error("Set it for this terminal window only (never put it in a file or in the code):");
    console.error("  export ANTHROPIC_API_KEY='your-key'");
    return 1;
  }

  const model = MODELS[opts.model] || opts.model || MODELS.haiku;
  const maxRounds = Number(opts.maxRounds) > 0 ? Number(opts.maxRounds) : 8;
  const useSession = Boolean(opts.useSession);

  // Work out which instance this will talk to, and show it before doing anything.
  let host;
  if (useSession) {
    const session = await import("./session.js");
    if (!session.isAuthenticated()) {
      console.error("No saved login found. Run `sndevtools login` first, or set SN_INSTANCE, SN_USER and SN_PASSWORD.");
      return 1;
    }
    const base = normalizeInstance(session.get().instance);
    if (!base) {
      console.error("The saved login has no valid https:// instance URL.");
      return 1;
    }
    host = new URL(base).host;
    if (!opts.yes && !(await confirm(`Query ${host} using your saved login? (y/N) `))) {
      console.error("Cancelled.");
      return 1;
    }
  } else {
    const base = normalizeInstance(process.env.SN_INSTANCE);
    if (!base || !process.env.SN_USER || !process.env.SN_PASSWORD) {
      console.error("Set SN_INSTANCE (like dev12345), SN_USER and SN_PASSWORD, or use --use-session.");
      return 1;
    }
    host = new URL(base).host;
  }
  console.error(dim(`sndevtools ask | ${host} | ${model} | read-only`));

  // Start our own MCP server as a child process. The API key is not passed to it.
  const env = { ...process.env };
  delete env.ANTHROPIC_API_KEY;
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [fileURLToPath(new URL("./index.js", import.meta.url)), "mcp", ...(useSession ? ["--use-session"] : [])],
    env,
    stderr: "pipe",
  });
  let serverLog = "";
  transport.stderr?.on("data", (d) => {
    serverLog += d.toString();
  });
  const mcp = new Client({ name: "sndevtools-ask", version: "1.2.1" });

  try {
    try {
      await mcp.connect(transport);
    } catch (e) {
      console.error(`Could not start the MCP server: ${e.message}`);
      if (serverLog.trim()) console.error(serverLog.trim());
      return 1;
    }

    const { tools: mcpTools } = await mcp.listTools();
    const tools = mcpTools.map((t) => {
      const { $schema, ...schema } = t.inputSchema || { type: "object", properties: {} };
      return { name: t.name, description: t.description || "", input_schema: schema };
    });
    console.error(dim(`connected, ${tools.length} tools available`));

    const system =
      `You are the ServiceNow developer assistant inside the sndevtools command line tool. ` +
      `You can query ONE ServiceNow instance (${host}) through read-only tools. You cannot run scripts or change data; if asked to, say so. ` +
      `Always pass \`fields\` with only the columns you need. Use describe_table before querying an unfamiliar table, ` +
      `aggregate for counts, and search_code then get_record (field: script) to read source code. ` +
      `Base your answer only on tool results, and say so if a tool returns an error or nothing. ` +
      `Reply in plain text for a terminal: short sentences, no markdown tables or headings; simple "-" lists are fine. Keep the answer under about 10 lines unless the user asks for more detail, and summarize long lists instead of listing everything.`;

    const anthropic = new Anthropic({ apiKey });
    const messages = [{ role: "user", content: question }];
    let tokensIn = 0;
    let tokensOut = 0;

    for (let round = 1; round <= maxRounds; round++) {
      let res;
      try {
        res = await anthropic.messages.create({ model, max_tokens: 2048, system, tools, messages });
      } catch (e) {
        console.error(explainApiError(e, model));
        return 1;
      }
      tokensIn += res.usage?.input_tokens || 0;
      tokensOut += res.usage?.output_tokens || 0;
      messages.push({ role: "assistant", content: res.content });

      const toolUses = res.content.filter((b) => b.type === "tool_use");
      if (res.stop_reason !== "tool_use" || toolUses.length === 0) {
        const text = res.content.filter((b) => b.type === "text").map((b) => b.text).join("\n").trim();
        console.log(text || "(no answer)");
        if (res.stop_reason === "max_tokens") console.error(dim("(the answer was cut off at the length limit)"));
        const price = PRICES[model];
        const cost = price ? `, about $${((tokensIn * price[0] + tokensOut * price[1]) / 1e6).toFixed(4)}` : "";
        console.error(dim(`${round} step(s), ${tokensIn} tokens in, ${tokensOut} out${cost}`));
        return 0;
      }

      const results = [];
      for (const block of toolUses) {
        const shown = JSON.stringify(block.input);
        console.error(dim(`-> ${block.name} ${shown.length > 100 ? shown.slice(0, 100) + "..." : shown}`));
        let text;
        let isError = false;
        try {
          const out = await mcp.callTool({ name: block.name, arguments: block.input });
          text = (out.content || []).filter((c) => c.type === "text").map((c) => c.text).join("\n");
          isError = Boolean(out.isError);
        } catch (e) {
          text = `Tool call failed: ${e.message}`;
          isError = true;
        }
        results.push({ type: "tool_result", tool_use_id: block.id, content: text || "(empty result)", is_error: isError });
      }
      messages.push({ role: "user", content: results });
    }

    console.error(`Stopped after ${maxRounds} steps without a final answer. Try a more specific question, or raise --max-rounds.`);
    return 1;
  } finally {
    await mcp.close().catch(() => {});
  }
}

export default async function ask(questionParts, opts) {
  const code = await runAsk(questionParts, opts);
  process.exit(code);
}
