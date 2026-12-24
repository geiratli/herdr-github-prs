#!/usr/bin/env python3
"""Your Jira tickets, through Atlassian's MCP server (the one coding agents use), with a sign-in of the board's own.

  jira.py login    opens the browser once; the sign-in goes into the macOS Keychain
  jira.py issues   prints {"sites": [...], "issues": [...]}: not done, and yours or created by you with no assignee
  jira.py issue <ticket url>   prints one ticket's text: {"assignee", "text", "html", "comments": [{"by", "at", "text", "html"}], "total"}
  jira.py logout   forgets the sign-in

Asks for read access only. Tokens never reach the mod, a log, or another program's arguments.
Exit codes: 3 = not signed in (or the sign-in ended), 1 = anything else, with one line on stderr.
Python's standard library only, 3.9 and up.
"""
import base64, contextlib, fcntl, hashlib, html, html.parser, http.server, json, os, re, secrets, subprocess, sys, tempfile, time
import urllib.error, urllib.parse, urllib.request

MCP = "https://mcp.atlassian.com/v2/mcp"
META = "https://mcp.atlassian.com/.well-known/oauth-protected-resource/v2/mcp"
SCOPES = "read:me read:account offline_access read:jira:agent-interface search:jira:agent-interface"
SERVICE = "herdr-github-prs-jira"
CHUNK = 2500        # `security -i` cuts a line at 4096 bytes, so the sign-in is stored in pieces
LOGIN_WAIT = 280    # seconds to finish in the browser; the mod waits 300
PAGES = 5           # of 100 tickets
COMMENTS = 5        # the latest ones, with a ticket's text
JQL = ("statusCategory != Done AND (assignee = currentUser() OR (assignee IS EMPTY AND reporter = currentUser()))"
       " ORDER BY updated DESC")
FIELDS = ["summary", "status", "issuetype", "parent", "subtasks", "assignee"]


class SignedOut(Exception):
    pass


# ---------- Keychain ----------

def security(*args, stdin=None):
    return subprocess.run(["security", *args], input=stdin, capture_output=True, text=True)


def load():
    parts = []
    while True:
        r = security("find-generic-password", "-s", SERVICE, "-a", str(len(parts)), "-w")
        if r.returncode:
            break
        parts.append(r.stdout.strip())
    try:
        return json.loads(base64.b64decode("".join(parts)))
    except ValueError:
        raise SignedOut("not signed in to Jira")


def forget(start=0):
    while security("delete-generic-password", "-s", SERVICE, "-a", str(start)).returncode == 0:
        start += 1


def save(auth):
    text = base64.b64encode(json.dumps(auth).encode()).decode()
    parts = [text[i:i + CHUNK] for i in range(0, len(text), CHUNK)]
    for i, part in enumerate(parts):  # through stdin: arguments are visible to every program
        r = security("-i", stdin=f"add-generic-password -U -s {SERVICE} -a {i} -w {part}\n")
        if r.returncode or r.stderr.strip():
            raise RuntimeError("can't save the sign-in to the Keychain")
    forget(len(parts))  # leftovers of a longer one


# ---------- HTTP ----------

def http_json(url, form=None, body=None, headers=None, timeout=30):
    data = urllib.parse.urlencode(form).encode() if form else json.dumps(body).encode() if body is not None else None
    kind = "application/x-www-form-urlencoded" if form else "application/json"
    req = urllib.request.Request(url, data, {"Accept": "application/json", "User-Agent": "herdr-github-prs",
                                             **({"Content-Type": kind} if data else {}), **(headers or {})})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        text = r.read().decode()
        if "text/event-stream" in r.headers.get("Content-Type", ""):  # MCP may answer as a stream: the reply is its last message
            events = [e for e in text.replace("\r\n", "\n").split("\n\n") if "data:" in e]
            text = "\n".join(line[5:].strip() for line in events[-1].split("\n") if line.startswith("data:")) if events else ""
        return (json.loads(text) if text.strip() else None), r.headers


def server():
    issuer = http_json(META)[0]["authorization_servers"][0]
    if urllib.parse.urlparse(issuer).hostname != "auth.atlassian.com":
        raise RuntimeError("Atlassian's MCP server names an unknown sign-in server")
    return http_json(issuer + "/.well-known/oauth-authorization-server")[0]


def keep(reply, auth):
    auth.update(access=reply["access_token"], expires=time.time() + reply.get("expires_in", 3600),
                refresh=reply.get("refresh_token", auth.get("refresh")))
    save(auth)


# ---------- sign-in ----------

