# Guest links

Share a single thread with a teammate in their browser—no account required. Guests see messages and agent activity stream live, and any message they send waits for your approval before running.

## Prerequisites and sharing

- Guest links are a beta. Enable **Platform → Labs → Guest links** on the host machine (turning it off pauses all active guest links on that machine; links that have not expired work again when you turn it back on).
- The link points at the host machine's public address, which will come from the Hub; until then, guest links cannot be created. Keep the machine online while the guest uses the link.
- Only an organization's Admins (and the Owner) create guest links, and only for threads in an organization; nothing in a Personal space is shared this way.

1. Open the thread's menu (or command palette / mobile long-press) and choose **Share with guest**.
2. Send the copied link to one person (works in one browser and expires after 24 hours).
3. Guest messages appear at the end of the thread (**Request** in the sidebar). Choose **Send** to run as a normal turn (in the thread's current permission mode—review text and files first) or **Dismiss**.

Choose **Stop sharing** anytime to revoke immediately. Archiving the thread, generating a new link, or the machine's public address changing also ends the link.

## What guests can see and attach

- **Visible**: Thread messages, files, agent replies, images, reasoning, plans, questions, and command output. Anything the agent printed is visible—only share threads you're comfortable exposing.
- **Restricted**: No diffs, file browser, model switching, forking, reverting, or answering approvals/questions.
- **Attachments**: Up to 4 files (10 MB total) per message (PNG, JPEG, GIF, WebP images + other files), up to 20 MB total across pending unapproved messages. Dismissing or ending the link deletes pending files.
