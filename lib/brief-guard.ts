import { ImapFlow } from "imapflow";
import { gmailConfigured } from "./mail";
import { getSettings, setSetting } from "./settings";

/**
 * Keeps the morning brief in your inbox.
 * Dec 16 and 17: the brief was sent, but something in the Gmail account moved it to Trash, unread,
 * within minutes (along with most other automated mail). There is no Gmail filter doing it.
 * So after the brief goes out, and again every hour that day, the app looks for it:
 * if it is in Trash it is moved back to the Inbox, and it is starred so cleanup tools leave it alone.
 */
export type GuardResult = { checked: boolean; found?: "inbox" | "trash" | "missing"; rescued?: boolean; error?: string };

function client() {
  return new ImapFlow({
    host: "imap.gmail.com",
    port: 993,
    secure: true,
    auth: { user: process.env.GMAIL_ADDRESS!, pass: process.env.GMAIL_APP_PASSWORD! },
    logger: false,
  });
}

/** The Gmail folder name for Trash (it differs by account language), found by its special-use flag. */
async function trashPath(c: Mailbox) {
  const boxes = await c.list();
  return boxes.find((b) => b.specialUse === "\\Trash")?.path || "[Gmail]/Trash";
}

type Mailbox = Pick<ImapFlow, "connect" | "list" | "getMailboxLock" | "search" | "messageMove" | "messageFlagsAdd" | "logout">;

export async function guardBrief(messageId?: string, open: () => Mailbox = client): Promise<GuardResult> {
  if (!gmailConfigured()) return { checked: false, error: "Gmail not configured" };
  const id = messageId || (await getSettings()).last_brief_msgid;
  if (!id) return { checked: false };
  const c = open();
  await c.connect();
  try {
    let rescued = false;
    // 1) In Trash? Move it back to the Inbox.
    const trash = await trashPath(c);
    let lock = await c.getMailboxLock(trash);
    try {
      const uids = (await c.search({ header: { "message-id": id } }, { uid: true })) || [];
      if (uids.length) {
        await c.messageMove(uids, "INBOX", { uid: true });
        rescued = true;
      }
    } finally {
      lock.release();
    }
    // 2) In the Inbox: star it (and keep it there).
    lock = await c.getMailboxLock("INBOX");
    let inInbox = false;
    try {
      const uids = (await c.search({ header: { "message-id": id } }, { uid: true })) || [];
      if (uids.length) {
        inInbox = true;
        await c.messageFlagsAdd(uids, ["\\Flagged"], { uid: true });
      }
    } finally {
      lock.release();
    }
    const found = inInbox ? "inbox" : rescued ? "trash" : "missing";
    if (rescued) await setSetting("last_brief_rescued", new Date().toISOString());
    return { checked: true, found, rescued };
  } catch (e) {
    return { checked: true, error: String(e) };
  } finally {
    await c.logout().catch(() => {});
  }
}
