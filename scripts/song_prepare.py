"""Optional pronunciation and TextGrid decoding in the local alignment environment."""
import json
from pathlib import Path
import sys

from render_round import alignment_result, write


def main(work, task):
    if task == 'align':
        write(work/'timing.json', alignment_result(work/'vocal/generated.wav'))
        return
    from pypinyin import lazy_pinyin, Style
    request = json.loads((work/'lyrics.json').read_text('utf8'))
    # Keep authored readings for untouched lines, including polyphonic words.
    for line in request['lines']:
        if 'pinyin' not in line:
            readings = lazy_pinyin(line['text'], style=Style.TONE3, neutral_tone_with_five=True)
            line['pinyin'] = ' '.join(readings)
    write(work/'pronounced.json', request)


if __name__ == '__main__':
    main(Path(sys.argv[1]), sys.argv[2])
