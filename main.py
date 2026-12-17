"""MediaBox XP | Run with Python 3.10+ and open the printed local URL."""
import json
import os
import re
import secrets
import shutil
import subprocess
import tempfile
import threading
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit, parse_qs, quote, unquote

try:
    import deno
    import imageio_ffmpeg
    import yt_dlp
    from yt_dlp.utils import sanitize_filename
except ImportError:
    raise SystemExit('Install dependencies: python -m pip install -U "yt-dlp[default]" deno imageio-ffmpeg')

ROOT = Path(__file__).resolve().parent
DATA = ROOT / 'data'
DATA.mkdir(exist_ok=True)
FF = imageio_ffmpeg.get_ffmpeg_exe()
OPTIONS = dict(quiet=True, noprogress=True, no_warnings=True, noplaylist=True, socket_timeout=25,
               js_runtimes={'deno': {'path': str(deno.find_deno_bin())}},
               fixup='never', cachedir=False, color='never')
lock = threading.Lock()
current = {}
status = dict(busy=False, message='Ready', progress=0)


def canonical(raw):
    raw = raw.strip()
    u = urlsplit(raw if '://' in raw else 'https://' + raw)
    host = u.hostname or ''
    parts = u.path.strip('/').split('/')
    video = ''
    if host in ('youtu.be', 'www.youtu.be'):
        video = parts[0]
    elif host in ('youtube.com', 'www.youtube.com', 'm.youtube.com',
                  'music.youtube.com', 'www.youtube-nocookie.com'):
        if parts[0] == 'watch':
            video = parse_qs(u.query).get('v', [''])[0]
        elif len(parts) == 2 and parts[0] in ('shorts', 'embed', 'live', 'v'):
            video = parts[1]
    if u.scheme not in ('http', 'https') or not re.fullmatch(r'[\w-]{11}', video, re.ASCII):
        raise ValueError('Enter a YouTube video or Shorts link.')
    return 'https://www.youtube.com/watch?v=' + video


def estimate(f, seconds):
    return f.get('filesize') or f.get('filesize_approx') or (
        (f.get('tbr') or f.get('abr') or f.get('vbr') or 0) * seconds * 125)


def choices(info):
    # yt-dlp returns formats in ascending preference order.
    formats = [f for f in info['formats'] if not f.get('has_drm') and f.get('url')]
    audios = [f for f in formats if f.get('acodec') not in (None, 'none')]
    if not audios:
        raise ValueError('No playable audio was found.')
    audio = next((f for f in reversed(audios) if f.get('vcodec') == 'none'), audios[-1])
    seconds = info.get('duration') or 0
    groups = {}
    for f in formats:
        if f.get('vcodec') in (None, 'none') or not f.get('height'):
            continue
        w, h = f.get('width') or 0, f['height']
        fps = round(f.get('fps') or 0)
        dr = f.get('dynamic_range') or 'SDR'
        groups[w, h, fps, dr] = f
    rows, plans = [], {'mp3': [audio]}
    for w, h, fps, dr in sorted(groups, key=lambda x: ((x[0] or x[1])*x[1], x[2], x[3]!='SDR'), reverse=True):
        f = groups[w, h, fps, dr]
        streams = [f]
        if f.get('acodec') in (None, 'none'):
            streams.append(audio)
        sizes = [estimate(s, seconds) for s in streams]
        key = str(len(rows))
        plans[key] = streams
        rows.append(dict(key=key, quality=f'{min(w or h,h)}p' + (' HDR' if dr != 'SDR' else ''),
                         dimensions=f'{w} × {h}' if w else '—', fps=fps or '—',
                         size=round(sum(sizes)) if all(sizes) else None))
    return rows, plans


