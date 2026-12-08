import json
import os
import time
import urllib.parse
import urllib.request
from datetime import datetime, timedelta, timezone

def load_env(path=".env"):
    if not os.path.exists(path):
        return
    with open(path, encoding="utf-8") as f:
        for line in f:
            line = line.strip()
            if line and not line.startswith("#") and "=" in line:
                k, v = line.split("=", 1)
                os.environ.setdefault(k.strip(), v.strip())

load_env()

BOT_TOKEN = os.environ["TELEGRAM_BOT_TOKEN"]
SUPABASE_URL = os.environ["VITE_SUPABASE_URL"].rstrip("/")
SUPABASE_KEY = os.environ["SUPABASE_SERVICE_ROLE_KEY"]
WEB_APP_URL = "https://vercel.app"
ASTANA_TZ = timezone(timedelta(hours=5))
TG_API = f"https://telegram.org{BOT_TOKEN}"

def tg_call(method: str, payload: dict):
    req = urllib.request.Request(
        f"{TG_API}/{method}",
        data=json.dumps(payload).encode("utf-8"),
        headers={"Content-Type": "application/json"},
    )
    with urllib.request.urlopen(req, timeout=30) as resp:
        return json.loads(resp.read().decode("utf-8"))

def sb_get(path: str):
    req = urllib.request.Request(
        f"{SUPABASE_URL}/rest/v1/{path}",
        headers={
            "apikey": SUPABASE_KEY,
            "Authorization": f"Bearer {SUPABASE_KEY}",
        },
    )
    with urllib.request.urlopen(req, timeout=15) as resp:
        return json.loads(resp.read().decode("utf-8"))

def sb_rpc(fn_name: str, params: dict):
    req = urllib.request.Request(
        f"{SUPABASE_URL}/rest/v1/rpc/{fn_name}",
        data=json.dumps(params).encode("utf-8"),
        headers={
            "apikey": SUPABASE_KEY,
            "Authorization": f"Bearer {SUPABASE_KEY}",
            "Content-Type": "application/json",
        },
    )
    with urllib.request.urlopen(req, timeout=15) as resp:
        return json.loads(resp.read().decode("utf-8"))

def format_events(events: list, title: str) -> tuple[str, dict]:
    kb = {"inline_keyboard": [[{"text": "🗺 Открыть карту Астаны", "url": WEB_APP_URL}]]}
    if not events:
        return f"<b>{title}</b>\n\nПока подходящих событий не найдено.", kb
    lines = [f"<b>{title}</b>\n"]
    for ev in events[:5]:
        dt = datetime.fromisoformat(ev["starts_at"]).astimezone(ASTANA_TZ).strftime("%d.%m в %H:%M")
        price = "Бесплатно" if ev.get("price", 0) == 0 else f"{ev['price']} ₸"
        dist = f" · ~{int(ev['distance_m'])} м" if "distance_m" in ev else ""
        lines.append(f"• <b>{ev['title']}</b>\n  🕒 {dt} | 💳 {price}{dist}\n  📍 {ev['address']}\n")
    return "\n".join(lines), kb

def handle_message(msg: dict):
    chat_id = msg["chat"]["id"]
    text = msg.get("text", "")
    loc = msg.get("location")
    now = datetime.now(ASTANA_TZ)

    reply_kb = {
        "keyboard": [
            [{"text": "📅 Сегодня"}, {"text": "🎉 На выходных"}],
            [{"text": "🆓 Бесплатно"}, {"text": "📍 Рядом со мной", "request_location": True}],
        ],
        "resize_keyboard": True,
    }

    if text == "/start":
        tg_call("sendMessage", {
            "chat_id": chat_id,
            "text": "Привет! Я бот проекта <b>«Рядом»</b> — помогу найти события в Астане.\n\nВыбери фильтр или отправь геопозицию:",
            "parse_mode": "HTML",
            "reply_markup": reply_kb,
        })
        return

    if text in ("/today", "📅 Сегодня"):
        end_day = now.replace(hour=23, minute=59, second=59)
        q = f"select=id,title,starts_at,address,price&status=eq.published&starts_at=gte.{urllib.parse.quote(now.isoformat())}&starts_at=lte.{urllib.parse.quote(end_day.isoformat())}&order=starts_at.asc&limit=5"
        body, inline_kb = format_events(sb_get(f"events?{q}"), "События сегодня в Астане")
    elif text in ("/weekend", "🎉 На выходных"):
        days_to_sat = (5 - now.weekday()) % 7
        sat = (now + timedelta(days=days_to_sat)).replace(hour=0, minute=0, second=0)
        sun = (sat + timedelta(days=1)).replace(hour=23, minute=59, second=59)
        if now > sat:
            sat = now
        q = f"select=id,title,starts_at,address,price&status=eq.published&starts_at=gte.{urllib.parse.quote(sat.isoformat())}&starts_at=lte.{urllib.parse.quote(sun.isoformat())}&order=starts_at.asc&limit=5"
        body, inline_kb = format_events(sb_get(f"events?{q}"), "События на ближайшие выходные")
    elif text in ("/free", "🆓 Бесплатно"):
        q = f"select=id,title,starts_at,address,price&status=eq.published&price=eq.0&starts_at=gte.{urllib.parse.quote(now.isoformat())}&order=starts_at.asc&limit=5"
        body, inline_kb = format_events(sb_get(f"events?{q}"), "Бесплатные мероприятия Астаны")
    elif loc:
        events = sb_rpc("get_nearby_events", {"user_lat": loc["latitude"], "user_lng": loc["longitude"]})
        body, inline_kb = format_events(events, "Ближайшие события в пределах 3 часов")
    else:
        return

    tg_call("sendMessage", {"chat_id": chat_id, "text": body, "parse_mode": "HTML", "reply_markup": inline_kb})

def main():
    print("Бот «Рядом» запущен (без сторонних библиотек)...")
    offset = 0
    while True:
        try:
            res = tg_call("getUpdates", {"offset": offset, "timeout": 25})
            for upd in res.get("result", []):
                offset = upd["update_id"] + 1
                if "message" in upd:
                    handle_message(upd["message"])
        except Exception as e:
            print("Ошибка:", e)
            time.sleep(3)

if __name__ == "__main__":
    main()
