"""
介面和程式主體之間的橋樑：只開在這台電腦上（127.0.0.1）的小型網頁伺服器。
介面是一個網頁，用這裡的 API 按按鈕、用事件串流（SSE）接收新的翻譯。
每次啟動會產生一組隨機的通行碼，沒有通行碼的請求一律拒絕，別的網頁或程式碰不到。
"""

import json
import mimetypes
import queue
import secrets
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse

from .config import DEFAULTS, OVERLAY_LOOK
from .paths import resource_dir
from .service import Service

UI_DIR = resource_dir() / "ui"


class Server:
    def __init__(self, service: Service, port: int = 0):
        self.service = service
        self.token = secrets.token_urlsafe(24)
        handler = self._make_handler()
        self.httpd = ThreadingHTTPServer(("127.0.0.1", port), handler)
        self.httpd.daemon_threads = True
        self.port = self.httpd.server_address[1]
        self.url = f"http://127.0.0.1:{self.port}/?t={self.token}"

    def start(self) -> None:
        threading.Thread(target=self.httpd.serve_forever, daemon=True, name="http").start()

    def stop(self) -> None:
        threading.Thread(target=self.httpd.shutdown, daemon=True).start()

    # ------------------------------------------------------------------

    def _make_handler(self):
        server = self
        service = self.service

        class Handler(BaseHTTPRequestHandler):
            protocol_version = "HTTP/1.1"

            def log_message(self, *args):   # 不要把每個請求印出來
                pass

            # ---- 共用 ----

            def _host_ok(self) -> bool:
                host = (self.headers.get("Host") or "").lower()
                return host in (f"127.0.0.1:{server.port}", f"localhost:{server.port}")

            def _authorized(self, query: dict) -> bool:
                token = self.headers.get("X-LiveLingo-Token") or (query.get("t") or [""])[0]
                return secrets.compare_digest(token, server.token)

            def _send(self, code: int, body: bytes, ctype: str = "application/json; charset=utf-8") -> None:
                self.send_response(code)
                self.send_header("Content-Type", ctype)
                self.send_header("Content-Length", str(len(body)))
                self.send_header("Cache-Control", "no-store")
                self.send_header("X-Content-Type-Options", "nosniff")
                self.end_headers()
                self.wfile.write(body)

            def _json(self, value, code: int = 200) -> None:
                self._send(code, json.dumps(value, ensure_ascii=False).encode("utf-8"))

            def _body(self) -> dict:
                length = int(self.headers.get("Content-Length") or 0)
                if length <= 0 or length > 8_000_000:      # 匯入的詞彙檔可能有幾百句；兩個字幕檔加起來也要放得下
                    return {}
                try:
                    value = json.loads(self.rfile.read(length).decode("utf-8"))
                    return value if isinstance(value, dict) else {}
                except Exception:  # noqa: BLE001
                    return {}

            # ---- GET ----

            def do_GET(self):   # noqa: N802
                url = urlparse(self.path)
                query = parse_qs(url.query)
                if not self._host_ok():
                    return self._send(403, b"forbidden", "text/plain")
                if url.path == "/api/state":
                    if not self._authorized(query):
                        return self._json({"error": "unauthorized"}, 401)
                    return self._json(service.state())
                if url.path == "/api/devices":
                    if not self._authorized(query):
                        return self._json({"error": "unauthorized"}, 401)
                    return self._json(service.devices())
                if url.path == "/api/apps":      # 現在開著哪些程式（「只聽這幾個程式」的清單）
                    if not self._authorized(query):
                        return self._json({"error": "unauthorized"}, 401)
                    return self._json(service.apps_state())
                if url.path == "/api/health":      # 健康檢查：每一項一個燈
                    if not self._authorized(query):
                        return self._json({"error": "unauthorized"}, 401)
                    return self._json(service.health())
                if url.path == "/api/help":      # 說明頁的內容（現在的介面語言、現在的快速鍵）
                    if not self._authorized(query):
                        return self._json({"error": "unauthorized"}, 401)
                    return self._json(service.help_state())
                if url.path == "/api/usage":      # 使用數字：今天、最近 7 天、30 天各幾句、失敗幾次、平均等多久
                    if not self._authorized(query):
                        return self._json({"error": "unauthorized"}, 401)
                    return self._json(service.usage_state())
                if url.path == "/api/storage":      # 儲存空間：放在哪、每一樣佔多少、還剩多少
                    if not self._authorized(query):
                        return self._json({"error": "unauthorized"}, 401)
                    return self._json(service.storage_state())
                if url.path in ("/api/recommend", "/api/timeline"):      # 依電腦推薦的設定、歷史時間軸（2.20.0）
                    if not self._authorized(query):
                        return self._json({"error": "unauthorized"}, 401)
                    return self._json(service.recommend_state() if url.path == "/api/recommend" else service.timeline_data())
                if url.path in ("/api/study", "/api/practice"):      # 學習工具（2.19.0）：統計和收藏的句子／對話回放練習的清單
                    if not self._authorized(query):
                        return self._json({"error": "unauthorized"}, 401)
                    return self._json(service.learn_data() if url.path == "/api/study" else service.practice_list())
                if url.path in ("/api/words", "/api/recaps"):      # 單字本（review=1：該複習的）、對話摘要；q 搜尋的字
                    if not self._authorized(query):
                        return self._json({"error": "unauthorized"}, 401)
                    q = (query.get("q") or [""])[0]
                    if url.path == "/api/words":
                        return self._json(service.words_list(q, (query.get("review") or [""])[0] == "1"))
                    return self._json({"items": service.recaps.search(q), **service.recaps.state()})
                if url.path == "/api/history":      # 對話歷史：q 搜尋的字、offset 從第幾則開始、limit 幾則（最新的在前）
                    if not self._authorized(query):
                        return self._json({"error": "unauthorized"}, 401)
                    one = lambda name, default: (query.get(name) or [default])[0]      # noqa: E731
                    try:
                        offset, limit = int(one("offset", "0")), int(one("limit", "50"))
                    except ValueError:
                        offset, limit = 0, 50
                    return self._json({**service.history.search(one("q", ""), offset, limit), **service.history.state()})
                if url.path == "/api/screens":      # 接著哪些螢幕、留言現在在哪（設定頁的縮小螢幕圖）
                    if not self._authorized(query):
                        return self._json({"error": "unauthorized"}, 401)
                    return self._json(service.overlay.screens())
                if url.path == "/api/overlay_preview":      # 設定畫面上的浮動留言預覽（照現在的設定畫的一張圖）
                    if not self._authorized(query):
                        return self._json({"error": "unauthorized"}, 401)
                    return self._send(200, service.overlay_preview(), "image/png")
                if url.path == "/api/story":      # 劇情書：game、offset
                    if not self._authorized(query):
                        return self._json({"error": "unauthorized"}, 401)
                    try:
                        offset = int((query.get("offset") or ["0"])[0])
                    except ValueError:
                        offset = 0
                    return self._json(service.story_state((query.get("game") or [""])[0], offset))
                if url.path == "/api/album_image":      # 相簿的一張截圖：id
                    if not self._authorized(query):
                        return self._json({"error": "unauthorized"}, 401)
                    data = service.album.image((query.get("id") or [""])[0])
                    if data is None:
                        return self._send(404, b"not found", "text/plain")
                    return self._send(200, data, "image/png")
                if url.path == "/api/events":
                    if not self._authorized(query):
                        return self._json({"error": "unauthorized"}, 401)
                    return self._events()
                return self._static(url.path)

            def _static(self, path: str) -> None:
                name = "index.html" if path in ("/", "") else path.lstrip("/")
                target = (UI_DIR / name).resolve()
                if UI_DIR.resolve() not in target.parents or not target.is_file():
                    return self._send(404, b"not found", "text/plain")
                ctype = mimetypes.guess_type(target.name)[0] or "application/octet-stream"
                if ctype.startswith("text/") or ctype in ("application/javascript", "application/json"):
                    ctype += "; charset=utf-8"
                self._send(200, target.read_bytes(), ctype)

            def _events(self) -> None:
                q = service.hub.subscribe()
                try:
                    self.send_response(200)
                    self.send_header("Content-Type", "text/event-stream; charset=utf-8")
                    self.send_header("Cache-Control", "no-store")
                    self.send_header("Connection", "close")
                    self.end_headers()
                    self.wfile.write(b": connected\n\n")
                    self.wfile.flush()
                    while not service.closing.is_set():
                        try:
                            event, data = q.get(timeout=10)
                            chunk = f"event: {event}\ndata: {json.dumps(data, ensure_ascii=False)}\n\n"
                        except queue.Empty:
                            chunk = ": ping\n\n"
                        self.wfile.write(chunk.encode("utf-8"))
                        self.wfile.flush()
                except (BrokenPipeError, ConnectionError, OSError):
                    pass
                finally:
                    service.hub.unsubscribe(q)
                    self.close_connection = True

            # ---- POST ----

            def do_POST(self):   # noqa: N802
                url = urlparse(self.path)
                if not self._host_ok():
                    return self._send(403, b"forbidden", "text/plain")
                if not self._authorized(parse_qs(url.query)):
                    return self._json({"error": "unauthorized"}, 401)
                body = self._body()
                route = url.path
                try:
                    if route == "/api/config":
                        result = service.update_config(body)
                        return self._json({"ok": True, **result, "config": service.cfg.snapshot()})
                    if route == "/api/source":
                        service.set_source(str(body.get("key")), bool(body.get("on")))
                        return self._json({"ok": True})
                    if route == "/api/send":
                        service.submit("typed", str(body.get("text") or "")[:500])
                        return self._json({"ok": True})
                    if route == "/api/region":
                        service.select_region(then_enable=bool(body.get("enable", True)),
                                              rid=str(body["id"]) if body.get("id") else None, new=bool(body.get("new")))
                        return self._json({"ok": True})
                    if route == "/api/ocr_test":
                        return self._json(service.ocr_test(str(body["id"]) if body.get("id") else None))
                    if route == "/api/meters":
                        service.set_meters(bool(body.get("on")))
                        return self._json({"ok": True})
                    if route == "/api/find_mic":
                        if body.get("cancel"):
                            service.cancel_find_mic()
                            return self._json({"ok": True})
                        return self._json({"ok": service.find_mic()})
                    if route == "/api/mic_settings":
                        return self._json({"ok": service.open_mic_settings()})
                    if route == "/api/download":
                        service.start_download()
                        return self._json({"ok": True})
                    if route == "/api/fix":
                        ok = service.fix(int(body.get("id") or 0), str(body.get("src") or ""), str(body.get("dst") or ""))
                        return self._json({"ok": ok})
                    if route == "/api/edit":      # 改辨識出來的原文，重新翻
                        return self._json({"ok": service.edit(int(body.get("id") or 0), str(body.get("text") or ""))})
                    if route == "/api/again":     # 翻譯失敗的那一則再翻一次
                        return self._json({"ok": service.again(int(body.get("id") or 0))})
                    if route == "/api/teach":
                        return self._json({"ok": service.teach(int(body.get("id") or 0), str(body.get("text") or "")[:500])})
                    if route == "/api/lessons/remove":
                        service.lesson_remove(str(body.get("src") or ""), str(body.get("target") or ""))
                        return self._json({"ok": True})
                    if route == "/api/glossary/add":
                        return self._json({"ok": service.glossary_add(str(body.get("src") or ""), str(body.get("dst") or ""), str(body.get("game") or ""))})
                    if route == "/api/glossary/remove":
                        service.glossary_remove(str(body.get("src") or ""), str(body.get("game") or ""))
                        return self._json({"ok": True})
                    if route == "/api/speakers":      # 分辨說話者：取名字、設語言、全部重來、模型沒準備好時再試一次
                        if body.get("action") == "rename":
                            return self._json(service.speaker_rename(int(body.get("id") or 0), str(body.get("name") or "")))
                        if body.get("action") == "language":      # 這個人說的語言：主語言、副語言
                            return self._json(service.speaker_language(int(body.get("id") or 0), str(body.get("lang") or ""),
                                                                       str(body.get("lang2") or "")))
                        if body.get("action") == "forget":
                            return self._json(service.speakers_forget())
                        service.speakers_load(retry=True)
                        return self._json({"ok": True})
                    if route == "/api/speech_gpu":      # 語音辨識用顯示卡：下載需要的檔案
                        return self._json({"ok": service.speech_gpu_download(cancel=bool(body.get("cancel")))})
                    if route == "/api/library":      # 詞彙表和教過的句子：匯出成檔案、從檔案匯入
                        if body.get("export"):
                            return self._json(service.export_library())
                        return self._json(service.import_library(body.get("data")))
                    if route == "/api/memory":      # 翻過的句子：匯出分享檔、匯入朋友的、刪一包、清除我的
                        action = body.get("action")
                        if action == "export":
                            return self._json(service.memory_export(str(body.get("range") or "all"), bool(body.get("with_mine")),
                                                                    str(body.get("work") or "")[:40], str(body.get("title") or "")[:120]))
                        if action == "subtitles_preview":      # 字幕檔：先看配出來的樣子
                            return self._json(service.subtitles_preview(body.get("files"), bool(body.get("swap"))))
                        if action == "subtitles_import":
                            return self._json(service.subtitles_import(body.get("files"), bool(body.get("swap")), str(body.get("work") or "")[:40],
                                                                       str(body.get("title") or "")[:120], str(body.get("name") or "")[:120]))
                        if action in ("own_only", "forget_work"):      # 作品清單：這部不用別人的、忘掉這部
                            return self._json(service.memory_work(str(body.get("work") or "")[:40],
                                                                  "forget" if action == "forget_work" else action, bool(body.get("on"))))
                        if action == "remove_pack":
                            return self._json(service.memory_remove_pack(str(body.get("pack") or "")))
                        if action == "forget":
                            return self._json(service.memory_forget())
                        return self._json(service.memory_import(body.get("data"), str(body.get("name") or "")[:120]))
                    if route == "/api/replies":      # 回話建議：想 3 句（id：對方哪一句，沒給就是最近一句）、複製選的那句
                        if body.get("action") == "copy":
                            return self._json({"ok": service.reply_copy(str(body.get("text") or ""))})
                        msg_id = body.get("id")
                        return self._json(service.replies(int(msg_id) if isinstance(msg_id, int) else None))
                    if route == "/api/phrases":      # 常用句庫：add / starters / remove / edit（id、text）
                        return self._json(service.phrase_action(str(body.get("action") or ""), str(body.get("id") or "")[:20],
                                                                str(body.get("text") or "")[:200]))
                    if route == "/api/filesubs":      # 影片字幕：pick（選檔）/ start（path、lang、target、mode）/ cancel / open
                        action = str(body.get("action") or "")
                        if action == "pick":
                            return self._json(service.filesubs_pick())
                        if action == "start":
                            return self._json(service.filesubs_start(str(body.get("path") or "")[:1000], str(body.get("lang") or "")[:8],
                                                                     str(body.get("target") or "")[:8], str(body.get("mode") or "")[:8]))
                        if action == "cancel":
                            return self._json(service.filesubs_cancel())
                        if action == "open":
                            return self._json(service.filesubs_open())
                        return self._json({"ok": False, "error": "unknown"})
                    if route == "/api/image":       # 拖進來的圖片（data URL，介面先縮小）：讀字翻譯（2.17.0）
                        return self._json(service.image_translate(str(body.get("data") or "")))
                    if route == "/api/pin":         # 釘選句子：id、on
                        return self._json(service.pin_action(body.get("id"), bool(body.get("on", True))))
                    if route == "/api/marks":       # 精華標記：add / remove（id）/ clear（2.18.0）
                        return self._json(service.marks_action(str(body.get("action") or ""), int(body.get("id") or 0)))
                    if route == "/api/histexport":  # 歷史頁「匯出這一段」：id（時間軸那一段）、kind = txt / srt / md / docx；open = 打開資料夾
                        if body.get("open"):
                            return self._json({"ok": service.open_transcript("folder")})
                        return self._json(service.segment_export(str(body.get("id") or ""), str(body.get("kind") or "")))
                    if route == "/api/session":     # 這一場存成檔案：kind = md / docx / srt；open = 打開存好的資料夾
                        if body.get("open"):
                            return self._json({"ok": service.open_transcript("folder")})
                        return self._json(service.session_export(str(body.get("kind") or "")))
                    if route == "/api/speedpick":   # 重新測速、自動選語音設定
                        return self._json(service.speech_repick())
                    if route == "/api/keys":        # 快捷鍵一覽小卡
                        return self._json({"ok": True, "lines": service.show_keys()})
                    if route == "/api/profile":     # 遊戲專屬版面：save / remove / apply（exe 沒給 = 現在的遊戲）
                        return self._json(service.profile_action(str(body.get("action") or ""), str(body.get("exe") or "")))
                    if route == "/api/template":    # 常見遊戲範本：照開著的遊戲加一個聊天區
                        return self._json(service.template_apply())
                    if route == "/api/find_chat":   # 自動找聊天框
                        return self._json(service.find_chat())
                    if route == "/api/wall":        # 副螢幕字幕牆：open / close
                        return self._json(service.wall_action(str(body.get("action") or "")))
                    if route == "/api/story":       # 劇情書：export / clear（game）
                        return self._json(service.story_action(str(body.get("action") or ""), str(body.get("game") or "")))
                    if route == "/api/album":       # 框選翻譯相簿：list / remove（id）
                        return self._json(service.album_action(str(body.get("action") or ""), str(body.get("id") or "")))
                    if route == "/api/lessons/undo":      # 教過的句子退回上一版（2.15.0）
                        return self._json(service.lesson_undo(str(body.get("src") or ""), str(body.get("target") or "")))
                    if route == "/api/abbr":       # 縮寫提醒的回答：word、meaning（空的 = 不用，不再問）
                        return self._json(service.abbr_answer(str(body.get("word") or ""), str(body.get("meaning") or "")))
                    if route == "/api/corrections":      # 每週錯誤報告：report / clear
                        action = str(body.get("action") or "")
                        if action == "clear":
                            return self._json(service.corrections_clear())
                        return self._json(service.corrections_report())
                    if route == "/api/names":      # 名字建議的回答：name、keep（true = 加進不翻的字，false = 不是名字）
                        return self._json(service.name_answer(str(body.get("name") or ""), bool(body.get("keep"))))
                    if route == "/api/private":    # 隱私暫停：on
                        return self._json(service.set_private(bool(body.get("on"))))
                    if route == "/api/scenario":   # 內建模式（以前的情境卡）：name
                        return self._json(service.apply_scenario(str(body.get("name") or "")))
                    if route == "/api/mode":       # 主畫面的模式選單：action = apply / save / remove，name
                        return self._json(service.mode_action(str(body.get("action") or ""), str(body.get("name") or "")))
                    if route == "/api/run":        # 主畫面的大按鈕：on = 開始翻譯 / 停止
                        return self._json(service.run(bool(body.get("on"))))
                    if route == "/api/hint":       # 提示按了「知道了」：name
                        return self._json(service.hint_seen(str(body.get("name") or "")))
                    if route == "/api/quality":    # 翻譯自我檢查：start / stop
                        return self._json(service.quality_action(str(body.get("action") or "")))
                    if route == "/api/speak":      # 念出我的譯文：試聽、列出裝好的語音
                        if body.get("action") == "voices":
                            return self._json(service.speak_voices())
                        return self._json(service.speak_test())
                    if route == "/api/words":      # 單字本：add / remove / know / review / meaning
                        msg_id = body.get("id")
                        return self._json(service.word_action(str(body.get("action") or ""), str(body.get("w") or ""),
                                                              str(body.get("lang") or ""), str(body.get("meaning") or ""),
                                                              msg_id if isinstance(msg_id, int) else None, bool(body.get("remembered"))))
                    if route == "/api/tips":        # 看過「新」標記的設定頁：tab
                        return self._json(service.tip_seen(str(body.get("tab") or "")))
                    if route == "/api/recommend":   # 套用推薦的設定
                        return self._json(service.recommend_apply())
                    if route == "/api/profiles":    # 多份設定檔：action = save / apply / remove，name
                        return self._json(service.settings_profile(str(body.get("action") or ""), str(body.get("name") or "")))
                    if route == "/api/study":       # 學習工具（2.19.0）：quiz / explain / shadow / anki / sentence / say
                        act = str(body.get("action") or "")
                        msg_id = body.get("id") if isinstance(body.get("id"), int) else None
                        if act == "quiz":
                            return self._json(service.study_quiz(int(body.get("n") or 10) if str(body.get("n") or "10").isdigit() else 10))
                        if act == "explain":
                            return self._json(service.explain(msg_id))
                        if act == "shadow":
                            return self._json(service.shadow(str(body.get("audio") or ""), str(body.get("text") or ""), str(body.get("lang") or "")))
                        if act == "anki":
                            return self._json(service.anki_export())
                        if act == "say":
                            return self._json(service.practice_say(str(body.get("text") or ""), str(body.get("lang") or "")))
                        if act in ("save", "note", "remove"):
                            return self._json(service.sentence_action(act, msg_id, str(body.get("note") or ""), str(body.get("sid") or ""),
                                                                      str(body.get("text") or ""), str(body.get("lang") or "")))
                        return self._json({"ok": False, "error": "unknown"})
                    if route == "/api/recaps":      # 對話摘要：now（現在摘要）/ remove
                        if body.get("action") == "remove":
                            return self._json(service.recap_remove(str(body.get("id") or "")))
                        return self._json(service.recap_now())
                    if route == "/api/stream":      # 直播模式：複製給 OBS 的網址
                        return self._json(service.stream_action(str(body.get("action") or "")))
                    if route == "/api/copy":
                        return self._json({"ok": service.copy(int(body.get("id") or 0))})
                    if route == "/api/safe":      # 安全模式（2.21.0）：就用預設設定 / 換回之前的設定
                        return self._json(service.safe_action(bool(body.get("keep"))))
                    if route == "/api/settings":      # 設定的匯出、匯入、恢復預設、復原
                        if body.get("export"):
                            return self._json(service.settings_export())
                        if body.get("reset"):
                            return self._json(service.settings_reset())
                        if body.get("undo") or body.get("forget"):
                            return self._json(service.settings_undo(forget=bool(body.get("forget"))))
                        return self._json(service.settings_import(body.get("data")))
                    if route == "/api/report":      # 問題報告：先做出來給使用者看，他按了才存檔或複製；不會送到任何地方
                        if body.get("save"):
                            return self._json(service.report_save())
                        if body.get("copy"):
                            return self._json(service.report_copy())
                        return self._json(service.report_make(str(body.get("note") or ""), bool(body.get("settings", True)),
                                                              bool(body.get("log", True))))
                    if route == "/api/seen":      # 介面已經說過「更新好了」、或使用者按了「知道了」：不用再說
                        service.updated_from = ""
                        if body.get("whats_new"):
                            service.whats_new_seen()
                        return self._json({"ok": True})
                    if route == "/api/storage":      # 搬大檔案、取消、刪掉沒在用的、打開資料夾
                        if body.get("choose"):      # 跳出選資料夾的視窗，會等使用者選完
                            return self._json(service.storage_choose())
                        if body.get("back"):
                            return self._json(service.storage_move(back=True))
                        if body.get("move"):
                            return self._json(service.storage_move(str(body["move"])))
                        if body.get("cancel"):
                            return self._json(service.storage_cancel())
                        if body.get("remove"):
                            return self._json(service.storage_remove(str(body["remove"])))
                        if body.get("open"):
                            return self._json(service.storage_open())
                        if body.get("open_logs"):      # 出錯畫面：打開放紀錄檔的資料夾
                            return self._json(service.logs_open())
                        return self._json({"ok": False})
                    if route == "/api/help":      # 把給朋友的快速上手存成一個檔案
                        return self._json(service.help_friend(str(body.get("friend") or "")))
                    if route == "/api/usage":
                        return self._json(service.usage_clear() if body.get("clear") else {"ok": False})
                    if route == "/api/history":
                        if body.get("clear"):
                            return self._json(service.history_clear())
                        if body.get("export"):
                            return self._json(service.history_export(str(body.get("q") or "")))
                        return self._json({"ok": False})
                    if route == "/api/hotkeys":      # 設定頁在等使用者按新的組合：先停用，按完恢復
                        service.pause_hotkeys(bool(body.get("pause")))
                        return self._json({"ok": True, **service.hotkeys_state()})
                    if route == "/api/quick_input":      # 設定頁的「現在試試看」：跟按快速鍵叫出輸入框一樣
                        return self._json({"ok": service.quick_input()})
                    if route == "/api/clear":
                        service.clear_messages()
                        return self._json({"ok": True})
                    if route == "/api/record":
                        if "on" in body:
                            return self._json({"ok": True, **service.set_recording(bool(body.get("on")))})
                        if body.get("open"):
                            return self._json({"ok": service.open_transcript(str(body.get("open")))})
                        if body.get("choose"):
                            threading.Thread(target=service.choose_transcript_dir, daemon=True).start()
                            return self._json({"ok": True})
                        return self._json({"ok": True, **service.record_state()})
                    if route == "/api/exit":
                        self._json({"ok": True})
                        threading.Thread(target=service.on_quit, daemon=True).start()
                        return None
                    if route == "/api/chrome":
                        return self._json({"ok": service.set_chrome(str(body.get("caption")), str(body.get("text")), bool(body.get("dark")))})
                    if route == "/api/view":
                        service.set_view(str(body.get("view")))
                        return self._json({"ok": True})
                    if route == "/api/overlay":
                        if "edit" in body:
                            service.overlay.set_edit(bool(body.get("edit")))
                        if body.get("reset"):
                            service.overlay.reset_position()
                        if body.get("preset"):      # 一鍵版面：外觀和位置一起換
                            result = service.overlay.apply_preset(str(body.get("preset")))
                            return self._json({"ok": result is not None, **(result or {}), **service.overlay.state()})
                        if body.get("reset_look"):      # 恢復預設外觀（位置不動）
                            result = service.update_config({k: DEFAULTS[k] for k in OVERLAY_LOOK})
                            return self._json({"ok": True, **result, **service.overlay.state()})
                        if "rect" in body:      # 設定頁的螢幕圖上拖方框（final：放開了，這才存）
                            return self._json({**service.overlay.place(body.get("rect"), bool(body.get("final", True))),
                                               **{k: v for k, v in service.overlay.state().items() if k != "rect"}})
                        if "monitor" in body:      # 換一個螢幕顯示
                            return self._json({**service.overlay.choose_monitor(body.get("monitor")), "editing": service.overlay.editing})
                        if "layout_save" in body:      # 自己存的版面：存、套用、刪
                            return self._json(service.overlay.save_layout(body.get("layout_save")))
                        if "layout" in body:
                            return self._json(service.overlay.apply_layout(body.get("layout")))
                        if "layout_remove" in body:
                            return self._json(service.overlay.remove_layout(body.get("layout_remove")))
                        if body.get("test"):
                            threading.Thread(target=service.overlay.test, daemon=True).start()
                        return self._json({"ok": True, **service.overlay.state()})
                    if route == "/api/focus":
                        service.focus()
                        return self._json({"ok": True})
                    if route == "/api/update":
                        if body.get("rollback"):      # 回上一版
                            return self._json(service.rollback())
                        if body.get("unskip"):      # 退回之後不再問的那一版：恢復提示
                            return self._json(service.update_unskip())
                        service.update_choice(str(body.get("choice") or ""))
                        return self._json({"ok": True})
                    if route == "/api/retry":
                        threading.Thread(target=service._prepare, daemon=True).start()
                        return self._json({"ok": True})
                    if route == "/api/quit":
                        self._json({"ok": True})
                        threading.Thread(target=service.on_quit, daemon=True).start()
                        return None
                except Exception as ex:  # noqa: BLE001
                    service.log(f"api {route} failed: {ex!r}")
                    return self._json({"ok": False, "error": str(ex)}, 500)
                return self._json({"error": "not found"}, 404)

        return Handler


def ui_files() -> list[Path]:
    return sorted(p for p in UI_DIR.rglob("*") if p.is_file())
