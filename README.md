# Instagram Reel Transcript Site (Open Source)

A small Flask web app where a user pastes an Instagram Reel URL and gets a transcript.

## Stack

- Flask (web server)
- yt-dlp Python library (download reel media)
- faster-whisper (speech-to-text)

All tools are open source.

## 1) Install Python dependencies

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
```

## 2) Run

```bash
python app.py
```

Then open http://localhost:5000

## Optional environment variables

- `WHISPER_MODEL` (default: `base`)
- `WHISPER_DEVICE` (default: `cpu`)
- `WHISPER_COMPUTE_TYPE` (default: `int8`)
- `INSTAGRAM_COOKIES` path to a Netscape cookies file for login-gated reels

Example:

```bash
export WHISPER_MODEL=small
export INSTAGRAM_COOKIES=/path/to/instagram-cookies.txt
python app.py
```

## Notes

- Public reels are most likely to work without cookies.
- Some reels cannot be downloaded due to Instagram restrictions.
- First transcription run can take longer while the Whisper model is downloaded.
- ffmpeg is optional for this app, but can still help yt-dlp in edge cases.