def login():
    result = {}

    class Callback(http.server.BaseHTTPRequestHandler):
        def do_GET(self):
            url = urllib.parse.urlparse(self.path)
            query = {k: v[0] for k, v in urllib.parse.parse_qs(url.query).items()}
            mine = url.path == "/callback" and secrets.compare_digest(query.get("state", ""), state)
            if mine:
                result.update(query)
            self.send_response(200 if mine else 404)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.end_headers()
            ok = mine and "code" in query
            self.wfile.write(("<p style='font:16px system-ui;margin:3em'>" + ("Signed in. You can close this tab and go back to Herdr." if ok
                              else "That did not work. Go back to Herdr and try again.") + "</p>").encode())

        def log_message(self, *_):
            pass

    state = secrets.token_urlsafe(24)
    verifier = secrets.token_urlsafe(64)
    meta = server()
    with http.server.HTTPServer(("127.0.0.1", 0), Callback) as web:
        back = f"http://127.0.0.1:{web.server_port}/callback"
        client = http_json(meta["registration_endpoint"], body={
            "client_name": "Herdr GitHub PRs board", "redirect_uris": [back], "grant_types": ["authorization_code", "refresh_token"],
            "response_types": ["code"], "token_endpoint_auth_method": "none", "scope": SCOPES})[0]
        challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).rstrip(b"=").decode()
        subprocess.run(["open", meta["authorization_endpoint"] + "?" + urllib.parse.urlencode({
            "response_type": "code", "client_id": client["client_id"], "redirect_uri": back, "scope": SCOPES, "state": state,
            "code_challenge": challenge, "code_challenge_method": "S256", "resource": MCP, "prompt": "consent"})], check=True)
        until = time.time() + LOGIN_WAIT
        while not result and time.time() < until:
            web.timeout = max(1, until - time.time())
            web.handle_request()
    if "code" not in result:
        raise RuntimeError(result.get("error_description") or result.get("error") or "no sign-in within 5 minutes")
    auth = {"client": client["client_id"], "token_endpoint": meta["token_endpoint"]}
    keep(http_json(meta["token_endpoint"], form={"grant_type": "authorization_code", "client_id": auth["client"], "code": result["code"],
                                                 "redirect_uri": back, "code_verifier": verifier, "resource": MCP})[0], auth)


# One at a time: a refresh replaces the refresh token, so two at once would end the sign-in.
@contextlib.contextmanager
def alone():
    with open(os.path.join(tempfile.gettempdir(), "herdr-github-prs-jira.lock"), "w") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        yield


def signed_in():
    with alone():
        return fresh()


def fresh():
    auth = load()
    if auth["expires"] < time.time() + 60:
        try:
            reply = http_json(auth["token_endpoint"], form={"grant_type": "refresh_token", "client_id": auth["client"], "refresh_token": auth["refresh"]})[0]
        except urllib.error.HTTPError as e:
            if e.code in (400, 401, 403):
                raise SignedOut("the Jira sign-in has ended")
            raise
        keep(reply, auth)
    return auth


# ---------- MCP ----------

class Mcp:
    def __init__(self, token):
        self.headers = {"Authorization": f"Bearer {token}", "Accept": "application/json, text/event-stream"}
        self.n = 0
        self.ask("initialize", {"protocolVersion": "2025-06-18", "capabilities": {}, "clientInfo": {"name": "herdr-github-prs", "version": "1"}})
        self.headers["MCP-Protocol-Version"] = "2025-06-18"
        self.send({"jsonrpc": "2.0", "method": "notifications/initialized"})

    def send(self, message):
        reply, headers = http_json(MCP, body=message, headers=self.headers)
        if headers.get("Mcp-Session-Id"):
            self.headers["Mcp-Session-Id"] = headers["Mcp-Session-Id"]
        return reply

    def ask(self, method, params):
        self.n += 1
        reply = self.send({"jsonrpc": "2.0", "id": self.n, "method": method, "params": params}) or {}
        if "error" in reply:
            raise RuntimeError(reply["error"].get("message", "Jira's MCP server failed"))
        return reply.get("result", {})

    def tool(self, name, **args):
        r = self.ask("tools/call", {"name": name, "arguments": args})
        text = "".join(c.get("text", "") for c in r.get("content", []))
        if r.get("isError"):
            raise RuntimeError(text.strip().split("\n")[0][:200] or f"{name} failed")
        out = r.get("structuredContent") or json.loads(text)
        return out.get("data", out)


def brief(issue):
    f = issue.get("fields") or {}
    status = f.get("status") or {}
    return {"key": issue["key"], "title": f.get("summary") or "", "status": status.get("name") or "",
            "category": (status.get("statusCategory") or {}).get("key") or "new", "type": (f.get("issuetype") or {}).get("name") or ""}


