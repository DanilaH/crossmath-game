package com.danilah.crossmath.qa;

import android.app.Activity;
import android.app.Instrumentation;
import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.Rect;
import android.os.Bundle;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.SystemClock;
import android.view.InputDevice;
import android.view.MotionEvent;
import android.view.PixelCopy;
import android.view.Window;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.WebView;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.TimeUnit;
import org.json.JSONArray;
import org.json.JSONObject;

public final class SaveFixtureInstrumentation extends Instrumentation {
    private static final String APP = "com.danilah.crossmath.releasecheck";
    private Bundle args;
    private WebView web;
    private final int[] origin = new int[2];
    private double dpr;
    private final JSONArray touches = new JSONArray();

    @Override public void onCreate(Bundle arguments) {
        args = arguments;
        super.onCreate(arguments);
        start();
    }

    @Override public void onStart() {
        Bundle result = new Bundle();
        WindowSampler sampler = null;
        try {
            Context target = getTargetContext();
            File directory = new File(target.getNoBackupFilesDir(),"game-state-v1");
            File root = new File(directory,"crossmath.save.v1.json");
            String scenario = args.getString("scenario");
            if (!"inspect".equals(scenario) && !"restart".equals(scenario)) {
                if (!directory.isDirectory() && !directory.mkdirs()) throw new Exception("mkdir");
                if (directory.list().length != 0) throw new Exception("Expected empty benchmark storage");
                try (FileOutputStream out = new FileOutputStream(root)) {
                    String seed=asset(scenario+".json");
                    if ("joint".equals(scenario)) seed = rebaseRace(seed);
                    out.write(seed.getBytes(StandardCharsets.UTF_8));
                    out.getFD().sync();
                }
            }
            if ("inspect".equals(scenario)) {
                result.putString("durable", durable(root).toString());
                finish(Activity.RESULT_OK, result);
                return;
            }
            Intent intent = new Intent(Intent.ACTION_MAIN).setClassName(APP, "com.danilah.crossmath.MainActivity")
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            Activity activity = startActivitySync(intent);
            runOnMainSync(() -> {
                web = findWebView(activity.getWindow().getDecorView());
                web.getLocationOnScreen(origin);
            });
            await("document.documentElement.dataset.state==='ready' && !document.querySelector('#play-screen').hidden");
            if ("restart".equals(scenario)) {
                await("!document.querySelector('#result').hidden && !document.querySelector('#next').disabled");
                result.putString("durable", durable(root).toString());
                finish(Activity.RESULT_OK, result);
                return;
            }
            JSONObject viewport = new JSONObject(js(asset("probe.js")));
            runOnMainSync(() -> web.getLocationOnScreen(origin));
            dpr = viewport.getDouble("dpr");
            viewport.put("screenX",origin[0]).put("screenY",origin[1]);
            result.putString("viewport", viewport.toString());
            JSONArray moves = new JSONArray(asset(scenario+"-moves.json"));
            int[] windowOrigin = new int[2];
            runOnMainSync(() -> web.getLocationInWindow(windowOrigin));
            sampler = new WindowSampler(activity.getWindow(),windowOrigin,dpr);
            sampler.start();
            SystemClock.sleep(800);
            for (int i=0; i<moves.length(); i++) {
                JSONArray move = moves.getJSONArray(i);
                String cell = move.getString(0), token = move.getString(1);
                String cellSelector = "#board [data-cell=\"" + cell + "\"]";
                String tokenSelector = "#tray [data-token=\"" + token + "\"]";
                js("latencyArm("+i+","+JSONObject.quote(cell)+")");
                tap(position(tokenSelector), 220);
                await("Boolean(document.querySelector("+JSONObject.quote(tokenSelector)+").classList.contains('selected'))");
                tap(position(cellSelector), 55);
                await("Boolean(latencyProbe.visible["+(2*i+1)+"])");
                if (i+1<moves.length()) SystemClock.sleep(300);
            }
            await("Boolean(latencyProbe.next)");
            long samplingDeadline=SystemClock.elapsedRealtime()+3500;
            while(!sampler.allMarkersSeen(moves.length())&&SystemClock.elapsedRealtime()<samplingDeadline)SystemClock.sleep(50);
            result.putString("windowSamples",sampler.measurements().toString());
            result.putString("probe", js("latencyProbe"));
            result.putString("touches", touches.toString());
            result.putString("durable", durable(root).toString());
            if ("true".equals(args.getString("capture"))) {
                await("document.querySelector('#result').dataset.stage==='settled' && !document.querySelector('#result-race-podium').hidden");
                SystemClock.sleep(2400);
            }
            finish(Activity.RESULT_OK,result);
        } catch (Throwable e) {
            result.putString("error", android.util.Log.getStackTraceString(e));
            finish(Activity.RESULT_CANCELED, result);
        } finally {
            if(sampler!=null)sampler.close();
        }
    }