def inspect_url(raw):
    url = canonical(raw)
    with yt_dlp.YoutubeDL({**OPTIONS, 'format': 'bestvideo*/bestaudio'}) as ydl:
        info = ydl.extract_info(url, download=False)
    if info.get('is_live') or info.get('live_status') in ('is_upcoming', 'post_live'):
        raise ValueError('Please wait for the recording to become available.')
    rows, plans = choices(info)
    token = secrets.token_hex(12)
    current.update(token=token, info=info, plans=plans)
    return dict(token=token, title=info['title'], channel=info.get('uploader') or '',
                duration=info.get('duration') or 0, video=info['id'], rows=rows)


def media_files():
    return [p for p in DATA.iterdir() if p.suffix.lower() in ('.mp3', '.mp4')
            and not p.is_symlink() and p.is_file()]


def download(streams, info, ext):
    try:
        with tempfile.TemporaryDirectory(dir=DATA) as tmp:
            args = [FF, '-nostdin', '-loglevel', 'error', '-y']
            for i, stream in enumerate(streams):
                label = 'Downloading ' + ('audio' if i or ext == 'mp3' else 'video')

                def hook(d):
                    total = d.get('total_bytes') or d.get('total_bytes_estimate') or 0
                    part = min(1, (d.get('downloaded_bytes') or 0) / total) if total else 0
                    status.update(message=label, progress=int(90*(i+part)/len(streams)))

                path = Path(tmp) / f"source{i}.{stream['ext']}"
                opts = dict(OPTIONS, outtmpl=str(path).replace('%', '%%'), progress_hooks=[hook])
                with yt_dlp.YoutubeDL(opts) as ydl:
                    item = {**info, **stream}
                    for key in ('requested_formats', 'requested_downloads', 'formats', 'filepath', '_filename'):
                        item.pop(key, None)
                    ydl.process_info(item)
                if not path.is_file():
                    raise ValueError('Stream unavailable. Fetch the link again.')
                args.extend(['-i', str(path)])
            status.update(message='Encoding MP3' if ext == 'mp3' else 'Preparing MP4', progress=92)
            if ext == 'mp3':
                args += ['-map', '0:a:0', '-c:a', 'libmp3lame', '-b:a', '320k']
            else:
                args += ['-map', '0:v:0', '-map', f'{len(streams)-1}:a:0', '-c:v', 'copy',
                         '-c:a', 'copy', '-movflags', '+faststart']
            output = Path(tmp) / ('result.' + ext)
            result = subprocess.run(args + [str(output)], capture_output=True)
            if result.returncode:
                print(result.stderr.decode(errors='replace'))
                raise ValueError('FFmpeg could not process this stream. Check free space or try another quality.')
            title = sanitize_filename(info['title'], restricted=False)
            title = re.sub(r'[<>:"/\\|?*\x00-\x1f]', '_', title)[:100].strip(' .') or 'Media'
            base = f"{title} [{info['id']}]"
            dest = DATA / f'{base}.{ext}'
            n = 1
            while os.path.lexists(dest):
                n += 1
                dest = DATA / f'{base} ({n}).{ext}'
            output.rename(dest)
        status.update(message='Download complete', progress=100, saved=dest.name)
    except Exception as exc:
        status.update(message=error_text(exc), progress=0, error=True)
    finally:
        status['busy'] = False


def error_text(exc):
    print(exc)
    if isinstance(exc, (ValueError, yt_dlp.utils.DownloadError)):
        return str(exc)[:500]
    return 'Operation failed. Check your connection, available disk space and terminal output.'


def source_file(name):
    for path in media_files():
        if path.name == name:
            return path
    raise ValueError('File not found. Refresh Downloads and try again.')


