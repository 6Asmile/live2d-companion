"""Render a public-domain diagnostic vocal for the daily stage, offline.

Source: J.-B. Weckerlin, 1870, p. 85, Frère Jacques, first voice, bars 1–16.
https://fr.wikisource.org/wiki/Fr%C3%A8re_Jacques_(Weckerlin_1870)
Single voice in F, 2/4, quarter = 100. The text is replaced with 'la'.
The reference must be the synthetic spoken test line produced by verify_role.py.
"""
from pathlib import Path
import argparse
import json
import math
import os
import shutil
import subprocess
import sys
import wave

TONES = 'wei1 feng1 qing1 qing1 chui1 guo4 tian1 bian1 de5 yun2 ye3 man4 man4 san4 kai1 le5'.split()
# MIDI pitch and eighth notes. 0 is a rest.
ROUND = ([(65,2),(67,2),(69,2),(65,2)]*2 + [(69,2),(70,2),(72,4)]*2 +
         [(72,1),(74,1),(72,1),(70,1),(69,2),(65,2)]*2 + [(65,2),(60,2),(65,2),(0,2)]*2)


def metadata(notes):
    names, pitches, lengths = zip(*notes)
    return [dict(time=[0, sum(lengths)], phoneme=' '.join(names),
                 duration=' '.join(str(x/1000) for x in lengths),
                 note_pitch=' '.join(map(str, pitches)), note_type=' '.join('1' if not i else '2' for i in pitches))]


def score():
    return metadata([('zh_la1' if midi else '<SP>', midi, 300*n) for midi,n in ROUND])


def prompt(words, wav):
    import numpy as np
    from scipy.signal import correlate
    import soundfile as sf
    x, rate = sf.read(wav, dtype='float32')
    notes, cursor = [], 0
    if len(words) != len(TONES):
        raise ValueError('the test reference transcript must match the reference audio')
    for (begin,end,word), tone in zip(words,TONES):
        if tone[:-1] != word:
            raise ValueError('unexpected reference syllable')
        if begin-cursor > 40:
            notes.append(('<SP>',0,begin-cursor))
            cursor=begin
        # Speak-to-sing reference pitch only. The score itself is fixed.
        mid = (begin+end)*rate//2000
        chunk = x[max(0,mid-rate//30):mid+rate//30]
        r = correlate(chunk,chunk,mode='full',method='fft')[len(chunk)-1:]
        lo, hi = rate//405, rate//125
        lag = int(np.argmax(r[lo:hi]))+lo
        midi = round(69+12*math.log2(rate/lag/440))
        notes.append(('zh_'+tone, midi, max(1,end-cursor)))
        cursor=end
    left = round(1000*len(x)/rate)-cursor
    if left>0:
        notes.append(('<SP>',0,left))
    return metadata(notes)


def alignment_command(root, path, text):
    folder = path.parent
    path.with_suffix('.lab').write_text(text, encoding='utf8')
    ckpt = next((root/'SOFA'/'chinese').rglob('*.ckpt'))
    # Modern torchaudio requires a separate FFmpeg build. Use SOFA's
    # built-in librosa reader for our mono test WAVs on Windows.
    launch = ("import runpy,importlib;"
              "importlib.import_module('modules.utils.load_wav').installed_torchaudio=False;"
              "runpy.run_path('infer.py',run_name='__main__')")
    return ['-B','-c',launch,'-c',str(ckpt),'-f',str(folder),'-of','textgrid','--ap_detector','None','-sc']


def align(root, path, text):
    subprocess.run([sys.executable,*alignment_command(root,path,text)],cwd=root/'SOFA',check=True,timeout=420)
    return alignment_result(path)


def alignment_result(path):
    import textgrid
    grid = textgrid.TextGrid.fromFile(str(path.parent/'TextGrid'/(path.stem+'.TextGrid')))
    def marks(tier):
        return [(round(w.minTime*1000),round(w.maxTime*1000),w.mark) for w in grid.getFirst(tier)
                if w.mark and w.mark not in ('AP','SP','sil')]
    return marks('words'), marks('phones')


def write(file, data):
    file.write_text(json.dumps(data,ensure_ascii=False,indent=2), encoding='utf8')


def render(root, out, device, reference):
    if not reference.is_file():
        raise FileNotFoundError('Run verify_role.py qwen --make-reference first.')
    if device == 'cpu':
        # The alignment trainer otherwise selects its own accelerator.
        os.environ['CUDA_VISIBLE_DEVICES'] = '-1'
    ref = out/'prompt'/'reference.wav'
    song = out/'vocal'/'generated.wav'
    for file in (ref,song):
        file.parent.mkdir(parents=True,exist_ok=True)
    shutil.copyfile(reference,ref)
    words, _ = align(root,ref,' '.join(k[:-1] for k in TONES))
    write(out/'prompt.json',prompt(words,ref))
    write(out/'score.json',score())
    py = root/'soul'/('Scripts/python.exe' if os.name=='nt' else 'bin/python')
    subprocess.run([str(py),'-B','-m','cli.inference','--control','score','--device',device,
                    '--model_path',str(root/'weights/soul/model.pt'),'--save_dir',str(song.parent),
                    '--prompt_wav_path',str(ref),'--prompt_metadata_path',str(out/'prompt.json'),
                    '--target_metadata_path',str(out/'score.json'),*(['--fp16'] if device=='cuda' else [])],
                   cwd=root/'SoulX',check=True,timeout=1200)
    words, phones = align(root,song,' '.join('la' for pitch,_ in ROUND if pitch))
    if len(words)!=32:
        raise ValueError('unexpected number of syllables')
    cues = []
    for start,end,name in phones:
        if end<=start or end>19200 or (cues and start<cues[-1]['end']):
            raise ValueError('invalid SOFA timing')
        if name=='a':
            cues.append(dict(start=start,end=end,open=.79,shape=.14))
        elif name=='l':
            cues.append(dict(start=start,end=end,open=.19,shape=.18))
    if sum(c['open']>.5 for c in cues)!=32:
        raise ValueError('check phoneme alignment')
    with wave.open(str(song)) as reader:
        if reader.getframerate()!=24000 or reader.getnframes()!=460800:
            raise ValueError('invalid vocal duration')
    write(out/'phones.json',phones)
    write(out/'round.json',cues)
    shutil.copyfile(song,out/'round.wav')
    print('SoulX-Singer + SOFA: 32 syllables, 19.2 seconds')


if __name__=='__main__':
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--root',type=Path,required=True)
    ap.add_argument('--out',type=Path,required=True)
    ap.add_argument('--reference',type=Path,required=True)
    ap.add_argument('--device',choices=['cpu','cuda'],default='cpu')
    args=ap.parse_args()
    render(args.root.resolve(),args.out.resolve(),args.device,args.reference.resolve())
