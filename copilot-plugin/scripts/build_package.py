#!/usr/bin/env python3
"""Build and check the Vault Microsoft 365 Copilot plugin package.

Usage:
  python3 scripts/build_package.py [--env prod|dev] [--schemas DIR] [--refresh-tools]

What it does:
  1. Reads env/.env.<env> and substitutes ${{VAR}} placeholders (same syntax
     Agents Toolkit / wiqd use), and inlines $[file('instruction.txt')].
  2. Optionally refreshes appPackage/mcp-tools.json from the live server's
     tools/list, keeping only the pinned functions in ai-plugin.json.
  3. Checks: required files, icon sizes, outline icon is white on transparent,
     ASCII-only (Microsoft rejects non-ASCII in manifest and tool files),
     length limits, pinned functions == tool file == run_for_functions,
     agent_skills folders exist with SKILL.md front matter, and (if --schemas
     points at a folder of Microsoft JSON schemas) full JSON Schema validation.
  4. Writes appPackage/build/vault-copilot-<env>-<version>.zip.

Exits non-zero on any failure. Uses only the standard library plus Pillow and
jsonschema when available.
"""
import argparse, json, os, re, sys, zipfile, urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PKG = os.path.join(ROOT, "appPackage")
MCP_URL = "https://vaultbot.ai/api/mcp"
errors, notes = [], []


def fail(msg):
    errors.append(msg)


def load_env(name):
    env = {}
    path = os.path.join(ROOT, "env", f".env.{name}")
    for line in open(path, encoding="utf-8"):
        line = line.strip()
        if line and not line.startswith("#") and "=" in line:
            k, v = line.split("=", 1)
            env[k.strip()] = v.strip()
    return env


def render(text, env):
    def sub(m):
        key = m.group(1)
        if key not in env:
            fail(f"placeholder ${{{{{key}}}}} has no value in env")
            return ""
        return env[key]
    return re.sub(r"\$\{\{([A-Z0-9_]+)\}\}", sub, text)


def refresh_tools(pinned):
    req = urllib.request.Request(MCP_URL, data=json.dumps({"jsonrpc": "2.0", "id": 1, "method": "tools/list"}).encode(),
                                 headers={"Content-Type": "application/json", "Accept": "application/json, text/event-stream"})
    tools = json.load(urllib.request.urlopen(req, timeout=30))["result"]["tools"]
    keep = [t for t in tools if t["name"] in pinned]
    missing = sorted(set(pinned) - {t["name"] for t in keep})
    if missing:
        fail(f"live server is missing pinned tools: {missing}")
    with open(os.path.join(PKG, "mcp-tools.json"), "w", encoding="ascii") as f:
        json.dump({"tools": keep}, f, indent=2)
    notes.append(f"refreshed mcp-tools.json from live tools/list ({len(keep)} tools)")


def ascii_check(name, data):
    bad = [(i, ch) for i, ch in enumerate(data) if ord(ch) > 127]
    if bad:
        i, ch = bad[0]
        fail(f"{name}: {len(bad)} non-ASCII character(s), first {ch!r} near: {data[max(0, i-40):i+20]!r}")


