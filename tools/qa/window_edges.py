"""Compare rendered pixels on both sides of the Android/WebView boundary."""
import json
import subprocess
from PIL import Image

LIMIT = 18


def seam_points(frame, web, excluded=(), sides=("top", "bottom", "left", "right"), depth=3):
    x, y, w, h = web
    width, height = frame.size
    pairs = []

    def sample(side, outer, inner):
        if side not in sides:
            return
        for px, py in (outer, inner):
            if not (0 <= px < width and 0 <= py < height):
                return
            if any(ex <= px < ex+ew and ey <= py < ey+eh for ex,ey,ew,eh in excluded):
                return
        a, b = frame.getpixel(outer), frame.getpixel(inner)
        pairs.append({"edge":side,"outer":outer,"inner":inner,"rgb":[a,b],
                      "delta":max(abs(c-d) for c,d in zip(a,b))})

    # Compare desk surfaces away from the back and settings button focus
    # fills, the centered cutout, text, OS icons and modal shadows.
    for pos in (.18,.23,.29,.69,.74,.79):
        px=round(x+(w-1)*pos)
        sample("top",(px,y-depth),(px,y+depth-1))
    for pos in (.03,.12,.19,.81,.88,.97):
        px=round(x+(w-1)*pos)
        sample("bottom",(px,y+h+depth-1),(px,y+h-depth))
    for pos in (.16,.35,.65,.84):
        py=round(y+(h-1)*pos)
        sample("left",(x-depth,py),(x+depth-1,py))
        sample("right",(x+w+depth-1,py),(x+w-depth,py))
    return pairs


def video_top_seam(path, source_size, web):
    probe=json.loads(subprocess.check_output(["ffprobe","-v","error","-select_streams","v:0","-show_entries",
        "stream=width,height:frame=best_effort_timestamp_time","-of","json",str(path)],timeout=25))
    stream=probe["streams"][0]
    width,height=stream["width"],stream["height"]
    x,y,w,h=web
    scaled=[round(x*width/source_size[0]),round(y*height/source_size[1]),
            round(w*width/source_size[0]),round(h*height/source_size[1])]
    # Read a 6px strip per captured frame, preserving the original PTS and cadence.
    top=scaled[1]
    if top<3:
        return {"status":"NOT APPLICABLE","reason":"WebView touches the physical top"}
    strip=6
    data=subprocess.check_output(["ffmpeg","-nostdin","-v","error","-threads","1","-i",str(path),"-vf",
        f"format=rgb24,crop={width}:{strip}:0:{top-3}:exact=1","-fps_mode","passthrough","-enc_time_base","1:1000000","-f","rawvideo","-pix_fmt","rgb24","-"],timeout=45)
    length=width*strip*3
    pts=[float(f["best_effort_timestamp_time"]) for f in probe["frames"]]
    assert len(data)==length*len(pts),"Decoded frames and frame timestamps do not match"
    failures=[]
    highest=0
    for i,second in enumerate(pts):
        frame=Image.frombytes("RGB",(width,strip),data[i*length:(i+1)*length])
        points=seam_points(frame,[scaled[0],3,scaled[2],3],sides=("top",),depth=2)
        worst=max(point["delta"] for point in points)
        highest=max(highest,worst)
        if worst>LIMIT:
            failures.append({"at":second,"points":[point for point in points if point["delta"]>LIMIT]})
    gaps=[round(b-a,3) for a,b in zip(pts,pts[1:]) if b-a>.1]
    return {"status":"FAIL" if failures else "PASS","frames":len(pts),"maxDelta":highest,"failedFrames":failures,
            "gapsOver100ms":len(gaps),"longestGapSeconds":max(gaps,default=0),"mask":"top desk surface, excluding HUD focus fills, cutout, OS symbols and banner"}
