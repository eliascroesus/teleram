# Invite tracker bot

This bot shows **where your new group members come from**.

You make a separate invite link for each place you share your group, like
Instagram, a partner's channel or a newsletter. The bot counts how many
people joined through each link and how many of them are still in the group.

It never adds anyone to your group and never messages your members. It only
counts. For each member it stores just their Telegram ID number and when they
joined or left. It doesn't store names or phone numbers.

---

## Setup (about 10 minutes, one time)

### 1. Create the bot
1. In Telegram, open a chat with **@BotFather**.
2. Send `/newbot` and follow the questions. Choose a name and a username
   ending in `bot`.
3. BotFather replies with a **token**, a long code like `123456:ABC-xyz...`.
   Keep it private.

### 2. Make the bot an admin of your group
1. Add the bot to your group.
2. Make it an **admin** and turn on **"Invite users via link"**. The other
   permissions can stay off.

### 3. Install and fill in the settings
On the computer or server that will run the bot (Python 3.10 or newer):

```bash
pip install -r requirements.txt
```

```bash
cp .env.example .env
```

Open `.env` in a text editor and paste your token after `BOT_TOKEN=`.

### 4. Find the two ID numbers
Start the bot:

```bash
python bot.py
```

- Send `/myid` to the bot in a private chat. Put that number after
  `ADMIN_IDS=`. You can add teammates too, separated by commas.
- Send `/chatid` **inside your group**. Put that number after `GROUP_ID=`.
  It starts with `-100`.

Stop the bot with **Ctrl+C**, save `.env` and start it again with
`python bot.py`. You're done.

---

## Using it

Send these commands to the bot in a **private chat**:

| Command | What it does |
|---|---|
| `/newlink instagram` | Makes a new invite link named "instagram" |
| `/stats` | Joins per link, with how many are still in the group |
| `/export` | Sends the stats as a spreadsheet file |
| `/revoke instagram` | Switches that link off (its numbers are kept) |
| `/help` | Shows this list |

Example `/stats` reply:

```
Joins per link (still in group in brackets)
• instagram: 42 (38)
• partner-anna: 17 (17)
• Other ways (no tracked link): 5 (4)
```

## Good to know
- The bot must be **running** to count joins. People who join while it's
  off aren't counted. For counting around the clock, run it on a small
  always-on server.
- Only links made with `/newlink` are tracked. People who join through any
  other link are counted under "Other ways".
- All data is in one file, `tracker.db`, next to the bot.