def schema_validate(doc, schema_file, label):
    try:
        import jsonschema
    except ImportError:
        notes.append("jsonschema not installed; skipped schema validation")
        return
    schema = json.load(open(schema_file, encoding="utf-8"))
    v = jsonschema.validators.validator_for(schema)(schema)  # Microsoft's schemas are draft-04
    errs = sorted(v.iter_errors(doc), key=lambda e: list(e.path))
    for e in errs[:10]:
        fail(f"{label} schema: {'/'.join(map(str, e.path)) or '(root)'}: {e.message[:200]}")
    if not errs:
        notes.append(f"{label}: valid against {os.path.relpath(schema_file, os.path.dirname(schema_file) + '/../..')}")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--env", default="prod")
    ap.add_argument("--schemas", help="folder holding teams/, copilot/declarative-agent/, copilot/plugin/ schema trees")
    ap.add_argument("--refresh-tools", action="store_true")
    ap.add_argument("--no-skills", action="store_true", help="omit agent_skills (Teams org-catalog upload does not resolve skill folders as of 2026-12-09)")
    a = ap.parse_args()
    env = load_env(a.env)

    plugin = json.load(open(os.path.join(PKG, "ai-plugin.json"), encoding="utf-8"))
    pinned = [f["name"] for f in plugin["functions"]]
    if a.refresh_tools:
        refresh_tools(pinned)

    # Render files
    files = {}
    manifest_txt = render(open(os.path.join(PKG, "manifest.json"), encoding="utf-8").read(), env)
    manifest = json.loads(manifest_txt)
    agent_txt = render(open(os.path.join(PKG, "declarativeAgent.json"), encoding="utf-8").read(), env)
    agent = json.loads(agent_txt)
    m = re.fullmatch(r"\$\[file\('([^']+)'\)\]", agent.get("instructions", ""))
    if m:
        agent["instructions"] = open(os.path.join(PKG, m.group(1)), encoding="utf-8").read().strip()
    if a.no_skills:
        agent.pop("agent_skills", None)
        notes.append("agent_skills omitted (--no-skills)")
    files["manifest.json"] = json.dumps(manifest, indent=2)
    files["declarativeAgent.json"] = json.dumps(agent, indent=2)
    files["ai-plugin.json"] = json.dumps(plugin, indent=2)
    tool_file = plugin["runtimes"][0]["spec"]["mcp_tool_description"]["file"]
    files[tool_file] = open(os.path.join(PKG, tool_file), encoding="utf-8").read()
    for s in agent.get("agent_skills", []):
        rel = s["folder"].lstrip("./")
        p = os.path.join(PKG, rel, "SKILL.md")
        if not os.path.isfile(p):
            fail(f"skill folder {s['folder']} has no SKILL.md")
            continue
        body = open(p, encoding="utf-8").read()
        fm = re.match(r"---\n(.*?)\n---\n", body, re.S)
        if not fm or "name:" not in fm.group(1) or "description:" not in fm.group(1):
            fail(f"{rel}/SKILL.md: missing YAML front matter with name and description")
        else:
            nm = re.search(r"^name:\s*(\S+)", fm.group(1), re.M).group(1)
            if nm != os.path.basename(rel):
                fail(f"{rel}/SKILL.md: name '{nm}' does not match folder")
        if len(body) >= 20000:
            fail(f"{rel}/SKILL.md is {len(body)} chars (limit 20,000)")
        files[f"{rel}/SKILL.md"] = body

    # Checks
    for name, data in files.items():
        ascii_check(name, data)
    if not re.fullmatch(r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}", manifest["id"]):
        fail(f"manifest id is not a GUID: {manifest['id']!r} (set TEAMS_APP_ID in env/.env.{a.env})")
    if len(manifest["name"]["short"]) > 30: fail("name.short over 30 chars")
    if len(manifest["description"]["short"]) > 80: fail("description.short over 80 chars")
    if len(manifest["description"]["full"]) > 4000: fail("description.full over 4000 chars")
    if len(agent["instructions"]) > 8000: fail(f"instructions {len(agent['instructions'])} chars (limit 8,000)")
    if len(agent["description"]) > 1000: fail("agent description over 1000 chars")
    if len(agent.get("conversation_starters", [])) > 12: fail("more than 12 conversation starters")
    if len(agent.get("agent_skills", [])) > 8: fail("more than 8 skills")
    if len(plugin["name_for_human"]) > 20: fail("name_for_human over 20 chars")
    if len(plugin["description_for_human"]) > 100: fail("description_for_human over 100 chars")
    if len(plugin["description_for_model"]) > 2048: fail("description_for_model over 2048 chars")
    for f in plugin["functions"]:
        if len(f.get("description", "")) > 1024: fail(f"function {f['name']} description over 1024 chars")
    tools = json.loads(files[tool_file])["tools"]
    tool_names = [t["name"] for t in tools]
    rff = plugin["runtimes"][0]["run_for_functions"]
    if sorted(tool_names) != sorted(pinned) or sorted(rff) != sorted(pinned):
        fail(f"pinned mismatch: functions={sorted(pinned)} tools_file={sorted(tool_names)} run_for={sorted(rff)}")
    for f in plugin["functions"]:
        if not f.get("description"):
            fail(f"function {f['name']} has no description (Teams upload rejects this)")
    for t in tools:
        for k in ("name", "description", "inputSchema"):
            if k not in t: fail(f"tool {t.get('name')} missing {k}")
    try:
        from PIL import Image
        c = Image.open(os.path.join(PKG, manifest["icons"]["color"]))
        o = Image.open(os.path.join(PKG, manifest["icons"]["outline"])).convert("RGBA")
        if c.size != (192, 192): fail(f"color icon is {c.size}, needs 192x192")
        if o.size != (32, 32): fail(f"outline icon is {o.size}, needs 32x32")
        px = o.get_flattened_data() if hasattr(o, "get_flattened_data") else o.getdata()
        if any(a > 0 and (r, g, b) != (255, 255, 255) for r, g, b, a in px):
            fail("outline icon must be white on transparent")
    except ImportError:
        notes.append("Pillow not installed; skipped icon checks")

    if a.schemas:
        S = a.schemas
        mv = manifest["manifestVersion"]
        schema_validate(manifest, os.path.join(S, "teams", f"v{mv}", "MicrosoftTeams.schema.json"), "manifest.json")
        schema_validate(agent, os.path.join(S, "copilot", "declarative-agent", agent["version"], "schema.json"), "declarativeAgent.json")
        schema_validate(plugin, os.path.join(S, "copilot", "plugin", plugin["schema_version"], "schema.json"), "ai-plugin.json")

    if errors:
        print("FAILED")
        for e in errors: print("  x", e)
        sys.exit(1)

    out_dir = os.path.join(PKG, "build")
    os.makedirs(out_dir, exist_ok=True)
    out = os.path.join(out_dir, f"vault-copilot-{a.env}-{manifest['version']}{'-noskills' if a.no_skills else ''}.zip")
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
        dirs = sorted({"/".join(n.split("/")[:i]) + "/" for n in files for i in range(1, n.count("/") + 1)})
        for d in dirs:  # explicit folder entries so skill folders resolve
            z.writestr(zipfile.ZipInfo(d), "")
        for name, data in files.items():
            z.writestr(name, data)
        for icon in (manifest["icons"]["color"], manifest["icons"]["outline"]):
            z.write(os.path.join(PKG, icon), icon)
    size = os.path.getsize(out)
    if size > 10 * 1024 * 1024: fail("package over 10 MB")
    for n in notes: print("  -", n)
    print(f"OK  {os.path.relpath(out, ROOT)}  ({size:,} bytes, {len(files) + 2} files, "
          f"{len(pinned)} pinned tools, {len(agent.get('agent_skills', []))} skills, "
          f"instructions {len(agent['instructions'])}/8000 chars)")


if __name__ == "__main__":
    main()
