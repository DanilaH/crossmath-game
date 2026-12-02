package com.danilah.crossmath.qa;

import android.app.Activity;
import android.app.Instrumentation;
import android.app.UiAutomation;
import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.Rect;
import android.os.Build;
import android.os.Bundle;
import android.os.SystemClock;
import android.util.AtomicFile;
import android.view.InputDevice;
import android.view.MotionEvent;
import android.view.accessibility.AccessibilityNodeInfo;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import org.json.JSONObject;
import java.io.InputStream;

/** Install a fixture or verify a durable save on a disposable USER emulator. */
public final class SaveFixtureInstrumentation extends Instrumentation {
    private String scenario;
    private boolean waitForBanner;

    @Override public void onCreate(Bundle arguments) {
        super.onCreate(arguments);
        scenario = arguments == null ? null : arguments.getString("scenario");
        waitForBanner = arguments != null && "true".equals(arguments.getString("waitBanner"));
        start();
    }

    @Override public void onStart() {
        Bundle result = new Bundle();
        try {
            if (!"user".equals(Build.TYPE) || (!"ranchu".equals(Build.HARDWARE) && !"goldfish".equals(Build.HARDWARE))) {
                throw new IllegalStateException("Fixture requires a disposable USER emulator");
            }
            Context target = getTargetContext();
            if (!"com.danilah.crossmath.releasecheck".equals(target.getPackageName())) {
                throw new IllegalStateException("Fixture requires the demo APK");
            }
            if ("legacy-valid".equals(scenario) || "legacy-corrupt".equals(scenario) || "legacy-inspect".equals(scenario)) {
                File record = new File(target.getNoBackupFilesDir(), "crossmath-ad-choices-v1.bin");
                if (!"legacy-inspect".equals(scenario)) {
                    byte[] bytes = "legacy-valid".equals(scenario) ? new byte[]{68,80,67,49,0,1} : new byte[]{67};
                    try (FileOutputStream output = new FileOutputStream(record)) {
                        output.write(bytes);
                        output.getFD().sync();
                    }
                }
                boolean present = record.exists() || new File(record+".bak").exists() || new File(record+".new").exists();
                result.putString("legacyChoicePresent", Boolean.toString(present));
                finish(Activity.RESULT_OK, result);
                return;
            }
            if (!"fullscreen".equals(scenario) && !"daily".equals(scenario) && !"banner".equals(scenario)
                    && !"rewarded".equals(scenario) && !"inspect".equals(scenario) && !"league".equals(scenario)) {
                if (!"ux61-short".equals(scenario) && !"ux61-dense".equals(scenario) && !"ux61-probe".equals(scenario)
                        && !"ux61-win-ad".equals(scenario)) {
                    throw new IllegalArgumentException("Unknown fixture");
                }
            }
            File directory = new File(target.getNoBackupFilesDir(), "game-state-v1");
            if (!directory.isDirectory() && !directory.mkdirs()) {
                throw new IllegalStateException("Could not create game storage directory");
            }
            AtomicFile slot = new AtomicFile(new File(directory, "crossmath.save.v1.json"));
            if ("ux61-probe".equals(scenario)) {
                probeDrop(target, slot, result);
                finish(Activity.RESULT_OK, result);
                return;
            }
            if ("inspect".equals(scenario)) {
                reportSave(slot, result);
                finish(Activity.RESULT_OK, result);
                return;
            }
            String[] files = directory.list();
            if (files == null || files.length != 0) {
                throw new IllegalStateException("Fixture requires fresh game storage");
            }
            String fixture = "rewarded".equals(scenario) ? "banner"
                    : ("league".equals(scenario)||"ux61-win-ad".equals(scenario)) ? "fullscreen" : scenario;
            try (InputStream input = getContext().getAssets().open(fixture + ".json")) {
                FileOutputStream output = slot.startWrite();
                boolean committed = false;
                try {
                    byte[] bytes = new byte[8192];
                    for (int count; (count = input.read(bytes)) != -1;) {
                        output.write(bytes, 0, count);
                    }
                    slot.finishWrite(output);
                    committed = true;
                } finally {
                    if (!committed) slot.failWrite(output);
                }
            }
            result.putString("fixture", scenario);
            finish(Activity.RESULT_OK, result);
        } catch (Exception failure) {
            result.putString("error", failure.getMessage());
            finish(Activity.RESULT_CANCELED, result);
        }
    }
    private JSONObject readSave(InputStream source) throws Exception {
        byte[] raw;
        try (InputStream input = source; ByteArrayOutputStream data = new ByteArrayOutputStream()) {
            byte[] buffer = new byte[8192];
            for (int count; (count = input.read(buffer)) != -1;) {
                if (data.size() + count > 900000) throw new IllegalStateException("Expected inline QA save");
                data.write(buffer, 0, count);
            }
            raw = data.toByteArray();
        }
        return new JSONObject(new String(raw, StandardCharsets.UTF_8));
    }

