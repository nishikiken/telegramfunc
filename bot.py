"""Read-only port of nurullah-onm/TelegramViewBoost-Pro's bot.py (MIT).
The interactive channel/post ID parser is used with one complete URL. The
worker receives a public HTML snapshot via stdin and has no network client.
"""
import json
import re
import sys
from datetime import datetime, timezone
from urllib.parse import urlsplit

from bs4 import BeautifulSoup

BAD_LINK = "Укажите ссылку на пост, например t.me/telegram/100."
PRIVATE = "Это закрытая ссылка. Подойдёт пост из публичного канала."
NO_POST = "Пост недоступен. Проверьте номер и открытость канала."
RESERVED = {"addstickers", "joinchat", "share", "login", "proxy", "socks",
            "addlist", "confirmphone", "invoice", "boost", "giftcode", "iv", "s"}


def parse_link(value):
    if not isinstance(value, str) or not 1 <= len(value) <= 512:
        raise ValueError(BAD_LINK)
    url = value.strip()
    if re.search(r"[\s\\\x00-\x1f\x7f]", url):
        raise ValueError(BAD_LINK)
    try:
        parsed = urlsplit(url if "://" in url else "https://" + url)
    except ValueError:
        raise ValueError(BAD_LINK) from None
    if parsed.scheme not in {"https", "http"} or parsed.netloc.lower() not in {
        "t.me", "telegram.me", "www.t.me", "www.telegram.me"
    }:
        raise ValueError(BAD_LINK)
    if parsed.path.lower().startswith(("/c/", "/+", "/joinchat/")):
        raise ValueError(PRIVATE)
    # main_menu() in the upstream script accepts a full URL. Replace
    # interactive retries and globals with strict validation and local values.
    if "//" in parsed.path:
        raise ValueError(BAD_LINK)
    path = parsed.path[2:] if parsed.path.lower().startswith("/s/") else parsed.path
    channel_input = path.removeprefix("/").removesuffix("/")
    parts = channel_input.split("/")
    if len(parts) != 2 or not parts[1].isascii() or not parts[1].isdigit():
        raise ValueError(BAD_LINK)
    channel, post_id = parts[0].lower(), parts[1]
    if (not re.fullmatch(r"[a-z][a-z0-9_]{2,31}", channel) or channel in RESERVED
            or len(post_id) > 10 or not 0 < int(post_id) <= 2147483647):
        raise ValueError(BAD_LINK)
    return channel, str(int(post_id))


def fetch_data(link, html):
    """Examine the embedded post locally, without executing Telegram scripts."""
    channel, post_id = parse_link(link)
    soup = BeautifulSoup(html, "html.parser")
    msg = soup.select_one(".tgme_widget_message[data-post]")
    if not msg or msg["data-post"].lower() != f"{channel}/{post_id}":
        raise ValueError(NO_POST)

    def field(selector):
        el = msg.select_one(selector)
        return el.get_text("", strip=False).strip() if el else ""

    for br in msg.find_all("br"):
        br.replace_with("\n")
    title = field(".tgme_widget_message_owner_name") or field(".tgme_widget_message_author")
    views = field(".tgme_widget_message_views")
    date = msg.select_one(".tgme_widget_message_date time[datetime]") or msg.select_one("time[datetime]")
    if not (date or title or views):
        raise ValueError(NO_POST)
    return {
        "url": f"https://t.me/{channel}/{post_id}",
        "channel": channel, "post": post_id,
        "title": title[:128] or "@" + channel,
        "text": field(".tgme_widget_message_text")[:1500],
        "published": date["datetime"][:64] if date else None,
        "views": views[:32] or None,
        "checked": datetime.now(timezone.utc).isoformat(timespec="seconds"),
    }


def offline(event, args):
    if event.startswith(("socket.", "subprocess.")) or event in {"os.system", "os.exec", "os.spawn"}:
        raise PermissionError("offline worker")


if __name__ == "__main__":
    sys.addaudithook(offline)
    request = json.loads(sys.stdin.buffer.read())
    try:
        result = fetch_data(request["url"], request["html"])
    except ValueError as exc:
        result = {"error": str(exc)}
    sys.stdout.buffer.write(json.dumps(result, ensure_ascii=False).encode("utf-8"))
