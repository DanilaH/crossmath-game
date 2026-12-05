package com.danilah.crossmath.qa;

import android.app.Activity;
import android.app.Instrumentation;
import android.content.Context;
import android.content.Intent;
import android.os.Bundle;
import android.os.SystemClock;
import android.view.InputDevice;
import android.view.MotionEvent;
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
        try {
            Context target = getTargetContext();
            File directory = new File(target.getNoBackupFilesDir(),"game-state-v1");
            File root = new File(directory,"crossmath.save.v1.json");
            String scenario = args.getString("scenario");
            if (!"inspect".equals(scenario) && !"restart".equals(scenario)) {
                if (!directory.isDirectory() && !directory.mkdirs()) throw new Exception("mkdir");
                if (directory.list().length != 0) throw new Exception("Expected empty benchmark storage");
                try (FileOutputStream out = new FileOutputStream(root)) {
                    out.write(asset(scenario+".json").getBytes(StandardCharsets.UTF_8));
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
            android.util.Log.i("CrossmathLatency","READY "+scenario);
            SystemClock.sleep(2500);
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
            result.putString("probe", js("latencyProbe"));
            result.putString("touches", touches.toString());
            result.putString("durable", durable(root).toString());
            SystemClock.sleep(1000);
            finish(Activity.RESULT_OK,result);
        } catch (Throwable e) {
            result.putString("error", android.util.Log.getStackTraceString(e));
            finish(Activity.RESULT_CANCELED, result);
        }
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
