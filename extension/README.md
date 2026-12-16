# Telegram List Scraper (Chrome extension)

Auto-scrolls the list inside the `.sidebar-left-section` box (`ul.chatlist`) in Telegram Web (web.telegram.org/k/) — e.g. a group's member list —
and saves everyone in it. The main chat list behind it is ignored.

## Install
1. Open `chrome://extensions` in Chrome.
2. Turn on **Developer mode** (top right).
3. Click **Load unpacked** and choose this `extension` folder.

## Use
1. Open web.telegram.org/k/ and open the list you want.
2. Click the extension icon, then **Start scraping**.
3. It scrolls to the bottom by itself and stops when nothing new loads.
   You can close the popup while it runs.
4. Click **View spreadsheet** to see everyone in a table in a new tab. It
   updates live while scraping. You can search, filter by activity, show only
   people with a username, sort by clicking a column header, choose columns,
   copy all @usernames, and download what you're looking at.
5. Or click **Download CSV** (opens in Excel / Google Sheets) or **Download JSON**.

## What you get for each person
ID, name, username, all usernames, first/last name, phone (only if Telegram
shows it to you), status ("online", "last seen..."), bot / premium / verified /
scam / fake flags, contact flags, unread count, muted, avatar colour/initials,
t.me profile link and a direct Telegram Web link.

## Who to include
Pick in the popup: online right now, today / "recently", this week, this
month (default) or everyone. People past your choice are left out. Telegram
lists members from most recently online down, so once the extension passes
40 people in a row who are past your choice, it stops scrolling. That makes
big groups much faster. People whose status it can't read (bots, other
languages) are always kept. The CSV has an `activity` column showing which
group each person fell into.

## How usernames are found
1. **Fast (always on):** the extension asks Telegram Web's own app code and
   its saved data for each person's profile. No clicking needed.
2. **Slow backup (tick "Open each profile"):** for anyone still missing a
   username, it clicks their row and reads the "Username", "Bio" and
   "Birthday" lines from the **User Info** panel on the right. Open that
   panel once (click any person's name at the top of a chat) before you
   start, and leave it open. It waits about a second between people so
   Telegram doesn't think you're spamming.

Some people simply have no username; they stay blank either way.

Only works on the **/k/** version of Telegram Web.