def save_edit(body):
    source = source_file(body['source'])
    ext = source.suffix.lower()
    name = str(body['name']).strip()
    if name.lower().endswith(ext):
        name = name[:-4].strip()
    if (not name or name.startswith('.') or re.search(r'[<>:"/\\|?*\x00-\x1f]', name)
            or len(name.encode()) > 235):
        raise ValueError('Use a shorter file name without special characters or paths.')
    start, end, duration = (float(body[k]) for k in ('start', 'end', 'duration'))
    if not 0 <= start < end <= duration < 10**8:
        raise ValueError('Select a valid time range.')
    if body['mode'] == 'keep':
        parts = [(start, end)]
    elif body['mode'] == 'remove':
        parts = [(a, b) for a, b in [(0, start), (end, duration)] if b > a]
    else:
        raise ValueError('Choose a valid edit mode.')
    if not parts or any(b-a < .05 for a, b in parts):
        raise ValueError('Keep at least 0.05 seconds per segment.')

    with tempfile.TemporaryDirectory(dir=DATA) as tmp:
        result = Path(tmp) / ('clip' + ext)
        args = [FF, '-nostdin', '-loglevel', 'error', '-y']
        for a, b in parts:
            args += ['-ss', f'{a:.6f}', '-t', f'{b-a:.6f}', '-i', str(source)]
        if ext == '.mp4':
            probe = subprocess.run([FF, '-hide_banner', '-i', str(source)], capture_output=True)
            audio = b'Audio:' in probe.stderr
            if len(parts) == 2:
                inputs = '[0:v:0][0:a:0][1:v:0][1:a:0]' if audio else '[0:v:0][1:v:0]'
                args += ['-filter_complex', inputs + 'concat=n=2:v=1:a=' + str(int(audio))]
            else:
                args += ['-map', '0:v:0', '-map', '0:a:0?']
            args += ['-vf', 'pad=ceil(iw/2)*2:ceil(ih/2)*2'] if len(parts) == 1 else []
            args += ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-pix_fmt', 'yuv420p',
                     '-c:a', 'aac', '-b:a', '256k', '-movflags', '+faststart']
        else:
            if len(parts) == 2:
                args += ['-filter_complex', '[0:a:0][1:a:0]concat=n=2:v=0:a=1']
            else:
                args += ['-map', '0:a:0']
            args += ['-vn', '-c:a', 'libmp3lame', '-b:a', '320k']
        run = subprocess.run(args + [str(result)], capture_output=True)
        if run.returncode or not result.stat().st_size:
            print(run.stderr.decode(errors='replace'))
            raise ValueError('Could not export this selection. Check disk space and the source file.')
        # Publish only a complete file. Never replace an existing download.
        dest = DATA / (name + ext)
        index = 1
        while os.path.lexists(dest):
            index += 1
            dest = DATA / f'{name} ({index}){ext}'
        result.rename(dest)
    return dict(saved=dest.name)


def api(route, body):
    if route == '/edit':
        return save_edit(body)
    if route == '/inspect':
        return inspect_url(body.get('url', ''))
    if route == '/download':
        if not current or body.get('token') != current['token']:
            raise ValueError('Fetch the video again before downloading.')
        key = body.get('key')
        streams = current['plans'][key]
        status.update(busy=True, progress=0, message='Starting download', saved=None, error=False)
        threading.Thread(target=download, args=(streams, current['info'], 'mp3' if key == 'mp3' else 'mp4'),
                         daemon=True).start()
        return dict(started=True)
    if route == '/clear':
        files = media_files()
        if sorted(body['names']) != sorted(p.name for p in files):
            raise ValueError('The folder changed. Review the list and try again.')
        for p in files:
            p.unlink()
        status.update(saved=None, progress=0, message='Folder cleared', error=False)
        return {}
    raise ValueError('Invalid request.')


