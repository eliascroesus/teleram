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
4. Click **Download CSV** (opens in Excel / Google Sheets) or **Download JSON**.

## What you get for each person
ID, name, username, all usernames, first/last name, phone (only if Telegram
shows it to you), status ("online", "last seen..."), bot / premium / verified /
scam / fake flags, contact flags, unread count, muted, avatar colour/initials,
t.me profile link and a direct Telegram Web link.

Usernames come from Telegram Web's own saved data in your browser. A few people
may have no username, either because they never set one or because Telegram
hasn't loaded their full profile yet. Running it a second time on the same list
(with "Keep people from earlier runs" ticked) usually fills more in.

Only works on the **/k/** version of Telegram Web.
