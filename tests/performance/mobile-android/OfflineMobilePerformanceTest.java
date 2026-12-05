package vn.campus.lostfound;

import android.app.Instrumentation;
import android.content.Context;
import android.content.Intent;
import android.os.Bundle;
import android.os.SystemClock;

import androidx.test.platform.app.InstrumentationRegistry;
import androidx.test.uiautomator.By;
import androidx.test.uiautomator.BySelector;
import androidx.test.uiautomator.Configurator;
import androidx.test.uiautomator.UiDevice;
import androidx.test.uiautomator.UiObject2;

import org.junit.Test;

import java.util.Objects;
import java.util.regex.Pattern;

public class OfflineMobilePerformanceTest {
    private static final String PACKAGE = "vn.campus.lostfound.offline";
    private static final String KEYS = "post-card-fixture-found-keys";
    private static final String BOTTLE = "post-card-fixture-found-bottle";
    private static final long TIMEOUT_MS = 15_000;
    private final Instrumentation instrumentation = InstrumentationRegistry.getInstrumentation();
    private final UiDevice device = UiDevice.getInstance(instrumentation);

    @Test
    public void measureDeployedOfflineApp() {
        int repeats = Integer.parseInt(InstrumentationRegistry.getArguments().getString("samples", "0"));
        if (repeats < 1 || repeats > 100) throw new AssertionError("Invalid sample count");
        if (!PACKAGE.equals(instrumentation.getTargetContext().getPackageName())) {
            throw new AssertionError("Expected the staging offline APK");
        }
        Configurator.getInstance().setWaitForIdleTimeout(0);

        // Instrumentation may restart the app's process when it attaches after the staging smoke.
        // Bring the installed app back to the feed before starting any timed gesture.
        Context app = instrumentation.getTargetContext();
        Intent launch = Objects.requireNonNull(app.getPackageManager().getLaunchIntentForPackage(PACKAGE));
        app.startActivity(launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));

        for (int index = 0; index <= repeats; index++) {
            measure("uc13-open-detail", index, resource(KEYS), resource("post-detail-share"));
            measure("uc11-return-to-feed", index, By.desc("Quay lại bảng tin").pkg(PACKAGE), resource(KEYS));
        }

        await(By.desc("Tìm bài đăng").pkg(PACKAGE)).click();
        submitSearch("zz-perf-no-results");
        await(By.text("Không tìm thấy bài phù hợp").pkg(PACKAGE));
        for (int index = 0; index <= repeats; index++) {
            boolean keys = index % 2 == 0;
            await(resource("found-search-query")).setText(keys ? "móc xanh" : "xanh ngọc");
            measure("uc12-search-results", index, resource("found-search-submit"), resource(keys ? KEYS : BOTTLE));
        }
    }

    private void submitSearch(String text) {
        await(resource("found-search-query")).setText(text);
        await(resource("found-search-submit")).click();
    }

    private void measure(String name, int index, BySelector action, BySelector ready) {
        UiObject2 button = await(action);
        if (device.hasObject(ready)) throw new AssertionError("Expected a UI transition for " + name);

        long start = SystemClock.elapsedRealtimeNanos();
        String outcome = "failed";
        try {
            button.click();
            await(ready);
            outcome = "ok";
        } finally {
            double ms = (SystemClock.elapsedRealtimeNanos() - start) / 1_000_000.0;
            Bundle result = new Bundle();
            result.putString("lf_mobile_perf", name + "," + index + "," + ms + "," + outcome);
            instrumentation.sendStatus(2, result);
        }
    }

    private UiObject2 await(BySelector selector) {
        long deadline = SystemClock.elapsedRealtime() + TIMEOUT_MS;
        do {
            UiObject2 found = device.findObject(selector);
            if (found != null) return found;
            SystemClock.sleep(25);
        } while (SystemClock.elapsedRealtime() < deadline);
        throw new AssertionError("Timed out waiting for " + selector);
    }

    private BySelector resource(String id) {
        return By.res(Pattern.compile("(?:.+:id/)?" + Pattern.quote(id))).pkg(PACKAGE);
    }
}