class Handler(BaseHTTPRequestHandler):
    def send(self, value, code=200, mime='application/json', filename=None):
        data = json.dumps(value).encode() if mime == 'application/json' else value
        self.send_response(code)
        self.send_header('Content-Type', mime)
        self.send_header('Cache-Control', 'no-store')
        self.send_header('X-Content-Type-Options', 'nosniff')
        self.send_header('Content-Security-Policy', "default-src 'self'; img-src 'self' https://i.ytimg.com; frame-ancestors 'none'; style-src 'self' 'unsafe-inline'")
        if filename:
            self.send_header('Content-Disposition', "attachment; filename*=UTF-8''" + quote(filename))
        self.send_header('Content-Length', str(len(data) if not filename else os.fstat(data.fileno()).st_size))
        self.end_headers()
        if filename:
            shutil.copyfileobj(data, self.wfile)
        else:
            self.wfile.write(data)

    def valid_host(self):
        return self.headers.get('Host') == f'127.0.0.1:{self.server.server_port}'

    def preview(self, path):
        # Single byte ranges allow the browser to seek without loading the entire file.
        with path.open('rb') as src:
            length = os.fstat(src.fileno()).st_size
            start, end = 0, length-1
            match = re.fullmatch(r'bytes=(\d*)-(\d*)', self.headers.get('Range', ''))
            if match:
                left, right = match.groups()
                if left:
                    start = int(left)
                    if right:
                        end = min(end, int(right))
                else:
                    start = max(0, length-int(right or 0))
            if start > end:
                self.send_response(416)
                self.send_header('Content-Range', f'bytes */{length}')
                self.end_headers()
                return
            self.send_response(206 if match else 200)
            if match:
                self.send_header('Content-Range', f'bytes {start}-{end}/{length}')
            self.send_header('Accept-Ranges', 'bytes')
            self.send_header('Content-Type', 'audio/mpeg' if path.suffix.lower()=='.mp3' else 'video/mp4')
            self.send_header('Cache-Control', 'no-store')
            remaining = end-start+1
            self.send_header('Content-Length', str(remaining))
            self.end_headers()
            src.seek(start)
            try:
                while remaining:
                    block = src.read(min(remaining, 256*1024))
                    if not block:
                        break
                    self.wfile.write(block)
                    remaining -= len(block)
            except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
                pass

    def do_GET(self):
        if not self.valid_host():
            return self.send({}, 403)
        if self.path in ('/', '/script.js', '/styles.css'):
            name = 'index.html' if self.path == '/' else self.path[1:]
            return self.send((ROOT/'web'/name).read_bytes(), mime={'index.html':'text/html','script.js':'text/javascript','styles.css':'text/css'}[name]+'; charset=utf-8')
        if self.path == '/status':
            return self.send(status.copy())
        if self.path == '/files':
            files = sorted(media_files(), key=lambda p:p.stat().st_mtime, reverse=True)
            return self.send(dict(files=[dict(name=p.name, size=p.stat().st_size) for p in files]))
        if self.path.startswith('/preview/'):
            try:
                return self.preview(source_file(unquote(self.path[9:])))
            except (ValueError, FileNotFoundError):
                return self.send({}, 404)
        if self.path.startswith('/file/'):
            for p in media_files():
                if p.name == unquote(self.path[6:]):
                    with p.open('rb') as src:
                        return self.send(src, mime='application/octet-stream', filename=p.name)
        self.send({}, 404)

    def do_POST(self):
        if (not self.valid_host() or self.headers.get('Origin') != 'http://' + self.headers['Host']
                or self.headers.get('Content-Type') != 'application/json'):
            return self.send({}, 403)
        try:
            length = int(self.headers['Content-Length'])
            if not 0 < length <= 2_000_000:
                raise ValueError('Invalid request size.')
            body = json.loads(self.rfile.read(length))
            with lock:
                if status['busy']:
                    raise ValueError('Please wait for the current download.')
                result = api(self.path, body)
        except Exception as exc:
            return self.send(dict(error=error_text(exc)), 400)
        self.send(result)


if __name__ == '__main__':
    with ThreadingHTTPServer(('127.0.0.1', 0), Handler) as server:
        url = f'http://127.0.0.1:{server.server_port}/'
        print(f'MediaBox XP   {url}\nSave folder: {DATA}\nPress Ctrl+C to exit.')
        webbrowser.open(url)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass
