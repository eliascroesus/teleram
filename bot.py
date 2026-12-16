"""Invite-link tracker bot for one Telegram group.

The bot creates named invite links for your group (one per place you share
it) and counts how many people joined through each one. It never adds
anyone to the group and never messages members.
"""

import csv
import io
import logging
import os

from dotenv import load_dotenv
from telegram import ChatMember, ChatMemberUpdated, Update
from telegram.constants import ParseMode
from telegram.error import TelegramError
from telegram.ext import (
    Application,
    ChatMemberHandler,
    CommandHandler,
    ContextTypes,
)

from storage import Storage

load_dotenv()
logging.basicConfig(
    format="%(asctime)s %(levelname)s %(message)s", level=logging.INFO
)
log = logging.getLogger("invite-tracker")

BOT_TOKEN = os.environ.get("BOT_TOKEN", "")
GROUP_ID = int(os.environ.get("GROUP_ID", "0") or 0)
ADMIN_IDS = {
    int(x) for x in os.environ.get("ADMIN_IDS", "").replace(" ", "").split(",") if x
}
DB_PATH = os.environ.get("DB_PATH", "tracker.db")

store = Storage(DB_PATH)

MEMBER_STATES = {
    ChatMember.MEMBER,
    ChatMember.ADMINISTRATOR,
    ChatMember.OWNER,
}

HELP = (
    "<b>Invite tracker</b>\n\n"
    "/newlink <i>name</i> – make a new invite link, e.g. /newlink instagram\n"
    "/stats – how many people joined through each link\n"
    "/export – download the stats as a spreadsheet (CSV)\n"
    "/revoke <i>name</i> – switch a link off so it stops working\n"
    "/myid – show your Telegram ID\n"
    "/chatid – (send inside the group) show the group's ID"
)


# ---------------------------------------------------------------- helpers
def is_admin(update: Update) -> bool:
    user = update.effective_user
    return user is not None and user.id in ADMIN_IDS


async def deny(update: Update) -> None:
    await update.effective_message.reply_text(
        "Sorry, only the group's admins can use this. "
        "Send /myid and add that number to ADMIN_IDS in the .env file."
    )


def was_member(member: ChatMember) -> bool:
    if member.status in MEMBER_STATES:
        return True
    # A "restricted" user can still be in the group.
    return member.status == ChatMember.RESTRICTED and bool(
        getattr(member, "is_member", False)
    )


# --------------------------------------------------------------- commands
async def cmd_start(update: Update, ctx: ContextTypes.DEFAULT_TYPE) -> None:
    await update.effective_message.reply_text(HELP, parse_mode=ParseMode.HTML)


async def cmd_myid(update: Update, ctx: ContextTypes.DEFAULT_TYPE) -> None:
    await update.effective_message.reply_text(
        f"Your Telegram ID is: {update.effective_user.id}"
    )


async def cmd_chatid(update: Update, ctx: ContextTypes.DEFAULT_TYPE) -> None:
    await update.effective_message.reply_text(
        f"This chat's ID is: {update.effective_chat.id}"
    )


async def cmd_newlink(update: Update, ctx: ContextTypes.DEFAULT_TYPE) -> None:
    if not is_admin(update):
        return await deny(update)
    name = " ".join(ctx.args).strip()
    if not name:
        return await update.effective_message.reply_text(
            "Give the link a name, e.g. /newlink instagram"
        )
    if len(name) > 32:
        return await update.effective_message.reply_text(
            "Please keep the name to 32 characters or fewer."
        )
    if store.get_link(name):
        return await update.effective_message.reply_text(
            f'You already have a link called "{name}". Pick another name.'
        )
    try:
        link = await ctx.bot.create_chat_invite_link(chat_id=GROUP_ID, name=name)
    except TelegramError as e:
        log.warning("create link failed: %s", e)
        return await update.effective_message.reply_text(
            "I couldn't make the link. Check that I'm an admin in the group "
            f"with the \"Invite users via link\" permission.\n\nDetails: {e}"
        )
    store.add_link(name, link.invite_link)
    await update.effective_message.reply_text(
        f'New link "{name}":\n{link.invite_link}\n\n'
        "Share it wherever you like – everyone who joins through it is counted."
    )


