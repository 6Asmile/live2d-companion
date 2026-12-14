"""Capture transparent button previews from the running rig at a pose.

Run with the local preview already up. Uses Playwright as the only renderer.
"""
from __future__ import annotations
import argparse
import base64
import os
import pathlib
from playwright.sync_api import sync_playwright

DEST = pathlib.Path(__file__).resolve().parents[1] / "viewer/assets/asuna/daily/previews"

CAPTURE = """([name,gear,phase,width,height,span,mid])=>{
  const v=avatar,s=v.stage,src=v.canvas;
  const c=document.createElement('canvas');
  c.width=width;c.height=height;
  s.equip(gear,false);s.stopGesture();s.locomotion.reset();
  s.settings.hold=false;s.quiet=true;
  for(const a of Object.values(s.arms)){
    a.control=null;a.cuff=a.swing=a.drape=0;a.grip=null;a.fadeAge=1;
  }
  s.performance.light=name.startsWith('light-')?name.slice(6):'original';
  if(name&&!name.startsWith('light-'))s.gesture(name,'L');
  v.time=1.7;
  let state;
  v.manualOverride.add('eyeL');v.manualOverride.add('eyeR');
  v.params.eyeL=v.params.eyeR=1;
  for(let j=0;j<38;j++){
    if(s.action)s.action.t=s.action.duration*phase-1/40;
    state=v.updateSimulation(1/40);
  }
  const z=height/span*2,midX=512+s.shift[0];
  const cam={zoom:1536*z/src.height,x:(512-midX)*z/src.height,y:(mid-768)*z/src.height};
  Object.assign(v.cam,cam); Object.assign(v.camTarget,cam);
  v.render(state);
  const ctx=c.getContext('2d');
  ctx.imageSmoothingQuality='high';
  ctx.drawImage(src,src.width/2-width,src.height/2-height,width*2,height*2,0,0,width,height);
  return c.toDataURL();
}"""


def build(port):
    DEST.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as api:
        browser = api.chromium.launch(executable_path=os.getenv("VIEWER_CHROME") or None,
                                     args=["--mute-audio", "--enable-unsafe-swiftshader"])
        try:
            page = browser.new_page(viewport={"width": 1530, "height": 951})
            page.add_init_script("""const raf=window.requestAnimationFrame;
              window.requestAnimationFrame=f=>window.freeze&&f.toString().includes('this.loop')?0:raf(f)""")
            page.goto(f"http://127.0.0.1:{port}/")
            page.wait_for_function("window.avatar?.stage?.daily && avatar.stage.drawList")
            page.evaluate("window.freeze = true")
            page.wait_for_timeout(100)
            def write(key, opts):
                data = page.evaluate(CAPTURE, opts).split(",")[1]
                (DEST / (key + ".png")).write_bytes(base64.b64decode(data))
            for gear in ("knight", "sailor", "sport", "amber", "iris", "pearl", "lilac", "satin", "jade", "celeste", "silk"):
                write(gear, ["", gear, 0, 248, 354, 1330, 801])
            for mode in ("original", "dusk", "candle", "moon"):
                write("light-"+mode, ["light-"+mode, "celeste", 0, 244, 196, 632, 480])
            for name, group in page.evaluate("Object.entries(DailyMotion.catalog).map(([k,v])=>[k,v.group])"):
                if group == "hand":
                    continue
                lower = group == "feet"
                phase = {"step":.34,"forward":.297,"walk":.38,"tap":.26,"backstep":.282,"ankle":.465}.get(name,.44)
                write(name, [name,"sport" if lower else "knight",phase,144,144,1504,1945 if lower else 705])
            page.locator('#daily-import').set_input_files(DEST.parent / "Tartan.json")
            page.wait_for_function("avatar.fitted")
            gear = page.evaluate("avatar.stage.gear")
            write("tartan", ["", gear, 0, 248, 354, 1330, 801])
            print("Captured",len(list(DEST.glob("*.png"))),"costume and posture previews")
        finally:
            browser.close()


if __name__ == "__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port",default=8937,type=int)
    build(parser.parse_args().port)

