import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";

const MAX_CHARS = 20000;
const TIMEOUT_MS = 30000;

// Accepts "dev12345", "dev12345.service-now.com" or "https://dev12345.service-now.com"
function normalizeInstance(value) {
  const v = String(value || "").trim().replace(/\/+$/, "");
  if (!v || v.startsWith("http://")) return "";
  if (v.startsWith("https://")) return v;
  if (v.includes(".")) return `https://${v}`;
  return `https://${v}.service-now.com`;
}

function basicHeaders(username, password) {
  return {
    Authorization: "Basic " + Buffer.from(`${username}:${password}`).toString("base64"),
    Accept: "application/json",
  };
}

// Works out which instance to talk to and how to log in.
// Default: environment variables. With --use-session: the login saved by `sndevtools login`.
async function loadConnection(useSession) {
  if (useSession) {
    const session = await import("../session.js");
    if (!session.isAuthenticated()) {
      throw new Error("No saved login found. Run `sndevtools login` first, or use SN_INSTANCE, SN_USER and SN_PASSWORD instead.");
    }
    const baseUrl = normalizeInstance(session.get().instance);
    if (!baseUrl) throw new Error("The saved login has no valid https:// instance URL.");
    return {
      mode: "saved login (sndevtools login)",
      baseUrl,
      async headers() {
        await session.ensureValidToken();
        const s = session.get();
        if (normalizeInstance(s.instance) !== baseUrl) {
          throw new Error("The saved login now points to a different instance. Restart the MCP server.");
        }
        if (s.authType === "basic") return basicHeaders(s.username, s.password);
        if (s.authType === "oauth") return { Authorization: `Bearer ${s.accessToken}`, Accept: "application/json" };
        throw new Error("Unknown auth type in the saved login.");
      },
    };
  }

  const { SN_INSTANCE, SN_USER, SN_PASSWORD } = process.env;
  const baseUrl = normalizeInstance(SN_INSTANCE);
  if (!baseUrl || !SN_USER || !SN_PASSWORD) {
    throw new Error("Set SN_INSTANCE (like dev12345), SN_USER and SN_PASSWORD, or start with --use-session.");
  }
  return {
    mode: "environment variables",
    baseUrl,
    async headers() {
      return basicHeaders(SN_USER, SN_PASSWORD);
    },
  };
}