    private void reportSave(AtomicFile slot, Bundle result) throws Exception {
        JSONObject save = readSave(slot.openRead());
        JSONObject attempt = save.getJSONObject("attempt");
        JSONObject profile = save.getJSONObject("profile");
        JSONObject durable = new JSONObject();
        // Lifecycle timestamps and observed ad availability may advance legitimately.
        attempt.remove("elapsedPlaying");
        attempt.remove("userPaused");
        durable.put("attempt", attempt);
        for (String key : new String[]{"result", "profile", "helpReceipts", "campaignPlan", "settings"}) {
            durable.put(key, save.opt(key));
        }
        durable.put("slot", save.getJSONObject("meta").getString("activeSlot"));
        durable.put("adRequests", save.getJSONObject("ads").getJSONObject("requests"));
        byte[] digest = MessageDigest.getInstance("SHA-256").digest(durable.toString().getBytes(StandardCharsets.UTF_8));
        StringBuilder hex = new StringBuilder(64);
        for (byte value : digest) hex.append(String.format(java.util.Locale.ROOT, "%02x", value & 255));
        result.putString("saveHash", hex.toString());
        result.putInt("credits", profile.getInt("hintCredits"));
        result.putInt("coins", profile.getInt("coins"));
        result.putString("attemptId", attempt.getString("id"));
        JSONObject receipt=save.optJSONObject("result");
        result.putString("resultId",receipt==null?"none":receipt.getString("id"));
        result.putInt("boardRevision", attempt.getInt("boardRevision"));
        result.putInt("placements", attempt.getJSONObject("placements").length());
        result.putInt("history", attempt.getJSONArray("history").length());
    }

    private Rect find(UiAutomation automation, String prefix, long timeout) {
        long deadline = SystemClock.uptimeMillis() + timeout;
        do {
            Rect bounds = find(automation.getRootInActiveWindow(), prefix);
            if (bounds != null) return bounds;
            SystemClock.sleep(16);
        } while (SystemClock.uptimeMillis() < deadline);
        return null;
    }

    private Rect find(AccessibilityNodeInfo node, String prefix) {
        if (node == null) return null;
        Rect bounds = new Rect();
        node.getBoundsInScreen(bounds);
        if (node.isEnabled() && node.isVisibleToUser() && !bounds.isEmpty()
                && (String.valueOf(node.getText()).startsWith(prefix)
                || String.valueOf(node.getContentDescription()).startsWith(prefix))) return bounds;
        for (int index=0; index<node.getChildCount(); index++) {
            Rect child = find(node.getChild(index), prefix);
            if (child != null) return child;
        }
        return null;
    }

    private Rect emptyCell(AccessibilityNodeInfo node) {
        if (node == null) return null;
        String label=String.valueOf(node.getContentDescription())+" "+String.valueOf(node.getText());
        if (node.isEnabled() && node.isVisibleToUser() && label.contains("Пустая клетка")) {
            Rect bounds=new Rect();
            node.getBoundsInScreen(bounds);
            if (!bounds.isEmpty()) return bounds;
        }
        for (int index=0; index<node.getChildCount(); index++) {
            Rect child=emptyCell(node.getChild(index));
            if (child!=null) return child;
        }
        return null;
    }

