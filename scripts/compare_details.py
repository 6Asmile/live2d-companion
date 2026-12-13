"""Join matching close-up render runs into self-contained side-by-side H.264 clips.

Run check_detail.py --frames for each input first. FFmpeg and ffprobe must be
available on PATH. This never downloads artwork or contacts a model service.
"""
import argparse
import json
from pathlib import Path
import subprocess

ROOT = Path(__file__).resolve().parents[1]


def read(path):
    return json.loads(path.read_text(encoding='utf8'))


def encode(before, after, folder, name):
    a, b = [read(d / (name + '.json')) for d in (before, after)]
    if a['events'] != b['events'] or a['crop'] != b['crop']:
        raise ValueError(f'{name} has mismatched camera or input')
    if [r['t'] for r in a['rows']] != [r['t'] for r in b['rows']]:
        raise ValueError(f'{name} has mismatched clocks')
    count = (len(a['rows']) + 1) // 2
    duration = count / 30
    args = ['ffmpeg', '-hide_banner', '-nostdin', '-v', 'error', '-y']
    for d in (before, after):
        frames = d / 'frames' / name
        if not all((frames / f'{i:04}.jpg').is_file() for i in range(count)):
            raise ValueError(f'{frames} has missing frames')
        args.extend(['-framerate', '30', '-start_number', '0', '-i', str(frames / '%04d.jpg')])
    audio = name in ('voice', 'demo')
    if audio:
        args.extend(['-i', str(ROOT / 'viewer/assets/asuna/demo.wav')])
    # Browser JPEG captures are full-range BT.601. An unqualified MP4 may
    # be decoded at limited range, clipping skin highlights and shadow tones.
    filters = ('[0:v][1:v]hstack=inputs=2:shortest=1,'
               'scale=iw:ih:in_range=full:out_range=limited:in_color_matrix=bt601:out_color_matrix=bt709,'
               'format=yuv420p,setparams=range=limited:color_primaries=bt709:color_trc=bt709:colorspace=bt709[v]')
    args.extend(['-filter_complex', filters, '-map', '[v]'])
    if audio:
        args.extend(['-map', '2:a:0', '-c:a', 'aac', '-b:a', '128k'])
        if name == 'voice':
            args.extend(['-af', f'afade=t=out:st={duration-.07:.4f}:d=0.07'])
    else:
        args.append('-an')
    dest = folder / (name + '.mp4')
    args.extend(['-t', f'{duration:.7f}', '-c:v', 'libx264', '-preset', 'fast',
                 '-threads', '4', '-pix_fmt', 'yuv420p', '-crf', '16', '-movflags',
                 '+faststart', str(dest)])
    subprocess.run(args, check=True)
    streams = json.loads(subprocess.check_output([
        'ffprobe', '-v', 'error', '-show_entries',
        'stream=codec_name,codec_type,width,height,nb_frames,duration,r_frame_rate,color_space,color_range,pix_fmt',
        '-of', 'json', str(dest)
    ]))['streams']
    video = next(s for s in streams if s['codec_type'] == 'video')
    assert video['width'] == 4 * a['crop']['w'] and video['height'] == 2 * a['crop']['h']
    assert int(video['nb_frames']) == count and video['r_frame_rate'] == '30/1'
    assert video['codec_name'] == 'h264' and abs(float(video['duration']) - duration) < .002
    assert video['color_space'] == 'bt709' and video['color_range'] == 'tv'
    assert video['pix_fmt'] == 'yuv420p'
    assert len(streams) == 1 + int(audio)
    if audio:
        sound = next(s for s in streams if s['codec_type'] == 'audio')
        assert abs(float(sound['duration']) - duration) < .055
    print(name, count, 'frames', 'with sound' if audio else '', flush=True)
    return streams


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--before', type=Path, required=True)
    ap.add_argument('--after', type=Path, required=True)
    ap.add_argument('--out', type=Path, required=True)
    args = ap.parse_args()
    args.out.mkdir(parents=True, exist_ok=True)
    names = sorted(p.name for p in (args.after / 'frames').iterdir() if p.is_dir())
    if not names:
        ap.error('check_detail.py --frames is required for both runs')
    catalog = {k: encode(args.before, args.after, args.out, k) for k in names}
    (args.out / 'streams.json').write_text(json.dumps(catalog, indent=2), encoding='utf8')


if __name__ == '__main__':
    main()
