import json
import unittest
from unittest.mock import patch
from urllib.error import URLError

import app
import bot
from docs.python.bot import prepare_post

URL = "https://t.me/telegram/100"
PUBLIC = """
<div class="tgme_widget_message" data-post="Telegram/100">
  <a class="tgme_widget_message_owner_name">Новости</a>
  <div class="tgme_widget_message_text">Тест<br>Текст &amp; ссылки</div>
  <span class="tgme_widget_message_views">4.1K</span>
  <time datetime="2026-02-08T12:30:00Z"></time>
</div>"""


class PostTests(unittest.TestCase):
    def setUp(self):
        self.client = app.app.test_client()
        app.cache.clear()
        app.recent.clear()

    def test_links(self):
        for url in (URL, " t.me/Telegram/0100 ", "https://telegram.me/s/telegram/100/",
                    "https://www.t.me/telegram/100?single&embed=0#abc"):
            with self.subTest(url=url):
                self.assertEqual(bot.parse_link(url), ("telegram", "100"))

    def test_browser_processor(self):
        result = json.loads(prepare_post("https://telegram.me/s/Telegram/0100?single"))
        self.assertEqual(result["title"], "@telegram · №100")
        self.assertEqual(result["widget"], URL + "?embed=1&dark=1&userpic=0")
        self.assertIn("закрытая ссылка", json.loads(prepare_post("t.me/c/111/222"))["error"])
        self.assertIn("error", json.loads(prepare_post("t.me/telegram/99' + '1")))

    def test_invalid_addresses_are_not_requested(self):
        with patch("app.read_preview") as read:
            for url in ("http://t.me.bad.example/news/3", "https://t.me@evil.com/news/3",
                        "t.me/c/101/1", "t.me/+Invite", "t.me/share/1", "t.me/news/١",
                        "t.me/news/0", "t.me//news/2", "t.me/news/1/23", "tg://abc",
                        "t.me/news/-2", "t.me:90/news/2", "t.me/abc/9999999999", None, []):
                with self.subTest(url=url):
                    self.assertEqual(self.client.post("/api/post", json={"url":url}).status_code, 400)
            read.assert_not_called()

    def test_offline_worker(self):
        data = app.run_worker(URL, PUBLIC)
        self.assertEqual(data["views"], "4.1K")
        self.assertEqual(data["title"], "Новости")
        self.assertEqual(data["text"], "Тест\nТекст & ссылки")
        self.assertEqual(data["published"], "2026-02-08T12:30:00Z")

    def test_missing_count_is_not_zero(self):
        html = PUBLIC.replace("tgme_widget_message_views", "unavailable")
        self.assertIsNone(bot.fetch_data(URL, html)["views"])

    def test_wrong_and_deleted_posts(self):
        for html in (PUBLIC.replace("Telegram/100", "other/100"), "<p>Not found</p>"):
            with self.assertRaises(ValueError):
                bot.fetch_data(URL, html)

    def test_preview_is_cached(self):
        with patch("app.read_preview", return_value=PUBLIC) as read:
            for url in (URL, "t.me/telegram/100?single"):
                result = self.client.post("/api/post", json={"url":url})
                self.assertEqual(result.status_code, 200)
                self.assertEqual(result.json["url"], URL)
                self.assertEqual(result.json["views"], "4.1K")
            read.assert_called_once_with(URL)

    def test_network_failure(self):
        with patch("app.read_preview", side_effect=URLError("down")):
            self.assertEqual(self.client.post("/api/post", json={"url":URL}).status_code, 502)

    def test_limit_body_and_content_type(self):
        self.assertEqual(self.client.post("/api/post", data="oops").status_code, 400)
        self.assertEqual(self.client.post("/api/post", json={"url":"a"*6000}).status_code, 413)

    def test_cors(self):
        for origin in [app.PAGES_ORIGIN, "https://example.invalid"]:
            response = self.client.options("/api/post", headers={"Origin":origin})
            self.assertEqual(response.headers.get("Access-Control-Allow-Origin"),
                             origin if origin == app.PAGES_ORIGIN else None)

    def test_distribution(self):
        for url in ["/", "/app.js", "/style.css", "/vendor/liquid-glass.min.js", "/lake.webp", "/plane.webp",
                    "/python/bot.py", "/vendor/micropython/micropython.wasm",
                    "/vendor/micropython/micropython.js", "/dusk.svg"]:
            with self.client.get(url) as r:
                self.assertEqual(r.status_code, 200)
        self.assertIn("location.origin", self.client.get("/runtime.js").get_data(as_text=True))
        self.assertEqual(self.client.get("/bot.py").status_code, 404)
        self.assertTrue(self.client.get("/api/health").json["ok"])


if __name__ == "__main__":
    unittest.main()
