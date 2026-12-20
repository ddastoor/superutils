"""yt-dlp's own reading of the YouTube Clip tab's commands (tests/unit/ytcmds.test.mjs).

Reads a JSON list of yt-dlp argument lists on stdin and answers, for each, what yt-dlp makes of it — with yt-dlp itself
(`pip install yt-dlp`), offline: its option parser and checks (parse_options), the file name its output template gives
(prepare_filename, and the chapter template's), the stretches --download-sections asks for, the formats its format
sorter and selector choose from a list shaped like YouTube's, the subtitle file names, the match filter's verdicts, and
the post-processors the options turn on. Nothing is downloaded and no site is asked.
Run with the Python that has yt-dlp: python3 -I tests/lib/ytdlp_check.py < job.json
"""
import json, os, sys, tempfile

try:
    import yt_dlp
    from yt_dlp import YoutubeDL, parse_options
    from yt_dlp.utils import subtitles_filename
except ImportError:
    print(json.dumps({'missing': True}))
    sys.exit(0)


def formats():
    out = []
    def v(fid, ext, vcodec, h, tbr):
        out.append(dict(format_id=str(fid), ext=ext, vcodec=vcodec, acodec='none', height=h, width=h * 16 // 9, fps=30, tbr=tbr,
                        url=f'https://x/{fid}', protocol='https', video_ext=ext, audio_ext='none'))
    def a(fid, ext, acodec, abr):
        out.append(dict(format_id=str(fid), ext=ext, vcodec='none', acodec=acodec, abr=abr, tbr=abr, asr=48000 if acodec == 'opus' else 44100,
                        url=f'https://x/{fid}', protocol='https', video_ext='none', audio_ext=ext))
    # YouTube's usual set: H.264 (avc1) MP4 up to 1080p, VP9 WebM and AV1 MP4 up to 2160p, AAC (m4a) and Opus (webm)
    v(160, 'mp4', 'avc1.4d400c', 144, 100); v(134, 'mp4', 'avc1.4d401e', 360, 600); v(136, 'mp4', 'avc1.4d401f', 720, 1500); v(137, 'mp4', 'avc1.640028', 1080, 3000)
    v(247, 'webm', 'vp9', 720, 1200); v(248, 'webm', 'vp9', 1080, 2500); v(271, 'webm', 'vp9', 1440, 6000); v(313, 'webm', 'vp9', 2160, 12000)
    v(398, 'mp4', 'av01.0.05M.08', 720, 900); v(399, 'mp4', 'av01.0.08M.08', 1080, 1800); v(400, 'mp4', 'av01.0.12M.08', 1440, 4000); v(401, 'mp4', 'av01.0.12M.08', 2160, 8000)
    a(139, 'm4a', 'mp4a.40.5', 48); a(140, 'm4a', 'mp4a.40.2', 129); a(249, 'webm', 'opus', 50); a(251, 'webm', 'opus', 135)
    out.append(dict(format_id='18', ext='mp4', vcodec='avc1.42001E', acodec='mp4a.40.2', height=360, width=640, fps=30, tbr=500, url='https://x/18', protocol='https'))
    return out


INFO = dict(id='dQw4w9WgXcQ', title='Test Video', extractor='youtube', extractor_key='Youtube', webpage_url='https://www.youtube.com/watch?v=dQw4w9WgXcQ',
            duration=3725.5, uploader='Some Channel', channel='Some Channel', upload_date='20261102',
            playlist='My List', playlist_title='My List', playlist_id='PLx', playlist_index=7, playlist_count=10, __last_playlist_index=10,
            chapters=[dict(start_time=0, end_time=100, title='Intro'), dict(start_time=100, end_time=3725.5, title='Main bit')])


