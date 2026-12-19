import os
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

os.environ["FOGGUARD_TIMETABLE"] = "1"
if os.path.isfile("/etc/ssl/cert.pem"):
    os.environ.setdefault("SSL_CERT_FILE", "/etc/ssl/cert.pem")
from app import handler


class Server(BaseHTTPRequestHandler):
    def do_POST(self):
        r = handler(
            dict(
                rawPath=self.path,
                body=self.rfile.read(
                    min(20000, int(self.headers["Content-Length"]))
                ).decode(),
            ),
            None,
        )
        self.send_response(r["statusCode"])
        self.send_header("Content-Type", "application/json")
        self.end_headers()
        self.wfile.write(r["body"].encode())


if __name__ == "__main__":
    ThreadingHTTPServer(("127.0.0.1", 8787), Server).serve_forever()
