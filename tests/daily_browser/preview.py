from playwright.sync_api import sync_playwright
import os,sys,json,time
from pathlib import Path
port=int(os.environ.get('DAILY_QA_PORT','8937'))
out=Path(os.environ.get('DAILY_QA_OUT','work/daily-check'))
out.mkdir(exist_ok=True,parents=True)
def browser(p,system=False):
 return p.chromium.launch(executable_path=None if system else os.environ.get('VIEWER_CHROME'),channel="chrome" if system else None,args=['--enable-unsafe-swiftshader','--mute-audio','--autoplay-policy=no-user-gesture-required','--no-first-run'])
def launch(web,w=1460,h=921,touch=False,port=port,wait=True,quiet=False,lock=False,query='',init=None):
 p=web.new_page(viewport=dict(width=w,height=h),has_touch=touch,is_mobile=touch)
 p.audit=[]
 p.route('**/api/**',lambda r:r.continue_() if r.request.method=='GET' else r.abort())
 def log(msg):
  p.audit.append(msg)
  if not quiet:print(msg,flush=True)
 p.on('pageerror',lambda e:log('error '+str(e)[:240]))
 p.on('console',lambda m:log(m.type+' '+m.text[:180]) if m.type in ['error'] else None)
 p.on('requestfailed',lambda r:log('failed '+r.url.split('/')[-1][:55]+' '+str(r.failure)) if r.failure!='net::ERR_ABORTED' else None)
 p.on('response',lambda r:log(f'http {r.status} {r.url.split("/")[-1][:65]}') if r.status>=400 else None)
 if lock:p.add_init_script("const raf=window.requestAnimationFrame;window.requestAnimationFrame=f=>window.freeze&&f.toString().includes('this.loop')?0:raf(f)")
 if init:p.add_init_script(init)
 p.goto(f'http://127.0.0.1:{port}/'+('?' + query if query else ''),timeout=20000)
 if wait:
  p.wait_for_function("window.avatar?.currentChar && avatar.canvas.dataset.pose && avatar.stage?.drawList",timeout=15000)
  p.wait_for_timeout(400)
 if lock:
  p.evaluate("window.freeze=true")
  p.wait_for_timeout(100)
 return p
def shot(p,name,clip=None):p.screenshot(path=out/(name+'.png'),timeout=12000,clip=clip)
