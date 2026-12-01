package com.danilah.crossmath.qa;

import android.app.Activity;
import android.app.Instrumentation;
import android.content.Context;
import android.os.Build;
import android.os.Bundle;
import android.util.AtomicFile;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;

/** Install one bundled fixture in a fresh test app before its Activity starts. */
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
            if (!"fullscreen".equals(scenario) && !"daily".equals(scenario) && !"banner".equals(scenario)) {
                throw new IllegalArgumentException("Unknown fixture");
            }
            if (!"user".equals(Build.TYPE) || (!"ranchu".equals(Build.HARDWARE) && !"goldfish".equals(Build.HARDWARE))) {
                throw new IllegalStateException("Fixture requires a disposable USER emulator");
            }
            Context target = getTargetContext();
            if (!"com.danilah.crossmath.releasecheck".equals(target.getPackageName())) {
                throw new IllegalStateException("Fixture requires the demo APK");
            }
            File directory = new File(target.getNoBackupFilesDir(), "game-state-v1");
            if (!directory.isDirectory() && !directory.mkdirs()) {
                throw new IllegalStateException("Could not create game storage directory");
            }
            String[] files = directory.list();
            if (files == null || files.length != 0) {
                throw new IllegalStateException("Fixture requires fresh game storage");
            }
            AtomicFile slot = new AtomicFile(new File(directory, "crossmath.save.v1.json"));
            try (InputStream input = getContext().getAssets().open(scenario + ".json")) {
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
}
