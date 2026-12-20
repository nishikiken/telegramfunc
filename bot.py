"""Read-only port of nurullah-onm/TelegramViewBoost-Pro's bot.py (MIT).
The interactive channel/post ID parser is used with one complete URL. The
worker receives a public HTML snapshot via stdin and has no network client.
"""
import json
import sys
from datetime import datetime, timezone
from pathlib import Path

from bs4 import BeautifulSoup

# -I omits the program directory. Resolve the shared Python code relative
# to this file, independently of the working directory.
if __name__ == "__main__":
    sys.path.insert(0, str(Path(__file__).resolve().parent))
from docs.python.bot import BAD_LINK, parse_link

NO_POST = "Пост недоступен. Проверьте номер и открытость канала."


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
