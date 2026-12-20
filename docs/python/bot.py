"""TeleGlass • public-link portion of TelegramViewBoost-Pro/bot.py, adapted
for MicroPython and CPython. MIT, Copyright (c) 2025 nurullah-onm.
This module handles data only. The official post stays inside Telegram's widget.
"""
import json
import sys

BAD_LINK = "Укажите ссылку на пост, например t.me/telegram/100."
PRIVATE = "Это закрытая ссылка. Подойдёт пост из публичного канала."
RESERVED = ("addstickers", "joinchat", "share", "login", "proxy", "socks",
            "addlist", "confirmphone", "invoice", "boost", "giftcode", "iv", "s")
LETTERS = "abcdefghijklmnopqrstuvwxyz"
DIGITS = "0123456789"


def parse_link(value):
    if not isinstance(value, str) or not (1 <= len(value) <= 512):
        raise ValueError(BAD_LINK)
    url = value.strip()
    if any(ord(c) < 33 or ord(c) == 127 or c == "\\" for c in url):
        raise ValueError(BAD_LINK)
    url = url.split("#", 1)[0].split("?", 1)[0]
    if any(ord(c) > 127 for c in url):
        raise ValueError(BAD_LINK)
    url = url.lower()
    if url.startswith("https://") or url.startswith("http://"):
        url = url.split("://", 1)[1]
    address = url.split("/", 1)
    if len(address) != 2 or address[0] not in ("t.me", "www.t.me", "telegram.me", "www.telegram.me"):
        raise ValueError(BAD_LINK)

    # Adapted from the full-URL branch in main_menu(). All prompts are
    # replaced with validation. No session, shell, or outbound requests.
    channel_input = address[1]
    if channel_input.startswith("s/"):
        channel_input = channel_input[2:]
    if channel_input.startswith(("c/", "+", "joinchat/")):
        raise ValueError(PRIVATE)
    if channel_input.endswith("/"):
        channel_input = channel_input[:-1]
    parts = channel_input.split("/")
    if len(parts) != 2:
        raise ValueError(BAD_LINK)
    channel = parts[0]
    post_id = parts[1]
    if (not 3 <= len(channel) <= 32 or channel[0] not in LETTERS
            or channel in RESERVED or any(c not in LETTERS + DIGITS + "_" for c in channel)):
        raise ValueError(BAD_LINK)
    if (not 1 <= len(post_id) <= 10 or any(c not in DIGITS for c in post_id)
            or not 0 < int(post_id) <= 2147483647):
        raise ValueError(BAD_LINK)
    return channel, str(int(post_id))


def prepare_post(value):
    """Return the public address and widget location as data for the UI."""
    try:
        channel, post_id = parse_link(value)
    except ValueError as exc:
        return json.dumps({"error": str(exc)})
    url = "https://t.me/" + channel + "/" + post_id
    return json.dumps({
        "channel": channel, "post": post_id, "url": url,
        "title": "@" + channel + " · №" + post_id,
        "widget": url + "?embed=1&dark=1&userpic=0",
        "runtime": sys.implementation.name
    })
