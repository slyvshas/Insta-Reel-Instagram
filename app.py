import json
import os
import re
import tempfile
from pathlib import Path
from typing import Any

from flask import Flask, Response, jsonify, render_template, request, stream_with_context
from faster_whisper import WhisperModel
from yt_dlp import YoutubeDL

app = Flask(__name__)

INSTAGRAM_REEL_RE = re.compile(r"^https?://(www\.)?instagram\.com/(reel|p)/", re.IGNORECASE)

MODEL_NAME = os.getenv("WHISPER_MODEL", "base")
MODEL_DEVICE = os.getenv("WHISPER_DEVICE", "cpu")
MODEL_COMPUTE_TYPE = os.getenv("WHISPER_COMPUTE_TYPE", "int8")

_model: WhisperModel | None = None
_model_init_error: str | None = None


def get_model() -> WhisperModel:
    global _model
    global _model_init_error

    if _model is None and _model_init_error is None:
        try:
            _model = WhisperModel(
                MODEL_NAME,
                device=MODEL_DEVICE,
                compute_type=MODEL_COMPUTE_TYPE,
            )
        except Exception as exc:
            _model_init_error = f"Unable to load Whisper model '{MODEL_NAME}': {exc}"

    if _model is None:
        raise RuntimeError(_model_init_error or "Unknown model initialization error.")

    return _model


def download_reel_media(reel_url: str, tmp_dir: Path, cookies_path: str | None = None) -> Path:
    output_template = str(tmp_dir / "reel.%(ext)s")
    options: dict[str, Any] = {
        "outtmpl": output_template,
        "noplaylist": True,
        "quiet": True,
        "no_warnings": True,
        "format": "best",
        "restrictfilenames": True,
    }

    effective_cookies = cookies_path or os.getenv("INSTAGRAM_COOKIES")
    if effective_cookies:
        options["cookiefile"] = effective_cookies

    try:
        with YoutubeDL(options) as ydl:
            info = ydl.extract_info(reel_url, download=True)
            downloaded = Path(ydl.prepare_filename(info))
    except Exception as exc:
        raise RuntimeError(f"Could not download this Reel. {exc}") from exc

    if downloaded.exists():
        return downloaded

    matches = sorted(tmp_dir.glob("reel.*"))
    if not matches:
        raise RuntimeError("Download completed, but no media file was created.")

    return matches[0]


def transcribe_audio(media_path: Path) -> tuple[str, list[dict[str, Any]], str]:
    model = get_model()
    segments_iter, info = model.transcribe(str(media_path), vad_filter=True, beam_size=5)

    segment_data: list[dict[str, Any]] = []
    transcript_chunks: list[str] = []

    for segment in segments_iter:
        text = segment.text.strip()
        if not text:
            continue

        transcript_chunks.append(text)
        segment_data.append(
            {
                "start": round(segment.start, 2),
                "end": round(segment.end, 2),
                "text": text,
            }
        )

    transcript = " ".join(transcript_chunks).strip()
    return transcript, segment_data, info.language or "unknown"


@app.get("/")
def home() -> str:
    return render_template("index.html")


def _save_cookies_upload(tmp_dir: Path) -> str | None:
    """Save an uploaded cookies file to tmp_dir and return its path, or None."""
    uploaded = request.files.get("cookies")
    if not uploaded or not uploaded.filename:
        return None
    cookies_path = str(tmp_dir / "cookies.txt")
    uploaded.save(cookies_path)
    return cookies_path


@app.post("/api/transcript")
def create_transcript():
    reel_url = str(request.form.get("url", "")).strip()

    if not reel_url:
        return jsonify({"error": "Please paste an Instagram Reel URL."}), 400

    if not INSTAGRAM_REEL_RE.match(reel_url):
        return (
            jsonify(
                {
                    "error": "URL must be from instagram.com/reel/... or instagram.com/p/...",
                }
            ),
            400,
        )

    try:
        with tempfile.TemporaryDirectory(prefix="ig-reel-") as temp_name:
            temp_dir = Path(temp_name)
            cookies_path = _save_cookies_upload(temp_dir)
            media_path = download_reel_media(reel_url, temp_dir, cookies_path)
            transcript, segments, language = transcribe_audio(media_path)

        if not transcript:
            return jsonify({"error": "No speech was detected in this Reel."}), 422

        return jsonify(
            {
                "transcript": transcript,
                "language": language,
                "segments": segments,
            }
        )
    except RuntimeError as exc:
        return jsonify({"error": str(exc)}), 500
    except Exception as exc:
        return jsonify({"error": f"Unexpected server error: {exc}"}), 500


@app.post("/api/transcript/bulk")
def bulk_transcript():
    raw_urls = request.form.get("urls", "")
    urls = [u.strip() for u in raw_urls.split("\n") if u.strip()]

    if not urls:
        return jsonify({"error": "Provide a non-empty list of URLs."}), 400

    if len(urls) > 20:
        return jsonify({"error": "Maximum 20 URLs per batch."}), 400

    # Save cookies file once for the whole batch
    _cookies_tmp = tempfile.mkdtemp(prefix="ig-cookies-")
    _cookies_path: str | None = None
    uploaded = request.files.get("cookies")
    if uploaded and uploaded.filename:
        _cookies_path = str(Path(_cookies_tmp) / "cookies.txt")
        uploaded.save(_cookies_path)

    def generate():
        for i, url in enumerate(urls):
            if not INSTAGRAM_REEL_RE.match(url):
                yield json.dumps({"index": i, "url": url, "status": "error", "error": "Invalid Instagram URL."}) + "\n"
                continue
            try:
                with tempfile.TemporaryDirectory(prefix="ig-reel-") as temp_name:
                    temp_dir = Path(temp_name)
                    media_path = download_reel_media(url, temp_dir, _cookies_path)
                    transcript, segments, language = transcribe_audio(media_path)

                if not transcript:
                    yield json.dumps({"index": i, "url": url, "status": "error", "error": "No speech detected."}) + "\n"
                else:
                    yield json.dumps({"index": i, "url": url, "status": "ok", "transcript": transcript, "language": language, "segments": segments}) + "\n"
            except RuntimeError as exc:
                yield json.dumps({"index": i, "url": url, "status": "error", "error": str(exc)}) + "\n"
            except Exception as exc:
                yield json.dumps({"index": i, "url": url, "status": "error", "error": f"Unexpected error: {exc}"}) + "\n"

    return Response(stream_with_context(generate()), content_type="application/x-ndjson")


if __name__ == "__main__":
    port = int(os.getenv("PORT", "5000"))
    app.run(host="0.0.0.0", port=port, debug=True)