async def cmd_revoke(update: Update, ctx: ContextTypes.DEFAULT_TYPE) -> None:
    if not is_admin(update):
        return await deny(update)
    name = " ".join(ctx.args).strip()
    row = store.get_link(name) if name else None
    if not row:
        return await update.effective_message.reply_text(
            "I don't know that link. Use /stats to see the names."
        )
    try:
        await ctx.bot.revoke_chat_invite_link(chat_id=GROUP_ID, invite_link=row[1])
    except TelegramError as e:
        return await update.effective_message.reply_text(f"Couldn't switch it off: {e}")
    store.mark_revoked(name)
    await update.effective_message.reply_text(
        f'"{name}" is switched off. Its past numbers stay in /stats.'
    )


async def cmd_stats(update: Update, ctx: ContextTypes.DEFAULT_TYPE) -> None:
    if not is_admin(update):
        return await deny(update)
    stats = store.link_stats()
    if not stats:
        return await update.effective_message.reply_text(
            "No links yet. Make one with /newlink name"
        )
    lines = ["<b>Joins per link</b> (still in group in brackets)\n"]
    for s in stats:
        off = " – switched off" if s.revoked else ""
        lines.append(f"• <b>{_esc(s.name)}</b>: {s.joined} ({s.still_in}){off}")
    other, other_in = store.other_joins()
    lines.append(f"\n• Other ways (no tracked link): {other} ({other_in})")
    await update.effective_message.reply_text(
        "\n".join(lines), parse_mode=ParseMode.HTML
    )


async def cmd_export(update: Update, ctx: ContextTypes.DEFAULT_TYPE) -> None:
    if not is_admin(update):
        return await deny(update)
    buf = io.StringIO()
    w = csv.writer(buf)
    w.writerow(["link name", "link", "joined", "still in group", "switched off"])
    for s in store.link_stats():
        w.writerow([s.name, s.url, s.joined, s.still_in, "yes" if s.revoked else "no"])
    other, other_in = store.other_joins()
    w.writerow(["(other ways)", "", other, other_in, ""])
    data = io.BytesIO(buf.getvalue().encode("utf-8"))
    await update.effective_message.reply_document(data, filename="invite_stats.csv")


def _esc(text: str) -> str:
    return text.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")


# --------------------------------------------------------- member updates
async def on_member_change(update: Update, ctx: ContextTypes.DEFAULT_TYPE) -> None:
    cmu: ChatMemberUpdated = update.chat_member
    if cmu.chat.id != GROUP_ID:
        return
    user_id = cmu.new_chat_member.user.id
    before = was_member(cmu.old_chat_member)
    after = was_member(cmu.new_chat_member)

    if not before and after:
        url = cmu.invite_link.invite_link if cmu.invite_link else None
        if url and not store.is_known_link(url):
            url = None  # a link we didn't create – count as "other"
        store.record_join(user_id, url)
        log.info("join user=%s via=%s", user_id, url or "other")
    elif before and not after:
        store.record_leave(user_id)
        log.info("leave user=%s", user_id)


# ------------------------------------------------------------------- main
def main() -> None:
    missing = [n for n, v in (("BOT_TOKEN", BOT_TOKEN), ("GROUP_ID", GROUP_ID),
                              ("ADMIN_IDS", ADMIN_IDS)) if not v]
    if missing:
        # /myid and /chatid still work without GROUP_ID/ADMIN_IDS, to help setup.
        if not BOT_TOKEN:
            raise SystemExit("BOT_TOKEN is missing – see README.md, step 1.")
        log.warning("Not set yet in .env: %s (see README.md)", ", ".join(missing))

    app = Application.builder().token(BOT_TOKEN).build()
    app.add_handler(CommandHandler(["start", "help"], cmd_start))
    app.add_handler(CommandHandler("myid", cmd_myid))
    app.add_handler(CommandHandler("chatid", cmd_chatid))
    app.add_handler(CommandHandler("newlink", cmd_newlink))
    app.add_handler(CommandHandler("revoke", cmd_revoke))
    app.add_handler(CommandHandler("stats", cmd_stats))
    app.add_handler(CommandHandler("export", cmd_export))
    app.add_handler(ChatMemberHandler(on_member_change, ChatMemberHandler.CHAT_MEMBER))

    log.info("Bot running. Press Ctrl+C to stop.")
    # chat_member updates are only sent when asked for explicitly.
    app.run_polling(allowed_updates=Update.ALL_TYPES)


if __name__ == "__main__":
    main()
