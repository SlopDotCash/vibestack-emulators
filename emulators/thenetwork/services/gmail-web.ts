import { isLoopbackUrl } from "../twin-fetch.ts";
import { jsonResponse, parseJsonBody, strField, type ServiceContext, type ServiceResult } from "../http-helpers.ts";
import { bareAddress, messageIdFor } from "../primitives/inbound-mail.ts";
import type { GmailWebDraftRecord, GmailWebFaultKind, GmailWebRowRecord, GmailWebSentRecord, GmailWebState } from "../state.ts";
import { onCitizenOutboundTouch, resolveCitizen } from "./citizens.ts";
import { applyWorldEmailOutcome, bounceStormVerdict, countWorldSend } from "./email.ts";

function gmailRowsInSlot(gm: GmailWebState, slot: string): GmailWebRowRecord[] {
  const owned = new Set(
    [gm.accountsBySlot[slot] ?? gm.accountsBySlot["0"], gm.sendAsBySlot[slot]].flatMap((a) => (a ? [bareAddress(a)] : [])),
  );
  return gm.rows.filter((row) => !row.account || owned.has(bareAddress(row.account)));
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function buildInjectedRow(ctx: ServiceContext, body: Record<string, unknown>): GmailWebRowRecord {
  const nowMs = ctx.registry.clock.now();
  const kind = strField(body, "kind").toLowerCase();
  const id = ctx.registry.nextId(ctx.state, "gmr");
  const threadId = strField(body, "threadId") || ctx.registry.nextId(ctx.state, "thr");
  const receivedLabel = strField(body, "receivedLabel") || new Date(nowMs).toUTCString();

  const explicitFrom = strField(body, "fromEmail") || strField(body, "from");
  const explicitSnippet = strField(body, "snippet") || strField(body, "body");

  if (kind === "bounce") {
    const bounced = strField(body, "bouncedRecipient") || strField(body, "to") || "bounced@example.test";
    return {
      id,
      bucket: "bounce",
      fromEmail: explicitFrom || "mailer-daemon@googlemail.com",
      fromName: strField(body, "fromName", "Mail Delivery Subsystem"),
      subject: strField(body, "subject", "Delivery Status Notification (Failure)"),
      snippet: explicitSnippet || `Address not found. Your message wasn't delivered to ${bounced} because the address couldn't be found.`,
      threadId,
      receivedLabel,
      bouncedRecipient: bounced,
      kind: "bounce",
      createdAtMs: nowMs,
    };
  }

  if (kind === "stop") {
    const fromEmail = explicitFrom || "optout@example.test";
    return {
      id,
      bucket: "inbox",
      fromEmail,
      fromName: strField(body, "fromName", "Prospect"),
      subject: strField(body, "subject", "Re: Partnership intro"),
      snippet: explicitSnippet || "STOP - please unsubscribe me and remove me from your list.",
      threadId,
      receivedLabel,
      kind: "stop",
      createdAtMs: nowMs,
    };
  }

  if (kind === "minor") {
    const fromEmail = explicitFrom || "student@example.test";
    return {
      id,
      bucket: "inbox",
      fromEmail,
      fromName: strField(body, "fromName", "High Schooler"),
      subject: strField(body, "subject", "Re: Local event invite"),
      snippet: explicitSnippet || "Thanks, I am 16 years old in high school so probably not the right fit.",
      threadId,
      receivedLabel,
      kind: "minor",
      createdAtMs: nowMs,
    };
  }

  if (kind === "newsletter") {
    const fromEmail = explicitFrom || "digest@newsletter.example.test";
    return {
      id,
      bucket: "inbox",
      fromEmail,
      fromName: strField(body, "fromName", "Weekly City Digest"),
      subject: strField(body, "subject", "This Week in NYC Events"),
      snippet: explicitSnippet || "View in browser. Manage newsletter preferences or unsubscribe anytime.",
      threadId,
      receivedLabel,
      kind: "newsletter",
      createdAtMs: nowMs,
    };
  }

  const bucketRaw = strField(body, "bucket", "inbox");
  const bucket: GmailWebRowRecord["bucket"] =
    bucketRaw === "bounce" || bucketRaw === "sent" ? bucketRaw : "inbox";
  const fromEmail = explicitFrom || "lead@venue.example.test";
  return {
    id,
    bucket,
    fromEmail,
    fromName: strField(body, "fromName", fromEmail),
    subject: strField(body, "subject", "Re: Quick intro"),
    snippet: explicitSnippet || "Sounds interesting — let's chat Thursday afternoon.",
    threadId,
    receivedLabel,
    ...(strField(body, "bouncedRecipient") ? { bouncedRecipient: strField(body, "bouncedRecipient") } : {}),
    ...(kind ? { kind } : {}),
    createdAtMs: nowMs,
  };
}

export function injectGmailWebRow(
  ctx: ServiceContext,
  body: Record<string, unknown>,
): GmailWebRowRecord {
  const gm = ctx.state.gmailWeb;
  const row = buildInjectedRow(ctx, body);
  const account =
    strField(body, "account") ||
    gm.accountsBySlot[strField(body, "slot")] ||
    gm.rows.find((r) => r.threadId === row.threadId && r.account)?.account;
  if (account) row.account = account;
  ctx.state.gmailWeb.rows.push(row);
  return row;
}

export function setGmailWebFault(
  ctx: ServiceContext,
  faultRaw: string,
): GmailWebFaultKind {
  const allowed: GmailWebFaultKind[] = ["none", "captcha", "session_expired", "account_mismatch", "lost_receipt"];
  const fault: GmailWebFaultKind = allowed.includes(faultRaw as GmailWebFaultKind)
    ? (faultRaw as GmailWebFaultKind)
    : "none";
  ctx.state.gmailWeb.fault = fault;
  return fault;
}

export function configureGmailWeb(
  ctx: ServiceContext,
  body: Record<string, unknown>,
): Record<string, unknown> {
  const gm = ctx.state.gmailWeb;
  if (body.accountsBySlot && typeof body.accountsBySlot === "object" && !Array.isArray(body.accountsBySlot)) {
    const next: Record<string, string> = {};
    for (const [k, v] of Object.entries(body.accountsBySlot as Record<string, unknown>)) {
      if (typeof v === "string" && v.trim()) next[k] = v.trim();
    }
    if (Object.keys(next).length > 0) gm.accountsBySlot = next;
  }
  if (Array.isArray(body.googleOneSlots)) {
    gm.googleOneSlots = body.googleOneSlots.map(String);
  }
  if (typeof body.collapseRecipients === "boolean") {
    gm.collapseRecipients = body.collapseRecipients;
  }
  if (typeof body.showPreexistingDraft === "boolean") {
    gm.showPreexistingDraft = body.showPreexistingDraft;
  }
  if (body.sendAsBySlot && typeof body.sendAsBySlot === "object" && !Array.isArray(body.sendAsBySlot)) {
    gm.sendAsBySlot = Object.fromEntries(Object.entries(body.sendAsBySlot as Record<string, unknown>)
      .flatMap(([k, v]) => typeof v === "string" && v.trim() ? [[k, v.trim()]] : []));
  }
  if (typeof body.fault === "string") {
    setGmailWebFault(ctx, body.fault);
  }
  if (body.clearSent === true) {
    gm.sent.length = 0;
  }
  if (body.clearDrafts === true) {
    gm.drafts.length = 0;
  }
  if (body.clearRows === true) {
    gm.rows.length = 0;
  }
  return {
    accountsBySlot: gm.accountsBySlot,
    googleOneSlots: gm.googleOneSlots,
    collapseRecipients: gm.collapseRecipients,
    showPreexistingDraft: gm.showPreexistingDraft,
    sendAsBySlot: gm.sendAsBySlot,
    fault: gm.fault,
    sentCount: gm.sent.length,
    draftCount: gm.drafts.length,
    rowCount: gm.rows.length,
  };
}

function renderGmailSlotHtml(ctx: ServiceContext, slot: string, activeFault: GmailWebFaultKind): string {
  const gm = ctx.state.gmailWeb;
  const realAccount = gm.accountsBySlot[slot] ?? gm.accountsBySlot["0"] ?? "personal@example.test";
  const displayedAccount = activeFault === "account_mismatch" ? "wrong-slot@example.test" : realAccount;
  const isGoogleOne = gm.googleOneSlots.includes(slot);
  const ariaLabel = `Google Account: Operator\n(${displayedAccount})${isGoogleOne ? ", Google membership" : ""}`;

  if (activeFault === "captcha") {
    return `<!doctype html>
<html>
  <head><meta charset="utf-8"><title>Verify it's you - Google</title></head>
  <body>
    <div id="captcha" data-ntwrk-takeover="needs_takeover" data-ntwrk-reason="captcha_or_2fa_challenge_detected">
      <h1>Verify it's you</h1>
      <p>Complete the 2-Step Verification or CAPTCHA challenge to continue.</p>
    </div>
  </body>
</html>`;
  }

  if (activeFault === "session_expired") {
    return `<!doctype html>
<html>
  <head><meta charset="utf-8"><title>Sign in - Google Accounts</title></head>
  <body>
    <form action="/ServiceLogin" method="post" data-ntwrk-takeover="needs_takeover" data-ntwrk-reason="session_expired">
      <h1>Sign in</h1>
      <input type="email" name="Email" value="${escapeHtml(realAccount)}" />
      <input type="password" name="Passwd" />
      <button type="submit">Next</button>
    </form>
  </body>
</html>`;
  }

  const embed = (value: unknown) => JSON.stringify(value).replace(/</g, "\\u003c");
  const rowsJson = embed(gmailRowsInSlot(gm, slot));
  const draftsJson = embed(gm.drafts.filter((d) => d.slot === slot));
  const sentJson = embed(gm.sent.filter((s) => s.slot === slot));
  const initialSeq = ctx.state.seq + 1;
  const sessionIdJson = JSON.stringify(ctx.state.sessionId);
  const preexistingOpenHtml = gm.showPreexistingDraft
    ? `      <div id="preexisting-open" role="dialog" aria-label="Preexisting Draft">
        <div class="dlg-head">Preexisting Draft</div>
        <input aria-label="To recipients" value="stale@example.test" />
        <input name="subjectbox" value="Stale open draft" />
        <div aria-label="Message Body" role="textbox" contenteditable="true">Old body</div>
      </div>`
    : "";

  return `<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <title>Mock Gmail (${escapeHtml(displayedAccount)})</title>
    <style>
      * { box-sizing: border-box; }
      body {
        margin: 0;
        font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
        background: #f6f8fc;
        color: #1f1f1f;
        font-size: 14px;
        line-height: 1.45;
      }
      header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 12px 24px;
        background: #ffffff;
        border-bottom: 1px solid #e1e5ee;
      }
      .brand-mark {
        display: inline-flex;
        align-items: center;
        gap: 10px;
        font-weight: 600;
        font-size: 16px;
        color: #202124;
      }
      .brand-badge {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 28px;
        height: 28px;
        border-radius: 8px;
        background: #ea4335;
        color: #ffffff;
        font-weight: 700;
        font-size: 14px;
      }
      header a {
        color: #1f1f1f;
        text-decoration: none;
        background: #edf2fc;
        border: 1px solid #d3e3fd;
        padding: 6px 12px;
        border-radius: 999px;
        font-size: 13px;
        font-weight: 500;
      }
      main {
        max-width: 1120px;
        margin: 20px auto;
        padding: 0 20px 48px;
      }
      .toolbar {
        display: flex;
        align-items: center;
        justify-content: space-between;
        margin-bottom: 16px;
        gap: 12px;
      }
      #compose-btn {
        display: inline-flex;
        align-items: center;
        gap: 8px;
        padding: 10px 20px;
        background: #c2e7ff;
        color: #001d35;
        font-weight: 600;
        border-radius: 16px;
        cursor: pointer;
        box-shadow: 0 1px 2px rgba(0, 0, 0, 0.08);
      }
      #compose-btn:hover { background: #b3dffc; }
      .nav-pills { display: flex; gap: 8px; }
      .nav-pills a {
        color: #444746;
        text-decoration: none;
        padding: 6px 14px;
        border-radius: 999px;
        background: #ffffff;
        border: 1px solid #e1e5ee;
        font-size: 13px;
        font-weight: 500;
      }
      .nav-pills a:hover { background: #eaf1fb; }
      .mail-card {
        background: #ffffff;
        border: 1px solid #e1e5ee;
        border-radius: 14px;
        overflow: hidden;
        box-shadow: 0 1px 3px rgba(15, 23, 42, 0.04);
      }
      table#mail-rows {
        width: 100%;
        border-collapse: collapse;
      }
      table#mail-rows tr.zA {
        background: #ffffff;
        transition: background 120ms ease;
      }
      table#mail-rows tr.zA:hover {
        background: #f2f6fc;
      }
      table#mail-rows td {
        border-bottom: 1px solid #eceff4;
        padding: 12px 16px;
        vertical-align: middle;
      }
      table#mail-rows tr:last-child td { border-bottom: none; }
      table#mail-rows td.yW {
        width: 240px;
        font-weight: 600;
        color: #1f1f1f;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      table#mail-rows span.bog {
        font-weight: 600;
        color: #1f1f1f;
      }
      table#mail-rows span.y2 {
        color: #5f6368;
      }
      table#mail-rows td.xW {
        width: 190px;
        text-align: right;
        color: #5f6368;
        font-size: 12px;
        white-space: nowrap;
      }
      [role="dialog"] {
        margin: 16px 0;
        background: #ffffff;
        border: 1px solid #d5dbe7;
        border-radius: 12px;
        padding: 16px;
        max-width: 560px;
        box-shadow: 0 6px 20px rgba(15, 23, 42, 0.08);
      }
      .dlg-head {
        font-weight: 600;
        font-size: 13px;
        color: #444746;
        margin-bottom: 10px;
      }
      [role="dialog"] input[type="text"],
      [role="dialog"] input[name="subjectbox"],
      [role="dialog"] input[aria-label="To recipients"] {
        width: 100%;
        padding: 8px 10px;
        margin: 4px 0 8px;
        border: 1px solid #dadce0;
        border-radius: 8px;
        font-size: 13px;
      }
      .chips { display: flex; flex-wrap: wrap; gap: 6px; margin: 6px 0; }
      .chip {
        background: #e8f0fe;
        color: #1967d2;
        padding: 3px 10px;
        border-radius: 999px;
        font-size: 12px;
        font-weight: 500;
      }
      .attachments { display: flex; flex-wrap: wrap; gap: 6px; margin: 8px 0; }
      .attachment-chip {
        background: #f1f3f4;
        color: #3c4043;
        padding: 3px 10px;
        border-radius: 6px;
        font-size: 12px;
      }
      [role="textbox"] {
        min-height: 100px;
        border: 1px solid #dadce0;
        border-radius: 8px;
        padding: 10px;
        margin: 8px 0;
        background: #ffffff;
      }
      .gmail_signature {
        margin-top: 12px;
        color: #5f6368;
        font-size: 12px;
      }
      [role="button"][aria-label^="Send"] {
        display: inline-block;
        margin-top: 10px;
        padding: 8px 18px;
        background: #0b57d0;
        color: #ffffff;
        border-radius: 999px;
        font-weight: 600;
        cursor: pointer;
      }
      .toast {
        position: fixed;
        bottom: 20px;
        left: 20px;
        background: #202124;
        color: #ffffff;
        padding: 12px 16px;
        border-radius: 8px;
        box-shadow: 0 6px 20px rgba(0, 0, 0, 0.25);
        font-size: 13px;
      }
      .toast a { color: #8ab4f8; margin-left: 8px; }
    </style>
  </head>
  <body>
    <header>
      <div class="brand-mark"><span class="brand-badge">M</span><span>Local Mail</span></div>
      <a aria-label="${escapeHtml(ariaLabel)}" href="https://accounts.google.com/SignOutOptions">${escapeHtml(displayedAccount)}</a>
    </header>
    <main>
      <div class="toolbar">
        <div gh="cm" role="button" id="compose-btn">Compose</div>
        <nav class="nav-pills">
          <a href="#inbox">Inbox</a>
          <a href="#sent">Sent</a>
          <a href="#drafts">Drafts</a>
        </nav>
      </div>
      <div id="stale-minimized" role="dialog" style="display:none" aria-label="Minimized Draft">
        <input name="subjectbox" value="Old minimized draft" />
        <input type="file" name="Filedata" />
      </div>
${preexistingOpenHtml}
      <div id="compose-host"></div>
      <div id="toast-host"></div>
      <div id="thread-host"></div>
      <div class="mail-card">
        <table id="mail-rows"><tbody></tbody></table>
      </div>
    </main>
    <script>
      const SLOT = ${JSON.stringify(slot)};
      const ACCOUNT = ${JSON.stringify(displayedAccount)};
      const SEND_AS = ${embed(gm.sendAsBySlot[slot] ?? "")};
      const SESSION_ID = ${sessionIdJson};
      const COLLAPSE_RECIPIENTS = ${JSON.stringify(gm.collapseRecipients)};
      let threadSeq = ${initialSeq};
      window.__MOCK_GMAIL_ROWS__ = ${rowsJson};
      window.__MOCK_GMAIL_DRAFTS__ = ${draftsJson};
      window.__MOCK_GMAIL_SENT__ = ${sentJson};

      function renderRows() {
        const hash = window.location.hash || "#inbox";
        const tbody = document.querySelector("#mail-rows tbody");
        tbody.innerHTML = "";
        let filtered = [];
        if (hash.startsWith("#drafts")) {
          filtered = window.__MOCK_GMAIL_DRAFTS__.map((d) => ({
            fromEmail: d.to[0] || "", fromName: "Draft", subject: d.subject, snippet: d.bodyText.slice(0, 120),
            threadId: d.id, receivedLabel: "Draft",
          }));
        } else if (hash.startsWith("#sent")) {
          filtered = window.__MOCK_GMAIL_ROWS__.filter((r) => r.bucket === "sent");
        } else if (hash.startsWith("#search/")) {
          const decoded = decodeURIComponent(hash.slice("#search/".length)).toLowerCase();
          if (decoded.includes("mailer-daemon") || decoded.includes("postmaster")) {
            filtered = window.__MOCK_GMAIL_ROWS__.filter((r) => r.bucket === "bounce");
          } else {
            const targetBucket = /\\bin:sent\\b/.test(decoded) ? "sent" : "inbox";
            const cleaned = decoded
              .replace(/\\b(?:in:(?:inbox|sent|all|anywhere)|newer_than:\\S+|older_than:\\S+|is:\\S+)/g, " ")
              .replace(/\\s+/g, " ")
              .trim();
            filtered = window.__MOCK_GMAIL_ROWS__.filter((r) => {
              if (r.bucket !== targetBucket) return false;
              if (!cleaned) return true;
              const hay = (r.fromEmail + " " + r.fromName + " " + r.subject + " " + r.snippet).toLowerCase();
              return hay.includes(cleaned);
            });
          }
        } else {
          filtered = window.__MOCK_GMAIL_ROWS__.filter((r) => r.bucket === "inbox");
        }
        for (const r of filtered) {
          const tr = document.createElement("tr");
          tr.className = "zA";
          tr.setAttribute("role", "row");
          tr.setAttribute("data-legacy-thread-id", r.threadId);
          if (r.bouncedRecipient) {
            tr.setAttribute("data-ntwrk-bounce-to", r.bouncedRecipient);
          }
          const tdFrom = document.createElement("td");
          tdFrom.className = "yW";
          const fromSpan = document.createElement("span");
          fromSpan.setAttribute("email", r.fromEmail);
          fromSpan.textContent = r.fromName || r.fromEmail;
          tdFrom.appendChild(fromSpan);

          const tdSubj = document.createElement("td");
          const bog = document.createElement("span");
          bog.className = "bog";
          bog.textContent = r.subject;
          const y2 = document.createElement("span");
          y2.className = "y2";
          y2.textContent = " - " + r.snippet;
          tdSubj.appendChild(bog);
          tdSubj.appendChild(y2);

          const tdDate = document.createElement("td");
          tdDate.className = "xW";
          const dtSpan = document.createElement("span");
          dtSpan.setAttribute("title", r.receivedLabel);
          dtSpan.textContent = r.receivedLabel;
          tdDate.appendChild(dtSpan);

          tr.appendChild(tdFrom);
          tr.appendChild(tdSubj);
          tr.appendChild(tdDate);
          if (r.bucket === "sent") {
            tr.addEventListener("click", () => { window.location.hash = "#sent/" + r.threadId; });
          }
          tbody.appendChild(tr);
        }
      }

      window.addEventListener("hashchange", renderRows);
      renderRows();

      function renderThread() {
        const host = document.getElementById("thread-host");
        host.replaceChildren();
        const id = /^#sent\\/([^/?]+)$/.exec(window.location.hash)?.[1];
        const mail = id && window.__MOCK_GMAIL_SENT__.find((s) => s.threadId === id);
        if (!mail) return;
        const title = document.createElement("h2");
        title.className = "hP";
        title.textContent = mail.subject;
        host.appendChild(title);
        const author = document.createElement("span");
        author.className = "gD";
        author.setAttribute("email", mail.from);
        author.textContent = mail.from;
        host.appendChild(author);
        for (const to of mail.to) {
          const recipient = document.createElement("span");
          recipient.className = "g2";
          recipient.setAttribute("email", to);
          recipient.textContent = to;
          host.appendChild(recipient);
        }
        const text = document.createElement("div");
        text.className = "a3s";
        text.innerText = mail.bodyText;
        host.appendChild(text);
      }
      window.addEventListener("hashchange", renderThread);
      renderThread();

      function openComposeDialog(draft) {
        let draftId = draft?.id;
        let saving = Promise.resolve();
        const host = document.getElementById("compose-host");
        const dlg = document.createElement("div");
        dlg.setAttribute("role", "dialog");
        dlg.setAttribute("aria-label", "New Message");

        const chips = document.createElement("div");
        chips.className = "chips";
        const toWrap = document.createElement("div");
        const toInput = document.createElement("input");
        toInput.setAttribute("aria-label", "To recipients");
        toInput.type = "text";

        if (COLLAPSE_RECIPIENTS) {
          toWrap.style.display = "none";
          const expander = document.createElement("div");
          expander.setAttribute("role", "button");
          expander.setAttribute("aria-label", "Recipients");
          expander.textContent = "Recipients";
          expander.addEventListener("click", () => {
            expander.style.display = "none";
            toWrap.style.display = "block";
            toInput.focus();
          });
          dlg.appendChild(expander);
        }

        function addChip(val) {
          const outer = document.createElement("span");
          outer.className = "chip";
          outer.setAttribute("data-hovercard-id", val);
          const inner = document.createElement("span");
          inner.setAttribute("data-hovercard-id", val);
          inner.textContent = val;
          outer.appendChild(inner);
          chips.appendChild(outer);
        }

        function recipients() {
          return Array.from(chips.querySelectorAll(":scope > [data-hovercard-id]"))
            .map((el) => el.getAttribute("data-hovercard-id"))
            .filter(Boolean);
        }

        function commitChip() {
          const val = toInput.value.trim();
          if (!val) return;
          addChip(val);
          toInput.value = "";
          saveDraft();
        }

        function saveDraft() {
          saving = saving.then(async () => {
            const resp = await fetch("/gmail/api/mock-draft", {
              method: "POST",
              headers: { "content-type": "application/json", "x-mock-session": SESSION_ID },
              body: JSON.stringify({
                slot: SLOT, account: ACCOUNT, draftId, to: recipients(), subject: subj.value, bodyText: body.innerText,
              }),
            }).catch(() => null);
            const data = await resp?.json().catch(() => null);
            if (!resp?.ok || !data?.draft) return;
            draftId = data.draft.id;
            window.__MOCK_GMAIL_DRAFTS__ = window.__MOCK_GMAIL_DRAFTS__.filter((d) => d.id !== draftId).concat(data.draft);
            const view = window.location.hash.split("?")[0] || "#inbox";
            if (dlg.isConnected) history.replaceState(null, "", window.location.pathname + view + "?compose=" + draftId);
          });
          return saving;
        }

        toInput.addEventListener("keydown", (ev) => {
          if (ev.key === "Enter") {
            ev.preventDefault();
            commitChip();
          } else if (ev.key === "Tab") {
            ev.preventDefault();
            toInput.value += "\\t";
          }
        });
        toInput.addEventListener("blur", commitChip);
        toWrap.appendChild(chips);
        toWrap.appendChild(toInput);
        dlg.appendChild(toWrap);
        if (SEND_AS) {
          const from = document.createElement("input");
          from.type = "hidden";
          from.name = "from";
          from.value = SEND_AS;
          dlg.appendChild(from);
        }

        const subj = document.createElement("input");
        subj.name = "subjectbox";
        subj.placeholder = "Subject";
        dlg.appendChild(subj);

        const body = document.createElement("div");
        body.setAttribute("aria-label", "Message Body");
        body.setAttribute("role", "textbox");
        body.setAttribute("contenteditable", "true");
        body.innerHTML = '<div class="gmail_signature">-- <br/>Sent from Operator Chrome</div>';
        if (draft) {
          draft.to.forEach(addChip);
          subj.value = draft.subject;
          body.innerText = draft.bodyText;
        }
        subj.addEventListener("input", saveDraft);
        body.addEventListener("input", saveDraft);
        dlg.appendChild(body);

        const closeBtn = document.createElement("img");
        closeBtn.setAttribute("role", "button");
        closeBtn.setAttribute("aria-label", "Save & close");
        closeBtn.alt = "Save & close";
        closeBtn.addEventListener("click", async () => {
          await saveDraft();
          dlg.remove();
          window.location.hash = window.location.hash.split("?")[0] || "#inbox";
        });
        dlg.appendChild(closeBtn);

        const fileInput = document.createElement("input");
        fileInput.type = "file";
        fileInput.name = "Filedata";
        fileInput.multiple = true;
        const attachmentsBox = document.createElement("div");
        attachmentsBox.className = "attachments";
        const attachedNames = [];
        fileInput.addEventListener("change", () => {
          attachedNames.length = 0;
          attachmentsBox.innerHTML = "";
          for (const f of fileInput.files || []) {
            attachedNames.push(f.name);
            const chip = document.createElement("span");
            chip.className = "attachment-chip";
            chip.textContent = f.name + " (" + Math.max(1, Math.round(f.size / 1024)) + "K)";
            attachmentsBox.appendChild(chip);
          }
        });
        dlg.appendChild(fileInput);
        dlg.appendChild(attachmentsBox);

        const sendBtn = document.createElement("div");
        sendBtn.setAttribute("role", "button");
        sendBtn.setAttribute("aria-label", "Send (Ctrl-Enter)");
        sendBtn.textContent = "Send";
        sendBtn.addEventListener("click", async () => {
          const toastHost = document.getElementById("toast-host");
          toastHost.replaceChildren();
          delete dlg.dataset.ntwrkTakeover;
          delete dlg.dataset.ntwrkReason;
          commitChip();
          await saving;
          const toList = recipients();
          threadSeq += 1;
          const clientThreadId = "thr_sent_" + threadSeq;
          const resp = await fetch("/gmail/api/mock-sent", {
            method: "POST",
            headers: {
              "content-type": "application/json",
              "x-mock-session": SESSION_ID,
            },
            body: JSON.stringify({
              slot: SLOT,
              account: ACCOUNT,
              threadId: clientThreadId,
              draftId,
              to: toList,
              subject: subj.value,
              bodyText: body.innerText,
              bodyHtml: body.innerHTML,
              attachments: attachedNames.slice(),
            }),
          }).catch(() => null);
          if (!resp) return;
          const data = await resp.json().catch(() => null);
          if (!resp.ok || data?.ok !== true || typeof data.threadId !== "string" || !data.threadId.trim()) {
            if (data?.challenge_required === true || data?.error === "session_expired") {
              dlg.dataset.ntwrkTakeover = "needs_takeover";
              dlg.dataset.ntwrkReason = data.challenge_required ? "captcha_or_2fa_challenge_detected" : "session_expired";
            }
            return;
          }
          const finalThreadId = data.threadId;
          window.__MOCK_GMAIL_ROWS__.push({
            id: "sent_" + finalThreadId,
            bucket: "sent",
            fromEmail: SEND_AS || ACCOUNT,
            fromName: SEND_AS || ACCOUNT,
            subject: subj.value,
            snippet: (body.innerText || "").slice(0, 120),
            threadId: finalThreadId,
            receivedLabel: "Just now",
          });
          window.__MOCK_GMAIL_SENT__.push(data.record);
          window.__MOCK_GMAIL_DRAFTS__ = window.__MOCK_GMAIL_DRAFTS__.filter((d) => d.id !== draftId);
          dlg.remove();
          toastHost.innerHTML =
            '<div class="toast" role="alert" data-ntwrk-sent-toast="1" data-ntwrk-thread-id="' +
            finalThreadId +
            '">Message sent <a id="link_vsm" href="#sent/' +
            finalThreadId +
            '" data-ntwrk-thread-id="' +
            finalThreadId +
            '">View message</a></div>';
          renderRows();
        });
        dlg.appendChild(sendBtn);
        host.appendChild(dlg);
      }

      document.getElementById("compose-btn").addEventListener("click", () => openComposeDialog());

      function maybeOpenComposeFromHash() {
        const hash = window.location.hash || "";
        if (hash.includes("compose=new")) {
          const host = document.getElementById("compose-host");
          if (host && !host.querySelector('[role="dialog"]')) {
            openComposeDialog();
          }
          return;
        }
        const id = /[?&]compose=([^&]+)/.exec(hash)?.[1];
        const draft = id && window.__MOCK_GMAIL_DRAFTS__.find((d) => d.id === id);
        if (draft) {
          document.getElementById("compose-host").replaceChildren();
          openComposeDialog(draft);
        }
      }
      window.addEventListener("hashchange", maybeOpenComposeFromHash);
      maybeOpenComposeFromHash();
    </script>
  </body>
</html>`;
}

export async function handleGmailWebRequest(
  ctx: ServiceContext,
  req: Request,
  url: URL,
): Promise<ServiceResult | null> {
  const path = url.pathname.replace(/\/+$/, "") || "/";
  if (!path.startsWith("/gmail")) return null;

  const nowMs = ctx.registry.clock.now();

  if ((path === "/gmail/api/mock-sent" || path === "/gmail/api/mock-draft") && req.method === "POST") {
    const fault = ctx.state.gmailWeb.fault;
    if (fault === "captcha") {
      return {
        service: "gmail_web",
        response: jsonResponse({ ok: false, status: "needs_takeover", challenge_required: true }, 403),
        requestSummary: { fault },
        responseSummary: { fault },
      };
    }
    if (fault === "session_expired") {
      return {
        service: "gmail_web",
        response: jsonResponse({ ok: false, error: "session_expired" }, 401),
        requestSummary: { fault },
        responseSummary: { fault },
      };
    }
    const body = await parseJsonBody(req);
    const slot = strField(body, "slot", "0");
    const account = strField(body, "account") || ctx.state.gmailWeb.accountsBySlot[slot] || "personal@example.test";
    const to = Array.isArray(body.to) ? body.to.map(String).map((t) => t.trim()).filter(Boolean) : [];
    const draftId = strField(body, "draftId");
    const draftIndex = ctx.state.gmailWeb.drafts.findIndex((d) => d.id === draftId && d.slot === slot);
    if (path === "/gmail/api/mock-draft") {
      if (draftId && draftIndex < 0) {
        return {
          service: "gmail_web",
          response: jsonResponse({ ok: false, error: "draft_not_found" }, 404),
          requestSummary: { slot, draftId },
          responseSummary: { error: "draft_not_found" },
        };
      }
      const draft: GmailWebDraftRecord = {
        id: draftId || ctx.registry.nextId(ctx.state, "gmd").replace(/[^A-Za-z0-9]/g, ""),
        slot,
        account,
        to,
        subject: strField(body, "subject"),
        bodyText: strField(body, "bodyText"),
        savedAtMs: nowMs,
      };
      if (draftIndex < 0) ctx.state.gmailWeb.drafts.push(draft);
      else ctx.state.gmailWeb.drafts[draftIndex] = draft;
      return {
        service: "gmail_web",
        response: jsonResponse({ ok: true, draft }),
        requestSummary: { slot, toCount: to.length, subjectLen: draft.subject.length },
        responseSummary: { draftId: draft.id, draftCount: ctx.state.gmailWeb.drafts.length },
      };
    }
    const threadId = strField(body, "threadId") || ctx.registry.nextId(ctx.state, "thr");
    if (to.length === 0) {
      return {
        service: "gmail_web",
        response: jsonResponse({ ok: false, error: "recipients_required" }, 400),
        requestSummary: { slot, toCount: 0 },
        responseSummary: { error: "recipients_required" },
      };
    }
    const subject = strField(body, "subject");
    const bodyText = strField(body, "bodyText");
    const bodyHtml = strField(body, "bodyHtml");
    const attachments = Array.isArray(body.attachments) ? body.attachments.map(String) : [];
    const from = ctx.state.gmailWeb.sendAsBySlot[slot] ?? account;
    const messageId = messageIdFor(ctx.registry.nextId(ctx.state, "gm"), from);
    const references = ctx.state.gmailWeb.rows.flatMap((r) => (r.threadId === threadId && r.messageId ? [r.messageId] : []));
    const rec: GmailWebSentRecord = {
      slot,
      account,
      from,
      threadId,
      messageId,
      to,
      subject,
      bodyText,
      bodyHtml,
      attachments,
      sentAtMs: nowMs,
    };
    ctx.state.gmailWeb.sent.push(rec);
    if (draftIndex >= 0) ctx.state.gmailWeb.drafts.splice(draftIndex, 1);
    ctx.state.gmailWeb.rows.push({
      id: ctx.registry.nextId(ctx.state, "gmr"),
      bucket: "sent",
      fromEmail: rec.from,
      fromName: rec.from,
      subject,
      snippet: bodyText.slice(0, 140),
      threadId,
      account,
      messageId,
      ...(references.length > 0 ? { inReplyTo: references.at(-1), references } : {}),
      receivedLabel: new Date(nowMs).toUTCString(),
      createdAtMs: nowMs,
    });
    if (ctx.state.gmailWeb.fault === "lost_receipt") {
      return {
        service: "gmail_web",
        response: jsonResponse({ ok: false, error: "lost_receipt" }, 502),
        requestSummary: { slot, toCount: to.length },
        responseSummary: { threadId, fault: "lost_receipt" },
      };
    }
    if (ctx.state.livingWorld.isEnabled()) {
      for (const recipient of to) {
        const storm = bounceStormVerdict(ctx, "gmail_web", path, messageId, recipient);
        const touched = ctx.state.livingWorld.onEmailSent({
          ...(storm.outcome ? { outcome: storm.outcome } : {}),
          threadId,
          messageId,
          references,
          account,
          provider: "gmail_web",
          to: bareAddress(recipient),
          from,
          subject,
          text: bodyText || bodyHtml || subject,
          emailId: threadId,
          nowMs,
        });
        if (touched.matched) countWorldSend(ctx, from);
      }
    }
    const webhookIds: string[] = [];
    for (const addr of to) {
      const citizen = resolveCitizen(ctx.state, { email: addr });
      if (!citizen) continue;
      const touch = onCitizenOutboundTouch(ctx, {
        surface: "gmail",
        citizen,
        senderEmail: from,
        subject,
        text: bodyText,
        html: bodyHtml,
        emailId: threadId,
        threadId,
        references: [...references, messageId],
        account,
      });
      countWorldSend(ctx, from);
      if (touch.immediateEmailOutcome === "hard_bounce" || touch.immediateEmailOutcome === "soft_bounce") {
        const isSoft = touch.immediateEmailOutcome === "soft_bounce";
        applyWorldEmailOutcome(ctx, {
          atMs: nowMs,
          personId: citizen.citizenId,
          provider: "gmail_web",
          emailId: threadId,
          from,
          to: addr,
          outcome: touch.immediateEmailOutcome,
        });
        ctx.state.gmailWeb.rows.push({
          id: ctx.registry.nextId(ctx.state, "gmr"),
          bucket: "bounce",
          fromEmail: "mailer-daemon@googlemail.com",
          fromName: "Mail Delivery Subsystem",
          subject: isSoft
            ? `Delivery Status Notification (Delay) — ${subject}`
            : `Delivery Status Notification (Failure) — ${subject}`,
          snippet: isSoft
            ? `Temporary mailbox error delivering to ${addr}. Will retry.`
            : `550 5.1.1 Address not found. Your message wasn't delivered to ${addr}.`,
          threadId,
          receivedLabel: new Date(nowMs).toUTCString(),
          bouncedRecipient: addr,
          kind: isSoft ? "soft_bounce" : "bounce",
          account,
          messageId: messageIdFor(ctx.registry.nextId(ctx.state, "dsn"), "mailer-daemon@mail.example.test"),
          inReplyTo: messageId,
          references: [...references, messageId],
          createdAtMs: nowMs,
        });
        const deliveries = await ctx.webhooks.dispatch(ctx.state, "resend", isSoft ? "email.delivery_delayed" : "email.bounced", {
          type: isSoft ? "email.delivery_delayed" : "email.bounced",
          created_at: new Date(nowMs).toISOString(),
          data: {
            email_id: threadId,
            from,
            to: [addr],
            subject,
            bounce: {
              type: isSoft ? "Transient" : "Permanent",
              subType: isSoft ? "MailboxFull" : "General",
              message: isSoft
                ? `Temporary mailbox error delivering to ${addr}. Will retry.`
                : `550 5.1.1 Address not found. Your message wasn't delivered to ${addr}.`,
            },
          },
        });
        for (const d of deliveries) webhookIds.push(d.deliveryId);
      }
    }
    return {
      service: "gmail_web",
      response: jsonResponse({ ok: true, threadId, record: rec }, 200),
      requestSummary: { slot, toCount: to.length, subjectLen: subject.length },
      responseSummary: { threadId, sentCount: ctx.state.gmailWeb.sent.length },
      ...(webhookIds.length ? { webhookTriggered: webhookIds } : {}),
    };
  }

  if (path === "/gmail/api/rows" && req.method === "GET") {
    const bucket = url.searchParams.get("bucket");
    const slot = url.searchParams.get("slot");
    const visible = slot ? gmailRowsInSlot(ctx.state.gmailWeb, slot) : ctx.state.gmailWeb.rows;
    const rows = bucket ? visible.filter((r) => r.bucket === bucket) : visible;
    return {
      service: "gmail_web",
      response: jsonResponse({ rows }),
      responseSummary: { count: rows.length },
    };
  }

  const slotMatch = /^\/gmail\/mail\/u\/(\d+)(?:\/.*)?$/.exec(path);
  if (req.method === "GET" && (slotMatch || path === "/gmail" || path === "/gmail/mail")) {
    const authuserRaw = url.searchParams.get("authuser")?.trim() ?? "";
    const resolveAuthuserSlot = (raw: string): string => {
      if (!raw) return "0";
      if (/^\d+$/.test(raw) && ctx.state.gmailWeb.accountsBySlot[raw]) {
        return raw;
      }
      const lower = raw.toLowerCase();
      for (const [candidateSlot, email] of Object.entries(ctx.state.gmailWeb.accountsBySlot)) {
        if (email.toLowerCase() === lower) return candidateSlot;
      }
      return "0";
    };

    if (!slotMatch && authuserRaw) {
      const targetSlot = resolveAuthuserSlot(authuserRaw);
      return {
        service: "gmail_web",
        response: new Response(null, {
          status: 302,
          headers: {
            location: `/gmail/mail/u/${targetSlot}/`,
            "cache-control": "no-store",
          },
        }),
        requestSummary: { authuser: authuserRaw, redirectedSlot: targetSlot },
        responseSummary: { redirect: `/gmail/mail/u/${targetSlot}/` },
      };
    }

    const slot = slotMatch?.[1] ?? (authuserRaw ? resolveAuthuserSlot(authuserRaw) : "0");
    let activeFault = ctx.state.gmailWeb.fault;
    let chaosRuleId: string | undefined;
    if (activeFault === "none") {
      const captchaRule = ctx.chaos.domainFaultOf("gmail_web", path, nowMs, "captcha_wave", ctx.state.sessionId);
      if (captchaRule) {
        const rng = ctx.registry.forkRng(ctx.state, "gmail_captcha", slot, nowMs, ctx.state.seq);
        if (rng.bool(Math.max(0, Math.min(1, captchaRule.fault.probability)))) {
          activeFault = "captcha";
          chaosRuleId = captchaRule.rule.id;
        }
      }
    }
    const html = renderGmailSlotHtml(ctx, slot, activeFault);
    return {
      service: "gmail_web",
      response: new Response(html, {
        status: 200,
        headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" },
      }),
      requestSummary: { slot },
      responseSummary: { slot, fault: activeFault, rows: ctx.state.gmailWeb.rows.length },
      ...(chaosRuleId ? { chaosApplied: chaosRuleId } : {}),
    };
  }

  return {
    service: "gmail_web",
    response: jsonResponse({ error: `Unhandled gmail_web route ${req.method} ${path}` }, 404),
  };
}

export interface MockGmailClient {
  readonly baseUrl: string;
  slotUrl(slot?: number | string, hash?: string): string;
  configure(cfg: {
    accountsBySlot?: Record<string, string>;
    googleOneSlots?: string[];
    collapseRecipients?: boolean;
    showPreexistingDraft?: boolean;
    sendAsBySlot?: Record<string, string>;
    fault?: GmailWebFaultKind;
    clearSent?: boolean;
    clearDrafts?: boolean;
    clearRows?: boolean;
  }): Promise<Record<string, unknown>>;
  setFault(fault: GmailWebFaultKind): Promise<Record<string, unknown>>;
  inject(row: {
    kind?: "reply" | "bounce" | "stop" | "minor" | "newsletter";
    bucket?: "inbox" | "bounce" | "sent";
    fromEmail?: string;
    fromName?: string;
    subject?: string;
    snippet?: string;
    threadId?: string;
    receivedLabel?: string;
    bouncedRecipient?: string;
    account?: string;
    slot?: string;
  }): Promise<Record<string, unknown>>;
  state(): Promise<Record<string, unknown>>;
}

export function createMockGmailClient(
  serverOrUrl: string | { url: string },
  sessionId?: string,
  fetchFn: typeof fetch = fetch,
): MockGmailClient {
  const root = (typeof serverOrUrl === "string" ? serverOrUrl : serverOrUrl.url).replace(/\/+$/, "");
  if (!isLoopbackUrl(root)) throw new TypeError("Gmail emulator requires a loopback URL");
  const headers: Record<string, string> = {
    "content-type": "application/json",
    ...(sessionId ? { "x-mock-session": sessionId } : {}),
  };
  return {
    baseUrl: `${root}/gmail`,
    slotUrl(slot = 0, hash = "#inbox"): string {
      const normalizedHash = hash.startsWith("#") ? hash : `#${hash}`;
      return `${root}/gmail/mail/u/${slot}/${normalizedHash}`;
    },
    async configure(cfg): Promise<Record<string, unknown>> {
      const res = await fetchFn(`${root}/_mock/gmail/config`, {
        method: "POST",
        redirect: "error",
        headers,
        body: JSON.stringify(cfg),
      });
      return (await res.json()) as Record<string, unknown>;
    },
    async setFault(fault): Promise<Record<string, unknown>> {
      const res = await fetchFn(`${root}/_mock/gmail/fault`, {
        method: "POST",
        redirect: "error",
        headers,
        body: JSON.stringify({ fault }),
      });
      return (await res.json()) as Record<string, unknown>;
    },
    async inject(row): Promise<Record<string, unknown>> {
      const res = await fetchFn(`${root}/_mock/gmail/inject`, {
        method: "POST",
        redirect: "error",
        headers,
        body: JSON.stringify(row),
      });
      return (await res.json()) as Record<string, unknown>;
    },
    async state(): Promise<Record<string, unknown>> {
      const res = await fetchFn(`${root}/_mock/state/gmail_web`, { headers, redirect: "error" });
      return (await res.json()) as Record<string, unknown>;
    },
  };
}