    private static final class WindowSampler {
        private final int[] colors={0xffff00ff,0xff00ffff,0xffffff00,0xff00ff00,0xffff0000};
        private final long[] lastMissing=new long[colors.length];
        private final long[] firstSeen=new long[colors.length];
        private final long[] lowerBound=new long[colors.length];
        private final Window window;
        private final Rect roi;
        private final Bitmap pixels;
        private final HandlerThread worker=new HandlerThread("CrossmathWindowSampler");
        private Handler handler;
        private volatile boolean stopped;
        private int copies,errors;
        WindowSampler(Window window,int[] origin,double density) {
            this.window=window;
            roi=new Rect(origin[0]+(int)Math.round(12*density),origin[1]+(int)Math.round(6*density),
                origin[0]+(int)Math.round(72*density),origin[1]+(int)Math.round(18*density));
            pixels=Bitmap.createBitmap(roi.width(),roi.height(),Bitmap.Config.ARGB_8888);
        }
        void start() {
            worker.start();
            handler=new Handler(worker.getLooper());
            handler.post(this::sample);
        }
        void close() {
            stopped=true;
            worker.quitSafely();
        }
        private void sample() {
            if(stopped)return;
            final long started=SystemClock.elapsedRealtimeNanos();
            PixelCopy.request(window,roi,pixels,status->{
                long completed=SystemClock.elapsedRealtimeNanos();
                collect(status,started,completed);
                handler.postDelayed(this::sample,Math.max(0,16-(completed-started)/1000000));
            },handler);
        }
        private synchronized void collect(int status,long started,long completed) {
            if(status!=PixelCopy.SUCCESS){errors++;return;}
            copies++;
            for(int i=0;i<colors.length;i++){
                if(firstSeen[i]!=0)continue;
                int actual=pixels.getPixel((2*i+1)*pixels.getWidth()/(2*colors.length),pixels.getHeight()/2);
                if(matches(actual,colors[i])){
                    firstSeen[i]=completed;
                    lowerBound[i]=lastMissing[i];
                }else lastMissing[i]=started;
            }
        }
        private static boolean matches(int pixel,int expected) {
            return Math.abs((pixel>>16&255)-(expected>>16&255))<55
                && Math.abs((pixel>>8&255)-(expected>>8&255))<55
                && Math.abs((pixel&255)-(expected&255))<55;
        }
        synchronized boolean allMarkersSeen(int moves) {
            for (int i=0; i<moves*2; i++) if(firstSeen[i]==0)return false;
            return firstSeen[4]!=0;
        }
        synchronized JSONObject measurements() throws Exception {
            JSONArray bounds=new JSONArray();
            for(int i=0;i<firstSeen.length;i++){
                bounds.put(new JSONArray().put(lowerBound[i]).put(firstSeen[i]));
            }
            return new JSONObject().put("bounds",bounds).put("copies",copies).put("errors",errors)
                .put("roi",new JSONArray().put(roi.left).put(roi.top).put(roi.right).put(roi.bottom));
        }
    }

    private String rebaseRace(String json) throws Exception {
        JSONObject object=new JSONObject(json);
        JSONObject race=object.getJSONObject("meta").getJSONObject("starRace");
        JSONObject board=race.getJSONObject("active").getJSONObject("board");
        long delta=System.currentTimeMillis()-board.getLong("at");
        board.put("at",board.getLong("at")+delta);
        JSONArray reached=board.getJSONArray("reached");
        for(int i=0;i<reached.length();i++)reached.put(i,reached.getLong(i)+delta);
        JSONObject entry=race.getJSONObject("entry");
        entry.put("start",entry.getLong("start")+delta);
        return object.toString();
    }