def check(args):
    r = {'ok': False}
    try:
        _, opts, urls, ydl_opts = parse_options(list(args))
    except SystemExit as e:
        r['error'] = f'exit {e.code}'
        return r
    except Exception as e:  # yt-dlp's own refusal of an option
        r['error'] = f'{type(e).__name__}: {e}'
        return r
    r['ok'] = True
    r['urls'] = urls
    # no post-processor runs here (SponsorBlock's would ask its server); what they are is read from ydl_opts above
    o = dict(ydl_opts, quiet=True, no_warnings=True, simulate=True, skip_download=True, postprocessors=[])
    o.pop('download_archive', None)
    o.pop('cookiesfrombrowser', None)
    for k in ('playlist_items', 'extractor_args', 'download_archive', 'sponsorblock_remove', 'sponsorblock_mark', 'writesubtitles', 'writeautomaticsub',
              'subtitleslangs', 'skip_download', 'writethumbnail', 'write_all_thumbnails', 'writedescription', 'writeinfojson', 'getcomments', 'listformats',
              'listsubtitles', 'force_keyframes_at_cuts', 'merge_output_format', 'format', 'format_sort', 'extract_flat'):
        if ydl_opts.get(k) not in (None, False, [], {}):
            v = ydl_opts[k]
            r[k] = sorted(v) if isinstance(v, (set, frozenset)) else v
    if ydl_opts.get('cookiesfrombrowser'):
        r['cookies'] = ydl_opts['cookiesfrombrowser'][0]
    r['outtmpl'] = ydl_opts.get('outtmpl') or {}
    def plain(v):
        return sorted(v) if isinstance(v, (set, frozenset)) else v
    r['pp'] = [{k: plain(v) for k, v in p.items() if isinstance(v, (str, int, float, bool, list, set, frozenset, type(None)))}
               for p in ydl_opts.get('postprocessors') or [] if p.get('key') != 'FFmpegConcat']
    if ydl_opts.get('forceprint'):
        r['print'] = {k: list(v) for k, v in ydl_opts['forceprint'].items()}
    info = dict(INFO, formats=formats())
    with YoutubeDL(o) as ydl:
        if ydl_opts.get('download_ranges'):
            rr = [{k: (None if v == float('inf') else v) for k, v in x.items()} for x in ydl_opts['download_ranges'](info, ydl)]
            if rr != [{}]:  # [{}]: the whole video
                r['ranges'] = rr
        if ydl_opts.get('match_filter'):
            mf = ydl_opts['match_filter']
            def verdict(d, incomplete=False):  # None = kept; a breaking filter that fails raises RejectedVideoReached (yt-dlp stops)
                try:
                    return 'kept' if mf(dict(INFO, upload_date=d) if d else {k: v for k, v in INFO.items() if k != 'upload_date'}, incomplete=incomplete) is None else 'skipped'
                except Exception as e:
                    return type(e).__name__
            r['match'] = {d: verdict(d) for d in ('20261031', '20261101', '20261102')}
            r['match']['incomplete'] = verdict('', True)   # a flat playlist's entry without its date yet: not stopped
        media = not (ydl_opts.get('skip_download') or ydl_opts.get('listformats') or ydl_opts.get('listsubtitles') or ydl_opts.get('forceprint'))
        if media:
            res = ydl.process_ie_result(info, download=False)
            r['formats'] = [f['format_id'] for f in (res.get('requested_formats') or [res])]
            r['filename'] = ydl.prepare_filename(res)
        else:
            r['filename'] = ydl.prepare_filename(dict(info, ext='mp4'))
        if ydl_opts.get('split_chapters') or 'chapter' in (ydl_opts.get('outtmpl') or {}):
            r['chapter'] = ydl.prepare_filename(dict(info, ext='mp4', section_number=2, section_title='Main bit', section_start=100, section_end=3725.5), 'chapter')
        if ydl_opts.get('writesubtitles') or ydl_opts.get('writeautomaticsub'):
            fmt = next((p.get('format') for p in ydl_opts.get('postprocessors') or [] if p.get('key') == 'FFmpegSubtitlesConvertor'), None) or 'vtt'
            langs = [x for x in (ydl_opts.get('subtitleslangs') or ['en']) if x != 'all' and not any(c in x for c in '*.,|')]
            r['subs'] = [subtitles_filename(ydl.prepare_filename(dict(info, ext='mp4')), lang, fmt, 'mp4') for lang in langs]
    return r


def main():
    # stdin: {"cmds": [[arg, ...], ...], "files": {"links.txt": "..."}} — the files are written first (-a links.txt is
    # read while the options are parsed); every command is read in an empty folder of its own
    job = json.load(sys.stdin)
    out = []
    for args in job['cmds']:
        with tempfile.TemporaryDirectory() as d:
            os.chdir(d)
            for name, text in (job.get('files') or {}).items():
                with open(name, 'w', encoding='utf-8') as f:
                    f.write(text)
            out.append(check(args))
    print(json.dumps({'version': yt_dlp.version.__version__, 'results': out}, default=str))


main()
