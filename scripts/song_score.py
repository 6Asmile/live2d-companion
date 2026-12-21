"""Compile a monophonic Mandarin score for SoulX and SOFA (no model imports)."""
from dataclasses import dataclass
import re

from render_round import metadata


@dataclass(frozen=True)
class Syllable:
    line: int
    text: str
    sound: str
    pitch: int
    start: int
    end: int


def compile_score(data, phones, dictionary, *, validate_only=False):
    if not isinstance(data, dict):
        raise ValueError('请提供曲谱对象')
    title, bpm, lines = (data.get(k) for k in ('title', 'bpm', 'lines'))
    if not isinstance(title, str) or not title.strip() or len(title) > 40:
        raise ValueError('曲名应在 1 到 40 字之间')
    if type(bpm) is not int or not 50 <= bpm <= 160:
        raise ValueError('速度应为 50 到 160 之间的整数')
    if not isinstance(lines, list) or not 1 <= len(lines) <= 16:
        raise ValueError('曲谱需要 1 到 16 行')
    notes, words = [], []
    tick = 0

    def stamp(t):
        return round(t * 30000 / bpm)

    for index, line in enumerate(lines):
        if not isinstance(line, dict):
            raise ValueError('每行需要歌词和音符')
        text, pinyin, pitches, lengths = (line.get(k) for k in ('text', 'pinyin', 'midi', 'eighths'))
        if validate_only and 'pinyin' not in line and isinstance(text, str):
            sounds = [None]*len(text)
        else:
            sounds = pinyin.split() if isinstance(pinyin, str) else []
        if (not isinstance(text, str) or not re.fullmatch(r'[一-鿿]{1,14}', text) or
                not isinstance(pitches, list) or not isinstance(lengths, list) or
                not len(text) == len(sounds) == len(pitches) == len(lengths)):
            raise ValueError(f'第 {index+1} 行请将 1 到 14 个汉字与拼音、音高、时值逐字对应')
        for char, sound, pitch, n in zip(text, sounds, pitches, lengths):
            if sound is not None and (not re.fullmatch('[a-z]+[1-5]', sound)
                                      or 'zh_'+sound not in phones or sound[:-1] not in dictionary):
                raise ValueError(f'{char} 的拼音不在两个模型的共同词表内')
            if type(pitch) is not int or not 45 <= pitch <= 84 or type(n) is not int or not 1 <= n <= 12:
                raise ValueError('MIDI 音高应在 45 到 84 之间，时值为 1 到 12 个八分音符')
            start, stop = stamp(tick), stamp(tick+n)
            if not validate_only:
                notes.append(('zh_'+sound, pitch, stop-start))
                words.append(Syllable(index, char, sound[:-1], pitch, start, stop))
            tick += n
        rest = line.get('rest', 0)
        if type(rest) is not int or not 0 <= rest <= 8:
            raise ValueError('句末休止为 0 到 8 个八分音符')
        if rest:
            notes.append(('<SP>', 0, stamp(tick+rest)-stamp(tick)))
            tick += rest
    if not 1000 <= stamp(tick) <= 28000:
        raise ValueError('每段时长应在 1 到 28 秒之间')
    if not validate_only:
        return metadata(notes), words

# The rig uses negative shapes for lip rounding and positive for spreading.
# Consonant closures matter even when the energy of the next vowel is high.
def articulation(phone):
    if phone in {'b', 'p', 'm'}:
        return 0, 0
    if phone in {'f', 'v0'}:
        return .09, .2
    if phone in {'zh', 'ch', 'sh', 'r', 'j', 'q', 'x', 'z', 'c', 's', 't', 'd', 'g', 'k',
                 'h', 'y', 'w', 'l', 'n'}:
        return .19, -.48 if phone in {'w','sh','zh','ch'} else .32
    if phone in {'i','in','ing','ir','i0'}:
        return .36, .85
    if phone in {'o','ou','u','uo','ong','iong','v','vn','un','ui','iu'}:
        return .48, -.86
    if 'a' in phone:
        return .83, -.32 if phone.startswith('u') or phone.endswith('o') else .09
    return .59, .46


def performance(data, words, duration, aligned, phones):
    def checked(rows):
        previous = 0
        for start, end, sound in rows:
            if not previous <= start < end <= duration:
                raise ValueError('对齐时间超出音频范围')
            previous = end
            yield start, end, sound

    if not phones or [r[2] for r in aligned] != [w.sound for w in words]:
        raise ValueError('对齐后的音节与曲谱不匹配')
    lyrics = []
    for word, (start, end, _) in zip(words, checked(aligned)):
        lyrics.append(dict(line=word.line, text=word.text, start=start, end=end, pitch=word.pitch))
    cues = []
    for start, end, phone in checked(phones):
        aperture, shape = articulation(phone)
        # Animate the ending glide of long vowels without an extra jaw closure.
        if end-start >= 180 and phone in ('ao','iao','ai','ei','uai','ou','iu','ui'):
            split = start+round((end-start)*.68)
            cues.append(dict(start=start, end=split, open=aperture, shape=shape))
            start = split
            aperture, shape = (.39, .84) if phone.endswith('i') else (.4, -.82)
        cues.append(dict(start=start, end=end, open=aperture, shape=shape))
    return dict(title=data['title'], bpm=data['bpm'], duration=duration, words=lyrics, marks=cues)