    private WebView findWebView(View node) {
        if (node instanceof WebView) return (WebView)node;
        if (node instanceof ViewGroup) {
            ViewGroup group = (ViewGroup)node;
            for (int i=0;i<group.getChildCount();i++) {
                WebView child = findWebView(group.getChildAt(i));
                if (child != null) return child;
            }
        }
        return null;
    }
    private String read(InputStream source) throws Exception {
        try (InputStream in=source; ByteArrayOutputStream out=new ByteArrayOutputStream()) {
            byte[] temp = new byte[8192];
            for (int n; (n=in.read(temp)) != -1;) out.write(temp,0,n);
            return out.toString("UTF-8");
        }
    }
    private String asset(String name) throws Exception {return read(getContext().getAssets().open(name));}
    private JSONObject durable(File file) throws Exception {
        JSONObject state = new JSONObject(read(new FileInputStream(file)));
        JSONObject result = new JSONObject();
        JSONObject profile = state.getJSONObject("profile"), attempt = state.getJSONObject("attempt"), meta=state.getJSONObject("meta");
        for (String key:new String[]{"coins","xp","solvedIds","campaignCursor"}) result.put(key,profile.get(key));
        for (String key:new String[]{"puzzleId","boardRevision","placements","status","commandIds"}) result.put(key,attempt.opt(key));
        for (String key:new String[]{"quests","slotReceipts","setReceipts","contributedIds"}) result.put(key,meta.opt(key));
        JSONObject receipt=state.optJSONObject("result");
        if(receipt!=null)for(String key:new String[]{"id","coins","xp","taskCoins","setCoins","dailyCoins","tier","mode","puzzleId"})result.put("receipt_"+key,receipt.opt(key));
        JSONObject league=state.optJSONObject("league"),week=league==null?null:league.optJSONObject("active");
        if (week!=null) {
            result.put("league_id",week.get("id"));
            result.put("league_policy",week.getJSONObject("policy").get("version"));
            result.put("league_contributions",week.get("contributions"));
            result.put("league_plan_hash",week.get("planHash"));
            result.put("league_archived_weeks",league.getJSONArray("history").length());
        }
        JSONObject race=meta.optJSONObject("starRace");
        JSONObject resultReceipt=race==null?null:race.optJSONObject("last");
        if(resultReceipt!=null)for(String key:new String[]{"id","scores","prize","place","reason"})result.put("race_"+key,resultReceipt.opt(key));
        return result;
    }
    private String js(String code) throws Exception {
        ArrayBlockingQueue<String> reply = new ArrayBlockingQueue<>(1);
        runOnMainSync(() -> web.evaluateJavascript(code,reply::offer));
        String result = reply.poll(15,TimeUnit.SECONDS);
        if(result == null) throw new Exception("No JS result for "+code);
        return result;
    }
    private void await(String condition) throws Exception {
        long deadline=SystemClock.elapsedRealtime()+25000;
        while(SystemClock.elapsedRealtime()<deadline){
            if ("true".equals(js(condition))) return;
            SystemClock.sleep(60);
        }
        throw new Exception("Timed out: "+condition);
    }
    private JSONArray position(String selector) throws Exception {
        String query=JSONObject.quote(selector), pos=js("latencyPoint("+query+")");
        if("null".equals(pos)){
            js("document.querySelector("+query+").scrollIntoView({block:'nearest',inline:'nearest'})");
            SystemClock.sleep(180);
            pos=js("latencyPoint("+query+")");
        }
        if("null".equals(pos)) throw new Exception("Unreachable "+selector);
        return new JSONArray(pos);
    }
    private void tap(JSONArray pos, int hold) throws Exception {
        float x=(float)(origin[0]+pos.getDouble(0)*dpr), y=(float)(origin[1]+pos.getDouble(1)*dpr);
        long down=SystemClock.uptimeMillis(), start=SystemClock.elapsedRealtimeNanos();
        inject(down,down,MotionEvent.ACTION_DOWN,x,y);
        SystemClock.sleep(hold);
        long end=SystemClock.elapsedRealtimeNanos();
        inject(down,SystemClock.uptimeMillis(),MotionEvent.ACTION_UP,x,y);
        touches.put(new JSONObject().put("x",x).put("y",y).put("downNs",start).put("upNs",end));
    }
    private void inject(long down,long time,int action,float x,float y) {
        MotionEvent.PointerProperties finger=new MotionEvent.PointerProperties();
        finger.id=0;
        finger.toolType=MotionEvent.TOOL_TYPE_FINGER;
        MotionEvent.PointerCoords coordinates=new MotionEvent.PointerCoords();
        coordinates.x=x;
        coordinates.y=y;
        coordinates.pressure=action==MotionEvent.ACTION_UP?0:1;
        coordinates.size=.07f;
        MotionEvent event=MotionEvent.obtain(down,time,action,1,new MotionEvent.PointerProperties[]{finger},
            new MotionEvent.PointerCoords[]{coordinates},0,0,1,1,0,0,InputDevice.SOURCE_TOUCHSCREEN,0);
        sendPointerSync(event);
        event.recycle();
    }
}
