#!/usr/bin/env python3
"""Bygger den fristående spelfilen ../index.html (och en lokal kopia ../Natverkssakerhet-Arcade.html) av delarna i src/.

Kräver node_modules (npm install i src/) för three.js + esbuild.
Musiken är en spellista: alla src/music/*.mp3 (blandas i spelet). Lägg till/ta bort filer och bygg om.
En fil som heter NN.chanceX.mp3 är bara med i X % av varven genom spellistan (sällsynt låt).
"""
import base64, glob, json, os, re, subprocess, sys

here = os.path.dirname(os.path.abspath(__file__))
rd = lambda p: open(os.path.join(here, p), encoding="utf8").read()
b64 = lambda p: base64.b64encode(open(os.path.join(here, p), "rb").read()).decode()

# Kurserna: src/kurser/kurser.json (namn + kategorier) och frågorna i src/kurser/<kurs>/q*.js.
# Varje kurs måste ha exakt 300 frågor. Under utveckling (frågorna skrivs fortfarande) kan
# ARCADE_DEV=1 python3 build.py   släppa igenom färre; spelet låser då kurser med under 50 frågor.
DEV = os.environ.get("ARCADE_DEV") == "1" or "--dev" in sys.argv[1:]
NEED = 300
courses = json.loads(rd("kurser/kurser.json"))
qs, counts, problems = [], {}, []
for key, meta in courses.items():
    files = sorted(glob.glob(os.path.join(here, "kurser", key, "q[0-9]*.js")))
    src = "\n".join(rd(os.path.relpath(f, here)) for f in files)
    lines = re.findall(r"^Q\(.*$", src, re.M)
    counts[key] = len(lines)
    cats = [m.group(1) if m else "?" for m in (re.match(r'^Q\("([^"]*)"', l) for l in lines)]
    bad = sorted(set(c for c in cats if c not in meta["cats"]))
    if bad: problems.append(f"{key}: okända kategorier {', '.join(bad)}")
    if len(lines) != NEED: problems.append(f"{key}: förväntade {NEED} frågor, hittade {len(lines)}")
    qs.append(f"QCOURSE({json.dumps(key)});\n{src}")
qs = "\n".join(qs)
hard = [p for p in problems if "kategorier" in p]
if hard or (problems and not DEV):
    sys.exit("\n".join(problems) + ("" if DEV else "\n(ARCADE_DEV=1 tillåter färre frågor under utveckling)"))
for p in problems: print("VARNING (dev):", p)
n = sum(counts.values())

esb = os.path.join(here, "node_modules", ".bin", "esbuild")
bundle = subprocess.run([esb, os.path.join(here, "scene3d.js"), "--bundle", "--format=iife", "--minify", "--target=es2020", "--log-level=warning"],
                        cwd=here, check=True, capture_output=True, text=True).stdout

def safe(js):  # never let inline code close the <script> tag
    return js.replace("</script", "<\\/script")

songs = sorted(glob.glob(os.path.join(here, "music", "*.mp3")))
def chance(f):  # "06.chance5.mp3" = only in 5 % of the rounds through the playlist; other songs are always in
    m = re.search(r"\.chance(\d+)\.mp3$", f)
    return int(m.group(1)) / 100 if m else 1
music = "".join(f'<script type="text/plain" class="music-b64" data-chance="{chance(f)}">{b64(os.path.relpath(f, here))}</script>\n' for f in songs)
# 03:00-04:00: "Gathering Darkness" (Kevin MacLeod, CC BY 4.0) on repeat, deliberately low bitrate (32 kbit/s mono 22.05 kHz).
# Made from the git-ignored original with:  ffmpeg -i docs/gathering-darkness-original-320k.mp3 -ac 1 -ar 22050 -b:a 32k src/night/gathering-darkness-32k.mp3
night = f'<script type="text/plain" id="night-b64">{b64("night/gathering-darkness-32k.mp3")}</script>'
html = rd("template.html")
for key, val in (("__PS2P__", b64("fonts/ps2p.woff2")), ("__VT323__", b64("fonts/vt323.woff2")), ("__MUSIC__", music), ("__NIGHT__", night),
                 ("/*__BUNDLE__*/", safe(bundle)), ("/*__SPRITES__*/", safe(rd("sprites.js"))), ("/*__AUDIO__*/", safe(rd("audio.js"))),
                 ("/*__COURSES__*/", "const COURSES = " + json.dumps(courses, ensure_ascii=False) + ";"), ("/*__GAME__*/", safe(rd("game.js"))), ("/*__QUESTIONS__*/", safe(qs))):
    assert key in html, key
    html = html.replace(key, val, 1)
out = os.path.join(here, "..", "index.html")                      # GitHub Pages
open(out, "w", encoding="utf8").write(html)
open(os.path.join(here, "..", "Natverkssakerhet-Arcade.html"), "w", encoding="utf8").write(html)   # local copy (git-ignored)
print(f"OK: {n} frågor (" + ", ".join(f"{k} {v}" for k, v in counts.items()) + f"), 3D-bundle {len(bundle)//1024} kB, musik {len(songs)} låtar {len(music)//1024} kB, nattmusik {len(night)//1024} kB, totalt {len(html)//1024} kB -> {os.path.normpath(out)}")