def issues():
    mcp = Mcp(signed_in()["access"])
    found = mcp.tool("getAccessibleAtlassianResources")
    found = found.get("resources", []) if isinstance(found, dict) else found
    sites = [s for s in found if "products" not in s or any(p.get("id") == "jira" for p in s["products"])]
    out = []
    for site in sites:
        page = None
        for _ in range(PAGES):
            r = mcp.tool("searchJiraIssuesUsingJql", cloudId=site.get("cloudId") or site.get("id"), jql=JQL, fields=FIELDS, view="full", maxResults=100,
                         **({"nextPageToken": page} if page else {}))
            for i in r.get("issues", []):
                f = i.get("fields") or {}
                out.append({**brief(i), "url": f"{site['url'].rstrip('/')}/browse/{i['key']}", "level": (f.get("issuetype") or {}).get("hierarchyLevel", 0),
                            "assigned": bool(f.get("assignee")), "parent": (f.get("parent") or {}).get("key"), "subs": [brief(s) for s in f.get("subtasks") or []]})
            page = r.get("nextPageToken")
            if not page or r.get("isLast"):
                break
    print(json.dumps({"sites": [urllib.parse.urlparse(s["url"]).hostname for s in sites], "issues": out}))


# ---------- one ticket's text ----------

IMAGE = "[Image: open the ticket in Jira to see it]"
KEEP = set("p br strong b em i u s del code pre h1 h2 h3 h4 h5 h6 ul ol li a blockquote hr table thead tbody tr th td".split())


# Jira sends HTML where Markdown can't hold the text (mentions, panels, images). Only plain text tags pass, and only a
# link's address of the attributes, so nothing in a ticket is fetched when the board shows it.
class Clean(html.parser.HTMLParser):
    def __init__(self):
        super().__init__()
        self.out, self.hidden, self.figure = [], 0, False

    def handle_starttag(self, tag, attrs):
        if tag in ("script", "style"):
            self.hidden += 1
        elif tag == "img":
            if not self.figure:
                self.out.append(IMAGE)
        elif tag == "figure":  # an image or a file, with or without an <img> in it
            self.figure = True
            self.out.append(f"<p>{IMAGE}</p>")
        elif tag in KEEP:
            href = dict(attrs).get("href") if tag == "a" else None
            self.out.append(f'<{tag} href="{html.escape(href)}">' if href else f"<{tag}>")

    def handle_endtag(self, tag):
        if tag in ("script", "style"):
            self.hidden = max(0, self.hidden - 1)
        elif tag == "figure":
            self.figure = False
        elif tag in KEEP and tag not in ("br", "hr"):
            self.out.append(f"</{tag}>")

    def handle_data(self, data):
        if not self.hidden:
            self.out.append(html.escape(data, quote=False))


def text(body, form):
    body = body or ""
    if form != "html":
        return {"html": False, "text": re.sub(r"!\[[^\]]*\](\([^)]*\)|\[[^\]]*\])", lambda _: IMAGE.replace("[", "\\[").replace("]", "\\]"), body)}
    clean = Clean()
    clean.feed(body)
    clean.close()
    return {"html": True, "text": "".join(clean.out)}


def issue():
    url = urllib.parse.urlparse(sys.argv[2] if len(sys.argv) > 2 else "")
    key = url.path.rsplit("/", 1)[-1]
    if not url.hostname or not re.fullmatch(r"[A-Za-z][A-Za-z0-9_]*-\d+", key):
        raise RuntimeError("not a ticket's address")
    mcp = Mcp(signed_in()["access"])
    at = {"cloudId": url.hostname, "issueIdOrKey": key, "view": "full", "responseContentFormat": "markdown"}
    i = mcp.tool("getJiraIssue", fields=["description", "assignee"], **at)
    c = mcp.tool("listJiraIssueComments", orderBy="-created", maxResults=COMMENTS, **at)
    f = i.get("fields") or {}
    print(json.dumps({"assignee": (f.get("assignee") or {}).get("displayName") or "", **text(f.get("description"), i.get("appliedContentFormat")),
                      "comments": [{"by": (x.get("author") or {}).get("displayName") or "", "at": x.get("created") or "", **text(x.get("body"), c.get("appliedContentFormat"))}
                                   for x in c.get("comments") or []], "total": c.get("total") or 0}))


def logout():
    with alone():
        forget()


def main():
    command = {"login": login, "issues": issues, "issue": issue, "logout": logout}.get(sys.argv[1] if len(sys.argv) > 1 else "")
    if not command:
        sys.exit(__doc__)
    command()


if __name__ == "__main__":
    try:
        main()
    except SignedOut as e:
        print(e, file=sys.stderr)
        sys.exit(3)
    except urllib.error.HTTPError as e:
        print(f"Atlassian answered {e.code}" + (": this sign-in may not read Jira" if e.code in (401, 403) else ""), file=sys.stderr)
        sys.exit(3 if e.code == 401 else 1)
    except Exception as e:  # one line for the card's footer
        print(str(e).strip().split("\n")[0] or type(e).__name__, file=sys.stderr)
        sys.exit(1)
