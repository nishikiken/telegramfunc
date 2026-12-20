"""Windows launcher. Open the local UI only after binding the port."""
import webbrowser

from waitress import create_server
from app import app

if __name__ == "__main__":
    server = create_server(app, host="127.0.0.1", port=8787, threads=6, max_request_body_size=16384)
    url = "http://127.0.0.1:8787/"
    print("TeleGlass   " + url + "   Ctrl+C to stop", flush=True)
    webbrowser.open(url)
    server.run()
