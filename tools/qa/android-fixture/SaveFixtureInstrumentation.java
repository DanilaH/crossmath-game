package com.danilah.crossmath.qa;

import android.app.Activity;
import android.app.Instrumentation;
import android.content.Context;
import android.os.Build;
import android.os.Bundle;
import android.util.AtomicFile;
import java.io.File;
import java.io.FileOutputStream;
import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import org.json.JSONObject;
import java.io.InputStream;

/** Install a fixture or verify a durable save on a disposable USER emulator. */
public final class SaveFixtureInstrumentation extends Instrumentation {
    private String scenario;

    @Override public void onCreate(Bundle arguments) {
        super.onCreate(arguments);
        scenario = arguments == null ? null : arguments.getString("scenario");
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
            if ("notification-inspect".equals(scenario)) {
                android.content.SharedPreferences journal = target.getSharedPreferences("daily-reminder-delivery", Context.MODE_PRIVATE);
                for (String key : new String[]{"armedKind", "armedDay", "shownKind", "shownDay", "shownTitle", "delivery", "last"}) {
                    result.putString(key, journal.getString(key, ""));
                }
                result.putString("armedDue", Long.toString(journal.getLong("armedDue", 0)));
                finish(Activity.RESULT_OK, result);
                return;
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
                if (!"ux61-short".equals(scenario) && !"ux61-dense".equals(scenario)
                        && !"ux61-win-ad".equals(scenario) && !"rc62-upgrade".equals(scenario) && !"inspect-rc62".equals(scenario)
                        && !"pt64-coins".equals(scenario) && !"pt64-poor".equals(scenario) && !"pt64-credit".equals(scenario)
                        && !"notification-daily".equals(scenario) && !"notification-league".equals(scenario)) {
                    throw new IllegalArgumentException("Unknown fixture");
                }
            }
            File directory = new File(target.getNoBackupFilesDir(), "game-state-v1");
            if (!directory.isDirectory() && !directory.mkdirs()) {
                throw new IllegalStateException("Could not create game storage directory");
            }
            AtomicFile slot = new AtomicFile(new File(directory, "crossmath.save.v1.json"));
            if ("inspect".equals(scenario) || "inspect-rc62".equals(scenario)) {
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
    private void reportSave(AtomicFile slot, Bundle result) throws Exception {
        byte[] raw;
        try (InputStream input = slot.openRead(); ByteArrayOutputStream data = new ByteArrayOutputStream()) {
            byte[] buffer = new byte[8192];
            for (int count; (count = input.read(buffer)) != -1;) {
                if (data.size() + count > 900000) throw new IllegalStateException("Expected inline QA save");
                data.write(buffer, 0, count);
            }
            raw = data.toByteArray();
        }
        JSONObject save = new JSONObject(new String(raw, StandardCharsets.UTF_8));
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
        if ("inspect-rc62".equals(scenario)) {
            JSONObject meta = save.getJSONObject("meta");
            JSONObject pinned = new JSONObject();
            pinned.put("free", meta.getJSONObject("inactive").getJSONObject("free"));
            pinned.put("daily", meta.getJSONObject("inactive").getJSONObject("daily:2026-12-02"));
            pinned.put("assignment", meta.getJSONObject("assignments").getJSONObject("2026-12-02"));
            byte[] pinnedDigest = MessageDigest.getInstance("SHA-256").digest(pinned.toString().getBytes(StandardCharsets.UTF_8));
            StringBuilder pinnedHex = new StringBuilder(64);
            for (byte value : pinnedDigest) pinnedHex.append(String.format(java.util.Locale.ROOT, "%02x", value & 255));
            result.putString("pinnedHash", pinnedHex.toString());
            result.putInt("campaignCursor", profile.getInt("campaignCursor"));
            result.putString("puzzleId",attempt.getString("puzzleId"));
            result.putString("nextCampaignPuzzleId",save.getJSONObject("campaignExpansion").getJSONArray("ids").getString(240));
        }
        result.putInt("credits", profile.getInt("hintCredits"));
        result.putInt("coins", profile.getInt("coins"));
        result.putString("attemptId", attempt.getString("id"));
        JSONObject receipt=save.optJSONObject("result");
        result.putString("resultId",receipt==null?"none":receipt.getString("id"));
        result.putInt("boardRevision", attempt.getInt("boardRevision"));
        result.putInt("placements", attempt.getJSONObject("placements").length());
        result.putInt("history", attempt.getJSONArray("history").length());
        result.putInt("hintsUsed", attempt.getInt("hintsUsed"));
        result.putInt("helpReceipts", save.getJSONObject("helpReceipts").length());
    }

}