    private void event(UiAutomation automation, Rect target, int action, long down, long at) {
        MotionEvent event = MotionEvent.obtain(down, at, action, target.exactCenterX(), target.exactCenterY(), 0);
        event.setSource(InputDevice.SOURCE_TOUCHSCREEN);
        try {
            if (!automation.injectInputEvent(event, true)) throw new IllegalStateException("Touch injection failed");
        } finally {
            event.recycle();
        }
    }

    private int sample(UiAutomation automation, Rect target) {
        Bitmap frame = automation.takeScreenshot();
        if (frame == null) throw new IllegalStateException("No composited frame");
        try {
            int x=target.centerX(), y=target.centerY();
            int dx=Math.max(1,target.width()/5), dy=Math.max(1,target.height()/5);
            int hash=0;
            for(int i=-1;i<=1;i++)for(int j=-1;j<=1;j++)hash=31*hash+frame.getPixel(x+i*dx,y+j*dy);
            return hash;
        }
        finally { frame.recycle(); }
    }

    private void probeDrop(Context target, AtomicFile slot, Bundle report) throws Exception {
        Intent intent=new Intent().setClassName(target.getPackageName(),"com.danilah.crossmath.MainActivity")
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK).putExtra("crossmath_banner_qa",true);
        startActivitySync(intent);
        UiAutomation automation=getUiAutomation();
        if (waitForBanner) SystemClock.sleep(4000);
        Rect piece=find(automation,"Число ",22_000);
        Rect cell=emptyCell(automation.getRootInActiveWindow());
        if (piece==null||cell==null) throw new IllegalStateException("Playable token or visible empty cell unavailable");
        // Observe the published inode without recovering AtomicFile's in-flight temporary file.
        JSONObject before=readSave(new FileInputStream(slot.getBaseFile())).getJSONObject("attempt");
        int revision=before.getInt("boardRevision");
        int piecePixel=sample(automation,piece);
        long pick=SystemClock.uptimeMillis();
        event(automation,piece,MotionEvent.ACTION_DOWN,pick,pick);
        event(automation,piece,MotionEvent.ACTION_UP,pick,SystemClock.uptimeMillis());
        long pickFrame=-1;
        while (SystemClock.uptimeMillis()-pick<400 && pickFrame<0) {
            if (sample(automation,piece)!=piecePixel) pickFrame=SystemClock.uptimeMillis()-pick;
        }
        int cellPixel=sample(automation,cell);
        long down=SystemClock.uptimeMillis();
        event(automation,cell,MotionEvent.ACTION_DOWN,down,down);
        long release=SystemClock.uptimeMillis();
        event(automation,cell,MotionEvent.ACTION_UP,down,release);
        long stored=-1,painted=-1;
        JSONObject settled=null;
        while (SystemClock.uptimeMillis()-release<2000 && (stored<0||painted<0)) {
            JSONObject snapshot=readSave(new FileInputStream(slot.getBaseFile())).getJSONObject("attempt");
            if (stored<0&&snapshot.getInt("boardRevision")>revision) {
                settled=snapshot;
                stored=SystemClock.uptimeMillis()-release;
            }
            if (painted<0&&sample(automation,cell)!=cellPixel) painted=SystemClock.uptimeMillis()-release;
        }
        if (settled==null||settled.getJSONObject("placements").length()!=before.getJSONObject("placements").length()+1)
            throw new IllegalStateException("No confirmed placement");
        boolean won="won".equals(settled.getString("status"));
        Rect next=find(automation,won?"Следующее поле":"Число ",1500);
        report.putString("attemptId",settled.getString("id"));
        report.putString("mode",won?"win":"placement");
        report.putString("tokenBounds",piece.flattenToString());
        report.putString("cellBounds",cell.flattenToString());
        report.putLong("pickFrameUpperMs",pickFrame);
        report.putLong("writeObservedUpperMs",stored);
        report.putLong("faceFrameUpperMs",painted);
        report.putLong("followingActionUpperMs",next==null?-1:SystemClock.uptimeMillis()-release);
    }

}
