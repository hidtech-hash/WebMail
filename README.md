# UK SERVICES Webmail

A branded webmail client for existing Hostinger Email mailboxes. Hostinger stays the mail host
(storage, delivery, authentication); this app only talks to it over IMAP and SMTP.

**Status: Phase 2 (core email).** Phase 1 (login, encrypted in-memory sessions, throttling) plus
inbox, message reading, compose/reply/reply-all/forward, attachments and sending.
Folders management, drafts, archive, contacts and avatars come in Phases 3-4.

## Run locally

```bash
npm install
cp .env.example .env     # on Windows: copy .env.example .env
```

Edit `.env` for local use: `APP_URL=http://localhost:3000` and `TRUST_PROXY=false`.

```bash
npm run check-mail -- you@ukservices.co.in   # IMAP + SMTP connectivity check (hidden password prompt)
npm test                                  # unit tests
npm run typecheck
npm run dev                               # http://localhost:3000
```

## How sign-in works

1. The browser posts email + password to `/api/auth/login` over HTTPS.
2. The server checks the Origin header, throttles, then logs in to Hostinger IMAP with those credentials.
   A successful IMAP login is the only way in. There is no separate password system.
3. The password is encrypted (AES-256-GCM, random per-process key, bound to the session id) and kept
   **in server memory only**. It is never written to disk, a database, or logs.
4. The browser receives only an opaque random session id in an HttpOnly, Secure, SameSite=Lax cookie
   (`__Host-` prefixed in production).
5. A server restart clears all sessions; users sign in again. This is deliberate.

Details worth knowing:

- Only addresses on `ALLOWED_EMAIL_DOMAIN` can sign in.
- Session lifetime: 8h absolute plus 120 min idle; with "keep me signed in", 7 days.
- Max 5 live sessions per mailbox (protects Hostinger's IMAP connection limit).
- Login throttling is in memory too: per IP, per IP+mailbox, and per mailbox, with escalating lockouts.
  Hostinger server errors are not counted against a user.
- SMTP login is verified at first send (Phase 2), not at sign-in.
- Run **one** Node process (PM2 fork mode, not cluster): sessions live in that process's memory.

## Behind Nginx (production)

The app listens on `127.0.0.1:3000`. Login throttling and origin checks depend on Nginx passing these
headers, so use at least:

```nginx
location / {
    proxy_pass http://127.0.0.1:3000;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-Proto $scheme;
    client_max_body_size 40m;   # attachments: 25 MB of files plus encoding overhead
    proxy_read_timeout 120s;
}
```

Set `TRUST_PROXY=true` only when this is in place. Full VPS steps come in Phase 6.

## Phase 2: how mail works

- **One IMAP connection per signed-in session** (max 5 per mailbox), opened on first use, reused, and
  closed after 90 s idle or on sign-out. Requests on a connection run one at a time.
- **Inbox:** 25 per page, newest first, fetched by sequence range (never the whole folder). Filters
  (unread/starred) and search (sender, recipient, subject) use IMAP SEARCH. Preview snippets load in the
  background and are cancelled as soon as you open a message. The list refreshes every minute while the tab is visible.
- **Reading:** the server fetches and parses the message, sanitises the HTML (allow-list; no scripts,
  forms, styles tags, iframes), removes remote images until you click "Show images", inlines embedded
  images, and serves the result from `/api/mail/body` into a **sandboxed iframe** with its own CSP.
  Attachments are always downloads (`Content-Disposition: attachment`, sandbox CSP, `nosniff`).
- **Sending:** always from the signed-in mailbox. The server validates recipients (max 100, Cc/Bcc included),
  attachments (25 MB each and in total, executable types refused), counts sends in a rolling 24 h window
  (warns from 80, refuses at 100), sends via Hostinger SMTP, then appends a copy (with Bcc) to the Sent folder.
  Each composed message has an id, so a retry after a timeout cannot mail everyone twice.
  Replies set `\Answered` on the original; forwarding carries the original's attachments server-side.
- **Delete** moves to Trash; deleting inside Trash asks for confirmation and is permanent.

## Not done yet (by design)

Phase 2 deliberately leaves out: drafts, archive and move-to-folder, creating/renaming folders,
contacts and recipient autocomplete, Starred as a cross-folder view (Starred is a filter within the
current folder for now), threads/conversation view, and push updates (IMAP IDLE; polling is used).
The earlier list:

Inbox/reading/compose (Phase 2), folders/search/contacts (3), logo and avatars (4),
nonce-based CSP and connection pooling (5), VPS deployment (6).
