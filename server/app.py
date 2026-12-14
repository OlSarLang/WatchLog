"""
Watchlog local server: serves the built app itself (a mirror of the GitHub Pages site, so it
works even if that's unreachable) and the sync relay, both from your own PC on your own network.

The sync side runs only while you're actively syncing. It does not store your library anywhere
permanent: it just holds whatever the two devices hand it, in memory, long enough for them to
exchange it, then forgets it. Nothing here talks to the internet.

Usage: double-click start.bat, or run `python app.py` after `pip install -r requirements.txt`.
Needs a built app first — start.bat runs `npm run build` for you; otherwise run it yourself from
the project root. The mirror only reflects whatever was built last, not live source edits.
"""

import datetime
import ipaddress
import secrets
import socket
import time
from pathlib import Path

from flask import Flask, Response, request, jsonify, send_from_directory
from flask_cors import CORS

PORT = 5858
# How long an unclaimed pairing code (and its uploaded data) is kept before it's thrown away.
DROP_TTL = 10 * 60
# Where the real app lives: the only origin allowed to call this server (CORS). Add your own
# dev server here too (e.g. "http://localhost:5173") if you're testing against `npm run dev`.
ALLOWED_ORIGINS = [
    "https://olsarlang.github.io",
    "http://localhost:5173",
    "http://127.0.0.1:5173",
]

APP_DIR = Path(__file__).resolve().parent
DIST_DIR = APP_DIR.parent / "dist"
CERT_FILE = APP_DIR / "cert.pem"
KEY_FILE = APP_DIR / "key.pem"
CERT_IP_FILE = APP_DIR / "cert_ip.txt"

# static_url_path="" serves dist's own files (assets/, manifest, sw.js, icons, ...) straight off
# "/", alongside the API routes below — Flask/Werkzeug matches their fixed prefixes (/ping, /drop/
# ...) ahead of this catch-all, so there's no conflict. The app uses hash routing (#/show/123),
# so the server itself never sees those paths — only "/" and real asset files are ever requested.
app = Flask(__name__, static_folder=str(DIST_DIR) if DIST_DIR.exists() else None, static_url_path="")
CORS(app, origins=ALLOWED_ORIGINS)


@app.get("/")
def index():
    if not DIST_DIR.exists():
        return (
            "No build found yet. Run `npm run build` in the project root (start.bat does this "
            "for you), then reload.",
            503,
        )
    return send_from_directory(DIST_DIR, "index.html")

# code -> {"pc": bytes | None, "phone": bytes | None, "created": float}
drops: dict[str, dict] = {}


def get_lan_ip() -> str:
    """The IP this machine would use to reach the internet — usually its real LAN address.
    Doesn't actually send anything (UDP connect is just a routing-table lookup)."""
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        s.connect(("8.8.8.8", 80))
        return s.getsockname()[0]
    except OSError:
        return "127.0.0.1"
    finally:
        s.close()


def ensure_cert(ip: str) -> None:
    """A self-signed cert covering this machine's current LAN IP, localhost and 127.0.0.1.
    Reused across restarts so your browsers only ever have to approve it once — regenerated
    only if the LAN IP has changed since last time."""
    if CERT_FILE.exists() and KEY_FILE.exists() and CERT_IP_FILE.exists() and CERT_IP_FILE.read_text().strip() == ip:
        return
    from cryptography import x509
    from cryptography.hazmat.primitives import hashes, serialization
    from cryptography.hazmat.primitives.asymmetric import rsa
    from cryptography.x509.oid import NameOID

    key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    name = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, "Watchlog local sync")])
    san = x509.SubjectAlternativeName(
        [
            x509.IPAddress(ipaddress.ip_address(ip)),
            x509.IPAddress(ipaddress.ip_address("127.0.0.1")),
            x509.DNSName("localhost"),
        ]
    )
    now = datetime.datetime.now(datetime.timezone.utc)
    cert = (
        x509.CertificateBuilder()
        .subject_name(name)
        .issuer_name(name)
        .public_key(key.public_key())
        .serial_number(x509.random_serial_number())
        .not_valid_before(now - datetime.timedelta(days=1))
        .not_valid_after(now + datetime.timedelta(days=3650))
        .add_extension(san, critical=False)
        .sign(key, hashes.SHA256())
    )
    KEY_FILE.write_bytes(
        key.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.TraditionalOpenSSL, serialization.NoEncryption())
    )
    CERT_FILE.write_bytes(cert.public_bytes(serialization.Encoding.PEM))
    CERT_IP_FILE.write_text(ip)


def purge() -> None:
    now = time.time()
    for code in [c for c, d in drops.items() if now - d["created"] > DROP_TTL]:
        drops.pop(code, None)


def make_code() -> str:
    return secrets.token_hex(4)  # 8 hex chars, e.g. "a1b2c3d4"


@app.get("/ping")
def ping():
    """Lets a browser confirm the server's up, get its LAN address, and — the first time —
    accept its certificate, by just visiting this address directly."""
    return jsonify(ok=True, host=f"{get_lan_ip()}:{PORT}")


@app.put("/drop/<code>/pc")
def put_pc(code):
    purge()
    drops[code] = {"pc": request.get_data(), "phone": None, "created": time.time()}
    return jsonify(ok=True)


@app.get("/drop/<code>/pc")
def get_pc(code):
    d = drops.get(code)
    if not d:
        return jsonify(error="Not found or expired"), 404
    return Response(d["pc"], mimetype="application/json")


@app.put("/drop/<code>/phone")
def put_phone(code):
    d = drops.get(code)
    if not d:
        return jsonify(error="Not found or expired"), 404
    d["phone"] = request.get_data()
    return jsonify(ok=True)


@app.get("/drop/<code>/phone")
def get_phone(code):
    d = drops.get(code)
    if not d:
        return jsonify(error="Not found or expired"), 404
    if d["phone"] is None:
        return "", 204
    return Response(d["phone"], mimetype="application/json")


@app.delete("/drop/<code>")
def delete_drop(code):
    drops.pop(code, None)
    return jsonify(ok=True)


if __name__ == "__main__":
    lan_ip = get_lan_ip()
    ensure_cert(lan_ip)
    print(f"Watchlog running at https://{lan_ip}:{PORT} (also at https://localhost:{PORT} on this PC)")
    if DIST_DIR.exists():
        print("That address loads the app itself too - a local mirror, no GitHub Pages needed.")
    else:
        print("No build found yet (no dist/ folder) - the app mirror won't load until you `npm run build`.")
    print("Open the Sync page there, then scan its QR code with your phone, to sync as usual.")
    print("Leave this window open while the app/sync server is needed. Ctrl+C to stop.")
    app.run(host="0.0.0.0", port=PORT, ssl_context=(str(CERT_FILE), str(KEY_FILE)), threaded=True)
