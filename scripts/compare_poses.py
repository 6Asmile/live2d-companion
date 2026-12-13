"""Compare two captures made by check_viewer.py with the same probe revision."""
import argparse
import json
from math import dist
from pathlib import Path
from statistics import median


def read(folder,name):
    return json.loads((folder/name).read_text(encoding='utf-8'))


def describe(poses):
    def geometry(x):
        pts=poses[f'x{x}_y0']['points']
        left=dist(pts['leftInner'],pts['leftOuter'])
        right=dist(pts['rightInner'],pts['rightOuter'])
        center=sum(pts[k][0] for k in ('leftInner','rightInner','leftOuter','rightOuter'))/4
        return (right/left,pts['nose'][0]-center,pts['chin'][0],pts['nose'][0]-pts['chin'][0])
    r,n,c,d=geometry(0)
    result={}
    for x in [-30,-22,-12,12,22,30]:
        ratio,offset,chin,tip=geometry(x)
        result[x]=dict(farNearRatio=ratio/r if x>0 else r/ratio,
                       noseVsEyes=offset-n,chinTravel=chin-c,noseVsChin=tip-d)
    return result


def timing(data):
    runs=data['runs']
    assert len(runs)==3 and all(row['part']=='head' for row in runs)
    assert all(row['timestamps'][-1]-row['timestamps'][0]>=29980 for row in runs)
    return {k:median(r[k] for r in runs) for k in ('fps','p50','p95','over33','draws')}


def main():
    cli=argparse.ArgumentParser(description=__doc__)
    cli.add_argument('before',type=Path)
    cli.add_argument('after',type=Path)
    args=cli.parse_args()
    before,after=[read(f,'poses.json') for f in (args.before,args.after)]
    old,new=[read(f,'perf.json') for f in (args.before,args.after)]
    assert all(old[k]==new[k] for k in ('renderer','browser','canvas'))
    for y in (-12,0,12):
        for x in (-30,-22,-12,0,12,22,30):
            key=f'x{x}_y{y}'
            assert before[key]['pose']==after[key]['pose']
            assert not after[key]['flips'],(key,after[key]['flips'])
    neutral=before['x0_y0']['points']
    error={k:dist(point,after['x0_y0']['points'][k]) for k,point in neutral.items()}
    comparison=dict(neutralErrors=error,before=describe(before),after=describe(after),
                    baseTiming=timing(old),newTiming=timing(new))
    out=args.after/'comparison.json'
    out.write_text(json.dumps(comparison,indent=2),encoding='utf-8')
    assert max(error.values())<2
    for x,row in comparison['after'].items():
        assert abs(row['noseVsEyes'])>abs(comparison['before'][x]['noseVsEyes'])
        assert row['noseVsEyes']*x>0 and row['chinTravel']*x>0
        assert 0.5<row['farNearRatio']<1
    assert comparison['newTiming']['p95']<=comparison['baseTiming']['p95']*1.10
    assert min(row['fps'] for row in new['runs'])>=60
    print('Verified 21 poses, six side views, neutral anchors and timing:',out)


if __name__=='__main__':
    main()
