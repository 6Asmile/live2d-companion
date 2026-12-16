"""Generate the runtime allowlist and the matching local PNG sewing patterns."""
import json
import struct
from pathlib import Path
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED

ROOT = Path(__file__).resolve().parents[1]
ASSETS = ROOT / 'viewer' / 'assets' / 'asuna'
DST = ASSETS / 'daily'


def groups():
    yield '骑士', 'stage', 'top', 'knight', 'tunic'
    yield '骑士', 'stage', 'lower', 'knight', 'skirt'
    yield '骑士', 'daily', 'sleeves', 'knight', 'glove_L glove_R'
    yield '骑士', 'stage', 'sleeves', 'knight', 'sleeve_L sleeve_R'
    yield '骑士', 'layers/v2', 'plates', True, 'shoulder_left shoulder_right'
    yield '骑士', 'stage', 'cape', True, 'tail tail_R'
    yield '骑士', 'daily', 'thigh', 'knight', 'boot_thigh'
    yield '骑士', 'stage', 'socks', 'knight', 'shin'
    yield '骑士', 'stage', 'knee', 'knight', 'knee'
    yield '骑士', 'daily', 'shoes', 'boot', 'boot_front boot_turn boot_side boot_profile boot_flex boot_push'
    yield '学院', 'daily', 'top', 'sailor', 'sailor_top'
    yield '学院', 'daily', 'lower', 'sailor', 'sailor_skirt'
    yield '学院', 'daily', 'sleeves', 'short', 'sailor_upper'
    yield '学院', 'daily', 'sleeves', 'sailor', 'sailor_bridge sailor_lower'
    yield '学院', 'daily', 'socks', 'navy', 'sock_navy'
    yield '学院', 'daily', 'shoes', 'loafer', 'loafer_front loafer_side'
    yield '运动', 'daily', 'top', 'sport', 'sport_top'
    yield '运动', 'daily', 'lower', 'sport', 'sport_skirt'
    yield '运动', 'daily', 'sleeves', 'sport', 'sport_upper sport_lower'
    yield '运动', 'daily', 'socks', 'crew', 'sock_crew'
    yield '运动', 'daily', 'shoes', 'trainer', 'trainer_front trainer_side'
    yield '长裤', 'daily', 'thigh', 'tights', 'sock_thigh'
    yield '长裤', 'daily', 'socks', 'tights', 'sock_tights'
    yield '月白', 'daily', 'top', 'celeste', 'celeste_top celeste_bow celeste_necklace'
    yield '月白', 'daily', 'sleeves', 'celeste', 'celeste_left celeste_right celeste_panels celeste_upperL celeste_lowerL celeste_upperR celeste_lowerR'
    yield '月白', 'daily', 'lower', 'celeste', 'celeste_skirt'
    yield '训练', 'daily', 'top', 'training', 'training_top'
    yield '训练', 'daily', 'lower', 'training', 'practice_shorts'
    for family, style in (('琥珀', 'amber'), ('鸢尾', 'iris'), ('杏仁', 'pearl'), ('丁香', 'lilac'),
                          ('蔷薇', 'satin'), ('青瓷', 'jade')):
        yield family, 'daily', 'top', style, style+'_top'
        yield family, 'daily', 'lower', style, style+'_skirt'
        if style in ('amber', 'iris'):
            yield family, 'daily', 'sleeves', style, style+'_upper '+style+'_lower'
    for family, sock, shoe in (('琥珀','sun','mary'), ('鸢尾','moon','butterfly'), ('丁香','rose','latte')):
        yield family, 'daily', 'socks', sock, 'sock_'+sock
        yield ('杏仁' if shoe=='latte' else family), 'daily', 'shoes', shoe, ' '.join(shoe+'_'+pose for pose in ('front','turn','side'))
    yield '内衬', 'daily', 'lining', 'dark', 'instep_dark instep_white'


GUIDE = """日常版 · 衣片模板
解压后打开对应的透明 PNG。保持文件名、像素尺寸和透明背景。轮廓可改，领口、肩缝、髋、膝与踝的接口要留在原位。
载入时可多选任意一件或同一套衣片。只改上衣时，其余部分沿用当前搭配。导出搭配会将当前载入的衣片一起打包。
同一个槽位请只选一个系列。内衬的两种脚背颜色随腿装自动切换。
L 和 R 按画面左右命名。两边共用单张图的部件会自动镜像。肩饰与后摆分左右。
银边短靴含六个角度，跑鞋与皮鞋各两个，玛丽珍、银蝶高跟与奶咖踝靴各三个。玛丽珍与银蝶的脚背蒙版按袜子着色。只替换一个角度时，未替换的角度继续使用内置图。
学院长袖由 sailor_upper、sailor_bridge、sailor_lower 拼接，短袖只用 sailor_upper。
月白开衫的 celeste_panels 保留左右两片，分别接在前襟后面。保留中间的透明间隔和袖窿上沿。
上衣和训练短裤可以单独替换。大腿、护膝、小腿和鞋面分开选。大腿与膝部选择「跟随小腿」会恢复原套装的连动。\n自定义衣片存在当前浏览器及端口的本机存储。重要搭配请另行导出备份。
"""


def build():
    entries = {}
    with ZipFile(DST / 'patterns.zip', 'w', compression=ZIP_DEFLATED, compresslevel=6) as archive:
        def write(name, content):
            info = ZipInfo('Live2D-Patterns/' + name, date_time=(2026, 12, 12, 0, 0, 0))
            archive.writestr(info, content, compress_type=ZIP_DEFLATED)

        write('说明.txt', GUIDE.encode('utf-8-sig'))
        for family, folder, slot, kind, names in groups():
            for name in names.split():
                file = ASSETS / folder / (name + '.png')
                content = file.read_bytes()
                assert name not in entries and content.startswith(b'\x89PNG\r\n\x1a\n')
                w, h = struct.unpack('>II', content[16:24])
                entries[name] = dict(family=family, slot=slot, value=kind, width=w, height=h,
                                     src=file.relative_to(ROOT / 'viewer').as_posix())
                write(family + '/' + file.name, content)
    (DST / 'patterns.js').write_text('globalThis.DailyPatterns=' + json.dumps(
        entries, ensure_ascii=False, separators=(',', ':')) + ';\n', encoding='utf-8')
    print(f'{len(entries)} registered patterns')


if __name__ == '__main__':
    build()