export async function startMcpServer({ useSession = false } = {}) {
  let conn;
  try {
    conn = await loadConnection(useSession);
  } catch (e) {
    console.error(`sndevtools mcp: ${e.message}`);
    process.exit(1);
  }

  const host = new URL(conn.baseUrl).host;
  const WHERE = `This server is connected ONLY to ${host} and is READ-ONLY. If the user pastes a link from a different host, tell them instead of querying.`;

  const cap = (s) =>
    s.length > MAX_CHARS
      ? s.slice(0, MAX_CHARS) + `\n...[truncated, ${s.length} chars in total. Request fewer fields or a smaller limit.]`
      : s;
  const ok = (result) => ({ content: [{ type: "text", text: cap(JSON.stringify(result, null, 1)) }] });
  const okText = (text) => ({ content: [{ type: "text", text: cap(text) }] });
  const err = (msg) => ({ isError: true, content: [{ type: "text", text: msg }] });

  // The only way this server talks to ServiceNow: a GET request.
  async function snGet(path, params) {
    const res = await fetch(`${conn.baseUrl}${path}?${params}`, {
      headers: await conn.headers(),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const body = await res.text();
    if (!res.ok) throw new Error(`HTTP ${res.status}: ${body.slice(0, 500)}`);
    return JSON.parse(body).result;
  }

  async function sn(path, params) {
    try {
      return ok(await snGet(path, params));
    } catch (e) {
      return err(`Request failed: ${e.message}`);
    }
  }

  const server = new McpServer({ name: "sndevtools", version: "1.2.0" });

  // ---------- query_records ----------
  server.registerTool(
    "query_records",
    {
      description:
        `Query a table with an encoded query. ${WHERE} ` +
        "ALWAYS pass `fields` with only the columns needed, because records have hundreds of fields.",
      inputSchema: {
        table: z.string().describe("Table name, e.g. incident"),
        query: z.string().default("").describe("Encoded query, e.g. active=true^priority=1^ORDERBYDESCsys_created_on"),
        fields: z.string().default("").describe("Comma-separated fields, e.g. number,short_description"),
        limit: z.number().int().min(1).max(50).default(10),
        offset: z.number().int().min(0).default(0),
        display_value: z.boolean().default(false).describe("Return display values instead of raw values"),
      },
    },
    async ({ table, query, fields, limit, offset, display_value }) => {
      const p = new URLSearchParams({
        sysparm_limit: String(limit),
        sysparm_offset: String(offset),
        sysparm_display_value: display_value ? "true" : "false",
      });
      if (query) p.set("sysparm_query", query);
      if (fields) p.set("sysparm_fields", fields);
      return sn(`/api/now/table/${encodeURIComponent(table)}`, p);
    }
  );

  // ---------- get_record ----------
  server.registerTool(
    "get_record",
    {
      description:
        `Fetch ONE record by table and sys_id. Use it to read full script source or long fields. ${WHERE} ` +
        "Pass `fields` to limit the columns. For links like incident.do?sys_id=abc or /record/incident/abc, take the table and sys_id from the link. " +
        "If the link only has a number (sysparm_query=number=INC001), use query_records instead.",
      inputSchema: {
        table: z.string().describe("Table name, e.g. incident"),
        sys_id: z.string().length(32).describe("32-character sys_id"),
        fields: z.string().default("").describe("Comma-separated fields, e.g. number,description"),
        display_value: z.boolean().default(false),
      },
    },
    async ({ table, sys_id, fields, display_value }) => {
      const p = new URLSearchParams({ sysparm_display_value: display_value ? "true" : "false" });
      if (fields) p.set("sysparm_fields", fields);
      return sn(`/api/now/table/${encodeURIComponent(table)}/${encodeURIComponent(sys_id)}`, p);
    }
  );

  // ---------- aggregate ----------
  server.registerTool(
    "aggregate",
    {
      description:
        `Counts, sums, averages, mins and maxes, optionally grouped, without fetching rows. ${WHERE} ` +
        "Use this for questions like 'how many' or 'per group'.",
      inputSchema: {
        table: z.string().describe("Table name, e.g. incident"),
        query: z.string().default("").describe("Encoded query to filter rows"),
        group_by: z.string().default("").describe("Comma-separated fields to group by, e.g. priority,assignment_group"),
        count: z.boolean().default(true).describe("Include the row count"),
        sum_fields: z.string().default(""),
        avg_fields: z.string().default(""),
        min_fields: z.string().default(""),
        max_fields: z.string().default(""),
        display_value: z.boolean().default(true).describe("Show readable names for group-by values"),
      },
    },
    async ({ table, query, group_by, count, sum_fields, avg_fields, min_fields, max_fields, display_value }) => {
      const p = new URLSearchParams({ sysparm_display_value: display_value ? "true" : "false" });
      if (count) p.set("sysparm_count", "true");
      if (query) p.set("sysparm_query", query);
      if (group_by) p.set("sysparm_group_by", group_by);
      if (sum_fields) p.set("sysparm_sum_fields", sum_fields);
      if (avg_fields) p.set("sysparm_avg_fields", avg_fields);
      if (min_fields) p.set("sysparm_min_fields", min_fields);
      if (max_fields) p.set("sysparm_max_fields", max_fields);
      return sn(`/api/now/stats/${encodeURIComponent(table)}`, p);
    }
  );

  // ---------- describe_table ----------
  server.registerTool(
    "describe_table",
    {
      description:
        `List the fields of a table, INCLUDING fields inherited from parent tables (e.g. incident inherits from task). ${WHERE} ` +
        "Use it before querying a custom or unfamiliar table, instead of guessing field names. " +
        "Returns one line per field: name | type | label | reference table | mandatory | defined on which table.",
      inputSchema: {
        table: z.string().describe("Table name, e.g. incident or x_myapp_my_table"),
        name_contains: z.string().default("").describe("Optional: only fields whose name contains this text"),
        limit: z.number().int().min(1).max(500).default(300),
      },
    },
    async ({ table, name_contains, limit }) => {
      try {
        // 1. Walk up the parent chain: incident -> task -> ...
        const chain = [];
        let current = table;
        for (let i = 0; i < 10 && current; i++) {
          const rows = await snGet(
            "/api/now/table/sys_db_object",
            new URLSearchParams({
              sysparm_query: `name=${current}`,
              sysparm_fields: "name,super_class.name",
              sysparm_exclude_reference_link: "true",
              sysparm_limit: "1",
            })
          );
          if (!rows.length) {
            if (i === 0) return err(`Table '${table}' not found.`);
            break;
          }
          chain.push(current);
          const parent = rows[0]["super_class.name"];
          current = typeof parent === "string" && parent ? parent : null;
        }

        // 2. Dictionary entries for the table and all its parents
        let q = `nameIN${chain.join(",")}^elementISNOTEMPTY`;
        if (name_contains) q += `^elementLIKE${name_contains.replace(/\^/g, "")}`;
        q += "^ORDERBYelement";
        const fields = await snGet(
          "/api/now/table/sys_dictionary",
          new URLSearchParams({
            sysparm_query: q,
            sysparm_fields: "name,element,column_label,internal_type,reference,mandatory",
            sysparm_exclude_reference_link: "true",
            sysparm_limit: String(limit),
          })
        );

        const lines = fields.map(
          (f) =>
            `${f.element} | ${f.internal_type || ""} | ${f.column_label || ""} | ${f.reference || ""} | ${f.mandatory === "true" ? "mandatory" : ""} | ${f.name}`
        );
        return okText(
          `Table: ${table}\nInheritance chain: ${chain.join(" -> ")}\nFields (${lines.length}):\n` + lines.join("\n")
        );
      } catch (e) {
        return err(`Request failed: ${e.message}`);
      }
    }
  );

  // ---------- search_code ----------
  const CODE_TABLES = {
    script_include: "sys_script_include",
    business_rule: "sys_script",
    client_script: "sys_script_client",
    ui_action: "sys_ui_action",
  };

  server.registerTool(
    "search_code",
    {
      description:
        `Search server and client code on the instance by name or script content, across script includes, business rules, client scripts and UI actions in one call. ${WHERE} ` +
        "Returns name, table, sys_id and a short snippet around the match. Use get_record with the sys_id (field: script) to read the full source.",
      inputSchema: {
        term: z.string().min(2).describe("Text to find, e.g. a function name, class name or table name"),
        types: z
          .array(z.enum(["script_include", "business_rule", "client_script", "ui_action"]))
          .default(["script_include", "business_rule", "client_script", "ui_action"]),
        limit_per_type: z.number().int().min(1).max(15).default(5),
      },
    },
    async ({ term, types, limit_per_type }) => {
      const t = term.replace(/\^/g, "");
      const out = [];
      for (const type of types) {
        const table = CODE_TABLES[type];
        try {
          const rows = await snGet(
            `/api/now/table/${table}`,
            new URLSearchParams({
              sysparm_query: `nameLIKE${t}^ORscriptLIKE${t}`,
              sysparm_fields: "sys_id,name,script,collection,table,active,sys_scope",
              sysparm_display_value: "true",
              sysparm_exclude_reference_link: "true",
              sysparm_limit: String(limit_per_type),
            })
          );
          for (const r of rows) {
            const script = r.script || "";
            const idx = script.toLowerCase().indexOf(t.toLowerCase());
            const start = idx >= 0 ? Math.max(0, idx - 80) : 0;
            const snippet = script.slice(start, start + 240).replace(/\s+/g, " ").trim();
            out.push({
              type,
              name: r.name,
              on_table: r.collection || r.table || "",
              scope: r.sys_scope || "",
              active: r.active,
              sys_id: r.sys_id,
              source_table: table,
              snippet,
            });
          }
        } catch (e) {
          out.push({ type, error: e.message });
        }
      }
      return ok(out);
    }
  );

  await server.connect(new StdioServerTransport());
  console.error(`sndevtools mcp running (read-only) on ${host} using ${conn.mode}`);
}
